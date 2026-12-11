/**
 * Migration M9 of phase 66.4 (`*_expense_recurrence_bounds.sql`), read as
 * text, against the applied bodies it replaces: M8's
 * expenses_check_recurrence_owner and expense_recurrences_check
 * (`*_expense_entry_date_guard.sql`).
 *
 * The SQL runs only in Postgres (the replay gate and the owner-gated apply),
 * so this pins the parts that would do harm if they drifted:
 * - The two helpers hold M8's logic: expense_recurrence_running is the
 *   generator's running condition, and expense_recurrence_latest_entry_date
 *   is M8's last-date arithmetic and entries' max, the same text with the
 *   rule's columns passed in. Neither is SECURITY DEFINER, both pin
 *   search_path, and no client may execute either.
 * - The triggers are M8's bodies with only those computations swapped for the
 *   helpers' calls: every message, SQLSTATE, detail and order unchanged, and
 *   their comments restated word for word.
 * - get_expense_recurrence_bounds is SECURITY DEFINER with search_path
 *   public, refuses a call with no auth.uid() (42501) before reading
 *   anything, reads only the caller's rule, and builds every value from the
 *   two helpers; it is revoked from PUBLIC, anon and authenticated and then
 *   granted to authenticated only.
 * - The file writes no row (no guard block), controls no transaction and is
 *   pure ASCII.
 * Planted negatives prove each check reports its defect.
 *
 * The files are found by suffix, not version: the orchestrator renames M9 to
 * its production version after the apply.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const MIGRATIONS = join(process.cwd(), "supabase/migrations");

const OWNER_CHECK = "expenses_check_recurrence_owner";
const RULE_CHECK = "expense_recurrences_check";
const RUNNING = "expense_recurrence_running";
const LATEST = "expense_recurrence_latest_entry_date";
const RPC = "get_expense_recurrence_bounds";

/** M8's running condition, inline in the next-due refusal. */
const M8_RUNNING =
	"and v_rule_active and (v_rule_end is null or v_rule_next <= v_rule_end)";

/** M9's: the helper's call in its place. */
const M9_RUNNING =
	"and public.expense_recurrence_running(v_rule_active, v_rule_end, v_rule_next)";

/** M8's rule-check declarations; M9 keeps only the date. */
const M8_RULE_DECLARE =
	"declare v_step integer; v_n integer; v_last_added date; begin";

const M9_RULE_DECLARE = "declare v_last_added date; begin";

/** M8's last-date computation, from the step to the entries' max. */
const M8_LAST_DATE =
	"v_step := case old.frequency when 'monthly' then 1 when 'quarterly' then 3 when 'yearly' then 12 end; v_n := ((extract(year from old.next_due_date)::integer - extract(year from old.start_date)::integer) * 12 + extract(month from old.next_due_date)::integer - extract(month from old.start_date)::integer) / v_step; if v_n >= 1 then v_last_added := public.expense_occurrence_date(old.start_date, v_step, v_n - 1); end if; select greatest(v_last_added, max(e.expense_date)) into v_last_added from public.expenses e where e.recurrence_id = old.id;";

/** M9's: the helper's call over the rule's OLD columns. */
const M9_LAST_DATE =
	"v_last_added := public.expense_recurrence_latest_entry_date(old.id, old.start_date, old.frequency, old.next_due_date);";

/** The OLD columns M8 read, and the helper's parameters that replace them. */
const OLD_TO_PARAMETER: ReadonlyArray<readonly [string, string]> = [
	["old.start_date", "p_start_date"],
	["old.next_due_date", "p_next_due_date"],
	["old.frequency", "p_frequency"],
	["old.id", "p_recurrence_id"],
];

const RUNNING_HEADER =
	"function public.expense_recurrence_running(p_active boolean, p_end_date date, p_next_due_date date) returns boolean language sql immutable set search_path = '' as";

const RUNNING_BODY =
	"select p_active and (p_end_date is null or p_next_due_date <= p_end_date)";

const LATEST_HEADER =
	"function public.expense_recurrence_latest_entry_date(p_recurrence_id uuid, p_start_date date, p_frequency text, p_next_due_date date) returns date language plpgsql stable set search_path = '' as";

const RPC_HEADER =
	"function public.get_expense_recurrence_bounds(p_recurrence_id uuid) returns jsonb language plpgsql stable security definer set search_path = public as";

