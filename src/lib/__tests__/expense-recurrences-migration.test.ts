/**
 * Migration M2 of phase 66.4 (`*_expense_recurrences.sql`), read as text
 * (EXP-03, D-09..D-13, C-2, C-8).
 *
 * The SQL runs only in Postgres (the replay gate and the owner-gated apply),
 * so this pins the parts that would do harm if they drifted:
 * - C-2: generate_recurring_expenses runs under pg_cron, where auth.uid() is
 *   NULL, so owner_can_write() is false for every owner. A body that reads
 *   either would silently generate nothing. It batches with
 *   `limit 10000 ... for update of ... skip locked` and documents its UTC
 *   day (66.3.1 DATE-03).
 * - T-66.4-10/15: every new function is revoked from public, anon and
 *   authenticated; only create_expense_recurrence is granted back (to
 *   authenticated) and only generate_recurring_expenses is granted to
 *   service_role. Trigger functions and the date helper get no grant.
 * - C-8: authenticated loses INSERT on the rules (the RPC is the only insert
 *   path, so the 12-month cap holds) and may UPDATE exactly the seven
 *   editable columns.
 * - T-66.4-13: the RPC calls assert_owner_can_write() before it looks at the
 *   property, and bounds p_today with owner_local_day.
 * - The cron job and slot (05:15 UTC, after the 05:00 rent-charge run).
 * - T-66.4-17: anonymize_deleted_user is production's body plus the one
 *   statement that stops the departing owner's rules, under the same header
 *   (CREATE OR REPLACE keeps production's ACL).
 * - Property hard delete: expense_recurrences_check returns an UPDATE that
 *   keeps property_id unchecked when the property is gone, before its
 *   ownership check, so no write made during the delete can fail it with
 *   42501; any other write is still checked. The replay's
 *   property-vanished-update case runs that write.
 * - The MCP apply decodes `\uXXXX` text, so the file stays pure ASCII.
 * Planted negatives prove each check reports its defect.
 *
 * The file is found by suffix, not version: plan 13 renames it to its
 * production version.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const MIGRATIONS = join(process.cwd(), "supabase/migrations");
const BASELINE = join(
	process.cwd(),
	".planning/milestones/v10.0-phases/66.4-record-any-expense/prod-baseline",
);
const SUFFIX = "_expense_recurrences.sql";

/** Every function M2 creates, with its signature as `revoke`/`grant` name it. */
const NEW_FUNCTIONS = {
	create_expense_recurrence:
		"public.create_expense_recurrence(uuid, uuid, text, text, numeric, text, text, date, date, date)",
	generate_recurring_expenses: "public.generate_recurring_expenses()",
	expense_recurrences_check: "public.expense_recurrences_check()",
	expenses_check_recurrence_owner: "public.expenses_check_recurrence_owner()",
	expense_occurrence_date:
		"public.expense_occurrence_date(date, integer, integer)",
} as const;

type NewFunction = keyof typeof NEW_FUNCTIONS;

/** The roles each function is granted EXECUTE to, exactly. */
const EXPECTED_GRANTS: Readonly<Record<NewFunction, readonly string[]>> = {
	create_expense_recurrence: ["authenticated"],
	generate_recurring_expenses: ["service_role"],
	expense_recurrences_check: [],
	expenses_check_recurrence_owner: [],
	expense_occurrence_date: [],
};

/** C-8: the only columns authenticated may UPDATE on expense_recurrences. */
const EDITABLE_COLUMNS = [
	"amount",
	"vendor_name",
	"category",
	"description",
	"unit_id",
	"end_date",
	"active",
] as const;

const DEACTIVATE_RULES =
	"update public.expense_recurrences set active = false where owner_user_id = p_user_id;";

function readMigration(): string {
	const matches = readdirSync(MIGRATIONS).filter((f) => f.endsWith(SUFFIX));
	if (matches.length !== 1) {
		throw new Error(
			`expected one migration ending ${SUFFIX}, found ${matches.length}`,
		);
	}
	return readFileSync(join(MIGRATIONS, matches[0] as string), "utf8");
}

function readBaseline(file: string): string {
	return readFileSync(join(BASELINE, file), "utf8");
}

/** The SQL with every whole-line `--` comment removed. */
function withoutComments(sql: string): string {
	return sql
		.split("\n")
		.filter((line) => !line.trimStart().startsWith("--"))
		.join("\n");
}

/** Collapse whitespace runs and drop whitespace just inside parentheses. */
function normalise(sql: string): string {
	return sql
		.replace(/\s+/g, " ")
		.replace(/\(\s+/g, "(")
		.replace(/\s+\)/g, ")")
		.trim();
}

