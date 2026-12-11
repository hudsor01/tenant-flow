/**
 * Migration M1 of phase 66.4 (`*_expenses_any_property_cost.sql`), read as
 * text (V-05).
 *
 * The SQL runs only in Postgres (the replay gate and the owner-gated apply),
 * so this pins the parts that would do harm if they drifted:
 * - D-05 order: the guard that aborts on an unattributable expense runs
 *   before any row of public.expenses changes; the backfill runs before
 *   owner_user_id becomes NOT NULL; the BEFORE trigger is created after the
 *   backfill, so the backfill never runs through it. A reordered file could
 *   write wrong owners or fail half-way on production rows.
 * - T-66.4-07: both new trigger functions are revoked from public, anon and
 *   authenticated and granted to no one, so neither is callable over RPC.
 * - T-66.4-09: the RESTRICTIVE expenses_insert_requires_active_plan policy is
 *   neither dropped nor altered (comments may name it).
 * - D-07: every policy the file creates keys on `(select auth.uid())`, never
 *   a bare `auth.uid()` (re-evaluated per row).
 * - Property hard delete: expenses_derive_and_check returns an UPDATE that
 *   keeps property_id unchecked when the property is gone, before its
 *   ownership check, so no write made during the delete can fail it with
 *   42501; an INSERT, or an UPDATE that changes property_id, is still
 *   checked. The replay's property-vanished-update case runs that write.
 * - The MCP apply decodes `\uXXXX` text, so the file stays pure ASCII.
 * Planted negatives prove the order check reports each reordering and the
 * vanished-property check each misplaced or widened return.
 *
 * The file is found by suffix, not version: plan 13 renames it to its
 * production version. A later migration that replaces M1's trigger or
 * policies needs its own guard; this one reads M1 only.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const MIGRATIONS = join(process.cwd(), "supabase/migrations");
const M1_SUFFIX = "_expenses_any_property_cost.sql";
const TRIGGER_FUNCTIONS = [
	"expenses_derive_and_check",
	"propagate_maintenance_unit_to_expenses",
] as const;
const POLICIES = [
	["expenses_select_owner", "select"],
	["expenses_insert_owner", "insert"],
	["expenses_update_owner", "update"],
	["expenses_delete_owner", "delete"],
] as const;

function migrationBySuffix(suffix: string): string {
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

/** The `$function$ ... $function$` body of `create function public.<name>()`. */
function functionBody(sql: string, name: string): string {
	const from = sql.indexOf(`create function public.${name}()`);
	const open = sql.indexOf("$function$", from);
	const close = sql.indexOf("$function$", open + 1);
	if (from === -1 || open === -1 || close === -1) {
		throw new Error(`${name}: no $function$ body`);
	}
	return sql.slice(open + "$function$".length, close);
}

/**
 * The vanished-property return: an UPDATE that keeps property_id, whose
 * property no longer exists, mid-cascade.
 */
const VANISHED_PROPERTY_RETURN =
	"if tg_op = 'update' then if new.property_id = old.property_id and not exists (select 1 from public.properties p where p.id = new.property_id) then return new; end if; end if;";

/**
 * Every defect in expenses_derive_and_check's vanished-property return
 * (comment-free, normalised body): it must exist once, gated on UPDATE and an
 * unchanged property_id, and come before the ownership check.
 */
function vanishedPropertyDefects(sql: string): string[] {
	const code = normalise(
		withoutComments(functionBody(sql, "expenses_derive_and_check")),
	).toLowerCase();
	const guardAt = code.indexOf(VANISHED_PROPERTY_RETURN);
	const ownershipAt = code.indexOf(
		"and p.owner_user_id = new.owner_user_id) then raise exception 'cannot record an expense on a property owned by a different account'",
	);
	if (ownershipAt === -1) return ["the ownership check is missing"];
	if (guardAt === -1) {
		return ["no vanished-property return on an update that keeps property_id"];
	}
	const defects: string[] = [];
	if (code.split(VANISHED_PROPERTY_RETURN).length - 1 !== 1) {
		defects.push("the vanished-property return appears more than once");
	}
	if (guardAt > ownershipAt) {
		defects.push("the vanished-property return follows the ownership check");
	}
	return defects;
}

