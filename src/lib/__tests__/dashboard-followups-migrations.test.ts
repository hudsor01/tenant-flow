/**
 * The dashboard audit follow-up migrations (2026-12-13):
 *
 * - *_leases_set_updated_at: every lease UPDATE stamps updated_at.
 * - *_dashboard_ending_soon_and_started_rent: expiringSoon counts the
 *   dashboard's 60-day window from today, Reports' get_dashboard_stats counts
 *   only leases on counted units, and scheduled rent counts started leases.
 * - *_occupy_unit_when_lease_starts: a lease occupies its unit from its start
 *   date, and a nightly job occupies the units of leases that start.
 *
 * Each changed body must equal the production body it replaces (kept verbatim
 * in its rollback) with only the listed lines changed, so nothing else in
 * these long functions can drift.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const MIGRATIONS = join(process.cwd(), "supabase/migrations");
const ROLLBACKS = join(MIGRATIONS, "rollbacks");

const UPDATED_AT = "_leases_set_updated_at";
const DASHBOARD = "_dashboard_ending_soon_and_started_rent";
const OCCUPY = "_occupy_unit_when_lease_starts";

function readBySuffix(dir: string, suffix: string): string {
	const matches = readdirSync(dir).filter((f) => f.endsWith(suffix));
	expect(matches, suffix).toHaveLength(1);
	return readFileSync(join(dir, matches[0] ?? ""), "utf8");
}

const migration = (name: string) => readBySuffix(MIGRATIONS, `${name}.sql`);
const rollback = (name: string) =>
	readBySuffix(ROLLBACKS, `${name}.rollback.sql`);

/** A function's body lines: trimmed, with blank and comment lines dropped. */
function body(sql: string, fn: string): string[] {
	const match = new RegExp(
		`function public\\.${fn}\\([^)]*\\)[\\s\\S]*?\\$function\\$([\\s\\S]*?)\\$function\\$`,
		"i",
	).exec(sql);
	expect(match, fn).not.toBeNull();
	return (match?.[1] ?? "")
		.split("\n")
		.map((line) => line.trim())
		.filter((line) => line.length > 0 && !line.startsWith("--"));
}

/** The newest migration that creates `fn` holds its live body. */
function newestDefinition(fn: string): string {
	return (
		readdirSync(MIGRATIONS)
			.filter((f) => f.endsWith(".sql"))
			.sort()
			.filter((f) =>
				new RegExp(
					`create\\s+or\\s+replace\\s+function\\s+public\\.${fn}\\(`,
					"i",
				).test(readFileSync(join(MIGRATIONS, f), "utf8")),
			)
			.at(-1) ?? ""
	);
}

/** `before` with each `[old, new]` line swap applied exactly once. */
function swapped(
	before: string[],
	swaps: ReadonlyArray<readonly [string, readonly string[]]>,
): string[] {
	let lines = [...before];
	for (const [oldLine, newLines] of swaps) {
		expect(
			lines.filter((line) => line === oldLine),
			oldLine,
		).toHaveLength(1);
		const at = lines.indexOf(oldLine);
		lines = [...lines.slice(0, at), ...newLines, ...lines.slice(at + 1)];
	}
	return lines;
}

describe("leases stamp updated_at on every write", () => {
	it("runs set_updated_at before each update, and the rollback drops it", () => {
		const sql = migration(UPDATED_AT);
		expect(sql).toMatch(
			/create trigger set_leases_updated_at\s+before update on public\.leases\s+for each row\s+execute function public\.set_updated_at\(\);/,
		);
		expect(rollback(UPDATED_AT)).toContain(
			"drop trigger if exists set_leases_updated_at on public.leases;",
		);
	});
});

