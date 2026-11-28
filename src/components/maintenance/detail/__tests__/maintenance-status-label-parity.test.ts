/**
 * The database names a maintenance status as the app does (QA B-10).
 *
 * maintenance_status_label(text) (migration *_maintenance_status_notification_label)
 * writes the label into each status-change notification and activity row
 * (`<title> is now <Label>`), and the request's timeline reads the label back
 * out of the activity row against STATUS_CONFIG. A label that differs on
 * either side would print one way in notifications and lose the timeline's
 * status. The files are found by name, not version, so renaming a migration to
 * its production version keeps this test pointed at it.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { maintenanceStatusSchema } from "#lib/validation/maintenance";
import { STATUS_CONFIG } from "../maintenance-utils";

const MIGRATIONS = join(process.cwd(), "supabase/migrations");

function migration(suffix: string): string {
	const matches = readdirSync(MIGRATIONS).filter((f) => f.endsWith(suffix));
	expect(matches).toHaveLength(1);
	return readFileSync(join(MIGRATIONS, matches[0] ?? ""), "utf8");
}

describe("maintenance_status_label", () => {
	const sql = migration("_maintenance_status_notification_label.sql");
	const body =
		/function public\.maintenance_status_label\(p_status text\)[\s\S]*?\$function\$([\s\S]*?)\$function\$/.exec(
			sql,
		)?.[1] ?? "";
	const pairs = [...body.matchAll(/when '([a-z_]+)' then '([^']+)'/g)].map(
		(m) => [m[1] ?? "", m[2] ?? ""] as const,
	);

	it("maps every status the CHECK allows, once", () => {
		expect(pairs.map(([value]) => value).sort()).toEqual(
			[...maintenanceStatusSchema.options].sort(),
		);
	});

	it("gives each the label STATUS_CONFIG shows", () => {
		for (const [value, label] of pairs) {
			const parsed = maintenanceStatusSchema.parse(value);
			expect(label).toBe(STATUS_CONFIG[parsed].label);
		}
	});

	it("is what the status notification and activity row say", () => {
		expect(sql).toContain(
			"coalesce(new.title, '') || ' is now ' || public.maintenance_status_label(new.status)",
		);
		const activity = migration("_maintenance_status_activity.sql");
		expect(activity).toContain(
			"coalesce(new.title, '') || ' is now ' || public.maintenance_status_label(new.status)",
		);
		expect(activity).toContain("'Maintenance status changed'");
	});
});
