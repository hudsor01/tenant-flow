/**
 * Migration M5 of phase 66.4 (`*_expense_rule_safety.sql`), read as text,
 * against the applied M2 (`*_expense_recurrences.sql`) it builds on.
 *
 * The SQL runs only in Postgres (the replay gate and the owner-gated apply),
 * so this pins the parts that would do harm if they drifted:
 * - A: generate_recurring_expenses runs each rule in its own exception block,
 *   counts a rule's entries only after its next_due_date update succeeded,
 *   warns per skipped rule and logs the run's skips once to user_errors in a
 *   block of its own. Its rule query and its entry insert are M2's, so the
 *   batching (`limit 10000 ... for update of r skip locked`), the C-2 rule
 *   (no owner_can_write, no auth.uid()) and the slot idempotency carry over.
 * - B: a moved unit moves its expenses (by unit and by request) and its rules
 *   (stopping one moved onto a soft-deleted property), on a real move only;
 *   rows that drifted before M5 are repaired behind a guard that runs first.
 * - C: expense_recurrences_check is M2's body plus exactly the ended-rule
 *   refusal, inside the UPDATE branch and before the vanished-property
 *   return.
 * - D: soft deleting a property stops its rules, on the transition to
 *   'inactive' only, and the rules already on one are stopped.
 * - The two new trigger functions are revoked from public, anon and
 *   authenticated and granted to no one; the two replaced functions keep
 *   their ACLs (nothing restated).
 * - The MCP apply decodes `\uXXXX` text, so the file stays pure ASCII.
 * Planted negatives prove each check reports its defect.
 *
 * The files are found by suffix, not version: the orchestrator renames M5 to
 * its production version after the apply.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const MIGRATIONS = join(process.cwd(), "supabase/migrations");

/** The two trigger functions M5 creates, as `revoke`/`grant` name them. */
const NEW_FUNCTIONS = [
	"public.propagate_unit_property_to_expenses()",
	"public.stop_expense_recurrences_on_property_delete()",
] as const;

/** The two functions M5 replaces; their ACLs must not be restated. */
const REPLACED_FUNCTIONS = [
	"generate_recurring_expenses",
	"expense_recurrences_check",
] as const;

const ENDED_REFUSAL =
	"if new.active and old.end_date is not null and old.next_due_date > old.end_date and (new.end_date is null or new.end_date >= new.next_due_date) then raise exception 'An ended recurring expense cannot be extended' using errcode = '42501', detail = 'Add a new recurring expense instead.'; end if;";

const VANISHED_PROPERTY_RETURN =
	"if new.property_id = old.property_id and not exists (select 1 from public.properties p where p.id = new.property_id) then return new; end if;";

const UNIT_TRIGGER =
	"create trigger trg_unit_property_to_expenses after update of property_id on public.units for each row when (old.property_id is distinct from new.property_id) execute function public.propagate_unit_property_to_expenses();";

const UNIT_EXPENSES_UPDATE =
	"update public.expenses e set property_id = new.property_id where e.property_id <> new.property_id and (e.unit_id = new.id or e.maintenance_request_id in (select mr.id from public.maintenance_requests mr where mr.unit_id = new.id));";

const UNIT_RULES_UPDATE =
	"update public.expense_recurrences r set property_id = new.property_id, active = r.active and exists (select 1 from public.properties p where p.id = new.property_id and p.status <> 'inactive') where r.unit_id = new.id and r.property_id <> new.property_id;";

const PROPERTY_TRIGGER =
	"create trigger trg_property_delete_stops_expense_recurrences after update of status on public.properties for each row when (new.status = 'inactive' and old.status is distinct from 'inactive') execute function public.stop_expense_recurrences_on_property_delete();";

const PROPERTY_RULES_STOP =
	"update public.expense_recurrences r set active = false where r.property_id = new.id and r.active;";

const STOP_EXISTING =
	"update public.expense_recurrences r set active = false from public.properties p where p.id = r.property_id and p.status = 'inactive' and r.active;";