const RPC_AUTH =
	"declare v_owner uuid := (select auth.uid()); v_start date; v_frequency text; v_next date; v_active boolean; v_end date; v_running boolean; begin if v_owner is null then raise exception 'access denied' using errcode = '42501'; end if; select";

const RPC_LOOKUP =
	"from public.expense_recurrences r where r.id = p_recurrence_id and r.owner_user_id = v_owner; if not found then return null; end if;";

const RPC_VALUES =
	"v_running := public.expense_recurrence_running(v_active, v_end, v_next); return jsonb_build_object('entry_latest_date', case when v_running then v_next - 1 else v_end end, 'entry_bound', case when v_running then 'next_entry' when v_end is not null then 'last_date' end, 'entry_bound_date', case when v_running then v_next else v_end end, 'latest_entry_date', public.expense_recurrence_latest_entry_date(p_recurrence_id, v_start, v_frequency, v_next)); end;";

/** The refusals the triggers raise, by their RAISE text. */
const MESSAGES = [
	"raise exception 'the date must be before %, the date of the next entry this recurring expense adds.', to_char(v_rule_next, 'mon fmdd, yyyy') using errcode = '22023'",
	"raise exception 'the date must be on or before %, the last date of this recurring expense.', to_char(v_rule_end, 'mon fmdd, yyyy') using errcode = '22023'",
	"raise exception 'the last date must be on or after %, the date of the last entry already added.', to_char(v_last_added, 'mon fmdd, yyyy') using errcode = '22023';",
] as const;

