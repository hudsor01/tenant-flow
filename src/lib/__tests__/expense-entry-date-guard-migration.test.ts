/**
 * Migration M8 of phase 66.4 (`*_expense_entry_date_guard.sql`), read as
 * text, against the applied bodies it replaces: M7's
 * expenses_check_recurrence_owner and expense_recurrences_check
 * (`*_expense_invariants.sql`).
 *
 * The SQL runs only in Postgres (the replay gate and the owner-gated apply),
 * so this pins the parts that would do harm if they drifted:
 * - M: expenses_check_recurrence_owner is M7's body plus exactly three
 *   declared variables, a rule lookup that also reads next_due_date, active
 *   and end_date, and the date refusal, last, after the new-entry return and
 *   the location rules. The refusal runs only when expense_date changes, only
 *   for a rule that still adds entries (active, not ended), refuses a date on
 *   or after next_due_date and raises 22023 with that date as
 *   `to_char(..., 'Mon FMDD, YYYY')` prints it.
 * - O: the same function then refuses, for any rule state, a kept entry's
 *   date change to after the rule's non-null end_date (22023, its own
 *   message, the date as `to_char(..., 'Mon FMDD, YYYY')` prints it), after
 *   M's refusal.
 * - N: expense_recurrences_check is M7's body with the last-date refusal
 *   moved out of the occurrence branch: the bound is the later of the last
 *   added occurrence and the latest expense_date of every entry still
 *   referencing the rule, soft-deleted ones included, with M7's 22023 and
 *   message unchanged.
 * - The guard runs first and aborts on an entry already dated on or after its
 *   rule's next_due_date, and on a rule whose last date is before an entry's.
 * - The replaced functions keep their ACLs (nothing granted or revoked), their
 *   comments name the new refusals, and the file is pure ASCII with no
 *   transaction control.
 * Planted negatives prove each check reports its defect.
 *
 * The files are found by suffix, not version: the orchestrator renames M8 to
 * its production version after the apply.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const MIGRATIONS = join(process.cwd(), "supabase/migrations");

const NAME = "expenses_check_recurrence_owner";

const M7_DECLARE = "v_rule_unit uuid; v_found boolean;";

const M8_DECLARE =
	"v_rule_unit uuid; v_rule_next date; v_rule_active boolean; v_rule_end date; v_found boolean;";

const M7_LOOKUP =
	"select r.owner_user_id, r.property_id, r.unit_id into v_rule_owner, v_rule_property, v_rule_unit from public.expense_recurrences r where r.id = new.recurrence_id; v_found := found;";

const M8_LOOKUP =
	"select r.owner_user_id, r.property_id, r.unit_id, r.next_due_date, r.active, r.end_date into v_rule_owner, v_rule_property, v_rule_unit, v_rule_next, v_rule_active, v_rule_end from public.expense_recurrences r where r.id = new.recurrence_id; v_found := found;";

const DATE_REFUSAL =
	"if new.expense_date is distinct from old.expense_date and v_found and v_rule_active and (v_rule_end is null or v_rule_next <= v_rule_end) and new.expense_date >= v_rule_next then raise exception 'the date must be before %, the date of the next entry this recurring expense adds.', to_char(v_rule_next, 'mon fmdd, yyyy') using errcode = '22023', detail = 'expense_date of an expense with recurrence_id stays before its recurring expense''s next_due_date while the rule is active and not ended.'; end if;";

const END_DATE_REFUSAL =
	"if new.expense_date is distinct from old.expense_date and v_found and new.expense_date > v_rule_end then raise exception 'the date must be on or before %, the last date of this recurring expense.', to_char(v_rule_end, 'mon fmdd, yyyy') using errcode = '22023', detail = 'expense_date of an expense with recurrence_id stays on or before its recurring expense''s end_date.'; end if;";

/** The new-entry branch's return: everything after it is a kept entry. */
const NEW_ENTRY_RETURN = "(recurrence_id).'; end if; return new; end if;";

/** The end of M7's property rule, the last location refusal. */
const PROPERTY_RULE_END =
	"detail = 'property_id of an expense with recurrence_id changes only when its unit moves to another property; clear recurrence_id to move it.'; end if;";

const RULE_CHECK = "expense_recurrences_check";

/** M7's last-date refusal: the occurrence bound only. */
const M7_LAST_DATE_TAIL =
	"if v_n >= 1 then v_last_added := public.expense_occurrence_date(old.start_date, v_step, v_n - 1); if new.end_date < v_last_added then raise exception 'the last date must be on or after %, the date of the last entry already added.', to_char(v_last_added, 'mon fmdd, yyyy') using errcode = '22023'; end if; end if;";

