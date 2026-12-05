/**
 * Migration M6 of phase 66.4 (`*_expense_lifecycle_safety.sql`), read as
 * text, against M5 (`*_expense_rule_safety.sql`), whose bodies it replaces.
 *
 * The SQL runs only in Postgres (the replay gate and the owner-gated apply),
 * so this pins the parts that would do harm if they drifted:
 * - E/F: one SECURITY DEFINER trigger function stops a unit's rules, fired on
 *   the soft delete (AFTER UPDATE OF status, on the transition to 'inactive'
 *   only) and on the hard delete (BEFORE DELETE, so before the FK's set
 *   null), leaving a rule whose property is gone (its cascade deletes it)
 *   and returning OLD so the delete goes ahead; the rules already on a
 *   soft-deleted unit are stopped.
 * - E: generate_recurring_expenses is M5's body plus exactly one rule-query
 *   predicate that skips a rule on a soft-deleted unit, after the
 *   soft-deleted-property one.
 * - G: expense_recurrences_check is M5's body plus exactly the refusal of an
 *   active rule on a soft-deleted unit, last, after the unit-on-property
 *   check.
 * - H: the document_categories DELETE policy is production's plus
 *   `is_default = false`, authenticated may UPDATE only label, and every
 *   owner's missing defaults are re-seeded.
 * - The new trigger function is revoked from public, anon and authenticated
 *   and granted to no one; the two replaced functions keep their ACLs.
 * - The MCP apply decodes `\uXXXX` text, so the file stays pure ASCII, and
 *   it carries no transaction control (apply_migration wraps it).
 * Planted negatives prove each check reports its defect.
 *
 * The files are found by suffix, not version: the orchestrator renames M6 to
 * its production version after the apply.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const MIGRATIONS = join(process.cwd(), "supabase/migrations");

const NEW_FUNCTION = "public.stop_expense_recurrences_on_unit_delete()";

/** The two functions M6 replaces; their ACLs must not be restated. */
const REPLACED_FUNCTIONS = [
	"generate_recurring_expenses",
	"expense_recurrences_check",
] as const;

const UNIT_SKIP =
	"and not exists (select 1 from public.units u where u.id = r.unit_id and u.status = 'inactive')";

const PROPERTY_SKIP = "and p.status <> 'inactive'";

const UNIT_REFUSAL =
	"if new.active and exists (select 1 from public.units u where u.id = new.unit_id and u.status = 'inactive') then raise exception 'The unit has been deleted' using errcode = '23514', detail = 'An active recurring expense cannot name a soft-deleted unit (status inactive).'; end if;";

const UNIT_ON_PROPERTY_REFUSAL_END =
	"detail = 'unit_id must reference a unit of the rule''s property (property_id).'; end if;";

const UNIT_RULES_STOP =
	"update public.expense_recurrences r set active = false where r.unit_id = old.id and r.active and exists (select 1 from public.properties p where p.id = r.property_id); return old; end;";

const SOFT_DELETE_TRIGGER =
	"create trigger trg_unit_delete_stops_expense_recurrences after update of status on public.units for each row when (new.status = 'inactive' and old.status is distinct from 'inactive') execute function public.stop_expense_recurrences_on_unit_delete();";

const HARD_DELETE_TRIGGER =
	"create trigger trg_unit_hard_delete_stops_expense_recurrences before delete on public.units for each row execute function public.stop_expense_recurrences_on_unit_delete();";

const STOP_EXISTING =
	"update public.expense_recurrences r set active = false from public.units u where u.id = r.unit_id and u.status = 'inactive' and r.active;";

const DELETE_POLICY =
	'create policy "owners delete own categories" on public.document_categories as permissive for delete to authenticated using ((owner_user_id = (select auth.uid())) and (is_default = false));';

const DROP_DELETE_POLICY =
	'drop policy if exists "owners delete own categories" on public.document_categories;';

const COLUMN_GRANT =
	"revoke update on public.document_categories from authenticated; grant update (label) on public.document_categories to authenticated;";

const RESEED =
	"for v_user in select u.id from public.users u loop perform public.seed_default_document_categories(v_user); end loop;";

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