const REPAIRS = [
	"update public.expenses e set property_id = u.property_id from public.maintenance_requests mr join public.units u on u.id = mr.unit_id where mr.id = e.maintenance_request_id and e.property_id <> u.property_id;",
	"update public.expenses e set property_id = u.property_id from public.units u where u.id = e.unit_id and e.maintenance_request_id is null and e.property_id <> u.property_id;",
	"update public.expense_recurrences r set property_id = u.property_id from public.units u where u.id = r.unit_id and r.property_id <> u.property_id;",
] as const;

const RULE_COUNTED =
	"update public.expense_recurrences set next_due_date = v_date where id = v_rule.id; v_inserted := v_inserted + v_rule_rows; exception when others then";

const RULE_WARNING =
	"raise warning 'generate_recurring_expenses: skipped rule % (SQLSTATE %): %', v_rule.id, sqlstate, sqlerrm;";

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

/** A header with `create [or replace]` dropped, so M2 and M5 compare. */
function signature(header: string): string {
	return code(header).replace(/^create (or replace )?/, "");
}

/** The rule query: from `for v_rule in` to the loop it opens. */
function ruleQuery(body: string): string {
	const text = code(body);
	const from = text.indexOf("for v_rule in");
	const to = text.indexOf(" loop ", from);
	return from === -1 || to === -1 ? "" : text.slice(from, to);
}

/** The entry insert, from `insert into public.expenses` to its `;`. */
function entryInsert(body: string): string {
	const text = code(body);
	const from = text.indexOf("insert into public.expenses");
	return from === -1 ? "" : text.slice(from, text.indexOf(";", from) + 1);
}

/** Every defect in M5's generator, read against M2's. */
function generatorDefects(m5: string, m2: string): string[] {
	const ours = fn(m5, "generate_recurring_expenses");
	const theirs = fn(m2, "generate_recurring_expenses");
	const body = code(ours.body);
	const defects: string[] = [];
	if (signature(ours.header) !== signature(theirs.header)) {
		defects.push("header differs from M2's");
	}
	if (body.includes("owner_can_write") || body.includes("auth.uid()")) {
		defects.push("reads the caller (NULL under pg_cron, C-2)");
	}
	if (ruleQuery(ours.body) !== ruleQuery(theirs.body)) {
		defects.push("the rule query differs from M2's");
	}
	if (entryInsert(ours.body) !== entryInsert(theirs.body)) {
		defects.push("the entry insert differs from M2's");
	}
	if (!body.includes("for update of r skip locked loop begin v_step :=")) {
		defects.push("a rule's work is not inside its own exception block");
	}
	if (!body.includes(RULE_COUNTED.toLowerCase())) {
		defects.push(
			"a rule's entries are not counted after its next_due_date update, last in its block",
		);
	}
	if (body.includes("v_inserted := v_inserted + v_rows")) {
		defects.push("entries are counted before the rule's block succeeded");
	}
	const warnAt = body.indexOf(RULE_WARNING.toLowerCase());
	const handlerAt = body.indexOf("exception when others then");
	const loopEnd = body.indexOf("end; end loop;");
	if (warnAt === -1 || warnAt < handlerAt || warnAt > loopEnd) {
		defects.push("a skipped rule is not warned about in its handler");
	}
	const logAt = body.indexOf(
		"insert into public.user_errors (error_type, error_code, error_message, context)",
	);
	if (logAt === -1 || !body.includes("'recurring_expense_failure'")) {
		defects.push("the run does not log its skipped rules to user_errors");
	} else {
		if (logAt < loopEnd) {
			defects.push("user_errors is written once per rule, not once per run");
		}
		if (!body.slice(0, logAt).endsWith("if v_failed > 0 then begin ")) {
			defects.push("the user_errors insert is not in a block of its own");
		}
	}
	if (!body.includes("return v_inserted; end;")) {
		defects.push("does not return the inserted count");
	}
	return defects;
}