function escapeRegExp(text: string): string {
	return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

interface FunctionText {
	/** From `create [or replace] function` to the body's opening `$function$`. */
	readonly header: string;
	/** The `$function$ ... $function$` body, comments kept. */
	readonly body: string;
}

/**
 * The one `create [or replace] function public.<name>(` in `sql` (comment
 * lines ignored when counting), split into header and body. Throws unless
 * exactly one definition exists.
 */
function fn(sql: string, name: string): FunctionText {
	const start = new RegExp(
		`^\\s*create\\s+(or\\s+replace\\s+)?function\\s+public\\.${escapeRegExp(name)}\\(`,
		"gim",
	);
	const hits = [...sql.matchAll(start)];
	if (hits.length !== 1) {
		throw new Error(`expected one definition of ${name}, found ${hits.length}`);
	}
	const from = hits[0]?.index ?? 0;
	const open = sql.indexOf("$function$", from);
	const close = sql.indexOf("$function$", open + 1);
	if (open === -1 || close === -1) {
		throw new Error(`${name}: no $function$ body`);
	}
	return {
		header: sql.slice(from, open),
		body: sql.slice(open + "$function$".length, close),
	};
}

/** Every C-2 / batching / DATE-03 defect in the generator's body. */
function generatorDefects(sql: string): string[] {
	const body = fn(sql, "generate_recurring_expenses").body;
	const code = withoutComments(body).toLowerCase();
	const defects: string[] = [];
	if (code.includes("owner_can_write")) {
		defects.push("reads owner_can_write (NULL auth.uid() under pg_cron, C-2)");
	}
	if (/auth\.uid\(\)/.test(code)) {
		defects.push("reads auth.uid() (NULL under pg_cron, C-2)");
	}
	for (const needle of ["for update of", "skip locked", "limit 10000"]) {
		if (!normalise(code).includes(needle)) {
			defects.push(`missing \`${needle}\``);
		}
	}
	if (!body.includes("UTC day on purpose (66.3.1 DATE-03)")) {
		defects.push("missing the DATE-03 UTC-day comment");
	}
	return defects;
}

/** The roles of every `grant execute on function <sig> to ...` for a function. */
function grantedRoles(sql: string, name: NewFunction): string[] {
	const pattern = new RegExp(
		`grant\\s+execute\\s+on\\s+function\\s+public\\.${name}\\s*\\(([^)]*)\\)\\s+to\\s+([^;]+);`,
		"gi",
	);
	return [...withoutComments(sql).matchAll(pattern)].flatMap((m) =>
		(m[2] as string).split(",").map((role) => role.trim().toLowerCase()),
	);
}

/** True when `sql` revokes all on the function from public, anon, authenticated. */
function isRevoked(sql: string, name: NewFunction): boolean {
	const pattern = new RegExp(
		`revoke\\s+all\\s+on\\s+function\\s+${escapeRegExp(NEW_FUNCTIONS[name])}\\s+from\\s+public\\s*,\\s*anon\\s*,\\s*authenticated\\s*;`,
		"i",
	);
	return pattern.test(normalise(withoutComments(sql)));
}

/** Every grant defect: a missing revoke, or a grant set other than expected. */
function grantDefects(sql: string): string[] {
	const defects: string[] = [];
	for (const name of Object.keys(NEW_FUNCTIONS) as NewFunction[]) {
		if (!isRevoked(sql, name)) {
			defects.push(`${name}: not revoked from public, anon, authenticated`);
		}
		const roles = grantedRoles(sql, name).sort();
		const expected = [...EXPECTED_GRANTS[name]].sort();
		if (JSON.stringify(roles) !== JSON.stringify(expected)) {
			defects.push(
				`${name}: granted to [${roles.join(", ")}], expected [${expected.join(", ")}]`,
			);
		}
	}
	return defects;
}

/** The columns of `grant update (...) on public.expense_recurrences to authenticated`. */
function updateGrantColumns(sql: string): string[] | null {
	const m = normalise(withoutComments(sql)).match(
		/grant update \(([^)]*)\) on public\.expense_recurrences to authenticated;/i,
	);
	if (!m) return null;
	return (m[1] as string).split(",").map((c) => c.trim().toLowerCase());
}

/**
 * anonymize_deleted_user as `sql` defines it, minus the one deactivation
 * statement, against production's: equal header, equal executable body.
 */
function anonymizeDefects(sql: string, baselineSql: string): string[] {
	const ours = fn(withoutComments(sql), "anonymize_deleted_user");
	const prod = fn(baselineSql, "anonymize_deleted_user");
	const defects: string[] = [];
	if (
		normalise(ours.header).toLowerCase() !==
		normalise(prod.header).toLowerCase()
	) {
		defects.push("header differs from production");
	}
	const body = normalise(ours.body);
	const statement = normalise(DEACTIVATE_RULES);
	const count = body.split(statement).length - 1;
	if (count !== 1) {
		defects.push(`deactivation statement appears ${count} times`);
	}
	if (
		normalise(body.replace(statement, "")) !==
		normalise(withoutComments(prod.body))
	) {
		defects.push("body is not production plus the deactivation statement");
	}
	return defects;
}