/** A header with `create [or replace]` dropped, so M5 and M6 compare. */
function signature(header: string): string {
	return code(header).replace(/^create (or replace )?/, "");
}

/** How often `needle` occurs in `text`. */
function occurrences(text: string, needle: string): number {
	return text.split(needle).length - 1;
}

/** The rule query: from `for v_rule in` to the loop it opens. */
function ruleQuery(body: string): string {
	const text = code(body);
	const from = text.indexOf("for v_rule in");
	const to = text.indexOf(" loop ", from);
	return from === -1 || to === -1 ? "" : text.slice(from, to);
}

/** Every defect in M6's generator, read against M5's. */
function generatorDefects(m6: string, m5: string): string[] {
	const ours = fn(m6, "generate_recurring_expenses");
	const theirs = fn(m5, "generate_recurring_expenses");
	const body = code(ours.body);
	const skip = UNIT_SKIP.toLowerCase();
	const defects: string[] = [];
	if (signature(ours.header) !== signature(theirs.header)) {
		defects.push("header differs from M5's");
	}
	const count = occurrences(body, skip);
	if (count !== 1) {
		return [...defects, `the soft-deleted-unit skip appears ${count} times`];
	}
	if (body.replace(` ${skip}`, "") !== code(theirs.body)) {
		defects.push("the body is not M5's plus the soft-deleted-unit skip");
	}
	if (
		!ruleQuery(ours.body).includes(`${PROPERTY_SKIP} ${skip} order by r.id`)
	) {
		defects.push(
			"the soft-deleted-unit skip is not in the rule query after the soft-deleted-property one",
		);
	}
	return defects;
}

/** Every defect in M6's expense_recurrences_check, read against M5's. */
function checkDefects(m6: string, m5: string): string[] {
	const ours = fn(m6, "expense_recurrences_check");
	const theirs = fn(m5, "expense_recurrences_check");
	const body = code(ours.body);
	const refusal = UNIT_REFUSAL.toLowerCase();
	const defects: string[] = [];
	if (signature(ours.header) !== signature(theirs.header)) {
		defects.push("header differs from M5's");
	}
	const count = occurrences(body, refusal);
	if (count !== 1) {
		return [...defects, `the soft-deleted-unit refusal appears ${count} times`];
	}
	if (normalise(body.replace(refusal, "")) !== code(theirs.body)) {
		defects.push("the body is not M5's plus the soft-deleted-unit refusal");
	}
	if (
		!body.includes(
			`${UNIT_ON_PROPERTY_REFUSAL_END.toLowerCase()} ${refusal} return new; end;`,
		)
	) {
		defects.push(
			"the soft-deleted-unit refusal is not last, after the unit-on-property check",
		);
	}
	return defects;
}

/** Every defect in the unit triggers, their function and the backfill. */
function unitDefects(m6: string): string[] {
	const text = code(m6);
	const own = fn(m6, "stop_expense_recurrences_on_unit_delete");
	const defects: string[] = [];
	if (
		!code(own.header).includes(
			"returns trigger language plpgsql security definer set search_path = public as",
		)
	) {
		defects.push(
			"the function is not SECURITY DEFINER with search_path public",
		);
	}
	if (!code(own.body).includes(UNIT_RULES_STOP.toLowerCase())) {
		defects.push("the function does not stop the unit's rules and return OLD");
	}
	if (!text.includes(SOFT_DELETE_TRIGGER.toLowerCase())) {
		defects.push(
			"the soft-delete trigger does not fire on the soft delete only",
		);
	}
	if (!text.includes(HARD_DELETE_TRIGGER.toLowerCase())) {
		defects.push("the hard-delete trigger is not BEFORE DELETE on units");
	}
	if (!text.includes(STOP_EXISTING.toLowerCase())) {
		defects.push("rules already on a soft-deleted unit are not stopped");
	}
	return defects;
}

