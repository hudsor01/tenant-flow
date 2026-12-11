/**
 * Migration M7 of phase 66.4 (`*_expense_invariants.sql`), read as text,
 * against the applied bodies it replaces: M6's expense_recurrences_check
 * (`*_expense_lifecycle_safety.sql`) and M2's expenses_check_recurrence_owner
 * (`*_expense_recurrences.sql`), with M6's generate_recurring_expenses as
 * the source of the occurrence-index arithmetic.
 *
 * The SQL runs only in Postgres (the replay gate and the owner-gated apply),
 * so this pins the parts that would do harm if they drifted:
 * - I: expense_recurrences_check is M6's body plus exactly a declare block
 *   and the last-date refusal, inside the UPDATE branch after the ended-rule
 *   refusal and before the vanished-property return. The refusal runs only
 *   when end_date changes to a non-null value, reads the schedule from OLD
 *   with the generator's own index arithmetic, skips a rule that has added
 *   nothing, and raises 22023 with the date as `to_char(..., 'Mon FMDD,
 *   YYYY')` prints it.
 * - J: expenses_check_recurrence_owner keeps M2's two refusals verbatim and
 *   adds the location rules: a new entry must be on its rule's property and
 *   unit; a kept entry clears its unit only when the unit is gone and changes
 *   property only with its unchanged unit.
 * - K: a SECURITY INVOKER trigger function refuses a new link for anon and
 *   authenticated, fired BEFORE INSERT OR UPDATE OF recurrence_id when it is
 *   set, under a name that sorts after M2's owner check.
 * - L: the CHECK that an entry has no maintenance request.
 * - The guard runs first and aborts on rows that break I or L.
 * - The new trigger function is revoked from public, anon and authenticated
 *   and granted to no one; the replaced functions keep their ACLs; the file
 *   is pure ASCII with no transaction control.
 * Planted negatives prove each check reports its defect.
 *
 * The files are found by suffix, not version: the orchestrator renames M7 to
 * its production version after the apply.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const MIGRATIONS = join(process.cwd(), "supabase/migrations");

const NEW_FUNCTION = "public.expenses_check_recurrence_writer()";

/** The two functions M7 replaces; their ACLs must not be restated. */
const REPLACED_FUNCTIONS = [
	"expense_recurrences_check",
	"expenses_check_recurrence_owner",
] as const;

const DECLARE_BLOCK =
	"declare v_step integer; v_n integer; v_last_added date; begin";

const LAST_DATE_REFUSAL =
	"if new.end_date is not null and new.end_date is distinct from old.end_date then v_step := case old.frequency when 'monthly' then 1 when 'quarterly' then 3 when 'yearly' then 12 end; v_n := ((extract(year from old.next_due_date)::integer - extract(year from old.start_date)::integer) * 12 + extract(month from old.next_due_date)::integer - extract(month from old.start_date)::integer) / v_step; if v_n >= 1 then v_last_added := public.expense_occurrence_date(old.start_date, v_step, v_n - 1); if new.end_date < v_last_added then raise exception 'the last date must be on or after %, the date of the last entry already added.', to_char(v_last_added, 'mon fmdd, yyyy') using errcode = '22023'; end if; end if; end if;";

const ENDED_REFUSAL_END =
	"raise exception 'an ended recurring expense cannot be extended' using errcode = '42501', detail = 'add a new recurring expense instead.'; end if;";

const VANISHED_PROPERTY_RETURN =
	"if new.property_id = old.property_id and not exists (select 1 from public.properties p where p.id = new.property_id) then return new; end if;";

const MOVE_REFUSAL =
	"if tg_op = 'update' then if old.recurrence_id is not null and new.recurrence_id <> old.recurrence_id then raise exception 'an entry cannot move to another recurring expense' using errcode = '42501', detail = 'recurrence_id may be cleared, not changed to another rule.'; end if; end if;";

const RULE_LOOKUP =
	"select r.owner_user_id, r.property_id, r.unit_id into v_rule_owner, v_rule_property, v_rule_unit from public.expense_recurrences r where r.id = new.recurrence_id; v_found := found;";

const OWNER_REFUSAL =
	"if v_found and v_rule_owner is distinct from new.owner_user_id then raise exception 'access denied' using errcode = '42501', detail = 'recurrence_id must reference a recurring expense of the expense owner (owner_user_id).'; end if;";

