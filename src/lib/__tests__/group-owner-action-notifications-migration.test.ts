/**
 * Migration *_group_owner_action_notifications (LEFT-04): what the live
 * behaviour test (tests/integration/rls/notifications.rls.test.ts) can't see.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const MIGRATIONS = join(process.cwd(), "supabase/migrations");
const files = readdirSync(MIGRATIONS).filter((f) =>
	f.endsWith("_group_owner_action_notifications.sql"),
);
const sql = readFileSync(join(MIGRATIONS, files[0] ?? ""), "utf8");

describe("grouped notifications for an owner's own actions", () => {
	it("adds the column to the archive too, which copies whole rows", () => {
		expect(files).toHaveLength(1);
		for (const table of ["notifications", "notifications_archive"]) {
			expect(sql).toMatch(
				new RegExp(
					`alter table public\\.${table}\\n\\s+add column if not exists group_entity_ids uuid\\[\\];`,
				),
			);
		}
	});

	it("groups only in the owner's own session, so a tenant's signature never joins", () => {
		expect(sql).toContain("and (select auth.uid()) = p_user_id then");
		const grouped = [...sql.matchAll(/^ {4}when '(\w+)' then$/gm)].map(
			(match) => match[1],
		);
		expect(grouped).toEqual([
			"maintenance_created",
			"maintenance_status",
			"lease_executed",
		]);
	});

	it("links a group to a list page that exists", () => {
		const urls = [...sql.matchAll(/v_group_url := '(.+)';/g)].map(
			(match) => match[1],
		);
		expect(urls).toHaveLength(3);
		for (const url of urls) {
			const page = join(process.cwd(), `src/app/(owner)${url}/page.tsx`);
			expect(existsSync(page), page).toBe(true);
		}
	});
});
