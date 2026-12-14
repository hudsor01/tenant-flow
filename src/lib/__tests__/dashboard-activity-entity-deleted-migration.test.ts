/**
 * get_dashboard_data_v2's activity rows carry entity_deleted (migration
 * *_dashboard_activity_entity_deleted, dashboard audit S12, 2026-12-13): a
 * row about a deleted lease, property or tenant, or a removed maintenance
 * request or document, is shown unlinked instead of opening a page that
 * renders as if nothing happened. The new body must equal the production
 * body it replaces (kept verbatim in its rollback) with only recent_activities
 * changed.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const MIGRATIONS = join(process.cwd(), "supabase/migrations");
const ROLLBACKS = join(MIGRATIONS, "rollbacks");
const NAME = "_dashboard_activity_entity_deleted";

function readBySuffix(dir: string, suffix: string): string {
	const matches = readdirSync(dir).filter((f) => f.endsWith(suffix));
	expect(matches, suffix).toHaveLength(1);
	return readFileSync(join(dir, matches[0] ?? ""), "utf8");
}

/** get_dashboard_data_v2's body lines, trimmed, blank and comment lines dropped. */
function body(sql: string): string[] {
	const match =
		/function public\.get_dashboard_data_v2\([^)]*\)[\s\S]*?\$function\$([\s\S]*?)\$function\$/i.exec(
			sql,
		);
	expect(match).not.toBeNull();
	return (match?.[1] ?? "")
		.split("\n")
		.map((line) => line.trim())
		.filter((line) => line.length > 0 && !line.startsWith("--"));
}

const after = readBySuffix(MIGRATIONS, `${NAME}.sql`);
const before = readBySuffix(ROLLBACKS, `${NAME}.rollback.sql`);

/** The recent_activities subquery the new body reads from. */
const DELETED_CASE = [
	"select ac.id, ac.title, ac.description, ac.activity_type, ac.entity_type,",
	"ac.entity_id, ac.user_id, ac.created_at,",
	"case",
	"when ac.entity_id is null then false",
	"when ac.entity_type = 'lease' then not exists (",
	"select 1 from leases x",
	"where x.id = ac.entity_id and x.owner_user_id = p_user_id",
	"and x.lease_status <> 'inactive')",
	"when ac.entity_type = 'property' then not exists (",
	"select 1 from properties x",
	"where x.id = ac.entity_id and x.owner_user_id = p_user_id",
	"and x.status <> 'inactive')",
	"when ac.entity_type = 'tenant' then not exists (",
	"select 1 from tenants x",
	"where x.id = ac.entity_id and x.owner_user_id = p_user_id",
	"and x.status <> 'inactive')",
	"when ac.entity_type in ('maintenance', 'maintenance_request') then not exists (",
	"select 1 from maintenance_requests x",
	"where x.id = ac.entity_id and x.owner_user_id = p_user_id)",
	"when ac.entity_type = 'document' then not exists (",
	"select 1 from documents x",
	"where x.id = ac.entity_id and x.owner_user_id = p_user_id)",
	"else false",
	"end as entity_deleted",
	"from activity ac",
	"where ac.user_id = p_user_id",
	"order by ac.created_at desc",
];

describe("activity rows say when their record is gone", () => {
	it("is the newest definition of get_dashboard_data_v2", () => {
		const newest = readdirSync(MIGRATIONS)
			.filter((f) => f.endsWith(".sql"))
			.sort()
			.filter((f) =>
				/create\s+or\s+replace\s+function\s+public\.get_dashboard_data_v2\(/i.test(
					readFileSync(join(MIGRATIONS, f), "utf8"),
				),
			)
			.at(-1);
		expect(newest).toMatch(new RegExp(`${NAME}\\.sql$`));
	});

	it("checks each record against the caller's own (no cross-owner oracle)", () => {
		const checks = body(after).filter((line) =>
			line.startsWith("where x.id = ac.entity_id"),
		);
		expect(checks).toHaveLength(5);
		for (const check of checks) {
			expect(check).toContain("x.owner_user_id = p_user_id");
		}
	});

	it("changes only recent_activities: entity_deleted out, computed per row", () => {
		const old = body(before);
		const expected = [...old];
		const created = expected.indexOf("'created_at', a.created_at");
		expect(created).toBeGreaterThan(-1);
		expected.splice(
			created,
			1,
			"'created_at', a.created_at,",
			"'entity_deleted', a.entity_deleted",
		);
		const select = expected.indexOf(
			"select id, title, description, activity_type, entity_type, entity_id, user_id, created_at",
		);
		expect(select).toBeGreaterThan(-1);
		expect(expected.slice(select + 1, select + 4)).toEqual([
			"from activity",
			"where user_id = p_user_id",
			"order by created_at desc",
		]);
		expected.splice(select, 4, ...DELETED_CASE);
		expect(body(after)).toEqual(expected);
	});
});