function firstIndex(sql: string, pattern: RegExp): number {
	const m = sql.match(pattern);
	return m?.index ?? -1;
}

/**
 * Every D-05 ordering defect in `sql` (comment-free): the guard, the first
 * write to public.expenses, `owner_user_id set not null` and the trigger must
 * each exist and appear in that order.
 */
function orderDefects(sql: string): string[] {
	const text = withoutComments(sql).toLowerCase();
	const abort = text.indexOf("backfill aborted");
	const guard = abort === -1 ? -1 : text.lastIndexOf("do $$", abort);
	const write = firstIndex(
		text,
		/\b(update|insert\s+into|delete\s+from)\s+public\.expenses\b/,
	);
	const backfill = firstIndex(text, /\bupdate\s+public\.expenses\b/);
	const notNull = firstIndex(
		text,
		/alter\s+column\s+owner_user_id\s+set\s+not\s+null/,
	);
	const trigger = text.indexOf("create trigger trg_expenses_derive_and_check");

	const defects: string[] = [];
	if (guard === -1) defects.push("no guard block raising 'backfill aborted'");
	if (backfill === -1) defects.push("no backfill update of public.expenses");
	if (notNull === -1) defects.push("owner_user_id is never set not null");
	if (trigger === -1) defects.push("trg_expenses_derive_and_check is missing");
	if (defects.length > 0) return defects;

	if (write < guard) defects.push("an expenses row changes before the guard");
	if (notNull < backfill) defects.push("not null comes before the backfill");
	if (trigger < backfill)
		defects.push("the trigger exists before the backfill");
	if (trigger < notNull) defects.push("the trigger comes before not null");
	return defects;
}

const GUARD =
	"do $$ begin if 1 > 0 then raise exception 'backfill aborted: % expenses cannot be attributed', 1; end if; end $$;";
const BACKFILL = "update public.expenses e set category = 'repairs';";
const NOT_NULL =
	"alter table public.expenses alter column owner_user_id set not null;";
const TRIGGER =
	"create trigger trg_expenses_derive_and_check before insert or update on public.expenses for each row execute function public.expenses_derive_and_check();";

describe("the order check reports each reordering (negative controls)", () => {
	it("accepts guard, backfill, not null, trigger", () => {
		expect(
			orderDefects([GUARD, BACKFILL, NOT_NULL, TRIGGER].join("\n")),
		).toEqual([]);
	});

	it("reports the backfill before the guard", () => {
		expect(
			orderDefects([BACKFILL, GUARD, NOT_NULL, TRIGGER].join("\n")),
		).toEqual(["an expenses row changes before the guard"]);
	});

	it("reports not null before the backfill", () => {
		expect(
			orderDefects([GUARD, NOT_NULL, BACKFILL, TRIGGER].join("\n")),
		).toEqual(["not null comes before the backfill"]);
	});

	it("reports the trigger before the backfill", () => {
		expect(
			orderDefects([GUARD, TRIGGER, BACKFILL, NOT_NULL].join("\n")),
		).toEqual([
			"the trigger exists before the backfill",
			"the trigger comes before not null",
		]);
	});

	it("reports a missing guard, and a guard that exists only in a comment", () => {
		const body = [BACKFILL, NOT_NULL, TRIGGER].join("\n");
		expect(orderDefects(body)).toEqual([
			"no guard block raising 'backfill aborted'",
		]);
		expect(orderDefects(`-- ${GUARD}\n${body}`)).toEqual([
			"no guard block raising 'backfill aborted'",
		]);
	});
});

