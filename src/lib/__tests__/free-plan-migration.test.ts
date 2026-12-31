/**
 * The Free plan migration (`*_free_plan.sql`), read as text and held to the
 * app: the limits of `PRICING_PLANS.FREE`, the statuses the proxy admits, and
 * the four replaced functions, which are the last ones with Free added and
 * nothing else changed. `scripts/migration-replay-subscription-write-guard.sql`
 * runs the rules themselves in CI.
 *
 * The file is found by suffix, not version: it is renamed to its production
 * version after the apply.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { PRICING_PLANS } from "#config/pricing";
import { PROXY_ADMITTED_SUBSCRIPTION_STATUSES } from "#lib/routes/private-routes";

const MIGRATIONS = join(process.cwd(), "supabase/migrations");
const files = readdirSync(MIGRATIONS)
	.filter((file) => file.endsWith(".sql"))
	.sort();
const free = files.find((file) => file.endsWith("_free_plan.sql")) ?? "";
// Fixed file names in the repo's own migrations folder.
// nosemgrep: AIK_ts_generic_path_traversal
const read = (file: string) => readFileSync(join(MIGRATIONS, file), "utf8");
const FREE_SQL = read(free);

/** A function's body, without comments, its whitespace collapsed. */
function body(sql: string, name: string): string {
	const start = sql.search(
		new RegExp(`create (?:or replace )?function public\\.${name}\\s*\\(`, "i"),
	);
	if (start < 0) return "";
	const quote = /\$\w*\$/.exec(sql.slice(start));
	const open = start + (quote?.index ?? 0) + (quote?.[0].length ?? 0);
	return sql
		.slice(open, sql.indexOf(quote?.[0] ?? "", open))
		.replace(/--[^\n]*/g, "")
		.replace(/\s+/g, " ")
		.trim();
}

/** The body the last migration before this one gave the function. */
function before(name: string): string {
	return (
		files
			.filter((file) => file < free)
			.map((file) => body(read(file), name))
			.filter((found) => found !== "")
			.at(-1) ?? ""
	);
}

describe("the Free plan migration", () => {
	it("moves an owner the plan's limits hold, and reads the same limits back", () => {
		const { properties, units } = PRICING_PLANS["FREE"]?.limits ?? {};
		expect(
			[...body(FREE_SQL, "owner_fits_free_plan").matchAll(/\) <= (\d+)/g)].map(
				(found) => Number(found[1]),
			),
		).toEqual([properties, units]);
		expect(body(FREE_SQL, "get_user_plan_limits")).toContain(
			`when v_status = 'free' then v_props_limit := ${properties}; v_units_limit := ${units};`,
		);
	});

	it("admits the statuses the proxy admits", () => {
		const list = [...PROXY_ADMITTED_SUBSCRIPTION_STATUSES]
			.map((status) => `'${status}'`)
			.join(", ");
		expect(body(FREE_SQL, "owner_plan_admits")).toContain(
			`u.subscription_status in (${list})`,
		);
	});

	it.each([
		["owner_plan_admits", ", 'free'"],
		["claim_owner_digests", ", 'free'"],
		["anonymize_deleted_user", ", 'free'"],
		[
			"get_user_plan_limits",
			"when v_status = 'free' then v_props_limit := 3; v_units_limit := 3; ",
		],
	])("changes %s only by adding Free", (name, added) => {
		const now = body(FREE_SQL, name);
		expect(now.split(added)).toHaveLength(2);
		expect(now.replace(added, "")).toBe(before(name));
	});

	it("lets nobody call the two new functions", () => {
		for (const name of [
			"owner_fits_free_plan(uuid)",
			"move_ended_plan_to_free()",
		])
			expect(FREE_SQL).toContain(
				`revoke all on function public.${name} from public, anon, authenticated, service_role;`,
			);
	});
});