/**
 * The vanished-property return: an UPDATE that keeps property_id, whose
 * property no longer exists, mid-cascade.
 */
const VANISHED_PROPERTY_RETURN =
	"if new.property_id = old.property_id and not exists (select 1 from public.properties p where p.id = new.property_id) then return new; end if;";

/**
 * Every defect in expense_recurrences_check's vanished-property return
 * (comment-free, normalised body): it must exist once, inside the UPDATE
 * branch, and before the ownership check.
 */
function vanishedPropertyDefects(sql: string): string[] {
	const code = normalise(
		withoutComments(fn(sql, "expense_recurrences_check").body),
	).toLowerCase();
	const guardAt = code.indexOf(VANISHED_PROPERTY_RETURN);
	const updateAt = code.indexOf("if tg_op = 'update' then");
	const ownershipAt = code.indexOf(
		"and p.owner_user_id = new.owner_user_id) then raise exception 'access denied'",
	);
	if (ownershipAt === -1) return ["the ownership check is missing"];
	if (guardAt === -1) {
		return ["no vanished-property return on an update that keeps property_id"];
	}
	const defects: string[] = [];
	if (code.split(VANISHED_PROPERTY_RETURN).length - 1 !== 1) {
		defects.push("the vanished-property return appears more than once");
	}
	const updateEnd = code.indexOf("end if; end if;", updateAt);
	if (updateAt === -1 || guardAt < updateAt || guardAt > updateEnd) {
		defects.push("the vanished-property return is outside the UPDATE branch");
	}
	if (guardAt > ownershipAt) {
		defects.push("the vanished-property return follows the ownership check");
	}
	return defects;
}

/** create_expense_recurrence's guard order (comment-free body). */
function rpcDefects(sql: string): string[] {
	const code = withoutComments(
		fn(sql, "create_expense_recurrence").body,
	).toLowerCase();
	const defects: string[] = [];
	const assertAt = code.indexOf("perform public.assert_owner_can_write();");
	const propertyAt = code.indexOf("from public.properties");
	if (assertAt === -1) defects.push("does not call assert_owner_can_write()");
	if (propertyAt === -1) defects.push("does not check the property");
	if (assertAt !== -1 && propertyAt !== -1 && assertAt > propertyAt) {
		defects.push("checks the property before assert_owner_can_write()");
	}
	if (!code.includes("public.owner_local_day(p_today)")) {
		defects.push("does not bound p_today with owner_local_day");
	}
	return defects;
}