describe("M1 (_expenses_any_property_cost.sql)", () => {
	const sql = migrationBySuffix(M1_SUFFIX);
	const code = withoutComments(sql).toLowerCase();

	it("guards, backfills, sets not null and creates the trigger in that order", () => {
		expect(orderDefects(sql)).toEqual([]);
	});

	it.each(TRIGGER_FUNCTIONS)(
		"revokes %s from public, anon and authenticated and grants it to no one",
		(fn) => {
			expect(code).toMatch(
				new RegExp(
					`revoke\\s+all\\s+on\\s+function\\s+public\\.${fn}\\(\\)\\s+from\\s+public,\\s*anon,\\s*authenticated\\s*;`,
				),
			);
			expect(code).not.toMatch(new RegExp(`grant\\s[^;]*\\bpublic\\.${fn}\\b`));
		},
	);

	it("never touches expenses_insert_requires_active_plan", () => {
		expect(code).not.toContain("expenses_insert_requires_active_plan");
	});

	it("re-creates each owner policy on (select auth.uid()) and no other policy", () => {
		const created = [...code.matchAll(/create\s+policy\s+(\w+)\s[^;]*;/g)];
		expect(created.map((m) => m[1])).toEqual(POLICIES.map(([name]) => name));

		for (const [name, op] of POLICIES) {
			const stmt = created.find((m) => m[1] === name)?.[0] ?? "";
			expect(stmt).toMatch(
				new RegExp(
					`on\\s+public\\.expenses\\s+for\\s+${op}\\s+to\\s+authenticated\\b`,
				),
			);
			const predicates =
				(stmt.match(/\busing\s*\(/g)?.length ?? 0) +
				(stmt.match(/\bwith\s+check\s*\(/g)?.length ?? 0);
			const expected = op === "update" ? 2 : 1;
			expect(predicates, name).toBe(expected);
			expect(
				stmt.split("owner_user_id = (select auth.uid())").length - 1,
				name,
			).toBe(expected);
			expect(code).toMatch(
				new RegExp(
					`drop\\s+policy\\s+if\\s+exists\\s+${name}\\s+on\\s+public\\.expenses\\s*;`,
				),
			);
		}
	});

	it("reads auth.uid() only as (select auth.uid())", () => {
		const bare = code.split("auth.uid()").length - 1;
		const wrapped = code.split("(select auth.uid())").length - 1;
		expect(bare).toBeGreaterThan(0);
		expect(bare).toBe(wrapped);
	});

	it("lets a property hard delete update its expenses, and checks every other write", () => {
		expect(vanishedPropertyDefects(sql)).toEqual([]);
	});

	it("is pure ASCII", () => {
		const nonAscii = [...sql].filter((ch) => (ch.codePointAt(0) ?? 0) > 127);
		expect(nonAscii).toEqual([]);
	});

	describe("the vanished-property check reports each planted defect", () => {
		const body = functionBody(sql, "expenses_derive_and_check");
		const block = body.match(
			/\n\s*-- OLD is read only on UPDATE\.\n\s*if tg_op = 'UPDATE' then\n\s*if new\.property_id = old\.property_id\n[^\n]*\n\s*return new;\n\s*end if;\n\s*end if;\n/,
		)?.[0];

		function planted(next: string): string {
			expect(next).not.toBe(body);
			return sql.replace(body, next);
		}

		it("finds the return block it plants against", () => {
			expect(block).toBeDefined();
		});

		it("a trigger with no vanished-property return", () => {
			expect(
				vanishedPropertyDefects(planted(body.replace(block as string, "\n"))),
			).toEqual([
				"no vanished-property return on an update that keeps property_id",
			]);
		});

		it("a return that also skips an UPDATE moving the expense to another property", () => {
			const widened = body.replace(
				"if new.property_id = old.property_id\n       and ",
				"if ",
			);
			expect(vanishedPropertyDefects(planted(widened))).toEqual([
				"no vanished-property return on an update that keeps property_id",
			]);
		});

		it("a return that also skips an INSERT", () => {
			const insert = body.replace(
				"if tg_op = 'UPDATE' then\n    if new.property_id",
				"if tg_op in ('INSERT', 'UPDATE') then\n    if new.property_id",
			);
			expect(vanishedPropertyDefects(planted(insert))).toEqual([
				"no vanished-property return on an update that keeps property_id",
			]);
		});

		it("a return after the ownership check", () => {
			const moved = body
				.replace(block as string, "\n")
				.replace(/(\n\s*return new;\nend;)/, `${block as string}$1`);
			expect(vanishedPropertyDefects(planted(moved))).toEqual([
				"the vanished-property return follows the ownership check",
			]);
		});
	});
});