/** Every defect in M5's expense_recurrences_check, read against M2's. */
function checkDefects(m5: string, m2: string): string[] {
	const ours = fn(m5, "expense_recurrences_check");
	const theirs = fn(m2, "expense_recurrences_check");
	const body = code(ours.body);
	const refusal = ENDED_REFUSAL.toLowerCase();
	const defects: string[] = [];
	if (signature(ours.header) !== signature(theirs.header)) {
		defects.push("header differs from M2's");
	}
	const count = body.split(refusal).length - 1;
	if (count !== 1) {
		return [...defects, `the ended-rule refusal appears ${count} times`];
	}
	if (normalise(body.replace(refusal, "")) !== code(theirs.body)) {
		defects.push("the body is not M2's plus the ended-rule refusal");
	}
	const refusalAt = body.indexOf(refusal);
	const updateAt = body.indexOf("if tg_op = 'update' then");
	const vanishedAt = body.indexOf(VANISHED_PROPERTY_RETURN.toLowerCase());
	if (updateAt === -1 || refusalAt < updateAt || refusalAt > vanishedAt) {
		defects.push(
			"the ended-rule refusal is not in the UPDATE branch before the vanished-property return",
		);
	}
	return defects;
}

/** Every defect in the moved-unit trigger and its function. */
function unitDefects(m5: string): string[] {
	const text = code(m5);
	const own = fn(m5, "propagate_unit_property_to_expenses");
	const body = code(own.body);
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
	if (!text.includes(UNIT_TRIGGER.toLowerCase())) {
		defects.push(
			"the units trigger is not AFTER UPDATE OF property_id on a real move",
		);
	}
	if (!body.includes(UNIT_EXPENSES_UPDATE.toLowerCase())) {
		defects.push(
			"the unit's expenses (by unit and by request) do not follow it",
		);
	}
	if (!body.includes(UNIT_RULES_UPDATE.toLowerCase())) {
		defects.push(
			"the unit's rules do not follow it, or one moved onto a soft-deleted property is not stopped",
		);
	}
	return defects;
}

/** Every defect in the soft-delete trigger, its function and the backfill. */
function propertyDefects(m5: string): string[] {
	const text = code(m5);
	const own = fn(m5, "stop_expense_recurrences_on_property_delete");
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
	if (!text.includes(PROPERTY_TRIGGER.toLowerCase())) {
		defects.push(
			"the properties trigger does not fire on the soft delete only",
		);
	}
	if (!code(own.body).includes(PROPERTY_RULES_STOP.toLowerCase())) {
		defects.push("the soft delete does not stop the property's rules");
	}
	if (!text.includes(STOP_EXISTING.toLowerCase())) {
		defects.push("rules already on a soft-deleted property are not stopped");
	}
	return defects;
}

/** Every defect in the repair of rows a unit move left behind before M5. */
function repairDefects(m5: string): string[] {
	const text = code(m5);
	const guardAt = text.indexOf("raise exception 'repair aborted:");
	const defects: string[] = [];
	if (guardAt === -1) defects.push("no guard before the repair");
	for (const [i, repair] of REPAIRS.entries()) {
		const at = text.indexOf(repair.toLowerCase());
		if (at === -1) {
			defects.push(`repair ${i + 1} is missing`);
		} else if (guardAt !== -1 && at < guardAt) {
			defects.push(`repair ${i + 1} runs before the guard`);
		}
	}
	return defects;
}