describe("ending soon is 60 days and scheduled rent counts started leases", () => {
	const after = migration(DASHBOARD);
	const before = rollback(DASHBOARD);

	// get_dashboard_data_v2 is superseded by *_dashboard_activity_entity_deleted,
	// whose test pins that body as this one plus entity_deleted.
	it.each(["get_dashboard_stats", "get_lease_stats"])(
		"is the newest definition of %s",
		(fn) => {
			expect(newestDefinition(fn)).toMatch(new RegExp(`${DASHBOARD}\\.sql$`));
		},
	);

	it("changes only the window and the rent rule in get_dashboard_data_v2", () => {
		expect(body(after, "get_dashboard_data_v2")).toEqual(
			swapped(body(before, "get_dashboard_data_v2"), [
				[
					"count(*) filter (where end_date <= v_today + interval '30 days')::int as expiring_soon,",
					[
						"count(*) filter (where end_date between v_today and v_today + 60)::int as expiring_soon,",
					],
				],
				[
					"coalesce(sum(rent_amount), 0)                                     as monthly_revenue",
					[
						"coalesce(sum(rent_amount) filter (where start_date <= v_today), 0) as monthly_revenue",
					],
				],
				[
					"left join active_leases l on l.unit_id = u.id",
					[
						"left join active_leases l on l.unit_id = u.id and l.start_date <= v_today",
					],
				],
			]),
		);
	});

	it("counts only leases on counted units in get_dashboard_stats, 60 days, started rent", () => {
		expect(body(after, "get_dashboard_stats")).toEqual(
			swapped(body(before, "get_dashboard_stats"), [
				["l.end_date", ["l.start_date,", "l.end_date"]],
				[
					"FROM leases l",
					["FROM leases l", "JOIN units u ON u.id = l.unit_id"],
				],
				[
					"AND l.lease_status = 'active'",
					[
						"AND l.lease_status = 'active'",
						"AND u.status <> 'inactive'",
						"AND u.property_id IN (SELECT id FROM owner_properties)",
					],
				],
				[
					"COUNT(*) FILTER (WHERE end_date <= v_today + INTERVAL '30 days')::int         AS expiring_soon,",
					[
						"COUNT(*) FILTER (WHERE end_date BETWEEN v_today AND v_today + 60)::int        AS expiring_soon,",
					],
				],
				[
					"COALESCE(SUM(rent_amount), 0)                                                      AS monthly_revenue",
					[
						"COALESCE(SUM(rent_amount) FILTER (WHERE start_date <= v_today), 0)               AS monthly_revenue",
					],
				],
			]),
		);
	});

	it("moves get_lease_stats' expiringLeases to 60 days and nothing else", () => {
		expect(body(after, "get_lease_stats")).toEqual(
			swapped(body(before, "get_lease_stats"), [
				[
					"and end_date between v_today and v_today + 30",
					["and end_date between v_today and v_today + 60"],
				],
			]),
		);
	});
});

describe("a unit is occupied from its lease's start date", () => {
	const after = migration(OCCUPY);
	const before = rollback(OCCUPY);

	it("keeps its rules in the newest definition, which only adds turnovers", () => {
		expect(newestDefinition("sync_unit_status_from_lease")).toMatch(
			/_unit_turnovers\.sql$/,
		);
		expect(
			body(migration("unit_turnovers"), "sync_unit_status_from_lease"),
		).toEqual(
			swapped(body(after, "sync_unit_status_from_lease"), [
				[
					"update public.units set status = 'available'",
					[
						"update public.units set status = case when exists (",
						"select 1 from public.unit_turnovers",
						"where lease_id = new.id and ready_at is null",
						") then 'maintenance' else 'available' end",
					],
				],
			]),
		);
	});

	it("occupies on activation only once started, and frees unless a started lease holds it", () => {
		expect(body(after, "sync_unit_status_from_lease")).toEqual(
			swapped(body(before, "sync_unit_status_from_lease"), [
				[
					"if new.lease_status = 'active' and (old is null or old.lease_status != 'active') then",
					[
						"if new.lease_status = 'active' and (old is null or old.lease_status != 'active')",
						"and new.start_date <= current_date then",
					],
				],
				[
					"and lease_status = 'active'",
					["and lease_status = 'active'", "and start_date <= current_date"],
				],
			]),
		);
	});

	it("occupies started leases' units nightly, from no client role", () => {
		const job = body(after, "occupy_units_for_started_leases");
		expect(job).toContain("set status = 'occupied'");
		expect(job).toContain("where u.status not in ('occupied', 'inactive')");
		expect(job).toContain("and l.lease_status = 'active'");
		expect(job).toContain(
			"and l.start_date between current_date - 2 and current_date",
		);
		expect(after).toMatch(/security definer\s+set search_path to 'public'/);
		expect(after).toContain(
			"revoke all on function public.occupy_units_for_started_leases() from public, anon, authenticated;",
		);
		expect(after).toMatch(
			/cron\.schedule\(\s*'occupy-started-lease-units',\s*'10 6 \* \* \*',\s*\$\$select public\.occupy_units_for_started_leases\(\)\$\$\s*\)/,
		);
	});

	it("rolls back to the trigger it replaced and removes the job", () => {
		const back = rollback(OCCUPY);
		expect(back).toContain(
			"select cron.unschedule('occupy-started-lease-units');",
		);
		expect(back).toContain(
			"drop function if exists public.occupy_units_for_started_leases();",
		);
		expect(body(back, "sync_unit_status_from_lease")).not.toContain(
			"and new.start_date <= current_date then",
		);
	});
});
