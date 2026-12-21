/**
 * Migration `*_rent_roll.sql` of phase 66.5 (D-01..D-05, D-23, D-28, ROLL-04),
 * read as text, with its rollback.
 *
 * public.get_rent_roll(p_month, p_today) returns the owner's whole monthly
 * roll as one jsonb value. It is SECURITY DEFINER (owner_local_day has no
 * client grant), so it is its own authorization boundary: every table read is
 * filtered by the caller, a null caller raises 42501, and only authenticated
 * may execute it. The money comes only from the ledger: receipts reach a
 * charge through rr.charge_id, the lease's rent_amount is never summed, and an
 * untracked lease's figures are JSON null, never a coalesced 0. Days late runs
 * through the shared late rule over charges due by the month's end.
 *
 * Its figures on seeded data are proven by the migration-replay fixture and by
 * the production RLS test; this file pins the text those rest on. Files are
 * found by version and the exact rest of their name, not by suffix alone:
 * they are renamed to the production version after the apply, and a later
 * file whose name merely ends in `_rent_roll` must not match. The body is
 * read from the NEWEST migration that creates get_rent_roll:
 * `*_rent_late_followups.sql` re-created it so the late test and the late
 * date read a line's raw due_date (a line with no due date is never late, as
 * in get_lease_ledger_summary, D-05) while the coalesced date still places
 * the line, and `*_collection_rate_month_lines.sql` (fix list P0-2) re-creates
 * it with one total more, Collected, which get_collection_rate reads. The
 * grants, comment and rollback checked here are this file's own.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const MIGRATIONS = join(process.cwd(), "supabase/migrations");
const ROLLBACKS = join(MIGRATIONS, "rollbacks");
const NAME = "_rent_roll";

/** Every migration file, oldest first: the version prefix sorts by time. */
const MIGRATION_FILES = readdirSync(MIGRATIONS)
	.filter((file) => file.endsWith(".sql"))
	.sort();

/**
 * The code (comments stripped) of the newest migration that contains
 * `needle`: the one whose statement is live.
 */
function newestWith(needle: string): string {
	const texts = MIGRATION_FILES.map((file) =>
		code(readFileSync(join(MIGRATIONS, file), "utf8")),
	).filter((text) => text.includes(needle));
	expect(texts.length, needle).toBeGreaterThan(0);
	return texts.at(-1) ?? "";
}

/** The one file in `dir` named a version and then exactly `suffix`. */
function readBySuffix(dir: string, suffix: string): string {
	const files = readdirSync(dir).filter(
		(file) => /^\d{14}_/.test(file) && file.slice(14) === suffix,
	);
	expect(files, suffix).toHaveLength(1);
	return readFileSync(join(dir, files[0] ?? ""), "utf8");
}

/** The SQL without its `--` comments, its whitespace collapsed. */
function code(sql: string): string {
	return sql
		.replace(/--[^\n]*/g, "")
		.replace(/\s+/g, " ")
		.trim();
}

/** A function definition a statement list creates, by name (any arguments). */
function definition(sql: string, name: string): string {
	const match = new RegExp(
		`create or replace function public\\.${name}\\(.*?\\) .*? \\$function\\$;`,
		"i",
	).exec(sql);
	expect(match, name).not.toBeNull();
	return match?.[0] ?? "";
}

/** The argument text of every call to `fn`, parentheses balanced. */
function callArgs(sql: string, fn: string): string[] {
	const args: string[] = [];
	const opener = new RegExp(`\\b${fn}\\(`, "gi");
	for (const match of sql.matchAll(opener)) {
		const start = (match.index ?? 0) + match[0].length;
		let depth = 1;
		let at = start;
		while (at < sql.length && depth > 0) {
			if (sql[at] === "(") depth += 1;
			if (sql[at] === ")") depth -= 1;
			at += 1;
		}
		args.push(sql.slice(start, at - 1));
	}
	return args;
}

/**
 * The due date the late rule and the late date read: the raw x.due_date, so a
 * line with no due date is never late (D-05). x.due, the coalesced date, only
 * places a line in a month.
 */