const LINKING =
	"if tg_op = 'insert' then v_linking := true; else v_linking := old.recurrence_id is null; end if;";

const NEW_ENTRY_RULE =
	"if v_linking then if v_found and (new.property_id is distinct from v_rule_property or new.unit_id is distinct from v_rule_unit) then raise exception 'an entry of a recurring expense stays on its property and unit' using errcode = '23514',";

const UNIT_RULE =
	"if new.unit_id is distinct from old.unit_id and not (new.unit_id is null and not exists (select 1 from public.units u where u.id = old.unit_id)) then raise exception 'an entry of a recurring expense stays on its property and unit' using errcode = '23514',";

const PROPERTY_RULE =
	"if new.property_id is distinct from old.property_id and not exists (select 1 from public.units u where u.id = new.unit_id and u.id = old.unit_id and u.property_id = new.property_id) then raise exception 'an entry of a recurring expense stays on its property and unit' using errcode = '23514',";

const WRITER_REFUSAL =
	"if v_linking and current_user in ('anon', 'authenticated') then raise exception 'only a recurring expense adds its own entries' using errcode = '42501',";

const WRITER_TRIGGER =
	"create trigger trg_expenses_recurrence_writer_check before insert or update of recurrence_id on public.expenses for each row when (new.recurrence_id is not null) execute function public.expenses_check_recurrence_writer();";

const NO_REQUEST_CHECK =
	"alter table public.expenses add constraint expenses_recurrence_no_request_check check (recurrence_id is null or maintenance_request_id is null);";

const GUARD_RULES =
	"where d.n >= 1 and d.end_date < public.expense_occurrence_date(d.start_date, d.step, d.n - 1);";

const GUARD_ENTRIES =
	"from public.expenses e where e.recurrence_id is not null and e.maintenance_request_id is not null;";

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

/** M6's generator's occurrence index, with its rule variable read as OLD. */
function generatorIndex(m6: string): string {
	const body = code(fn(m6, "generate_recurring_expenses").body);
	const match = /v_n := greatest\((.*?), 0\);/.exec(body);
	return (match?.[1] ?? "").replaceAll("v_rule.", "old.");
}

/** Every defect in M7's expense_recurrences_check, read against M6's. */
function lastDateDefects(m7: string, m6: string): string[] {
	const ours = fn(m7, "expense_recurrences_check");
	const theirs = fn(m6, "expense_recurrences_check");
	const body = code(ours.body);
	const refusal = LAST_DATE_REFUSAL.toLowerCase();
	const defects: string[] = [];
	if (signature(ours.header) !== signature(theirs.header)) {
		defects.push("header differs from M6's");
	}
	const count = occurrences(body, refusal);
	if (count !== 1) {
		return [...defects, `the last-date refusal appears ${count} times`];
	}
	if (
		normalise(body.replace(refusal, "").replace(DECLARE_BLOCK, "begin")) !==
		code(theirs.body)
	) {
		defects.push("the body is not M6's plus the last-date refusal");
	}
	if (
		!body.includes(
			`${ENDED_REFUSAL_END} ${refusal} ${VANISHED_PROPERTY_RETURN} end if;`,
		)
	) {
		defects.push(
			"the last-date refusal is not between the ended-rule refusal and the vanished-property return",
		);
	}
	const index = generatorIndex(m6);
	if (index === "" || !refusal.includes(`v_n := ${index};`)) {
		defects.push("the occurrence index is not the generator's");
	}
	return defects;
}