/** M8's: the occurrence, then the entries' latest date, then the refusal. */
const M8_LAST_DATE_TAIL =
	"if v_n >= 1 then v_last_added := public.expense_occurrence_date(old.start_date, v_step, v_n - 1); end if; select greatest(v_last_added, max(e.expense_date)) into v_last_added from public.expenses e where e.recurrence_id = old.id; if new.end_date < v_last_added then raise exception 'the last date must be on or after %, the date of the last entry already added.', to_char(v_last_added, 'mon fmdd, yyyy') using errcode = '22023'; end if;";

const GUARD_RULES =
	"select count(*) into v_rules from public.expense_recurrences r where r.end_date is not null and r.end_date < (select max(e.expense_date) from public.expenses e where e.recurrence_id = r.id);";

const GUARD_RULES_ABORT = "if v_rules > 0 then raise exception";

const GUARD_COUNT =
	"select count(*) into v_entries from public.expenses e join public.expense_recurrences r on r.id = e.recurrence_id where e.expense_date >= r.next_due_date;";

const GUARD_ABORT = "if v_entries > 0 then raise exception";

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

/** Every defect in M8's expenses_check_recurrence_owner, read against M7's. */
function dateDefects(m8: string, m7: string): string[] {
	const ours = fn(m8, NAME);
	const theirs = fn(m7, NAME);
	const body = code(ours.body);
	const refusal = DATE_REFUSAL.toLowerCase();
	const endRefusal = END_DATE_REFUSAL.toLowerCase();
	const defects: string[] = [];
	if (signature(ours.header) !== signature(theirs.header)) {
		defects.push("header differs from M7's");
	}
	const count = occurrences(body, refusal);
	const endCount = occurrences(body, endRefusal);
	if (count !== 1 || endCount !== 1) {
		if (count !== 1) defects.push(`the date refusal appears ${count} times`);
		if (endCount !== 1) {
			defects.push(`the last-date refusal appears ${endCount} times`);
		}
		return defects;
	}
	if (
		normalise(
			body
				.replace(`${refusal} `, "")
				.replace(`${endRefusal} `, "")
				.replace(M8_DECLARE, M7_DECLARE)
				.replace(M8_LOOKUP, M7_LOOKUP),
		) !== code(theirs.body)
	) {
		defects.push(
			"the body is not M7's plus the rule's dates and the date refusals",
		);
	}
	if (
		!body.endsWith(
			`${PROPERTY_RULE_END} ${refusal} ${endRefusal} return new; end;`,
		)
	) {
		defects.push(
			"the date refusals are not last, M then O, after the location rules, before the final return",
		);
	}
	const returnAt = body.indexOf(NEW_ENTRY_RETURN);
	const firstRefusal = Math.min(
		body.indexOf(refusal),
		body.indexOf(endRefusal),
	);
	if (returnAt === -1 || returnAt > firstRefusal) {
		defects.push("a date refusal runs before the new-entry return");
	}
	return defects;
}

/** Every defect in M8's expense_recurrences_check, read against M7's. */
function lastDateDefects(m8: string, m7: string): string[] {
	const ours = fn(m8, RULE_CHECK);
	const theirs = fn(m7, RULE_CHECK);
	const body = code(ours.body);
	const defects: string[] = [];
	if (signature(ours.header) !== signature(theirs.header)) {
		defects.push("header differs from M7's");
	}
	const count = occurrences(body, M8_LAST_DATE_TAIL);
	if (count !== 1) {
		return [
			...defects,
			`the entry-aware last-date refusal appears ${count} times`,
		];
	}
	if (
		normalise(body.replace(M8_LAST_DATE_TAIL, M7_LAST_DATE_TAIL)) !==
		code(theirs.body)
	) {
		defects.push("the body is not M7's with the entry-aware last-date refusal");
	}
	return defects;
}

/** Every defect in the guard and its place in the file. */
function guardDefects(m8: string): string[] {
	const text = code(m8);
	const defects: string[] = [];
	const guardAt = text.indexOf("do $$");
	if (!text.includes(GUARD_COUNT)) {
		defects.push(
			"the guard does not count entries on or after their rule's next due date",
		);
	}
	if (!text.includes(GUARD_ABORT)) {
		defects.push("the guard does not abort on an entry");
	}
	if (!text.includes(GUARD_RULES)) {
		defects.push(
			"the guard does not count rules whose last date is before an entry's date",
		);
	}
	if (!text.includes(GUARD_RULES_ABORT)) {
		defects.push("the guard does not abort on a rule");
	}
	const firstChange = Math.min(
		...[
			"alter table",
			"create or replace function",
			"create function",
			"create trigger",
			"comment on",
		]
			.map((needle) => text.indexOf(needle))
			.filter((at) => at !== -1),
	);
	if (guardAt === -1 || guardAt > firstChange) {
		defects.push("the guard does not run before the first change");
	}
	return defects;
}

