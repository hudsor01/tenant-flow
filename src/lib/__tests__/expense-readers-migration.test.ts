/**
 * The expense-readers migration (phase 66.4, EXP-06, D-25..D-28, C-1), read
 * as text against the production baselines captured in
 * `.planning/milestones/v10.0-phases/66.4-record-any-expense/prod-baseline/`.
 *
 * The five SQL readers stop reaching expenses through maintenance_requests
 * and read `expenses.owner_user_id` / `property_id` directly, so a property
 * expense with no maintenance request is counted exactly once. The SQL runs
 * only in Postgres, so this pins the parts that would do harm if they
 * drifted:
 * - CREATE OR REPLACE with production's header, verbatim: a changed
 *   signature would create an overload (a named call turns ambiguous,
 *   42725) and a DROP would reset the ACL to EXECUTE TO PUBLIC.
 * - Every expense read is scoped to the caller's own rows and excludes
 *   soft-deleted expenses; none joins through a maintenance request.
 * - Maintenance analytics counts only request-linked expenses (C-1); no
 *   other reader does, or a property expense would be lost again.
 * - Categories group by the real slug in a deterministic order (D-27);
 *   lease attribution joins on the expense's own unit (D-24); the property
 *   list rule for soft-deleted properties is production's, verbatim (D-28).
 * Planted negatives prove the finder reports each of those defects. The
 * migration is found by suffix, so renaming it to its production version
 * keeps this test on it.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const MIGRATIONS = join(process.cwd(), "supabase/migrations");
const BASELINE = join(
	process.cwd(),
	".planning/milestones/v10.0-phases/66.4-record-any-expense/prod-baseline",
);
const SUFFIX = "_expense_readers.sql";

interface ReaderRow {
	readonly name: string;
	/** The parameter that names the caller (the expense owner filter's value). */
	readonly owner: "p_user_id" | "v_user_id";
	/** How many times the body reads `expenses e` (FROM or JOIN). */
	readonly reads: number;
	/** Whether every expense read keeps only request-linked rows (C-1). */
	readonly maintenanceOnly: boolean;
}

const READERS: readonly ReaderRow[] = [
	{
		name: "calculate_monthly_metrics",
		owner: "p_user_id",
		reads: 1,
		maintenanceOnly: false,
	},
	{
		name: "get_expense_summary",
		owner: "p_user_id",
		reads: 4,
		maintenanceOnly: false,
	},
	{
		name: "get_financial_overview",
		owner: "p_user_id",
		reads: 2,
		maintenanceOnly: false,
	},
	{
		name: "get_maintenance_analytics",
		owner: "v_user_id",
		reads: 3,
		maintenanceOnly: true,
	},
	{
		name: "get_property_performance_analytics",
		owner: "p_user_id",
		reads: 1,
		maintenanceOnly: false,
	},
];

const EXPENSE_READ = /\b(?:from|join)\s+(?:public\.)?expenses\s+e\b/gi;
const MAINTENANCE_ONLY = /\be\.maintenance_request_id\s+is\s+not\s+null\b/i;
const ACTIVE_ONLY = /\be\.status\s*<>\s*'inactive'/i;
/** Any join condition between an expense and a maintenance request. */
const REQUEST_JOIN =
	/=\s*e\.maintenance_request_id\b|\be\.maintenance_request_id\s*=\s*mr\./i;

function readMigration(): string {
	const matches = readdirSync(MIGRATIONS).filter((f) => f.endsWith(SUFFIX));
	expect(matches).toHaveLength(1);
	return readFileSync(join(MIGRATIONS, matches[0] ?? ""), "utf8");
}

function readBaseline(name: string): string {
	return readFileSync(join(BASELINE, `${name}.sql`), "utf8");
}

function withoutComments(sql: string): string {
	return sql
		.split("\n")
		.filter((line) => !line.trimStart().startsWith("--"))
		.join("\n");
}

