/**
 * get_collection_rate counts only leases that track rent (migration
 * *_collection_rate_tracked_leases, dashboard audit 2026-12-12).
 *
 * The change is one filter on `scheduled`: the newest body must equal the
 * one it replaces (20261203010229, *_owner_local_dates_ledger_and_jobs) with
 * exactly the two ledger_start_date lines added, so the guard, the month
 * bounds, `collected` and the rate formula cannot drift with it.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const MIGRATIONS = join(process.cwd(), "supabase/migrations");

function migration(suffix: string): string {
	const matches = readdirSync(MIGRATIONS).filter((f) => f.endsWith(suffix));
	expect(matches).toHaveLength(1);
	return readFileSync(join(MIGRATIONS, matches[0] ?? ""), "utf8");
}

function body(sql: string): string[] {
	const match =
		/function public\.get_collection_rate\([^)]*\)[\s\S]*?\$function\$([\s\S]*?)\$function\$/.exec(
			sql,
		);
	expect(match).not.toBeNull();
	return (match?.[1] ?? "")
		.split("\n")
		.map((line) => line.trim())
		.filter((line) => line.length > 0 && !line.startsWith("--"));
}

const ADDED = [
	"and l.ledger_start_date is not null",
	"and l.ledger_start_date <= (p_month + interval '1 month' - interval '1 day')::date",
];

describe("get_collection_rate over rent-tracked leases", () => {
	const before = body(migration("_owner_local_dates_ledger_and_jobs.sql"));
	const after = body(migration("_collection_rate_tracked_leases.sql"));

	it("adds only the tracking filter to the body it replaces", () => {
		expect(after.filter((line) => !ADDED.includes(line))).toEqual(before);
		for (const line of ADDED) expect(after).toContain(line);
	});

	it("filters scheduled, never collected", () => {
		const schedStart = after.indexOf("with sched as (");
		const collStart = after.indexOf("coll as (");
		for (const line of ADDED) {
			const at = after.indexOf(line);
			expect(at).toBeGreaterThan(schedStart);
			expect(at).toBeLessThan(collStart);
		}
	});

	it("keeps the signature, so CREATE OR REPLACE keeps its grants", () => {
		const sql = migration("_collection_rate_tracked_leases.sql");
		expect(sql).toContain(
			"create or replace function public.get_collection_rate(p_user_id uuid, p_month date default null, p_today date default current_date)",
		);
		expect(sql).toContain(
			"returns TABLE(scheduled numeric, collected numeric, rate numeric)",
		);
		expect(sql).not.toMatch(/drop function/i);
	});
});