function lateDueDefects(sql: string): string[] {
	const defects = callArgs(sql, "rent_charge_is_late")
		.map((args) => args.split(", ")[2] ?? "")
		.filter((due) => due !== "x.due_date")
		.map((due) => `rent_charge_is_late reads ${due}`);
	const lateDates = [
		...sql.matchAll(
			/then (\S+) \+ greatest\(coalesce\(x\.grace_period_days, 0\), 0\) end as late_on/g,
		),
	].map((match) => match[1] ?? "");
	if (lateDates.length !== 1) defects.push("no single late date");
	defects.push(
		...lateDates
			.filter((due) => due !== "x.due_date")
			.map((due) => `the late date counts from ${due}`),
	);
	return defects;
}

const SIGNATURE = "public.get_rent_roll(date, date)";
const REVOKE = `revoke all on function ${SIGNATURE} from public, anon, authenticated;`;
const GRANT = `grant execute on function ${SIGNATURE} to authenticated;`;
const FIGURES = [
	"charged",
	"received",
	"month_balance",
	"earlier_balance",
	"total_owed",
];

/* Finders: each returns the defects it sees; the negative controls plant one. */

/** A sum whose argument reads the lease's scheduled rent (D-02). */
function rentAmountSums(sql: string): string[] {
	return callArgs(sql, "sum").filter((arg) => /rent_amount/i.test(arg));
}

/** A receipt matched to its lease instead of to the charge it pays (Pitfall 6). */
function receiptsByLease(sql: string): string[] {
	return sql.match(/\brr\.lease_id\b/gi) ?? [];
}

/** auth.uid() not wrapped in a scalar select (re-evaluated per row). */
function bareAuthUids(sql: string): string[] {
	return (
		sql.replaceAll("(select auth.uid())", "").match(/auth\.uid\(\)/gi) ?? []
	);
}

/** current_date anywhere but the p_today parameter default (66.3.1 DATE-01). */
function ownerDayBypasses(sql: string): string[] {
	return (
		sql
			.replace("p_today date default current_date", "")
			.match(/\bcurrent_date\b/gi) ?? []
	);
}

/** A ledger figure coalesced inside a jsonb object: an untracked lease's $0. */
function zeroedFigures(sql: string): string[] {
	const figure = new RegExp(
		`^\\s*(?:(?:round|sum)\\(\\s*)*(?:[a-z_]+\\.)?(?:${FIGURES.join("|")})\\b`,
		"i",
	);
	return callArgs(sql, "jsonb_build_object").flatMap((object) =>
		callArgs(object, "coalesce").filter((arg) => figure.test(arg)),
	);
}

/** The revoke-then-grant pair, and no other grant of the roll. */
function grantDefects(sql: string): string[] {
	const defects: string[] = [];
	const revoke = sql.indexOf(REVOKE);
	const grant = sql.indexOf(GRANT);
	if (revoke < 0) defects.push("missing revoke");
	if (grant < 0) defects.push("missing grant");
	if (revoke >= 0 && grant >= 0 && grant < revoke) {
		defects.push("grant before revoke");
	}
	const grants =
		sql
			.match(/\bgrant\b[^;]*\bget_rent_roll\b[^;]*;/gi)
			?.filter((statement) => statement !== GRANT) ?? [];
	defects.push(...grants.map((statement) => `extra ${statement}`));
	return defects;
}

const RAW = readBySuffix(MIGRATIONS, `${NAME}.sql`);
const RAW_ROLLBACK = readBySuffix(ROLLBACKS, `${NAME}.rollback.sql`);
const SQL = code(RAW);
const ROLL = definition(
	newestWith("create or replace function public.get_rent_roll("),
	"get_rent_roll",
);

