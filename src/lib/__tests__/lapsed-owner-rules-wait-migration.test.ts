/**
 * The issue #1158 lapsed-owner migration (`*_lapsed_owner_rules_wait.sql`),
 * read as text. Phase 66.4's C-2 kept generating a lapsed owner's recurring
 * entries; the owner reversed it: a lapsed owner adds no records (B-01), so
 * their rules wait and catch up when the plan returns. owner_plan_admits is
 * the one plan check, owner_can_write() is it for the caller, and the
 * generator is production's with only that condition added.
 *
 * The file is found by suffix, not version: it is renamed to its production
 * version after the apply.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const MIGRATIONS = join(process.cwd(), "supabase/migrations");

function migration(suffix: string): string {
	const files = readdirSync(MIGRATIONS).filter((file) => file.endsWith(suffix));
	expect(files).toHaveLength(1);
	return readFileSync(join(MIGRATIONS, files[0] ?? ""), "utf8");
}

/** The SQL without its `--` comments, its whitespace collapsed. */
function code(sql: string): string {
	return sql
		.replace(/--[^\n]*/g, "")
		.replace(/\s+/g, " ")
		.trim();
}

/** A function's body (between its $function$ or $$ quotes) by its name. */
function body(sql: string, name: string): string {
	const start = sql.search(new RegExp(`function public\\.${name}\\(`, "i"));
	expect(start).toBeGreaterThan(-1);
	const quote = /\$function\$|\$\$/.exec(sql.slice(start));
	expect(quote).not.toBeNull();
	const open = start + (quote?.index ?? 0) + (quote?.[0].length ?? 0);
	const close = sql.indexOf(quote?.[0] ?? "", open);
	return sql.slice(open, close).trim();
}

const LIFECYCLE = code(migration("_expense_lifecycle_safety.sql"));
const PLAN = code(migration("_owner_writes_require_active_plan.sql"));
const FIX = code(migration("_lapsed_owner_rules_wait.sql"));

const WAIT = " and public.owner_plan_admits(r.owner_user_id)";

describe("issue #1158: a lapsed owner's recurring expenses wait", () => {
	it("checks any user's plan as owner_can_write checked the caller's", () => {
		expect(
			body(FIX, "owner_plan_admits").replace(
				"u.id = p_user_id",
				"u.id = (select auth.uid())",
			),
		).toBe(body(PLAN, "owner_can_write"));
		expect(body(FIX, "owner_can_write")).toBe(
			"select public.owner_plan_admits((select auth.uid()));",
		);
		expect(FIX).toContain(
			"revoke all on function public.owner_plan_admits(uuid) from public, anon, authenticated, service_role;",
		);
	});

	it("generates only for an owner whose plan admits them; otherwise production's generator", () => {
		const generator = body(FIX, "generate_recurring_expenses");
		expect(generator).toContain(
			`and p.status <> 'inactive'${WAIT} and not exists (`,
		);
		expect(generator.replace(WAIT, "")).toBe(
			body(LIFECYCLE, "generate_recurring_expenses"),
		);
		// Still no caller under pg_cron.
		expect(generator).not.toContain("auth.uid()");
		expect(FIX).toContain(
			"the rules of an owner whose plan has lapsed (owner_plan_admits",
		);
	});

	it("changes no table, policy or job, and keeps owner_can_write's grant", () => {
		expect(FIX).not.toMatch(
			/create table|alter table|create policy|drop policy|cron\.|grant /i,
		);
		expect(FIX).not.toMatch(/revoke all on function public\.owner_can_write/);
	});

	it("reports production's generator as generating for every owner (planted negative)", () => {
		expect(body(LIFECYCLE, "generate_recurring_expenses")).not.toContain(
			"owner_plan_admits",
		);
	});
});
