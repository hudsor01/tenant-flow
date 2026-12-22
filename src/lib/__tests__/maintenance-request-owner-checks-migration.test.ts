/**
 * Migration *_maintenance_request_owner_checks: a maintenance request's unit
 * and tenant belong to its owner on INSERT (policy) and UPDATE (trigger).
 * Behavior is covered by
 * tests/integration/rls/maintenance-fk-ownership.rls.test.ts; this pins the
 * parts that file cannot see.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const MIGRATIONS = join(process.cwd(), "supabase/migrations");
const NAME = "_maintenance_request_owner_checks";

function sqlBySuffix(dir: string, suffix: string): string {
	const matches = readdirSync(dir).filter((f) => f.endsWith(suffix));
	expect(matches, suffix).toHaveLength(1);
	return readFileSync(join(dir, matches[0] ?? ""), "utf8")
		.replace(/--.*$/gm, "")
		.replace(/\s+/g, " ");
}

const up = sqlBySuffix(MIGRATIONS, `${NAME}.sql`);
const down = sqlBySuffix(join(MIGRATIONS, "rollbacks"), `${NAME}.rollback.sql`);

describe("maintenance request owner checks migration", () => {
	it("checks a unit or tenant only when it changes, so older rows stay editable", () => {
		expect(up).toContain("if new.unit_id is distinct from old.unit_id and");
		expect(up).toContain("if new.tenant_id is distinct from old.tenant_id and");
		expect(up).not.toContain("maintenance_requests_update_owner");
	});

	it("pins an empty search_path and lets no API role call the guard", () => {
		expect(up).toContain("security definer set search_path = ''");
		expect(up).toContain(
			"revoke all on function public.reject_cross_owner_maintenance_fk() from public, anon, authenticated;",
		);
	});

	it("rolls back to the unit-only INSERT policy and no guard", () => {
		expect(down).toContain(
			"drop function if exists public.reject_cross_owner_maintenance_fk();",
		);
		expect(down).toContain("select u.id from public.units u");
		expect(down).not.toContain("public.tenants");
	});
});