function readMigration(suffix: string): string {
	const matches = readdirSync(MIGRATIONS).filter((f) => f.endsWith(suffix));
	if (matches.length !== 1) {
		throw new Error(
			`expected one migration ending ${suffix}, found ${matches.length}`,
		);
	}
	return readFileSync(join(MIGRATIONS, matches[0] as string), "utf8");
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

/** Comment-free, normalised, lower-cased: the form every check reads. */
function code(sql: string): string {
	return normalise(withoutComments(sql)).toLowerCase();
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

/** The one definition of public.<name> in `sql`, split into header and body. */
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

/** A header with `create [or replace]` dropped, so two migrations compare. */
function signature(header: string): string {
	return code(header).replace(/^create (or replace )?/, "");
}

/** How often `needle` occurs in `text`. */
function occurrences(text: string, needle: string): number {
	return text.split(needle).length - 1;
}

/** The `comment on function public.<name>(...) is '...';` statement. */
function commentOn(sql: string, name: string): string | undefined {
	return new RegExp(
		`comment on function public\\.${escapeRegExp(name)}\\([^)]*\\) is\\s+'(?:[^']|'')*';`,
		"i",
	).exec(sql)?.[0];
}

/** Every defect in the two helpers, the latest-entry one read against M8. */
function helperDefects(m9: string): string[] {
	const defects: string[] = [];
	const running = fn(m9, RUNNING);
	if (signature(running.header) !== RUNNING_HEADER) {
		defects.push(
			"expense_recurrence_running is not an immutable SQL function with a pinned search_path",
		);
	}
	if (code(running.body) !== RUNNING_BODY) {
		defects.push(
			"expense_recurrence_running is not the generator's running condition",
		);
	}
	const latest = fn(m9, LATEST);
	if (signature(latest.header) !== LATEST_HEADER) {
		defects.push(
			"expense_recurrence_latest_entry_date is not a stable invoker function with a pinned search_path",
		);
	}
	const fromM8 = OLD_TO_PARAMETER.reduce(
		(text, [column, parameter]) => text.replaceAll(column, parameter),
		M8_LAST_DATE,
	);
	if (
		code(latest.body) !==
		`declare v_step integer; v_n integer; v_last_added date; begin ${fromM8} return v_last_added; end;`
	) {
		defects.push(
			"expense_recurrence_latest_entry_date is not M8's last-date computation over the rule's columns",
		);
	}
	return defects;
}

/** Every defect in M9's expenses_check_recurrence_owner, read against M8's. */
function ownerDefects(m9: string, m8: string): string[] {
	const ours = fn(m9, OWNER_CHECK);
	const theirs = fn(m8, OWNER_CHECK);
	const body = code(ours.body);
	const defects: string[] = [];
	if (signature(ours.header) !== signature(theirs.header)) {
		defects.push("header differs from M8's");
	}
	const count = occurrences(body, M9_RUNNING);
	if (count !== 1) {
		return [...defects, `the running helper is called ${count} times`];
	}
	if (body.replace(M9_RUNNING, M8_RUNNING) !== code(theirs.body)) {
		defects.push("the body is not M8's with the running helper");
	}
	if (commentOn(m9, OWNER_CHECK) !== commentOn(m8, OWNER_CHECK)) {
		defects.push("the comment is not M8's");
	}
	return defects;
}

/** Every defect in M9's expense_recurrences_check, read against M8's. */
function ruleDefects(m9: string, m8: string): string[] {
	const ours = fn(m9, RULE_CHECK);
	const theirs = fn(m8, RULE_CHECK);
	const body = code(ours.body);
	const defects: string[] = [];
	if (signature(ours.header) !== signature(theirs.header)) {
		defects.push("header differs from M8's");
	}
	const count = occurrences(body, M9_LAST_DATE);
	if (count !== 1) {
		return [...defects, `the latest-entry helper is called ${count} times`];
	}
	if (
		body
			.replace(M9_LAST_DATE, M8_LAST_DATE)
			.replace(M9_RULE_DECLARE, M8_RULE_DECLARE) !== code(theirs.body)
	) {
		defects.push("the body is not M8's with the latest-entry helper");
	}
	if (commentOn(m9, RULE_CHECK) !== commentOn(m8, RULE_CHECK)) {
		defects.push("the comment is not M8's");
	}
	return defects;
}

/** Every defect in get_expense_recurrence_bounds. */
function rpcDefects(m9: string): string[] {
	const rpc = fn(m9, RPC);
	const body = code(rpc.body);
	const defects: string[] = [];
	if (signature(rpc.header) !== RPC_HEADER) {
		defects.push(
			"the RPC is not a stable SECURITY DEFINER function with search_path public",
		);
	}
	if (!body.startsWith(RPC_AUTH)) {
		defects.push(
			"the RPC does not refuse a call with no auth.uid() (42501) before reading",
		);
	}
	if (!body.includes(RPC_LOOKUP)) {
		defects.push("the RPC does not read only the caller's rule");
	}
	if (!body.endsWith(RPC_VALUES)) {
		defects.push("the RPC does not build its values from the helpers");
	}
	return defects;
}

/** Every grant, transaction, message and file-shape defect. */
function shapeDefects(m9: string): string[] {
	const text = code(m9);
	const defects: string[] = [];
	const privileges = text.match(/(?<=^|; )(?:grant|revoke) [^;]*;/g) ?? [];
	const expected = [
		`revoke all on function public.${RUNNING}(boolean, date, date) from public, anon, authenticated;`,
		`revoke all on function public.${LATEST}(uuid, date, text, date) from public, anon, authenticated;`,
		`revoke all on function public.${RPC}(uuid) from public, anon, authenticated;`,
		`grant execute on function public.${RPC}(uuid) to authenticated;`,
	];
	if (JSON.stringify(privileges) !== JSON.stringify(expected)) {
		defects.push(
			`grants are not: both helpers revoked from PUBLIC, anon and authenticated, the RPC revoked then granted to authenticated only (read ${JSON.stringify(privileges)})`,
		);
	}
	if (/(^|;) ?(begin|commit);/.test(text)) {
		defects.push("carries its own transaction control");
	}
	if (
		/(^|; )do \$\$/.test(text) ||
		/(^|; )(insert|update|delete) /.test(text)
	) {
		defects.push("writes or guards rows (M9 changes no data)");
	}
	for (const message of MESSAGES) {
		if (occurrences(text, message) !== 1) {
			defects.push(`the refusal ${message} is not raised exactly once`);
		}
	}
	for (const name of [RUNNING, LATEST, RPC]) {
		if (commentOn(m9, name) === undefined) {
			defects.push(`${name} has no comment`);
		}
	}
	return defects;
}

describe("expense recurrence bounds migration (M9)", () => {
	const m9 = readMigration("_expense_recurrence_bounds.sql");
	const m8 = readMigration("_expense_entry_date_guard.sql");

	it("moves M8's running condition and last-date computation into two client-less helpers", () => {
		expect(helperDefects(m9)).toEqual([]);
	});

	it("keeps M8's entry check except the running helper's call", () => {
		expect(ownerDefects(m9, m8)).toEqual([]);
	});

	it("keeps M8's rule check except the latest-entry helper's call", () => {
		expect(ruleDefects(m9, m8)).toEqual([]);
	});

	it("hands the caller its own rule's limits from the helpers, and refuses no session", () => {
		expect(rpcDefects(m9)).toEqual([]);
	});

	it("grants only the RPC to authenticated, writes nothing and keeps every refusal", () => {
		expect(shapeDefects(m9)).toEqual([]);
	});

	it("is pure ASCII", () => {
		const nonAscii = [...m9].filter((ch) => (ch.codePointAt(0) ?? 0) > 0x7f);
		expect(nonAscii).toEqual([]);
	});

	describe("planted defects are reported", () => {
		function plant(from: string | RegExp, to: string): string {
			const planted = m9.replace(from, to);
			expect(planted).not.toBe(m9);
			return planted;
		}

		it("a running helper that ignores the last date", () => {
			const planted = plant(
				"  select p_active and (p_end_date is null or p_next_due_date <= p_end_date)",
				"  select p_active",
			);
			expect(helperDefects(planted)).toEqual([
				"expense_recurrence_running is not the generator's running condition",
			]);
		});

		it("a running helper that may read the session", () => {
			const planted = plant(
				"  language sql\n  immutable\n",
				"  language sql\n  stable\n",
			);
			expect(helperDefects(planted)).toEqual([
				"expense_recurrence_running is not an immutable SQL function with a pinned search_path",
			]);
		});

		it("a latest-entry helper that skips soft-deleted entries", () => {
			const planted = plant(
				"   where e.recurrence_id = p_recurrence_id;",
				"   where e.recurrence_id = p_recurrence_id\n     and e.status <> 'inactive';",
			);
			expect(helperDefects(planted)).toEqual([
				"expense_recurrence_latest_entry_date is not M8's last-date computation over the rule's columns",
			]);
		});

		it("a latest-entry helper that counts the next occurrence as added", () => {
			const planted = plant(
				"public.expense_occurrence_date(p_start_date, v_step, v_n - 1);",
				"public.expense_occurrence_date(p_start_date, v_step, v_n);",
			);
			expect(helperDefects(planted)).toEqual([
				"expense_recurrence_latest_entry_date is not M8's last-date computation over the rule's columns",
			]);
		});

		it("a latest-entry helper that runs as its owner", () => {
			const planted = plant(
				"  returns date\n  language plpgsql\n  stable\n",
				"  returns date\n  language plpgsql\n  stable\n  security definer\n",
			);
			expect(helperDefects(planted)).toEqual([
				"expense_recurrence_latest_entry_date is not a stable invoker function with a pinned search_path",
			]);
		});

		it("an entry check that keeps the inline condition", () => {
			const planted = plant(
				"     and public.expense_recurrence_running(v_rule_active, v_rule_end, v_rule_next)\n",
				"     and v_rule_active\n     and (v_rule_end is null or v_rule_next <= v_rule_end)\n",
			);
			expect(ownerDefects(planted, m8)).toEqual([
				"the running helper is called 0 times",
			]);
		});

		it("an entry check that changes a refusal's SQLSTATE", () => {
			const planted = plant(
				"      using errcode = '22023',\n        detail = 'expense_date of an expense with recurrence_id stays on or before",
				"      using errcode = '23514',\n        detail = 'expense_date of an expense with recurrence_id stays on or before",
			);
			expect(ownerDefects(planted, m8)).toEqual([
				"the body is not M8's with the running helper",
			]);
		});

		it("an entry check comment that drifts from M8's", () => {
			const planted = plant(
				"next_due_date or later (22023)",
				"next_due_date or later (23514)",
			);
			expect(ownerDefects(planted, m8)).toEqual(["the comment is not M8's"]);
		});

		it("a rule check that keeps the inline computation", () => {
			const planted = plant(
				"      v_last_added := public.expense_recurrence_latest_entry_date(old.id, old.start_date, old.frequency, old.next_due_date);\n",
				"      v_last_added := null;\n",
			);
			expect(ruleDefects(planted, m8)).toEqual([
				"the latest-entry helper is called 0 times",
			]);
		});

		it("a rule check that reads the new columns", () => {
			const planted = plant(
				"expense_recurrence_latest_entry_date(old.id, old.start_date, old.frequency, old.next_due_date)",
				"expense_recurrence_latest_entry_date(old.id, new.start_date, old.frequency, old.next_due_date)",
			);
			expect(ruleDefects(planted, m8)).toEqual([
				"the latest-entry helper is called 0 times",
			]);
		});

		it("a rule check that changes the last-date message", () => {
			const planted = plant(
				"'The last date must be on or after %, the date of the last entry already added.'",
				"'The last date must be after %, the date of the last entry already added.'",
			);
			expect(ruleDefects(planted, m8)).toEqual([
				"the body is not M8's with the latest-entry helper",
			]);
		});

		it("an RPC that runs as the caller", () => {
			const planted = plant(
				"  stable\n  security definer\n  set search_path = public\n",
				"  stable\n  set search_path = public\n",
			);
			expect(rpcDefects(planted)).toEqual([
				"the RPC is not a stable SECURITY DEFINER function with search_path public",
			]);
		});

		it("an RPC that answers a call with no session", () => {
			const planted = plant(
				"  if v_owner is null then\n    raise exception 'Access denied' using errcode = '42501';\n  end if;\n\n",
				"",
			);
			expect(rpcDefects(planted)).toEqual([
				"the RPC does not refuse a call with no auth.uid() (42501) before reading",
			]);
		});

		it("an RPC that reads any owner's rule", () => {
			const planted = plant(
				"   where r.id = p_recurrence_id\n     and r.owner_user_id = v_owner;",
				"   where r.id = p_recurrence_id;",
			);
			expect(rpcDefects(planted)).toEqual([
				"the RPC does not read only the caller's rule",
			]);
		});

		it("an RPC that recomputes the running condition", () => {
			const planted = plant(
				"  v_running := public.expense_recurrence_running(v_active, v_end, v_next);",
				"  v_running := v_active;",
			);
			expect(rpcDefects(planted)).toEqual([
				"the RPC does not build its values from the helpers",
			]);
		});

		it("an RPC whose entry limit is the next due date itself", () => {
			const planted = plant(
				"'entry_latest_date', case when v_running then v_next - 1 else v_end end",
				"'entry_latest_date', case when v_running then v_next else v_end end",
			);
			expect(rpcDefects(planted)).toEqual([
				"the RPC does not build its values from the helpers",
			]);
		});

		it("a helper a client may execute", () => {
			const planted = `${m9}\ngrant execute on function public.${LATEST}(uuid, date, text, date) to authenticated;\n`;
			expect(shapeDefects(planted)).toEqual([
				`grants are not: both helpers revoked from PUBLIC, anon and authenticated, the RPC revoked then granted to authenticated only (read ${JSON.stringify(
					[
						`revoke all on function public.${RUNNING}(boolean, date, date) from public, anon, authenticated;`,
						`revoke all on function public.${LATEST}(uuid, date, text, date) from public, anon, authenticated;`,
						`revoke all on function public.${RPC}(uuid) from public, anon, authenticated;`,
						`grant execute on function public.${RPC}(uuid) to authenticated;`,
						`grant execute on function public.${LATEST}(uuid, date, text, date) to authenticated;`,
					],
				)})`,
			]);
		});

		it("an RPC anon keeps through PUBLIC", () => {
			const planted = plant(
				`revoke all on function public.${RPC}(uuid) from public, anon, authenticated;\n`,
				"",
			);
			expect(shapeDefects(planted)).toHaveLength(1);
			expect(shapeDefects(planted)[0]).toMatch(/^grants are not:/);
		});

		it("a migration with its own transaction", () => {
			expect(shapeDefects(`begin;\n${m9}\ncommit;\n`)).toEqual([
				"carries its own transaction control",
			]);
		});

		it("a migration that writes a row", () => {
			expect(
				shapeDefects(
					`${m9}\nupdate public.expense_recurrences set active = false;\n`,
				),
			).toEqual(["writes or guards rows (M9 changes no data)"]);
		});

		it("a helper with no comment", () => {
			const comment = commentOn(m9, RUNNING);
			expect(comment).toBeDefined();
			expect(shapeDefects(m9.replace(comment as string, ""))).toEqual([
				`${RUNNING} has no comment`,
			]);
		});
	});
});