/** Every defect in M7's expenses_check_recurrence_owner. */
function locationDefects(m7: string, m2: string): string[] {
	const ours = fn(m7, "expenses_check_recurrence_owner");
	const theirs = fn(m2, "expenses_check_recurrence_owner");
	const body = code(ours.body);
	const defects: string[] = [];
	if (signature(ours.header) !== signature(theirs.header)) {
		defects.push("header differs from M2's");
	}
	if (!body.includes("begin if new.recurrence_id is null then return new;")) {
		defects.push("a write with no recurrence_id is not returned first");
	}
	if (
		!code(theirs.body).includes(MOVE_REFUSAL) ||
		!body.includes(MOVE_REFUSAL)
	) {
		defects.push("M2's move refusal is not kept verbatim");
	}
	if (!body.includes(`${RULE_LOOKUP} ${OWNER_REFUSAL} ${LINKING}`)) {
		defects.push(
			"the owner refusal does not follow the rule lookup, before the location rules",
		);
	}
	if (!body.includes(NEW_ENTRY_RULE)) {
		defects.push("a new entry is not held to its rule's property and unit");
	}
	if (!body.includes(UNIT_RULE)) {
		defects.push("a kept entry's unit is not locked");
	}
	if (!body.includes(PROPERTY_RULE)) {
		defects.push("a kept entry's property is not locked");
	}
	const unitAt = body.indexOf(UNIT_RULE);
	const linkAt = body.indexOf(NEW_ENTRY_RULE);
	if (linkAt !== -1 && unitAt !== -1 && linkAt > unitAt) {
		defects.push("the kept-entry rules run before the new-entry rule");
	}
	return defects;
}

/** Every defect in the writer function, its trigger and the CHECK. */
function writerDefects(m7: string): string[] {
	const text = code(m7);
	const own = fn(m7, "expenses_check_recurrence_writer");
	const header = code(own.header);
	const defects: string[] = [];
	if (/security\s+definer/.test(header)) {
		defects.push("the writer function is SECURITY DEFINER");
	}
	if (!header.includes("set search_path = ''")) {
		defects.push("the writer function's search_path is not empty");
	}
	const body = code(own.body);
	if (!body.includes(`${LINKING} ${WRITER_REFUSAL}`)) {
		defects.push("the writer function does not refuse a client's new link");
	}
	if (!text.includes(WRITER_TRIGGER)) {
		defects.push(
			"the writer trigger is not BEFORE INSERT OR UPDATE OF recurrence_id when it is set",
		);
	}
	// Same-timing row triggers fire in name order: M2's owner check must
	// refuse another owner's rule first.
	const names = [
		...text.matchAll(
			/create trigger (\w+) [^;]*execute function public\.expenses_check_recurrence_writer\(\);/g,
		),
	].map((match) => match[1] ?? "");
	if (
		names.length !== 1 ||
		(names[0] ?? "") <= "trg_expenses_recurrence_owner_check"
	) {
		defects.push("the writer trigger does not fire after the owner check");
	}
	if (!text.includes(NO_REQUEST_CHECK)) {
		defects.push("an entry may still take a maintenance request");
	}
	return defects;
}

/** Every defect in the guard and its place in the file. */
function guardDefects(m7: string): string[] {
	const text = code(m7);
	const defects: string[] = [];
	const guardAt = text.indexOf("do $$");
	if (!text.includes(GUARD_RULES)) {
		defects.push(
			"the guard does not count rules whose last date is before an entry",
		);
	}
	if (!text.includes(GUARD_ENTRIES)) {
		defects.push("the guard does not count entries with a maintenance request");
	}
	const firstChange = Math.min(
		...[
			"alter table",
			"create or replace function",
			"create function",
			"create trigger",
		]
			.map((needle) => text.indexOf(needle))
			.filter((at) => at !== -1),
	);
	if (guardAt === -1 || guardAt > firstChange) {
		defects.push("the guard does not run before the first change");
	}
	if (!/if v_rules > 0 then raise exception/.test(text)) {
		defects.push("the guard does not abort on a rule");
	}
	if (!/if v_entries > 0 then raise exception/.test(text)) {
		defects.push("the guard does not abort on an entry");
	}
	return defects;
}

/** Every grant and file-shape defect. */
function grantDefects(m7: string): string[] {
	const text = code(m7);
	const defects: string[] = [];
	if (
		!text.includes(
			`revoke all on function ${NEW_FUNCTION} from public, anon, authenticated;`,
		)
	) {
		defects.push(
			`${NEW_FUNCTION}: not revoked from public, anon, authenticated`,
		);
	}
	if (/grant\s+/.test(text)) {
		defects.push("grants a privilege");
	}
	for (const name of REPLACED_FUNCTIONS) {
		if (
			new RegExp(`(revoke|grant)[^;]*function public\\.${name}\\(`).test(text)
		) {
			defects.push(`${name}: restates its ACL (CREATE OR REPLACE keeps it)`);
		}
	}
	if (/(^|;) ?(begin|commit);/.test(text)) {
		defects.push("carries its own transaction control");
	}
	return defects;
}