/** Every grant, comment and file-shape defect. */
function shapeDefects(m8: string): string[] {
	const text = code(m8);
	const defects: string[] = [];
	if (/(^|;) ?(grant|revoke)\s/.test(text)) {
		defects.push(
			"grants or revokes a privilege (CREATE OR REPLACE keeps the ACL)",
		);
	}
	if (/(^|;) ?(begin|commit);/.test(text)) {
		defects.push("carries its own transaction control");
	}
	const comment =
		/comment on function public\.expenses_check_recurrence_owner\(\) is '((?:[^']|'')*)';/.exec(
			text,
		)?.[1];
	if (
		comment === undefined ||
		!comment.includes("next_due_date or later (22023)") ||
		!comment.includes("to after the rule''s end_date (22023)")
	) {
		defects.push("the function's comment does not name the date refusal");
	}
	const ruleComment =
		/comment on function public\.expense_recurrences_check\(\) is '((?:[^']|'')*)';/.exec(
			text,
		)?.[1];
	if (
		ruleComment === undefined ||
		!ruleComment.includes(
			"the later of its last added occurrence and the latest expense_date of its entries, soft-deleted ones included (22023)",
		)
	) {
		defects.push("the rule check's comment does not name the entry dates");
	}
	return defects;
}

describe("expense entry date guard migration (M8)", () => {
	const m8 = readMigration("_expense_entry_date_guard.sql");
	const m7 = readMigration("_expense_invariants.sql");

	it("refuses a kept entry's date on or after a live rule's next due date, and changes nothing else (M)", () => {
		expect(dateDefects(m8, m7)).toEqual([]);
	});

	it("refuses a last date before the latest entry date as well as the last occurrence, and changes nothing else (N)", () => {
		expect(lastDateDefects(m8, m7)).toEqual([]);
	});

	it("aborts on existing entries on or after their rule's next due date before changing anything", () => {
		expect(guardDefects(m8)).toEqual([]);
	});

	it("grants nothing, controls no transaction and names the refusal in the comment", () => {
		expect(shapeDefects(m8)).toEqual([]);
	});

	it("is pure ASCII", () => {
		const nonAscii = [...m8].filter((ch) => (ch.codePointAt(0) ?? 0) > 0x7f);
		expect(nonAscii).toEqual([]);
	});

	describe("planted defects are reported", () => {
		function plant(from: string | RegExp, to: string): string {
			const planted = m8.replace(from, to);
			expect(planted).not.toBe(m8);
			return planted;
		}

		it("a date refusal that also blocks an unchanged date", () => {
			const planted = plant(
				"  if new.expense_date is distinct from old.expense_date\n     and v_found\n",
				"  if v_found\n",
			);
			expect(dateDefects(planted, m7)).toEqual([
				"the date refusal appears 0 times",
			]);
		});

		it("a date refusal that lets the next due date itself through", () => {
			const planted = plant(
				"and new.expense_date >= v_rule_next then",
				"and new.expense_date > v_rule_next then",
			);
			expect(dateDefects(planted, m7)).toEqual([
				"the date refusal appears 0 times",
			]);
		});

		it("a date refusal that also blocks a stopped rule's entries", () => {
			const planted = plant("     and v_rule_active\n", "");
			expect(dateDefects(planted, m7)).toEqual([
				"the date refusal appears 0 times",
			]);
		});

		it("a date refusal that also blocks an ended rule's entries", () => {
			const planted = plant(
				"     and (v_rule_end is null or v_rule_next <= v_rule_end)\n",
				"",
			);
			expect(dateDefects(planted, m7)).toEqual([
				"the date refusal appears 0 times",
			]);
		});

		it("a date refusal that prints the date in another shape", () => {
			const planted = plant("'Mon FMDD, YYYY'", "'YYYY-MM-DD'");
			expect(dateDefects(planted, m7)).toEqual([
				"the date refusal appears 0 times",
			]);
		});

		it("a date refusal under another SQLSTATE", () => {
			const planted = plant(
				"      using errcode = '22023',\n        detail = 'expense_date",
				"      using errcode = '23514',\n        detail = 'expense_date",
			);
			expect(dateDefects(planted, m7)).toEqual([
				"the date refusal appears 0 times",
			]);
		});

		it("a check that changes more than the refusal and the lookup", () => {
			const planted = plant(
				"raise exception 'An entry cannot move to another recurring expense'\n        using errcode = '42501'",
				"raise exception 'An entry cannot move to another recurring expense'\n        using errcode = '42502'",
			);
			expect(dateDefects(planted, m7)).toEqual([
				"the body is not M7's plus the rule's dates and the date refusals",
			]);
		});

		it("a date refusal before the location rules", () => {
			const body = fn(m8, NAME).body;
			const block = body.match(
				/\n {2}-- Its date stays[^\n]*\n(?:[^\n]*\n)*? {2}end if;\n/,
			)?.[0];
			expect(block).toBeDefined();
			const moved = body
				.replace(block as string, "\n")
				.replace(
					"\n  -- An entry that keeps its rule:",
					`${block as string}\n  -- An entry that keeps its rule:`,
				);
			expect(moved).not.toBe(body);
			expect(dateDefects(m8.replace(body, moved), m7)).toEqual([
				"the date refusals are not last, M then O, after the location rules, before the final return",
			]);
		});

		it("a date refusal that also runs for a new entry", () => {
			const body = fn(m8, NAME).body;
			const block = body.match(
				/\n {2}-- Its date stays[^\n]*\n(?:[^\n]*\n)*? {2}end if;\n/,
			)?.[0];
			expect(block).toBeDefined();
			const moved = body
				.replace(block as string, "\n")
				.replace(
					"\n  -- A new entry: an INSERT",
					`${block as string}\n  -- A new entry: an INSERT`,
				);
			expect(moved).not.toBe(body);
			expect(dateDefects(m8.replace(body, moved), m7)).toEqual([
				"the date refusals are not last, M then O, after the location rules, before the final return",
				"a date refusal runs before the new-entry return",
			]);
		});

		it("an entry last-date refusal that also refuses the last date itself", () => {
			const planted = plant(
				"     and new.expense_date > v_rule_end then",
				"     and new.expense_date >= v_rule_end then",
			);
			expect(dateDefects(planted, m7)).toEqual([
				"the last-date refusal appears 0 times",
			]);
		});

		it("an entry last-date refusal that also blocks an unchanged date", () => {
			const planted = plant(
				"  if new.expense_date is distinct from old.expense_date\n     and v_found\n     and new.expense_date > v_rule_end then",
				"  if v_found\n     and new.expense_date > v_rule_end then",
			);
			expect(dateDefects(planted, m7)).toEqual([
				"the last-date refusal appears 0 times",
			]);
		});

		it("an entry last-date refusal under another SQLSTATE", () => {
			const planted = plant(
				"      using errcode = '22023',\n        detail = 'expense_date of an expense with recurrence_id stays on or before",
				"      using errcode = '23514',\n        detail = 'expense_date of an expense with recurrence_id stays on or before",
			);
			expect(dateDefects(planted, m7)).toEqual([
				"the last-date refusal appears 0 times",
			]);
		});

		it("an entry last-date refusal before the next-due refusal", () => {
			const body = fn(m8, NAME).body;
			const block = body.match(
				/\n {2}-- Nor after[^\n]*\n(?:[^\n]*\n)*? {2}end if;\n/,
			)?.[0];
			expect(block).toBeDefined();
			const moved = body
				.replace(block as string, "\n")
				.replace(
					"\n  -- Its date stays",
					`${block as string}\n  -- Its date stays`,
				);
			expect(moved).not.toBe(body);
			expect(dateDefects(m8.replace(body, moved), m7)).toEqual([
				"the date refusals are not last, M then O, after the location rules, before the final return",
			]);
		});

		it("a comment that leaves the entry last-date refusal out", () => {
			const planted = plant(
				", and an entry that keeps any rule may not change its date to after the rule''s end_date (22023)",
				"",
			);
			expect(shapeDefects(planted)).toEqual([
				"the function's comment does not name the date refusal",
			]);
		});

		it("a last-date refusal that still reads the occurrence only", () => {
			const body = fn(m8, RULE_CHECK).body;
			const planted = body.replace(
				/\n {6}end if;\n {6}-- The latest date[\s\S]*?\n {6}if new\.end_date < v_last_added then\n([\s\S]*?)\n {6}end if;\n/,
				"\n        if new.end_date < v_last_added then\n$1\n        end if;\n      end if;\n",
			);
			expect(planted).not.toBe(body);
			expect(lastDateDefects(m8.replace(body, planted), m7)).toEqual([
				"the entry-aware last-date refusal appears 0 times",
			]);
		});

		it("a last-date refusal that skips soft-deleted entries", () => {
			const planted = plant(
				"       where e.recurrence_id = old.id;",
				"       where e.recurrence_id = old.id\n         and e.status <> 'inactive';",
			);
			expect(lastDateDefects(planted, m7)).toEqual([
				"the entry-aware last-date refusal appears 0 times",
			]);
		});

		it("a last-date refusal that lets the occurrence win over a later entry", () => {
			const planted = plant(
				"select greatest(v_last_added, max(e.expense_date))",
				"select coalesce(v_last_added, max(e.expense_date))",
			);
			expect(lastDateDefects(planted, m7)).toEqual([
				"the entry-aware last-date refusal appears 0 times",
			]);
		});

		it("a last-date refusal that reads the earliest entry", () => {
			const planted = plant(
				"select greatest(v_last_added, max(e.expense_date))",
				"select greatest(v_last_added, min(e.expense_date))",
			);
			expect(lastDateDefects(planted, m7)).toEqual([
				"the entry-aware last-date refusal appears 0 times",
			]);
		});

		it("a rule check that changes more than the refusal", () => {
			const planted = plant(
				"raise exception 'A stopped recurring expense cannot be restarted'\n        using errcode = '42501'",
				"raise exception 'A stopped recurring expense cannot be restarted'\n        using errcode = '42502'",
			);
			expect(lastDateDefects(planted, m7)).toEqual([
				"the body is not M7's with the entry-aware last-date refusal",
			]);
		});

		it("a guard that skips the rules", () => {
			const planted = plant(
				"  if v_rules > 0 then\n",
				"  if v_rules > 0 and false then\n",
			);
			expect(guardDefects(planted)).toEqual([
				"the guard does not abort on a rule",
			]);
		});

		it("a guard that counts a rule only past its earliest entry", () => {
			const planted = plant(
				"     and r.end_date < (select max(e.expense_date)",
				"     and r.end_date < (select min(e.expense_date)",
			);
			expect(guardDefects(planted)).toEqual([
				"the guard does not count rules whose last date is before an entry's date",
			]);
		});

		it("a rule check comment that leaves the entry dates out", () => {
			const planted = plant(
				", the later of its last added occurrence and the latest expense_date of its entries, soft-deleted ones included (22023)",
				" (22023)",
			);
			expect(shapeDefects(planted)).toEqual([
				"the rule check's comment does not name the entry dates",
			]);
		});

		it("a guard that counts nothing", () => {
			const planted = plant(
				"   where e.expense_date >= r.next_due_date;",
				"   where e.expense_date > r.next_due_date;",
			);
			expect(guardDefects(planted)).toEqual([
				"the guard does not count entries on or after their rule's next due date",
			]);
		});

		it("a guard that skips the abort", () => {
			const planted = plant(
				"  if v_entries > 0 then\n",
				"  if v_entries > 0 and false then\n",
			);
			expect(guardDefects(planted)).toEqual([
				"the guard does not abort on an entry",
			]);
		});

		it("a guard after the function", () => {
			const guard = m8.match(/\ndo \$\$\n[\s\S]*?\nend \$\$;\n/)?.[0];
			expect(guard).toBeDefined();
			const moved = `${m8.replace(guard as string, "\n")}${guard as string}`;
			expect(guardDefects(moved)).toEqual([
				"the guard does not run before the first change",
			]);
		});

		it("a migration that restates the function's ACL", () => {
			const planted = `${m8}\nrevoke all on function public.${NAME}() from public, anon, authenticated;\n`;
			expect(shapeDefects(planted)).toEqual([
				"grants or revokes a privilege (CREATE OR REPLACE keeps the ACL)",
			]);
		});

		it("a migration with its own transaction", () => {
			const planted = `begin;\n${m8}\ncommit;\n`;
			expect(shapeDefects(planted)).toEqual([
				"carries its own transaction control",
			]);
		});

		it("a comment that leaves the refusal out", () => {
			const planted = plant(
				"; an entry that keeps an active, not-ended rule may not change its date to the rule''s next_due_date or later (22023)",
				"",
			);
			expect(shapeDefects(planted)).toEqual([
				"the function's comment does not name the date refusal",
			]);
		});
	});
});