/** Every grant defect for the new and the replaced functions. */
function grantDefects(m5: string): string[] {
	const text = code(m5);
	const defects: string[] = [];
	for (const sig of NEW_FUNCTIONS) {
		if (
			!text.includes(
				`revoke all on function ${sig} from public, anon, authenticated;`,
			)
		) {
			defects.push(`${sig}: not revoked from public, anon, authenticated`);
		}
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
	return defects;
}

describe("expense rule safety migration (M5)", () => {
	const m5 = readMigration("_expense_rule_safety.sql");
	const m2 = readMigration("_expense_recurrences.sql");

	it("runs each rule of the generator in its own exception block and logs skips once (A)", () => {
		expect(generatorDefects(m5, m2)).toEqual([]);
	});

	it("moves a moved unit's expenses and rules, on a real move only (B)", () => {
		expect(unitDefects(m5)).toEqual([]);
	});

	it("repairs the rows a unit move left behind, behind a guard (B)", () => {
		expect(repairDefects(m5)).toEqual([]);
	});

	it("refuses to extend an ended rule, and changes nothing else in the check (C)", () => {
		expect(checkDefects(m5, m2)).toEqual([]);
	});

	it("stops a soft-deleted property's rules, and those already on one (D)", () => {
		expect(propertyDefects(m5)).toEqual([]);
	});

	it("revokes the new trigger functions and restates no replaced ACL", () => {
		expect(grantDefects(m5)).toEqual([]);
	});

	it("is pure ASCII", () => {
		const nonAscii = [...m5].filter((ch) => (ch.codePointAt(0) ?? 0) > 0x7f);
		expect(nonAscii).toEqual([]);
	});

	describe("planted defects are reported", () => {
		function plant(from: string | RegExp, to: string): string {
			const planted = m5.replace(from, to);
			expect(planted).not.toBe(m5);
			return planted;
		}

		it("a generator with no per-rule exception block", () => {
			const body = fn(m5, "generate_recurring_expenses").body;
			const handler = body.slice(
				body.indexOf("    exception when others then\n      -- The rule's"),
				body.indexOf("    end;\n  end loop;"),
			);
			const planted = plant(
				body,
				body
					.replace(handler, "")
					.replace("    end;\n  end loop;", "  end loop;")
					.replace(/(skip locked\n {2}loop\n) {4}begin\n/, "$1"),
			);
			expect(generatorDefects(planted, m2)).toEqual(
				expect.arrayContaining([
					"a rule's work is not inside its own exception block",
					"a skipped rule is not warned about in its handler",
				]),
			);
		});

		it("a generator that counts a rule's entries before its update", () => {
			const planted = plant(
				"          v_rule_rows := v_rule_rows + v_rows;",
				"          v_rule_rows := v_rule_rows + v_rows;\n          v_inserted := v_inserted + v_rows;",
			);
			expect(generatorDefects(planted, m2)).toEqual([
				"entries are counted before the rule's block succeeded",
			]);
		});

		it("a generator that skips lapsed owners", () => {
			const planted = plant(
				/(\n\s*order by r\.id)/,
				"\n       and public.owner_can_write()$1",
			);
			expect(generatorDefects(planted, m2)).toEqual([
				"reads the caller (NULL under pg_cron, C-2)",
				"the rule query differs from M2's",
			]);
		});

		it("a generator without skip locked", () => {
			const planted = plant("for update of r skip locked", "for update of r");
			expect(generatorDefects(planted, m2)).toEqual([
				"the rule query differs from M2's",
				"a rule's work is not inside its own exception block",
			]);
		});

		it("a generator that logs every rule to user_errors from its handler", () => {
			const body = fn(m5, "generate_recurring_expenses").body;
			const log = body.slice(
				body.indexOf("  if v_failed > 0 then"),
				body.indexOf("  return v_inserted;"),
			);
			const planted = plant(
				body,
				body
					.replace(log, "")
					.replace("    end;\n  end loop;", `${log}    end;\n  end loop;`),
			);
			expect(generatorDefects(planted, m2)).toEqual([
				"user_errors is written once per rule, not once per run",
			]);
		});

		it("a generator whose log insert can stop the run", () => {
			const planted = plant(
				"  if v_failed > 0 then\n    begin\n",
				"  if v_failed > 0 then\n",
			);
			expect(generatorDefects(planted, m2)).toContain(
				"the user_errors insert is not in a block of its own",
			);
		});

		it("a units trigger that fires on every unit update", () => {
			const planted = plant(
				"  when (old.property_id is distinct from new.property_id)\n  execute function public.propagate_unit_property_to_expenses();",
				"  execute function public.propagate_unit_property_to_expenses();",
			);
			expect(unitDefects(planted)).toEqual([
				"the units trigger is not AFTER UPDATE OF property_id on a real move",
			]);
		});

		it("a units trigger that leaves a request cost with no unit behind", () => {
			const planted = plant(
				/\n\s*or e\.maintenance_request_id in \(\n[^\n]*\n[^\n]*\n[^\n]*\)\);/,
				");",
			);
			expect(unitDefects(planted)).toEqual([
				"the unit's expenses (by unit and by request) do not follow it",
			]);
		});

		it("a units trigger that keeps a rule live on a soft-deleted property", () => {
			const planted = plant(
				/,\n\s*active = r\.active and exists \(\n[^\n]*\n[^\n]*\n[^\n]*\n[^\n]*'inactive'\)/,
				"",
			);
			expect(unitDefects(planted)).toEqual([
				"the unit's rules do not follow it, or one moved onto a soft-deleted property is not stopped",
			]);
		});

		it("a repair that runs before its guard", () => {
			const guardStart = m5.indexOf("do $$\ndeclare\n  v_bad bigint;");
			const guardEnd = m5.indexOf("end $$;", guardStart) + "end $$;".length;
			const guard = m5.slice(guardStart, guardEnd);
			const stop =
				"-- -----------------------------------------------------------------------------\n-- 2. A moved unit";
			const planted = m5
				.replace(guard, "")
				.replace(stop, `${guard}\n\n${stop}`);
			expect(planted).not.toBe(m5);
			expect(repairDefects(planted)).toEqual([
				"repair 1 runs before the guard",
				"repair 2 runs before the guard",
				"repair 3 runs before the guard",
			]);
		});

		it("a check whose ended-rule refusal lets end_date reach next_due_date", () => {
			const planted = plant(
				"new.end_date >= new.next_due_date",
				"new.end_date > new.next_due_date",
			);
			expect(checkDefects(planted, m2)).toEqual([
				"the ended-rule refusal appears 0 times",
			]);
		});

		it("a check that changes more than the ended-rule refusal", () => {
			const planted = plant(
				"raise exception 'Access denied'\n      using errcode = '42501',\n        detail = 'property_id must reference a property owned by the rule owner",
				"raise exception 'Access denied'\n      using errcode = '42502',\n        detail = 'property_id must reference a property owned by the rule owner",
			);
			expect(checkDefects(planted, m2)).toEqual([
				"the body is not M2's plus the ended-rule refusal",
			]);
		});

		it("a check whose ended-rule refusal follows the vanished-property return", () => {
			const body = fn(m5, "expense_recurrences_check").body;
			const block = body.match(
				/\n {4}if new\.active\n(?:[^\n]*\n){6} {4}end if;\n/,
			)?.[0];
			expect(block).toBeDefined();
			const moved = body
				.replace(block as string, "\n")
				.replace(
					/(\n {2}end if;\n\n {2}if not exists)/,
					`${block as string}$1`,
				);
			expect(moved).not.toBe(body);
			expect(checkDefects(m5.replace(body, moved), m2)).toEqual([
				"the ended-rule refusal is not in the UPDATE branch before the vanished-property return",
			]);
		});

		it("a properties trigger that fires on every status change", () => {
			const planted = plant(
				"when (new.status = 'inactive' and old.status is distinct from 'inactive')",
				"when (old.status is distinct from new.status)",
			);
			expect(propertyDefects(planted)).toEqual([
				"the properties trigger does not fire on the soft delete only",
			]);
		});

		it("a migration that leaves rules live on soft-deleted properties", () => {
			const planted = plant(
				/\nupdate public\.expense_recurrences r\n {3}set active = false\n {2}from public\.properties p\n[^;]*;/,
				"",
			);
			expect(propertyDefects(planted)).toEqual([
				"rules already on a soft-deleted property are not stopped",
			]);
		});

		it("a trigger function left executable by anon", () => {
			const planted = plant(
				"revoke all on function public.stop_expense_recurrences_on_property_delete() from public, anon, authenticated;",
				"revoke all on function public.stop_expense_recurrences_on_property_delete() from public, authenticated;",
			);
			expect(grantDefects(planted)).toEqual([
				"public.stop_expense_recurrences_on_property_delete(): not revoked from public, anon, authenticated",
			]);
		});

		it("a migration that restates the generator's grant", () => {
			const planted = `${m5}\ngrant execute on function public.generate_recurring_expenses() to service_role;\n`;
			expect(grantDefects(planted)).toEqual([
				"grants EXECUTE on a function",
				"generate_recurring_expenses: restates its ACL (CREATE OR REPLACE keeps it)",
			]);
		});
	});
});