describe("get_rent_roll: the owner's monthly roll, its own authorization boundary", () => {
	it("is a stable security definer plpgsql function returning jsonb, path pinned", () => {
		expect(ROLL).toMatch(
			/^create or replace function public\.get_rent_roll\(p_month date, p_today date default current_date\) returns jsonb language plpgsql stable security definer set search_path to 'public' as \$function\$ /,
		);
	});

	it("takes the owner day from owner_local_day and refuses a missing caller", () => {
		expect(ROLL).toContain("v_today date := public.owner_local_day(p_today);");
		expect(ROLL).toContain("v_owner uuid := (select auth.uid());");
		expect(ROLL).toContain(
			"if v_owner is null then raise exception 'Access denied' using errcode = '42501'; end if;",
		);
		expect(ownerDayBypasses(ROLL)).toEqual([]);
		expect(bareAuthUids(ROLL)).toEqual([]);
	});

	it("filters every table it reads by the caller", () => {
		for (const filter of [
			"u.owner_user_id = v_owner",
			"p.owner_user_id = v_owner",
			"l.owner_user_id = v_owner",
			"t.owner_user_id = v_owner",
			"c.owner_user_id = v_owner",
			"v.owner_user_id = v_owner",
			"rr.owner_user_id = v_owner",
		]) {
			expect(ROLL, filter).toContain(filter);
		}
		const tables = ROLL.match(
			/\bpublic\.(?!owner_local_day|rent_charge_is_late)[a-z_]+\b/g,
		);
		expect(new Set(tables)).toEqual(
			new Set([
				"public.units",
				"public.properties",
				"public.leases",
				"public.tenants",
				"public.rent_charges",
				"public.rent_receipts",
				"public.get_rent_roll",
			]),
		);
	});
});

describe("get_rent_roll: rows (D-01) and tracking (D-04)", () => {
	it("lists non-inactive units of non-inactive properties and leases overlapping the month", () => {
		expect(ROLL).toContain("u.status <> 'inactive'");
		expect(ROLL).toContain("p.status <> 'inactive'");
		expect(ROLL).toContain(
			"l.lease_status not in ('draft', 'pending_signature', 'inactive')",
		);
		expect(ROLL).toContain(
			"l.start_date <= v_end and (l.end_date is null or l.end_date >= v_month)",
		);
		expect(ROLL).toContain(
			"where not exists (select 1 from month_leases ml where ml.unit_id = ou.unit_id)",
		);
	});

	it("bounds the month from p_month", () => {
		expect(ROLL).toContain(
			"v_month date := date_trunc('month', p_month)::date;",
		);
		expect(ROLL).toContain(
			"v_end date := (date_trunc('month', p_month) + interval '1 month' - interval '1 day')::date;",
		);
	});

	it("tracks a lease only from a ledger start on or before the month's end", () => {
		expect(ROLL).toContain(
			"(l.ledger_start_date is not null and l.ledger_start_date <= v_end) as tracked",
		);
	});

	it("emits every row figure as null when the lease is untracked", () => {
		for (const figure of FIGURES) {
			expect(ROLL, figure).toContain(
				`'${figure}', case when r.tracked then round(r.${figure}, 2) end`,
			);
		}
		expect(ROLL).toContain(
			"'has_month_charge', case when r.tracked then r.has_month_charge end",
		);
		expect(ROLL).toContain(
			"'days_late', case when r.tracked then r.days_late end",
		);
		expect(zeroedFigures(ROLL)).toEqual([]);
	});

	it("sums subtotals and totals over tracked lease rows only, and counts the rest", () => {
		for (const figure of FIGURES) {
			expect(
				ROLL.split(`sum(r.${figure}) filter (where r.tracked)`),
				figure,
			).toHaveLength(3);
		}
		expect(ROLL).toContain(
			"count(*) filter (where r.kind = 'lease' and not r.tracked)::int",
		);
		expect(ROLL).toContain(
			"count(*) filter (where r.tracked and r.days_late is not null)::int",
		);
	});

	it("totals Collected over tracked rows, the figure get_collection_rate reads (P0-2)", () => {
		expect(ROLL).toContain(
			"sum(r.collected) filter (where r.tracked) as collected,",
		);
		expect(ROLL).toContain("'collected', round(tt.collected, 2),");
	});
});