function escapeRegExp(text: string): string {
	return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Production's header: everything up to and including `AS $function$`. */
function baselineHeader(name: string): string {
	const sql = readBaseline(name);
	const end = sql.indexOf("$function$");
	expect(end).toBeGreaterThan(-1);
	return sql.slice(0, end + "$function$".length);
}

/** Production's identity guard line, trimmed. */
function baselineGuard(name: string): string {
	const line = readBaseline(name)
		.split("\n")
		.find((l) => /auth\.uid\(\)/.test(l));
	expect(line).toBeDefined();
	return (line ?? "").trim();
}

interface Extracted {
	readonly header: string;
	readonly body: string;
}

/** The function's header and body, or a finding. */
function extract(code: string, name: string): Extracted | string {
	const create = new RegExp(
		`create\\s+or\\s+replace\\s+function\\s+public\\.${escapeRegExp(name)}\\s*\\(`,
		"gi",
	);
	const creates = [...code.matchAll(create)];
	if (creates.length !== 1) {
		return `${name}: "create or replace function public.${name}(" appears ${creates.length} time(s)`;
	}
	const at = creates[0]?.index ?? 0;
	const bodyStart = code.indexOf("$function$", at);
	const bodyEnd =
		bodyStart === -1 ? -1 : code.indexOf("$function$", bodyStart + 1);
	if (bodyStart === -1 || bodyEnd === -1) {
		return `${name}: no $function$ body`;
	}
	return {
		header: code.slice(at, bodyStart + "$function$".length),
		body: code.slice(bodyStart + "$function$".length, bodyEnd),
	};
}

/** Each expense read, from `FROM|JOIN expenses e` to the end of its statement. */
function expenseReads(body: string): string[] {
	return [...body.matchAll(EXPENSE_READ)].map((m) => {
		const at = m.index ?? 0;
		const end = body.indexOf(";", at);
		return body.slice(at, end === -1 ? body.length : end);
	});
}

/** Everything wrong with one reader's header, guard and expense reads. */
function readerFindings(sql: string, row: ReaderRow): string[] {
	const findings: string[] = [];
	const code = withoutComments(sql);
	const extracted = extract(code, row.name);
	if (typeof extracted === "string") return [extracted];
	const { header, body } = extracted;

	if (header !== baselineHeader(row.name)) {
		findings.push(
			`${row.name}: the header is not production's verbatim (signature, return type, security definer, search_path)`,
		);
	}
	const guard = baselineGuard(row.name);
	if (!body.includes(guard)) {
		findings.push(`${row.name}: the identity guard "${guard}" is gone`);
	}
	if (REQUEST_JOIN.test(body)) {
		findings.push(
			`${row.name}: an expense is joined through a maintenance request`,
		);
	}

	const reads = expenseReads(body);
	if (reads.length !== row.reads) {
		findings.push(
			`${row.name}: the body reads expenses ${reads.length} time(s), ${row.reads} expected`,
		);
	}
	const ownerFilter = new RegExp(
		`\\be\\.owner_user_id\\s*=\\s*${row.owner}\\b`,
		"i",
	);
	reads.forEach((read, i) => {
		const n = i + 1;
		if (!ownerFilter.test(read)) {
			findings.push(
				`${row.name}: expense read ${n} does not filter e.owner_user_id = ${row.owner}`,
			);
		}
		if (!ACTIVE_ONLY.test(read)) {
			findings.push(
				`${row.name}: expense read ${n} does not exclude status 'inactive'`,
			);
		}
		const maintenanceOnly = MAINTENANCE_ONLY.test(read);
		if (row.maintenanceOnly && !maintenanceOnly) {
			findings.push(
				`${row.name}: expense read ${n} counts expenses with no maintenance request (C-1)`,
			);
		}
		if (!row.maintenanceOnly && maintenanceOnly) {
			findings.push(
				`${row.name}: expense read ${n} drops expenses with no maintenance request`,
			);
		}
	});
	return findings;
}

function body(sql: string, name: string): string {
	const extracted = extract(withoutComments(sql), name);
	if (typeof extracted === "string") throw new Error(extracted);
	return extracted.body;
}

/** The expense-summary category CTE and its aggregate, as findings. */
function categoryFindings(sql: string): string[] {
	const findings: string[] = [];
	const text = body(sql, "get_expense_summary");
	if (!/\bselect\s+e\.category\s+as\s+category\s*,/i.test(text)) {
		findings.push("get_expense_summary: cat does not select e.category");
	}
	if (!/\bgroup\s+by\s+e\.category\b/i.test(text)) {
		findings.push("get_expense_summary: cat does not group by e.category");
	}
	if (!/\border\s+by\s+c\.total\s+desc\s*,\s*c\.category\b/i.test(text)) {
		findings.push(
			"get_expense_summary: categories are not ordered by c.total desc, c.category",
		);
	}
	if (/\bvendor_name\b/i.test(text)) {
		findings.push("get_expense_summary: the body still reads vendor_name");
	}
	return findings;
}

/** The lease-profitability attribution, as findings. */
function attributionFindings(sql: string): string[] {
	const findings: string[] = [];
	const text = body(sql, "get_financial_overview");
	const start = text.search(/\battributed_expenses\s+as\s*\(/i);
	const end = text.search(/\blease_expenses\s+as\s*\(/i);
	if (start === -1 || end <= start) {
		return ["get_financial_overview: no attributed_expenses CTE"];
	}
	const cte = text.slice(start, end);
	if (!/\bdistinct\s+on\s*\(\s*e\.id\s*\)/i.test(cte)) {
		findings.push(
			"get_financial_overview: attribution lost distinct on (e.id)",
		);
	}
	if (!/\bl\.unit_id\s*=\s*e\.unit_id\b/i.test(cte)) {
		findings.push(
			"get_financial_overview: attribution does not join l.unit_id = e.unit_id",
		);
	}
	if (!/\be\.unit_id\s+is\s+not\s+null\b/i.test(cte)) {
		findings.push(
			"get_financial_overview: attribution does not require e.unit_id",
		);
	}
	if (/\bmr\./i.test(cte)) {
		findings.push(
			"get_financial_overview: attribution still reads a maintenance request",
		);
	}
	if (!/\bproperty_deleted\b/.test(text)) {
		findings.push("get_financial_overview: lease rows lost property_deleted");
	}
	return findings;
}

/** Production's soft-deleted-property listing rule (D-28), verbatim. */
function baselineListing(): string {
	const sql = readBaseline("get_property_performance_analytics");
	const start = sql.indexOf("  listed_properties AS (");
	const end = sql.indexOf("  property_units AS (");
	expect(start).toBeGreaterThan(-1);
	expect(end).toBeGreaterThan(start);
	return sql.slice(start, end);
}

/** The property-performance expense join and listing rule, as findings. */
function propertyFindings(sql: string): string[] {
	const findings: string[] = [];
	const text = body(sql, "get_property_performance_analytics");
	if (
		!/\bleft\s+join\s+expenses\s+e\s+on\s+e\.property_id\s*=\s*p\.id\b/i.test(
			text,
		)
	) {
		findings.push(
			"get_property_performance_analytics: expenses are not joined on e.property_id = p.id",
		);
	}
	if (
		/\bjoin\s+units\s+u\s+on\s+u\.property_id\s*=\s*p\.id\s+left\s+join\s+maintenance_requests\b/i.test(
			text,
		)
	) {
		findings.push(
			"get_property_performance_analytics: expenses still reach the property through units and requests",
		);
	}
	if (!text.includes(baselineListing())) {
		findings.push(
			"get_property_performance_analytics: the soft-deleted property listing rule is not production's",
		);
	}
	return findings;
}

/** Statements that would change an ACL, an OID or a comment, as findings. */
function aclFindings(sql: string): string[] {
	return [
		...withoutComments(sql).matchAll(
			/^\s*(?:drop|revoke|grant|alter|comment)\b[^;]*/gim,
		),
	].map((m) => `the file changes a function with "${m[0].trim()}"`);
}

describe("expense-readers migration (EXP-06)", () => {
	const sql = readMigration();
	const code = withoutComments(sql);

	it.each(READERS.map((row) => [row.name, row] as const))(
		"%s reads every expense once, from the caller's own rows",
		(_name, row) => {
			expect(readerFindings(sql, row)).toEqual([]);
		},
	);

	it("re-creates exactly the five readers, each with create or replace", () => {
		const created = [
			...code.matchAll(
				/create\s+(?:or\s+replace\s+)?function\s+public\.([a-z0-9_]+)/gi,
			),
		].map((m) => (m[1] ?? "").toLowerCase());
		expect(created.sort()).toEqual(READERS.map((r) => r.name).sort());
		expect(code).not.toMatch(/create\s+function\b/i);
	});

	it("drops, revokes, grants, alters and comments nothing (the ACL and OIDs stay)", () => {
		expect(aclFindings(sql)).toEqual([]);
	});

	it("groups expense-summary categories by the real slug, deterministically (D-27)", () => {
		expect(categoryFindings(sql)).toEqual([]);
	});

	it("attributes an expense to a lease by its own unit and date (D-24)", () => {
		expect(attributionFindings(sql)).toEqual([]);
	});

	it("joins property expenses on property_id and keeps the listing rule (D-28)", () => {
		expect(propertyFindings(sql)).toEqual([]);
	});

	it("keeps maintenance analytics to request-linked expenses at all three reads (C-1)", () => {
		const text = body(sql, "get_maintenance_analytics");
		expect(text.match(new RegExp(MAINTENANCE_ONLY.source, "gi"))).toHaveLength(
			3,
		);
		expect(text).toMatch(
			/count\(\s*distinct\s+e\.maintenance_request_id\s*\)/i,
		);
		expect(text).toMatch(/\be\.vendor_name\b/);
	});

	it("leaves calculate_maintenance_metrics alone (D-26: mentioned only in comments)", () => {
		expect(code).not.toMatch(/calculate_maintenance_metrics/i);
	});

	it("is pure ASCII", () => {
		const offending = sql
			.split("\n")
			.map((line, i) => ({ line: i + 1, bad: /[^\t\n\x20-\x7e]/.test(line) }))
			.filter((l) => l.bad)
			.map((l) => l.line);
		expect(offending).toEqual([]);
	});

	describe("the finder binds (planted defects)", () => {
		/** Replaces the first occurrence in the SQL, past the header comments. */
		function planted(from: string, to: string): string {
			const start = sql.search(/^create\s+or\s+replace\s+function\b/im);
			expect(start).toBeGreaterThan(-1);
			const at = sql.indexOf(from, start);
			expect(at).toBeGreaterThan(-1);
			return `${sql.slice(0, at)}${to}${sql.slice(at + from.length)}`;
		}

		function row(name: string): ReaderRow {
			const found = READERS.find((r) => r.name === name);
			if (!found) throw new Error(`${name} row missing`);
			return found;
		}

		it("reports an expense joined through a maintenance request", () => {
			const mutated = planted(
				"SELECT sum(e.amount) AS expenses FROM expenses e\n    WHERE e.owner_user_id = p_user_id",
				"SELECT sum(e.amount) AS expenses FROM expenses e\n    JOIN maintenance_requests mr ON mr.id = e.maintenance_request_id\n    WHERE e.owner_user_id = p_user_id",
			);
			expect(
				readerFindings(mutated, row("calculate_monthly_metrics")),
			).toContainEqual(
				expect.stringContaining("joined through a maintenance request"),
			);
		});

		it("reports a read with no owner filter", () => {
			const mutated = planted(
				"WHERE e.owner_user_id = p_user_id AND e.status <> 'inactive'\n      AND date_trunc",
				"WHERE e.status <> 'inactive'\n      AND date_trunc",
			);
			expect(
				readerFindings(mutated, row("calculate_monthly_metrics")),
			).toContainEqual(
				expect.stringContaining("does not filter e.owner_user_id = p_user_id"),
			);
		});

		it("reports maintenance analytics counting a non-maintenance expense", () => {
			const mutated = planted(
				"\n    AND e.maintenance_request_id IS NOT NULL",
				"",
			);
			expect(
				readerFindings(mutated, row("get_maintenance_analytics")),
			).toContainEqual(
				expect.stringContaining(
					"counts expenses with no maintenance request (C-1)",
				),
			);
		});

		it("reports a financial reader dropping expenses with no request", () => {
			const mutated = planted(
				"WHERE e.owner_user_id = p_user_id AND e.status <> 'inactive'\n      AND date_trunc",
				"WHERE e.owner_user_id = p_user_id AND e.maintenance_request_id IS NOT NULL AND e.status <> 'inactive'\n      AND date_trunc",
			);
			expect(
				readerFindings(mutated, row("calculate_monthly_metrics")),
			).toContainEqual(
				expect.stringContaining("drops expenses with no maintenance request"),
			);
		});

		it("reports a changed signature", () => {
			const mutated = planted(
				"public.calculate_monthly_metrics(p_user_id uuid, p_today date DEFAULT CURRENT_DATE)",
				"public.calculate_monthly_metrics(p_user_id uuid, p_today date DEFAULT NULL::date)",
			);
			expect(
				readerFindings(mutated, row("calculate_monthly_metrics")),
			).toContainEqual(
				expect.stringContaining("the header is not production's verbatim"),
			);
		});

		it("reports a lost identity guard", () => {
			const mutated = planted(
				"  IF user_id != (SELECT auth.uid()) THEN",
				"  IF false THEN",
			);
			expect(
				readerFindings(mutated, row("get_maintenance_analytics")),
			).toContainEqual(expect.stringContaining("identity guard"));
		});

		it("reports categories grouped by vendor or in no order", () => {
			const byVendor = planted(
				"e.category as category,",
				"e.vendor_name as category,",
			).replace("group by e.category", "group by e.vendor_name");
			expect(categoryFindings(byVendor)).toEqual(
				expect.arrayContaining([
					expect.stringContaining("does not select e.category"),
					expect.stringContaining("does not group by e.category"),
					expect.stringContaining("still reads vendor_name"),
				]),
			);
			const unordered = planted("order by c.total desc, c.category", "");
			expect(categoryFindings(unordered)).toContainEqual(
				expect.stringContaining("not ordered by c.total desc, c.category"),
			);
		});

		it("reports lease attribution by a request's unit or with no distinct on", () => {
			const byRequest = planted(
				"l.unit_id = e.unit_id",
				"l.unit_id = mr.unit_id",
			);
			expect(attributionFindings(byRequest)).toEqual(
				expect.arrayContaining([
					expect.stringContaining("does not join l.unit_id = e.unit_id"),
					expect.stringContaining("still reads a maintenance request"),
				]),
			);
			const doubled = planted("SELECT DISTINCT ON (e.id) e.id", "SELECT e.id");
			expect(attributionFindings(doubled)).toContainEqual(
				expect.stringContaining("lost distinct on (e.id)"),
			);
		});

		it("reports a changed soft-deleted property listing rule", () => {
			const mutated = planted(
				"      AND (p.status <> 'inactive'\n        OR (v_range",
				"      AND (p.status <> 'inactive'\n        OR (true",
			);
			expect(propertyFindings(mutated)).toContainEqual(
				expect.stringContaining("listing rule is not production's"),
			);
		});

		it("reports a drop or grant", () => {
			const dropped = `drop function if exists public.get_expense_summary(uuid, date, date, date);\n${sql}`;
			expect(aclFindings(dropped)).toContainEqual(
				expect.stringContaining(
					'"drop function if exists public.get_expense_summary',
				),
			);
			const granted = `${sql}\ngrant execute on function public.get_expense_summary(uuid, date, date, date) to anon;\n`;
			expect(aclFindings(granted)).toContainEqual(
				expect.stringContaining(
					'"grant execute on function public.get_expense_summary',
				),
			);
		});
	});
});