describe("expense recurrences migration (M2)", () => {
	const sql = readMigration();
	const anonymizeBaseline = readBaseline("anonymize_deleted_user.sql");

	it("the generator neither reads the caller nor skips lapsed owners, and batches (C-2)", () => {
		expect(generatorDefects(sql)).toEqual([]);
	});

	it("revokes every new function and grants only the two callable ones", () => {
		expect(grantDefects(sql)).toEqual([]);
	});

	it("revokes INSERT on the rules and grants UPDATE on the editable columns only (C-8)", () => {
		const text = normalise(withoutComments(sql)).toLowerCase();
		expect(text).toMatch(
			/revoke insert(, update)? on public\.expense_recurrences from authenticated;/,
		);
		expect(text).not.toMatch(
			/grant (insert|all)[^;]* on public\.expense_recurrences/,
		);
		expect(updateGrantColumns(sql)?.sort()).toEqual(
			[...EDITABLE_COLUMNS].sort(),
		);
	});

	it("schedules generate-recurring-expenses at 05:15 UTC as a function call", () => {
		expect(normalise(withoutComments(sql))).toContain(
			"select cron.schedule('generate-recurring-expenses', '15 5 * * *', $$select public.generate_recurring_expenses()$$);",
		);
	});

	it("anonymize_deleted_user is production plus the rule deactivation", () => {
		expect(anonymizeDefects(sql, anonymizeBaseline)).toEqual([]);
	});

	it("the RPC gates the plan before the property and bounds the owner day", () => {
		expect(rpcDefects(sql)).toEqual([]);
	});

	it("links expenses to rules (set null) with the unique occurrence slot", () => {
		const text = normalise(withoutComments(sql)).toLowerCase();
		expect(text).toContain(
			"add constraint expenses_recurrence_id_fkey foreign key (recurrence_id) references public.expense_recurrences(id) on delete set null;",
		);
		expect(text).toContain(
			"create unique index expenses_recurrence_date_key on public.expenses (recurrence_id, expense_date) where recurrence_id is not null;",
		);
	});

	it("guards rule inserts with the restrictive active-plan policy", () => {
		expect(normalise(withoutComments(sql)).toLowerCase()).toContain(
			"create policy expense_recurrences_insert_requires_active_plan on public.expense_recurrences as restrictive for insert to authenticated with check ((select public.assert_owner_can_write()));",
		);
	});

	it("lets a property hard delete clear a rule's unit, and checks every other write", () => {
		expect(vanishedPropertyDefects(sql)).toEqual([]);
	});

	it("is pure ASCII", () => {
		const nonAscii = [...sql].filter((ch) => (ch.codePointAt(0) ?? 0) > 0x7f);
		expect(nonAscii).toEqual([]);
	});

	describe("planted defects are reported", () => {
		function plant(from: string | RegExp, to: string): string {
			const planted = sql.replace(from, to);
			expect(planted).not.toBe(sql);
			return planted;
		}

		it("a generator that skips lapsed owners", () => {
			const planted = plant(
				/(\n\s*order by r\.id)/,
				"\n       and public.owner_can_write()$1",
			);
			expect(generatorDefects(planted)).toEqual([
				"reads owner_can_write (NULL auth.uid() under pg_cron, C-2)",
			]);
		});

		it("a generator without skip locked", () => {
			const planted = plant("skip locked", "nowait");
			expect(generatorDefects(planted)).toEqual(["missing `skip locked`"]);
		});

		it("a generator granted to authenticated", () => {
			const planted = plant(
				"grant execute on function public.generate_recurring_expenses() to service_role;",
				"grant execute on function public.generate_recurring_expenses() to service_role, authenticated;",
			);
			expect(grantDefects(planted)).toEqual([
				"generate_recurring_expenses: granted to [authenticated, service_role], expected [service_role]",
			]);
		});

		it("a trigger function left executable by anon", () => {
			const planted = plant(
				"revoke all on function public.expenses_check_recurrence_owner() from public, anon, authenticated;",
				"revoke all on function public.expenses_check_recurrence_owner() from public, authenticated;",
			);
			expect(grantDefects(planted)).toEqual([
				"expenses_check_recurrence_owner: not revoked from public, anon, authenticated",
			]);
		});

		it("a column grant that lets the client move next_due_date", () => {
			const planted = plant(
				"end_date, active)",
				"end_date, active, next_due_date)",
			);
			expect(updateGrantColumns(planted)).toContain("next_due_date");
		});

		it("an anonymize body that drops a production statement", () => {
			const planted = plant(
				"delete from public.user_preferences where user_id = p_user_id;",
				"",
			);
			expect(anonymizeDefects(planted, anonymizeBaseline)).toEqual([
				"body is not production plus the deactivation statement",
			]);
		});

		it("an anonymize body without the deactivation", () => {
			const planted = plant(DEACTIVATE_RULES, "");
			expect(anonymizeDefects(planted, anonymizeBaseline)).toEqual([
				"deactivation statement appears 0 times",
			]);
		});

		it("a rule check with no vanished-property return", () => {
			const planted = plant(
				/\n\s*if new\.property_id = old\.property_id\n[^\n]*\n\s*return new;\n\s*end if;\n/,
				"\n",
			);
			expect(vanishedPropertyDefects(planted)).toEqual([
				"no vanished-property return on an update that keeps property_id",
			]);
		});

		it("a vanished-property return that also skips a moved property", () => {
			const planted = plant(
				"if new.property_id = old.property_id\n       and ",
				"if ",
			);
			expect(vanishedPropertyDefects(planted)).toEqual([
				"no vanished-property return on an update that keeps property_id",
			]);
		});

		it("a vanished-property return after the ownership check", () => {
			const body = fn(sql, "expense_recurrences_check").body;
			const block = body.match(
				/\n\s*if new\.property_id = old\.property_id\n[^\n]*\n\s*return new;\n\s*end if;\n/,
			)?.[0];
			expect(block).toBeDefined();
			const moved = body
				.replace(block as string, "\n")
				.replace(/(\n\s*return new;\nend;)/, `${block as string}$1`);
			expect(moved).not.toBe(body);
			expect(vanishedPropertyDefects(sql.replace(body, moved))).toEqual([
				"the vanished-property return is outside the UPDATE branch",
				"the vanished-property return follows the ownership check",
			]);
		});

		it("an RPC that checks the property before the plan", () => {
			const body = fn(sql, "create_expense_recurrence").body;
			const moved = body
				.replace("  perform public.assert_owner_can_write();\n", "")
				.replace(
					/(\n\s*return v_rule_id;)/,
					"\n  perform public.assert_owner_can_write();$1",
				);
			expect(moved).not.toBe(body);
			expect(rpcDefects(sql.replace(body, moved))).toEqual([
				"checks the property before assert_owner_can_write()",
			]);
		});
	});
});