describe("get_rent_roll: ledger money only (D-02)", () => {
	it("attributes receipts by the charge they pay, never by lease", () => {
		expect(ROLL).toContain("rr.charge_id = c.id");
		expect(receiptsByLease(ROLL)).toEqual([]);
	});

	it("never sums the lease's scheduled rent", () => {
		expect(ROLL).toContain("'rent_amount', r.rent_amount");
		expect(rentAmountSums(ROLL)).toEqual([]);
	});

	it("excludes voided lines and buckets opening lines into the earlier balance", () => {
		expect(ROLL).toContain(
			"(c.reverses_id is not null or exists (select 1 from public.rent_charges v where v.reverses_id = c.id and v.owner_user_id = v_owner)) as voided",
		);
		expect(ROLL).toContain(
			"c.due_date, coalesce(c.due_date, c.period_start, c.created_at::date) as due",
		);
		expect(ROLL).toContain(
			"(not x.voided and x.type <> 'opening' and x.due between v_month and v_end) as month_line",
		);
		expect(ROLL).toContain(
			"(not x.voided and ((x.type = 'opening' and x.due <= v_end) or (x.type <> 'opening' and x.due < v_month))) as earlier_line",
		);
	});

	it("measures days late with the shared rule over charges due by the month's end (D-28)", () => {
		expect(ROLL).toContain(
			"case when x.due <= v_end and public.rent_charge_is_late(x.type, x.voided, x.due_date, x.grace_period_days, x.amount, x.paid, v_today) then x.due_date + greatest(coalesce(x.grace_period_days, 0), 0) end as late_on",
		);
		expect(ROLL).toContain("v_today - min(c.late_on) as days_late");
	});

	it("tests lateness on the raw due_date, as get_lease_ledger_summary does (D-05)", () => {
		expect(lateDueDefects(ROLL)).toEqual([]);
	});
});

describe("grants, comment and file", () => {
	it("revokes from every client role, then grants authenticated only", () => {
		expect(grantDefects(SQL)).toEqual([]);
	});

	it("documents the function", () => {
		expect(SQL).toContain(
			`comment on function ${SIGNATURE} is 'Owner-scoped monthly rent roll`,
		);
	});

	it("is pure ASCII", () => {
		expect([...RAW].filter((char) => char.charCodeAt(0) > 127)).toEqual([]);
	});

	it("rolls back by dropping the function", () => {
		expect(code(RAW_ROLLBACK)).toBe(`drop function if exists ${SIGNATURE};`);
	});
});

describe("negative controls: each finder reports its planted defect", () => {
	it("reports the 66.5 roll, which tested lateness on the coalesced date", () => {
		expect(lateDueDefects(definition(SQL, "get_rent_roll"))).toEqual([
			"rent_charge_is_late reads x.due",
			"the late date counts from x.due",
		]);
	});

	it("reports a sum over the lease's rent", () => {
		const planted = ROLL.replace(
			"sum(r.charged) filter (where r.tracked)",
			"sum(l.rent_amount) filter (where r.tracked)",
		);
		expect(rentAmountSums(planted)).toEqual(["l.rent_amount"]);
	});

	it("reports a missing revoke", () => {
		expect(grantDefects(SQL.replace(REVOKE, ""))).toEqual(["missing revoke"]);
	});

	it("reports receipts matched by lease", () => {
		const planted = ROLL.replace("rr.charge_id = c.id", "rr.lease_id = l.id");
		expect(receiptsByLease(planted)).toEqual(["rr.lease_id"]);
	});

	it("reports a bare auth.uid()", () => {
		const planted = ROLL.replace(
			"v_owner uuid := (select auth.uid());",
			"v_owner uuid := auth.uid();",
		);
		expect(bareAuthUids(planted)).toEqual(["auth.uid()"]);
	});

	it("reports an untracked figure coalesced to 0", () => {
		const planted = ROLL.replace(
			"'charged', case when r.tracked then round(r.charged, 2) end",
			"'charged', coalesce(charged, 0)",
		);
		expect(zeroedFigures(planted)).toEqual(["charged, 0"]);
	});

	it("reports current_date used as the owner day", () => {
		const planted = ROLL.replace(
			"public.owner_local_day(p_today)",
			"current_date",
		);
		expect(ownerDayBypasses(planted)).toEqual(["current_date"]);
	});

	it("reports a grant to anon", () => {
		const planted = `${SQL} grant execute on function ${SIGNATURE} to anon;`;
		expect(grantDefects(planted)).toEqual([
			`extra grant execute on function ${SIGNATURE} to anon;`,
		]);
	});
});