/** Every defect in the document category statements. */
function categoryDefects(m6: string): string[] {
	const text = code(m6);
	const defects: string[] = [];
	const dropAt = text.indexOf(DROP_DELETE_POLICY.toLowerCase());
	const createAt = text.indexOf(DELETE_POLICY.toLowerCase());
	if (createAt === -1) {
		defects.push("the DELETE policy does not keep the defaults");
	} else if (dropAt === -1 || dropAt > createAt) {
		defects.push("the old DELETE policy is not dropped first");
	}
	if (occurrences(text, "create policy") !== 1) {
		defects.push("creates a policy other than the DELETE one");
	}
	if (!text.includes(COLUMN_GRANT.toLowerCase())) {
		defects.push("authenticated may still UPDATE more than label");
	}
	if (/grant update \([^)]*(slug|is_default|owner_user_id)/.test(text)) {
		defects.push("grants UPDATE of a column that unlocks a default");
	}
	if (!text.includes(RESEED.toLowerCase())) {
		defects.push("missing defaults are not re-seeded for every owner");
	}
	return defects;
}

/** Every grant and file-shape defect. */
function grantDefects(m6: string): string[] {
	const text = code(m6);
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
	if (/grant\s+execute/.test(text)) {
		defects.push("grants EXECUTE on a function");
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

describe("expense lifecycle safety migration (M6)", () => {
	const m6 = readMigration("_expense_lifecycle_safety.sql");
	const m5 = readMigration("_expense_rule_safety.sql");

	it("stops a unit's rules on its soft and hard delete, and those already on one (E, F)", () => {
		expect(unitDefects(m6)).toEqual([]);
	});

	it("skips a rule on a soft-deleted unit in the generator, and changes nothing else (E)", () => {
		expect(generatorDefects(m6, m5)).toEqual([]);
	});

	it("refuses an active rule on a soft-deleted unit, and changes nothing else in the check (G)", () => {
		expect(checkDefects(m6, m5)).toEqual([]);
	});

	it("keeps the default document categories (H)", () => {
		expect(categoryDefects(m6)).toEqual([]);
	});

	it("revokes the new trigger function, restates no replaced ACL and controls no transaction", () => {
		expect(grantDefects(m6)).toEqual([]);
	});

	it("is pure ASCII", () => {
		const nonAscii = [...m6].filter((ch) => (ch.codePointAt(0) ?? 0) > 0x7f);
		expect(nonAscii).toEqual([]);
	});

	describe("planted defects are reported", () => {
		function plant(from: string | RegExp, to: string): string {
			const planted = m6.replace(from, to);
			expect(planted).not.toBe(m6);
			return planted;
		}

		it("a generator with no soft-deleted-unit skip", () => {
			const planted = plant(
				/\n\s*and not exists \(\n[^\n]*\n[^\n]*\n[^\n]*\n[^\n]*'inactive'\)/,
				"",
			);
			expect(generatorDefects(planted, m5)).toEqual([
				"the soft-deleted-unit skip appears 0 times",
			]);
		});

		it("a generator whose skip sits outside the rule query", () => {
			const body = fn(m6, "generate_recurring_expenses").body;
			const skip = body.match(
				/\n\s*and not exists \(\n[^\n]*\n[^\n]*\n[^\n]*\n[^\n]*'inactive'\)/,
			)?.[0];
			expect(skip).toBeDefined();
			const moved = body
				.replace(skip as string, "")
				.replace(
					"       where id = v_rule.id;",
					`       where id = v_rule.id${skip as string};`,
				);
			expect(moved).not.toBe(body);
			expect(generatorDefects(m6.replace(body, moved), m5)).toEqual([
				"the soft-deleted-unit skip is not in the rule query after the soft-deleted-property one",
			]);
		});

		it("a generator that changes more than the skip", () => {
			const planted = plant("for update of r skip locked", "for update of r");
			expect(generatorDefects(planted, m5)).toEqual([
				"the body is not M5's plus the soft-deleted-unit skip",
			]);
		});

		it("a check whose refusal also stops a rule from being stopped", () => {
			const planted = plant(
				"  if new.active and exists (\n    select 1\n      from public.units u\n     where u.id = new.unit_id\n       and u.status = 'inactive'",
				"  if exists (\n    select 1\n      from public.units u\n     where u.id = new.unit_id\n       and u.status = 'inactive'",
			);
			expect(checkDefects(planted, m5)).toEqual([
				"the soft-deleted-unit refusal appears 0 times",
			]);
		});

		it("a check that changes more than the refusal", () => {
			const planted = plant(
				"raise exception 'An ended recurring expense cannot be extended'\n        using errcode = '42501'",
				"raise exception 'An ended recurring expense cannot be extended'\n        using errcode = '42502'",
			);
			expect(checkDefects(planted, m5)).toEqual([
				"the body is not M5's plus the soft-deleted-unit refusal",
			]);
		});

		it("a check whose refusal precedes the unit-on-property check", () => {
			const body = fn(m6, "expense_recurrences_check").body;
			const block = body.match(
				/\n {2}if new\.active and exists \(\n(?:[^\n]*\n){8} {2}end if;\n/,
			)?.[0];
			expect(block).toBeDefined();
			const moved = body
				.replace(block as string, "\n")
				.replace(
					/(\n {2}if new\.unit_id is not null and not exists)/,
					`${block as string}$1`,
				);
			expect(moved).not.toBe(body);
			expect(checkDefects(m6.replace(body, moved), m5)).toEqual([
				"the soft-deleted-unit refusal is not last, after the unit-on-property check",
			]);
		});

		it("a soft-delete trigger that fires on every status change", () => {
			const planted = plant(
				"when (new.status = 'inactive' and old.status is distinct from 'inactive')",
				"when (old.status is distinct from new.status)",
			);
			expect(unitDefects(planted)).toEqual([
				"the soft-delete trigger does not fire on the soft delete only",
			]);
		});

		it("a hard-delete trigger that fires after the FK's set null", () => {
			const planted = plant(
				"  before delete on public.units",
				"  after delete on public.units",
			);
			expect(unitDefects(planted)).toEqual([
				"the hard-delete trigger is not BEFORE DELETE on units",
			]);
		});

		it("a trigger function that cancels the hard delete", () => {
			const planted = plant("  return old;\nend;", "  return null;\nend;");
			expect(unitDefects(planted)).toEqual([
				"the function does not stop the unit's rules and return OLD",
			]);
		});

		it("a trigger function that writes a rule its property's cascade deletes", () => {
			const planted = plant(
				"\n     and exists (select 1 from public.properties p where p.id = r.property_id);",
				";",
			);
			expect(unitDefects(planted)).toEqual([
				"the function does not stop the unit's rules and return OLD",
			]);
		});

		it("a migration that leaves rules live on soft-deleted units", () => {
			const planted = plant(
				/\nupdate public\.expense_recurrences r\n {3}set active = false\n {2}from public\.units u\n[^;]*;/,
				"",
			);
			expect(unitDefects(planted)).toEqual([
				"rules already on a soft-deleted unit are not stopped",
			]);
		});

		it("a DELETE policy that still lets a default go", () => {
			const planted = plant(" and (is_default = false)", "");
			expect(categoryDefects(planted)).toEqual([
				"the DELETE policy does not keep the defaults",
			]);
		});

		it("a column grant that still unlocks is_default", () => {
			const planted = plant(
				"grant update (label) on public.document_categories",
				"grant update (label, is_default) on public.document_categories",
			);
			expect(categoryDefects(planted)).toEqual([
				"authenticated may still UPDATE more than label",
				"grants UPDATE of a column that unlocks a default",
			]);
		});

		it("a migration that restores no deleted default", () => {
			const planted = plant(
				"    perform public.seed_default_document_categories(v_user);\n",
				"",
			);
			expect(categoryDefects(planted)).toEqual([
				"missing defaults are not re-seeded for every owner",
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

		it("a migration that restates the generator's grant", () => {
			const planted = `${m6}\ngrant execute on function public.generate_recurring_expenses() to service_role;\n`;
			expect(grantDefects(planted)).toEqual([
				"grants EXECUTE on a function",
				"generate_recurring_expenses: restates its ACL (CREATE OR REPLACE keeps it)",
			]);
		});

		it("a migration with its own transaction", () => {
			const planted = `begin;\n${m6}\ncommit;\n`;
			expect(grantDefects(planted)).toEqual([
				"carries its own transaction control",
			]);
		});
	});
});