describe("expense invariants migration (M7)", () => {
	const m7 = readMigration("_expense_invariants.sql");
	const m6 = readMigration("_expense_lifecycle_safety.sql");
	const m2 = readMigration("_expense_recurrences.sql");

	it("refuses a last date before an entry the rule added, and changes nothing else in the check (I)", () => {
		expect(lastDateDefects(m7, m6)).toEqual([]);
	});

	it("holds an entry to the location it was added at (J)", () => {
		expect(locationDefects(m7, m2)).toEqual([]);
	});

	it("lets only the recurring expense link an entry, and gives an entry no request (K, L)", () => {
		expect(writerDefects(m7)).toEqual([]);
	});

	it("aborts on existing rows that break I or L before changing anything", () => {
		expect(guardDefects(m7)).toEqual([]);
	});

	it("revokes the new trigger function, restates no replaced ACL and controls no transaction", () => {
		expect(grantDefects(m7)).toEqual([]);
	});

	it("is pure ASCII", () => {
		const nonAscii = [...m7].filter((ch) => (ch.codePointAt(0) ?? 0) > 0x7f);
		expect(nonAscii).toEqual([]);
	});

	describe("planted defects are reported", () => {
		function plant(from: string | RegExp, to: string): string {
			const planted = m7.replace(from, to);
			expect(planted).not.toBe(m7);
			return planted;
		}

		it("a last-date refusal that also blocks an unchanged last date", () => {
			const planted = plant(
				"    if new.end_date is not null\n       and new.end_date is distinct from old.end_date then",
				"    if new.end_date is not null then",
			);
			expect(lastDateDefects(planted, m6)).toEqual([
				"the last-date refusal appears 0 times",
			]);
		});

		it("a last-date refusal that counts the next due date as added", () => {
			const planted = plant(
				"public.expense_occurrence_date(old.start_date, v_step, v_n - 1);",
				"public.expense_occurrence_date(old.start_date, v_step, v_n);",
			);
			expect(lastDateDefects(planted, m6)).toEqual([
				"the last-date refusal appears 0 times",
			]);
		});

		it("a last-date refusal that prints the date in another shape", () => {
			const planted = plant("'Mon FMDD, YYYY'", "'YYYY-MM-DD'");
			expect(lastDateDefects(planted, m6)).toEqual([
				"the last-date refusal appears 0 times",
			]);
		});

		it("a check that changes more than the refusal", () => {
			const planted = plant(
				"raise exception 'The unit has been deleted'\n      using errcode = '23514'",
				"raise exception 'The unit has been deleted'\n      using errcode = '23515'",
			);
			expect(lastDateDefects(planted, m6)).toEqual([
				"the body is not M6's plus the last-date refusal",
			]);
		});

		it("a last-date refusal after the vanished-property return", () => {
			const body = fn(m7, "expense_recurrences_check").body;
			const block = body.match(
				/\n {4}if new\.end_date is not null\n(?:[^\n]*\n)*? {4}end if;\n/,
			)?.[0];
			expect(block).toBeDefined();
			const moved = body
				.replace(block as string, "\n")
				.replace(
					/(\n {4}if new\.property_id = old\.property_id\n(?:[^\n]*\n){2} {4}end if;\n)/,
					`$1${block as string}`,
				);
			expect(moved).not.toBe(body);
			expect(lastDateDefects(m7.replace(body, moved), m6)).toEqual([
				"the last-date refusal is not between the ended-rule refusal and the vanished-property return",
			]);
		});

		it("a generator whose occurrence index the refusal no longer matches", () => {
			const generator = m6.replace(
				"      v_n := greatest(\n        ((extract(year from v_rule.next_due_date)::integer",
				"      v_n := greatest(\n        ((extract(year from v_rule.next_due_date)::integer + 1",
			);
			expect(generator).not.toBe(m6);
			expect(lastDateDefects(m7, generator)).toEqual([
				"the occurrence index is not the generator's",
			]);
		});

		it("a location rule that accepts any unit change", () => {
			const planted = plant(
				"  if new.unit_id is distinct from old.unit_id\n     and not (new.unit_id is null",
				"  if new.unit_id is distinct from old.unit_id\n     and (new.unit_id is null",
			);
			expect(locationDefects(planted, m2)).toEqual([
				"a kept entry's unit is not locked",
			]);
		});

		it("a location rule that lets a whole-property entry move", () => {
			const planted = plant("          and u.id = old.unit_id\n", "");
			expect(locationDefects(planted, m2)).toEqual([
				"a kept entry's property is not locked",
			]);
		});

		it("a new entry that may sit on another unit than its rule's", () => {
			const planted = plant(
				"            or new.unit_id is distinct from v_rule_unit)",
				")",
			);
			expect(locationDefects(planted, m2)).toEqual([
				"a new entry is not held to its rule's property and unit",
			]);
		});

		it("a location check that drops M2's move refusal", () => {
			const planted = plant(
				"    if old.recurrence_id is not null and new.recurrence_id <> old.recurrence_id then",
				"    if false then",
			);
			expect(locationDefects(planted, m2)).toEqual([
				"M2's move refusal is not kept verbatim",
			]);
		});

		it("a writer check that runs as the definer", () => {
			const planted = plant(
				"create function public.expenses_check_recurrence_writer()\n  returns trigger\n  language plpgsql\n",
				"create function public.expenses_check_recurrence_writer()\n  returns trigger\n  language plpgsql\n  security definer\n",
			);
			expect(writerDefects(planted)).toEqual([
				"the writer function is SECURITY DEFINER",
			]);
		});

		it("a writer check that lets authenticated link", () => {
			const planted = plant(
				"current_user in ('anon', 'authenticated')",
				"current_user in ('anon')",
			);
			expect(writerDefects(planted)).toEqual([
				"the writer function does not refuse a client's new link",
			]);
		});

		it("a writer trigger that fires before the owner check", () => {
			const planted = plant(
				"create trigger trg_expenses_recurrence_writer_check",
				"create trigger trg_expenses_recurrence_link_check",
			);
			expect(writerDefects(planted)).toEqual([
				"the writer trigger is not BEFORE INSERT OR UPDATE OF recurrence_id when it is set",
				"the writer trigger does not fire after the owner check",
			]);
		});

		it("a writer trigger that misses the INSERT", () => {
			const planted = plant(
				"  before insert or update of recurrence_id on public.expenses",
				"  before update of recurrence_id on public.expenses",
			);
			expect(writerDefects(planted)).toEqual([
				"the writer trigger is not BEFORE INSERT OR UPDATE OF recurrence_id when it is set",
			]);
		});

		it("a CHECK that lets an entry take a request", () => {
			const planted = plant(
				"check (recurrence_id is null or maintenance_request_id is null)",
				"check (recurrence_id is null or maintenance_request_id is null or true)",
			);
			expect(writerDefects(planted)).toEqual([
				"an entry may still take a maintenance request",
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

		it("a guard after the CHECK", () => {
			const guard = m7.match(/\ndo \$\$\n[\s\S]*?\nend \$\$;\n/)?.[0];
			expect(guard).toBeDefined();
			const moved = `${m7.replace(guard as string, "\n")}${guard as string}`;
			expect(guardDefects(moved)).toEqual([
				"the guard does not run before the first change",
			]);
		});

		it("a trigger function left executable by anon", () => {
			const planted = plant(
				`revoke all on function ${NEW_FUNCTION} from public, anon, authenticated;`,
				`revoke all on function ${NEW_FUNCTION} from public, authenticated;`,
			);
			expect(grantDefects(planted)).toEqual([
				`${NEW_FUNCTION}: not revoked from public, anon, authenticated`,
			]);
		});

		it("a migration that restates the check's ACL", () => {
			const planted = `${m7}\nrevoke all on function public.expense_recurrences_check() from public, anon, authenticated;\n`;
			expect(grantDefects(planted)).toEqual([
				"expense_recurrences_check: restates its ACL (CREATE OR REPLACE keeps it)",
			]);
		});

		it("a migration with its own transaction", () => {
			const planted = `begin;\n${m7}\ncommit;\n`;
			expect(grantDefects(planted)).toEqual([
				"carries its own transaction control",
			]);
		});
	});
});
