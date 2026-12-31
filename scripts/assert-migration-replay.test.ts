/**
 * Exit-code controls for the replay gate's CLI.
 *
 * THE SWEEP DOES NOT REACH THIS FILE EITHER, and that is load-bearing: review
 * showed that changing `process.exit(1)` to `process.exit(0)` in `finish` makes
 * the replay gate report GREEN on a 246-of-348 replay while the mutation sweep
 * still reports a clean sweep. The assertions were
 * covered; the thing that turns an assertion into a verdict was not.
 *
 * Spawns the real CLI, because the exit code IS the contract with the workflow.
 */
import { spawnSync } from "node:child_process";
import { describe, expect, it } from "vitest";

const CLI = "scripts/assert-migration-replay.ts";

function run(
	args: readonly string[],
	stdin = "",
): { status: number; out: string } {
	const result = spawnSync("bun", [CLI, ...args], {
		cwd: process.cwd(),
		encoding: "utf8",
		input: stdin,
	});
	return {
		status: result.status ?? -1,
		out: `${result.stdout}${result.stderr}`,
	};
}

const CORRECT_CAST = [
	"e2e-admin@tenantflow.app|true|active|1",
	"e2e-owner-a@tenantflow.app|false|active|1",
	"e2e-owner-b@tenantflow.app|false|active|1",
].join("\n");

/** What the replay's billing-insights fixture printed (see the assertions' tests). */
const BILLING_LINE =
	'{"execute": {"anon": false, "service_role": true, "authenticated": true}, "owner_a": {"mrr": 2500, "churnRate": 0.00, "creditTotal": -100.00, "tenantCount": 2, "unpaidCount": 4, "unpaidTotal": 1185.50, "chargedTotal": 4225.50, "lateFeeTotal": 115.00, "openingTotal": 300.00, "totalRevenue": 30000, "collectedTotal": 3440.00, "rentChargedTotal": 3500.00, "creditBalanceTotal": 400.00, "manualChargedTotal": 390.50, "lateFeeChargedTotal": 135.00}, "owner_b": {"mrr": 700, "churnRate": 0.00, "creditTotal": 0, "tenantCount": 1, "unpaidCount": 2, "unpaidTotal": 720.00, "chargedTotal": 720.00, "lateFeeTotal": 20.00, "openingTotal": 0, "totalRevenue": 8400, "collectedTotal": 0, "rentChargedTotal": 700.00, "creditBalanceTotal": 0, "manualChargedTotal": 0, "lateFeeChargedTotal": 20.00}, "owner_a_february": {"mrr": 2500, "churnRate": 0.00, "creditTotal": 0, "tenantCount": 2, "unpaidCount": 4, "unpaidTotal": 960.50, "chargedTotal": 1360.50, "lateFeeTotal": 110.00, "openingTotal": 0, "totalRevenue": 30000, "collectedTotal": 400.00, "rentChargedTotal": 1000.00, "creditBalanceTotal": 0, "manualChargedTotal": 250.50, "lateFeeChargedTotal": 110.00}, "owner_a_as_of_march": {"mrr": 2500, "churnRate": 0.00, "creditTotal": -100.00, "tenantCount": 2, "unpaidCount": 4, "unpaidTotal": 145.50, "chargedTotal": 4260.50, "lateFeeTotal": 150.00, "openingTotal": 300.00, "totalRevenue": 30000, "collectedTotal": 4515.00, "rentChargedTotal": 3500.00, "creditBalanceTotal": 400.00, "manualChargedTotal": 390.50, "lateFeeChargedTotal": 170.00}, "owner_a_as_of_january": {"mrr": 2500, "churnRate": 0.00, "creditTotal": 0, "tenantCount": 2, "unpaidCount": 1, "unpaidTotal": 360.00, "chargedTotal": 3000.00, "lateFeeTotal": 40.00, "openingTotal": 300.00, "totalRevenue": 30000, "collectedTotal": 3040.00, "rentChargedTotal": 2500.00, "creditBalanceTotal": 400.00, "manualChargedTotal": 140.00, "lateFeeChargedTotal": 60.00}, "guard_refuses_another_owner": true}';

/** What the replay's property-performance fixture printed, and printed against
 * production's body (see the assertions' tests). */
const PERFORMANCE_LINE_2026_11_02 =
	'{"today": "2026-11-02", "execute": {"anon": false, "service_role": true, "authenticated": true}, "owner_a_30d": [{"timeframe": "2026-10-03/2026-11-02", "net_income": -119.75, "property_id": "c1000000-0000-4000-8000-00000000a001", "property_name": "Alpha Court", "total_revenue": -79.75, "occupancy_rate": 50.00, "total_expenses": 40.00}, {"timeframe": "2026-10-03/2026-11-02", "net_income": 175.00, "property_id": "c1000000-0000-4000-8000-00000000a002", "property_name": "Beta House", "total_revenue": 200.00, "occupancy_rate": 100.00, "total_expenses": 25.00}, {"timeframe": "2026-10-03/2026-11-02", "net_income": 0, "property_id": "c1000000-0000-4000-8000-00000000a003", "property_name": "Delta Lot", "total_revenue": 0, "occupancy_rate": 0.00, "total_expenses": 0}], "owner_a_tie": {"table_total": 3833.50, "expense_total": 312.25, "table_expenses": 312.25, "collected_2024_end": 1044.00, "collected_2025_end": 4877.50}, "owner_b_tie": {"table_total": 1350.00, "expense_total": 10.00, "table_expenses": 10.00, "collected_2024_end": 55.00, "collected_2025_end": 1405.00}, "owner_a_default": [{"timeframe": "2026-10-03/2026-11-02", "net_income": -119.75, "property_id": "c1000000-0000-4000-8000-00000000a001", "property_name": "Alpha Court", "total_revenue": -79.75, "occupancy_rate": 50.00, "total_expenses": 40.00}, {"timeframe": "2026-10-03/2026-11-02", "net_income": 175.00, "property_id": "c1000000-0000-4000-8000-00000000a002", "property_name": "Beta House", "total_revenue": 200.00, "occupancy_rate": 100.00, "total_expenses": 25.00}, {"timeframe": "2026-10-03/2026-11-02", "net_income": 0, "property_id": "c1000000-0000-4000-8000-00000000a003", "property_name": "Delta Lot", "total_revenue": 0, "occupancy_rate": 0.00, "total_expenses": 0}], "owner_a_limit_1": [{"timeframe": "2025-01-01/2025-12-31", "net_income": 2550.25, "property_id": "c1000000-0000-4000-8000-00000000a001", "property_name": "Alpha Court", "total_revenue": 2750.50, "occupancy_rate": 50.00, "total_expenses": 200.25}], "owner_a_tax_2025": [{"timeframe": "2025-01-01/2025-12-31", "net_income": 2550.25, "property_id": "c1000000-0000-4000-8000-00000000a001", "property_name": "Alpha Court", "total_revenue": 2750.50, "occupancy_rate": 50.00, "total_expenses": 200.25}, {"timeframe": "2025-01-01/2025-12-31", "net_income": 650.00, "property_id": "c1000000-0000-4000-8000-00000000a002", "property_name": "Beta House", "total_revenue": 750.00, "occupancy_rate": 100.00, "total_expenses": 100.00}, {"timeframe": "2025-01-01/2025-12-31", "net_income": 0, "property_id": "c1000000-0000-4000-8000-00000000a003", "property_name": "Delta Lot", "total_revenue": 0, "occupancy_rate": 0.00, "total_expenses": 0}, {"timeframe": "2025-01-01/2025-12-31", "net_income": -12.00, "property_id": "c1000000-0000-4000-8000-00000000a005", "property_name": "Echo Barn", "total_revenue": 0, "occupancy_rate": 0.00, "total_expenses": 12.00}, {"timeframe": "2025-01-01/2025-12-31", "net_income": 333.00, "property_id": "c1000000-0000-4000-8000-00000000a004", "property_name": "Gamma Flats", "total_revenue": 333.00, "occupancy_rate": 100.00, "total_expenses": 0}], "owner_b_tax_2025": [{"timeframe": "2025-01-01/2025-12-31", "net_income": 690.00, "property_id": "c1000000-0000-4000-8000-00000000b001", "property_name": "Bravo Place", "total_revenue": 700.00, "occupancy_rate": 100.00, "total_expenses": 10.00}, {"timeframe": "2025-01-01/2025-12-31", "net_income": 650.00, "property_id": "c1000000-0000-4000-8000-00000000b002", "property_name": "Cedar Row", "total_revenue": 650.00, "occupancy_rate": 100.00, "total_expenses": 0}], "owner_a_beta_2025": [{"timeframe": "2025-01-01/2025-12-31", "net_income": 650.00, "property_id": "c1000000-0000-4000-8000-00000000a002", "property_name": "Beta House", "total_revenue": 750.00, "occupancy_rate": 100.00, "total_expenses": 100.00}], "owner_c_all_count": 101, "owner_c_last_name": "Lot 101", "owner_c_limit_5_count": 5, "execute_ledger_helpers": {"public.rent_ledger_leases(uuid)": {"anon": false, "service_role": true, "authenticated": true}, "public.rent_ledger_receipts(uuid)": {"anon": false, "service_role": true, "authenticated": true}}, "backwards_range_sqlstate": "22023", "guard_refuses_another_owner": true}';
/** The keyset cases it prints since 20261208125834 (the assertions' tests). */
const KEYSET_PAGES_2026_12_08 =
	'{"owner_c_keyset_1": {"rows": 101, "calls": 102, "distinct": 101, "last_page": 1, "in_id_order": true, "largest_page": 1, "every_property_once": true}, "owner_c_keyset_50": {"rows": 101, "calls": 4, "distinct": 101, "last_page": 1, "in_id_order": true, "largest_page": 50, "every_property_once": true}, "owner_a_keyset": {"rows": 5, "one_page_matches_default": true, "one_a_page_matches_default": true}, "keyset_cursor_without_keyset_sqlstate": "22023"}';
const PERFORMANCE_LINE = JSON.stringify({
	...JSON.parse(PERFORMANCE_LINE_2026_11_02),
	...JSON.parse(KEYSET_PAGES_2026_12_08),
});
const PRODUCTION_PERFORMANCE_LINE =
	'{"today": "2026-11-02", "execute": {"anon": true, "service_role": true, "authenticated": true}, "owner_a_30d": [{"timeframe": "30d", "net_income": -106.00, "property_id": "c1000000-0000-4000-8000-00000000a001", "property_name": "Alpha Court", "total_revenue": 0, "occupancy_rate": 50.00, "total_expenses": 106.00}, {"timeframe": "30d", "net_income": -25.00, "property_id": "c1000000-0000-4000-8000-00000000a002", "property_name": "Beta House", "total_revenue": 0, "occupancy_rate": 100.00, "total_expenses": 25.00}, {"timeframe": "30d", "net_income": 0, "property_id": "c1000000-0000-4000-8000-00000000a003", "property_name": "Delta Lot", "total_revenue": 0, "occupancy_rate": 0.00, "total_expenses": 0}], "owner_a_tie": {"table_total": 0, "expense_total": 312.25, "table_expenses": 131.00, "collected_2024_end": 1044.00, "collected_2025_end": 4877.50}, "owner_b_tie": {"table_total": 0, "expense_total": 10.00, "table_expenses": 0, "collected_2024_end": 55.00, "collected_2025_end": 1405.00}, "owner_a_default": [{"timeframe": "30d", "net_income": -106.00, "property_id": "c1000000-0000-4000-8000-00000000a001", "property_name": "Alpha Court", "total_revenue": 0, "occupancy_rate": 50.00, "total_expenses": 106.00}, {"timeframe": "30d", "net_income": -25.00, "property_id": "c1000000-0000-4000-8000-00000000a002", "property_name": "Beta House", "total_revenue": 0, "occupancy_rate": 100.00, "total_expenses": 25.00}, {"timeframe": "30d", "net_income": 0, "property_id": "c1000000-0000-4000-8000-00000000a003", "property_name": "Delta Lot", "total_revenue": 0, "occupancy_rate": 0.00, "total_expenses": 0}], "owner_a_limit_1": [{"timeframe": "2025-01-01..2025-12-31", "net_income": -106.00, "property_id": "c1000000-0000-4000-8000-00000000a001", "property_name": "Alpha Court", "total_revenue": 0, "occupancy_rate": 50.00, "total_expenses": 106.00}], "owner_a_tax_2025": [{"timeframe": "2025-01-01..2025-12-31", "net_income": -106.00, "property_id": "c1000000-0000-4000-8000-00000000a001", "property_name": "Alpha Court", "total_revenue": 0, "occupancy_rate": 50.00, "total_expenses": 106.00}, {"timeframe": "2025-01-01..2025-12-31", "net_income": -25.00, "property_id": "c1000000-0000-4000-8000-00000000a002", "property_name": "Beta House", "total_revenue": 0, "occupancy_rate": 100.00, "total_expenses": 25.00}, {"timeframe": "2025-01-01..2025-12-31", "net_income": 0, "property_id": "c1000000-0000-4000-8000-00000000a003", "property_name": "Delta Lot", "total_revenue": 0, "occupancy_rate": 0.00, "total_expenses": 0}], "owner_b_tax_2025": [{"timeframe": "2025-01-01..2025-12-31", "net_income": 0, "property_id": "c1000000-0000-4000-8000-00000000b001", "property_name": "Bravo Place", "total_revenue": 0, "occupancy_rate": 100.00, "total_expenses": 0}, {"timeframe": "2025-01-01..2025-12-31", "net_income": 0, "property_id": "c1000000-0000-4000-8000-00000000b002", "property_name": "Cedar Row", "total_revenue": 0, "occupancy_rate": 100.00, "total_expenses": 0}], "owner_a_beta_2025": [{"timeframe": "2025-01-01..2025-12-31", "net_income": -25.00, "property_id": "c1000000-0000-4000-8000-00000000a002", "property_name": "Beta House", "total_revenue": 0, "occupancy_rate": 100.00, "total_expenses": 25.00}], "owner_c_all_count": 100, "owner_c_last_name": "Lot 100", "owner_c_limit_5_count": 5, "execute_ledger_helpers": {"public.rent_ledger_leases(uuid)": {"anon": false, "service_role": true, "authenticated": true}, "public.rent_ledger_receipts(uuid)": {"anon": false, "service_role": true, "authenticated": true}}, "backwards_range_sqlstate": null, "guard_refuses_another_owner": true}';

/** What the replay's owner-figures fixture printed, and printed against
 * production's six bodies (see the assertions' tests). 66.3.1 renamed the
 * `execute` keys to the new `(…, date)` signatures by hand, so their order is
 * no longer the jsonb order Postgres prints; the values are the recorded ones,
 * except the expense categories and owner C's year to date, which 66.4 moved
 * from vendor names to category slugs by hand, and occupancy_series_a and
 * position_a_months, which _occupancy_trends_calendar_months replaced with the
 * new body's and the month-end helper's output (see the assertions' tests). */
const FIGURES_LINE =
	'{"today": "2026-11-02", "execute": {"public.get_dashboard_stats(uuid,date)": {"anon": false, "service_role": true, "authenticated": true}, "public.get_dashboard_data_v2(uuid,date)": {"anon": false, "service_role": true, "authenticated": true}, "public.get_maintenance_analytics(uuid,date)": {"anon": false, "service_role": true, "authenticated": true}, "public.dashboard_lease_position(uuid,date)": {"anon": false, "service_role": true, "authenticated": true}, "public.get_expense_summary(uuid,date,date,date)": {"anon": false, "service_role": true, "authenticated": true}, "public.get_financial_overview(uuid,date,date,date)": {"anon": false, "service_role": true, "authenticated": true}, "public.get_occupancy_trends_optimized(uuid,integer,date)": {"anon": false, "service_role": true, "authenticated": true}}, "maintenance_a": {"total_cost": 790.50, "average_cost": 197.63, "monthly_cost": [{"cost": 0, "month": "2025-12"}, {"cost": 0, "month": "2026-01"}, {"cost": 0, "month": "2026-02"}, {"cost": 0, "month": "2026-03"}, {"cost": 0, "month": "2026-04"}, {"cost": 0, "month": "2026-05"}, {"cost": 0, "month": "2026-06"}, {"cost": 0, "month": "2026-07"}, {"cost": 0, "month": "2026-08"}, {"cost": 250.50, "month": "2026-09"}, {"cost": 110.00, "month": "2026-10"}, {"cost": 30.00, "month": "2026-11"}], "trendsOverTime": [{"month": "2025-12", "pending": 1, "completed": 0, "avg_resolution_hours": null}, {"month": "2026-01", "pending": 1, "completed": 0, "avg_resolution_hours": null}, {"month": "2026-02", "pending": 1, "completed": 0, "avg_resolution_hours": null}, {"month": "2026-03", "pending": 1, "completed": 0, "avg_resolution_hours": null}, {"month": "2026-04", "pending": 1, "completed": 0, "avg_resolution_hours": null}, {"month": "2026-05", "pending": 1, "completed": 0, "avg_resolution_hours": null}, {"month": "2026-06", "pending": 1, "completed": 0, "avg_resolution_hours": null}, {"month": "2026-07", "pending": 2, "completed": 0, "avg_resolution_hours": null}, {"month": "2026-08", "pending": 4, "completed": 0, "avg_resolution_hours": null}, {"month": "2026-09", "pending": 4, "completed": 1, "avg_resolution_hours": 48.33}, {"month": "2026-10", "pending": 4, "completed": 1, "avg_resolution_hours": 1406.00}, {"month": "2026-11", "pending": 3, "completed": 1, "avg_resolution_hours": 734.00}], "costed_requests": 4, "vendor_performance": [{"jobs": 1, "total_spend": 400.00, "vendor_name": "Roof Co"}, {"jobs": 2, "total_spend": 260.50, "vendor_name": "Plumber"}, {"jobs": 1, "total_spend": 100.00, "vendor_name": "Heat Co"}, {"jobs": 1, "total_spend": 30.00, "vendor_name": null}]}, "dashboard_v2_a": {"units": {"total": 4, "vacant": 2, "occupied": 2, "available": 2, "averageRent": 900.0000000000000000, "maintenance": 0, "occupancyRate": 50.00, "occupancyChange": -25.00, "totalActualRent": 2200, "totalPotentialRent": 3600, "occupancyChangeWindow": "2026-10-03/2026-11-02"}, "revenue": {"growth": -25.26, "yearly": 26400, "monthly": 2200, "growthWindow": "2026-10-03/2026-11-02"}, "time_series": {"occupancy_rate": [{"date": "2026-10-04", "value": 100.00}, {"date": "2026-10-05", "value": 100.00}, {"date": "2026-10-06", "value": 100.00}, {"date": "2026-10-07", "value": 100.00}, {"date": "2026-10-08", "value": 100.00}, {"date": "2026-10-09", "value": 100.00}, {"date": "2026-10-10", "value": 100.00}, {"date": "2026-10-11", "value": 100.00}, {"date": "2026-10-12", "value": 100.00}, {"date": "2026-10-13", "value": 100.00}, {"date": "2026-10-14", "value": 75.00}, {"date": "2026-10-15", "value": 75.00}, {"date": "2026-10-16", "value": 75.00}, {"date": "2026-10-17", "value": 75.00}, {"date": "2026-10-18", "value": 75.00}, {"date": "2026-10-19", "value": 75.00}, {"date": "2026-10-20", "value": 75.00}, {"date": "2026-10-21", "value": 75.00}, {"date": "2026-10-22", "value": 75.00}, {"date": "2026-10-23", "value": 75.00}, {"date": "2026-10-24", "value": 50.00}, {"date": "2026-10-25", "value": 50.00}, {"date": "2026-10-26", "value": 50.00}, {"date": "2026-10-27", "value": 50.00}, {"date": "2026-10-28", "value": 50.00}, {"date": "2026-10-29", "value": 50.00}, {"date": "2026-10-30", "value": 50.00}, {"date": "2026-10-31", "value": 50.00}, {"date": "2026-11-01", "value": 50.00}, {"date": "2026-11-02", "value": 75.00}], "monthly_revenue": [{"date": "2026-10-04", "value": 3255}, {"date": "2026-10-05", "value": 2955}, {"date": "2026-10-06", "value": 2955}, {"date": "2026-10-07", "value": 2955}, {"date": "2026-10-08", "value": 2955}, {"date": "2026-10-09", "value": 2955}, {"date": "2026-10-10", "value": 2955}, {"date": "2026-10-11", "value": 2955}, {"date": "2026-10-12", "value": 2955}, {"date": "2026-10-13", "value": 2955}, {"date": "2026-10-14", "value": 2355}, {"date": "2026-10-15", "value": 2355}, {"date": "2026-10-16", "value": 2355}, {"date": "2026-10-17", "value": 2355}, {"date": "2026-10-18", "value": 2355}, {"date": "2026-10-19", "value": 2355}, {"date": "2026-10-20", "value": 2355}, {"date": "2026-10-21", "value": 2355}, {"date": "2026-10-22", "value": 2355}, {"date": "2026-10-23", "value": 2355}, {"date": "2026-10-24", "value": 1555}, {"date": "2026-10-25", "value": 1555}, {"date": "2026-10-26", "value": 1555}, {"date": "2026-10-27", "value": 1555}, {"date": "2026-10-28", "value": 2755}, {"date": "2026-10-29", "value": 2755}, {"date": "2026-10-30", "value": 2755}, {"date": "2026-10-31", "value": 3005}, {"date": "2026-11-01", "value": 3005}, {"date": "2026-11-02", "value": 2470}], "monthly_revenue_6mo": [{"month": "2026-06", "value": 2450}, {"month": "2026-07", "value": 3005}, {"month": "2026-08", "value": 3005}, {"month": "2026-09", "value": 3005}, {"month": "2026-10", "value": 3005}, {"month": "2026-11", "value": 2470}]}, "trend_revenue": {"trend": "down", "change": -835, "window": "2026-10-03/2026-11-02", "current": 2470, "previous": 3305, "percentChange": -25.26}, "trend_tenants": {"trend": "up", "change": 1, "window": "2026-10-03/2026-11-02", "current": 4, "previous": 3, "percentChange": 33.33}, "trend_occupancy": {"trend": "down", "change": -25.00, "window": "2026-10-03/2026-11-02", "current": 75.00, "previous": 100.00, "percentChange": -25.00}, "maintenance_open": 3, "trend_maintenance": {"trend": "down", "change": -1, "window": "2026-10-03/2026-11-02", "current": 3, "previous": 4, "percentChange": -25.00}, "property_open_maintenance": {"North Court": 3}}, "dashboard_v2_b": {"units": {"total": 1, "vacant": 0, "occupied": 1, "available": 0, "averageRent": 700.0000000000000000, "maintenance": 0, "occupancyRate": 100.00, "occupancyChange": 100.00, "totalActualRent": 700, "totalPotentialRent": 700, "occupancyChangeWindow": "2026-10-03/2026-11-02"}, "revenue": {"growth": null, "yearly": 8400, "monthly": 700, "growthWindow": "2026-10-03/2026-11-02"}, "trend_revenue": {"trend": "up", "change": 700, "window": "2026-10-03/2026-11-02", "current": 700, "previous": 0, "percentChange": null}, "trend_tenants": {"trend": "up", "change": 1, "window": "2026-10-03/2026-11-02", "current": 1, "previous": 0, "percentChange": null}, "trend_occupancy": {"trend": "up", "change": 100.00, "window": "2026-10-03/2026-11-02", "current": 100.00, "previous": 0.00, "percentChange": null}, "maintenance_open": 2, "trend_maintenance": {"trend": "up", "change": 1, "window": "2026-10-03/2026-11-02", "current": 2, "previous": 1, "percentChange": 100.00}, "property_open_maintenance": {"West Place": 2}}, "dashboard_v2_c": {"units": {"total": 3, "vacant": 2, "occupied": 1, "available": 2, "averageRent": 500.0000000000000000, "maintenance": 0, "occupancyRate": 33.33, "occupancyChange": 33.33, "totalActualRent": 500, "totalPotentialRent": 1500, "occupancyChangeWindow": "2026-10-03/2026-11-02"}, "revenue": {"growth": null, "yearly": 6000, "monthly": 500, "growthWindow": "2026-10-03/2026-11-02"}, "trend_revenue": {"trend": "up", "change": 500, "window": "2026-10-03/2026-11-02", "current": 500, "previous": 0, "percentChange": null}, "trend_occupancy": {"trend": "up", "change": 33.33, "window": "2026-10-03/2026-11-02", "current": 33.33, "previous": 0.00, "percentChange": null}}, "overview_b_2025": {"overview": {"net_income": 7251.00, "total_revenue": 8400, "total_expenses": 1149.00}, "lease_profitability": {"leases": [{"net": 600.00, "expenses": 100.00, "lease_id": "d4000000-0000-4000-8000-0000000000b2", "tenant_name": "Flo West", "unit_number": "W1", "property_name": "West Place", "rent_received": 700.00, "property_deleted": false}, {"net": 590.00, "expenses": 50.00, "lease_id": "d4000000-0000-4000-8000-0000000000b3", "tenant_name": "Hal West", "unit_number": "W1", "property_name": "West Place", "rent_received": 640.00, "property_deleted": false}], "window": "2025-01-01/2025-12-31"}}, "position_a_then": {"tenant_count": 3, "occupancy_rate": 100.00, "scheduled_rent": 3305}, "position_nobody": {"tenant_count": 0, "occupancy_rate": 0, "scheduled_rent": 0}, "position_a_today": {"tenant_count": 4, "occupancy_rate": 75.00, "scheduled_rent": 2470}, "dashboard_stats_a": {"units": {"total": 4, "vacant": 2, "occupied": 2, "available": 2, "averageRent": 900.0000000000000000, "maintenance": 0, "occupancyRate": 50.00, "occupancyChange": -25.00, "totalActualRent": 2200, "totalPotentialRent": 3600, "occupancyChangeWindow": "2026-10-03/2026-11-02"}, "revenue": {"growth": -25.26, "yearly": 86400, "monthly": 7200, "growthWindow": "2026-10-03/2026-11-02"}, "maintenance_open": 3}, "dashboard_stats_b": {"units": {"total": 1, "vacant": 0, "occupied": 1, "available": 0, "averageRent": 700.0000000000000000, "maintenance": 0, "occupancyRate": 100.00, "occupancyChange": 100.00, "totalActualRent": 700, "totalPotentialRent": 700, "occupancyChangeWindow": "2026-10-03/2026-11-02"}, "revenue": {"growth": null, "yearly": 8400, "monthly": 700, "growthWindow": "2026-10-03/2026-11-02"}, "maintenance_open": 2}, "dashboard_stats_c": {"units": {"total": 3, "vacant": 2, "occupied": 1, "available": 2, "averageRent": 500.0000000000000000, "maintenance": 0, "occupancyRate": 33.33, "occupancyChange": 33.33, "totalActualRent": 500, "totalPotentialRent": 1500, "occupancyChangeWindow": "2026-10-03/2026-11-02"}, "revenue": {"growth": null, "yearly": 6000, "monthly": 500, "growthWindow": "2026-10-03/2026-11-02"}}, "overview_a_future": {"lease_profitability": {"leases": [], "window": "2027-05-20/2027-05-22"}}, "overview_a_window": {"overview": {"net_income": 86039.50, "total_revenue": 86400, "total_expenses": 360.50}, "lease_profitability": {"leases": [{"net": 5000.00, "expenses": 0, "lease_id": "d4000000-0000-4000-8000-0000000000a8", "tenant_name": "Ed South", "unit_number": "S1", "property_name": "South House", "rent_received": 5000.00, "property_deleted": true}, {"net": 1639.50, "expenses": 360.50, "lease_id": "d4000000-0000-4000-8000-0000000000a1", "tenant_name": "Ann North", "unit_number": "N1", "property_name": "North Court", "rent_received": 2000.00, "property_deleted": false}, {"net": 800.00, "expenses": 0, "lease_id": "d4000000-0000-4000-8000-0000000000a2", "tenant_name": "Bea North", "unit_number": "N2", "property_name": "North Court", "rent_received": 800.00, "property_deleted": false}], "window": "2026-09-01/2026-10-06"}}, "position_a_months": [{"months_ago": 1, "occupancy_rate": 50.00}, {"months_ago": 2, "occupancy_rate": 100.00}, {"months_ago": 3, "occupancy_rate": 100.00}, {"months_ago": 4, "occupancy_rate": 100.00}, {"months_ago": 5, "occupancy_rate": 75.00}, {"months_ago": 6, "occupancy_rate": 75.00}, {"months_ago": 7, "occupancy_rate": 75.00}, {"months_ago": 8, "occupancy_rate": 50.00}, {"months_ago": 9, "occupancy_rate": 50.00}, {"months_ago": 10, "occupancy_rate": 75.00}, {"months_ago": 11, "occupancy_rate": 50.00}], "maintenance_nobody": {"total_cost": 0, "average_cost": null, "monthly_cost": [{"cost": 0, "month": "2025-12"}, {"cost": 0, "month": "2026-01"}, {"cost": 0, "month": "2026-02"}, {"cost": 0, "month": "2026-03"}, {"cost": 0, "month": "2026-04"}, {"cost": 0, "month": "2026-05"}, {"cost": 0, "month": "2026-06"}, {"cost": 0, "month": "2026-07"}, {"cost": 0, "month": "2026-08"}, {"cost": 0, "month": "2026-09"}, {"cost": 0, "month": "2026-10"}, {"cost": 0, "month": "2026-11"}], "trendsOverTime": [{"month": "2025-12", "pending": 0, "completed": 0, "avg_resolution_hours": null}, {"month": "2026-01", "pending": 0, "completed": 0, "avg_resolution_hours": null}, {"month": "2026-02", "pending": 0, "completed": 0, "avg_resolution_hours": null}, {"month": "2026-03", "pending": 0, "completed": 0, "avg_resolution_hours": null}, {"month": "2026-04", "pending": 0, "completed": 0, "avg_resolution_hours": null}, {"month": "2026-05", "pending": 0, "completed": 0, "avg_resolution_hours": null}, {"month": "2026-06", "pending": 0, "completed": 0, "avg_resolution_hours": null}, {"month": "2026-07", "pending": 0, "completed": 0, "avg_resolution_hours": null}, {"month": "2026-08", "pending": 0, "completed": 0, "avg_resolution_hours": null}, {"month": "2026-09", "pending": 0, "completed": 0, "avg_resolution_hours": null}, {"month": "2026-10", "pending": 0, "completed": 0, "avg_resolution_hours": null}, {"month": "2026-11", "pending": 0, "completed": 0, "avg_resolution_hours": null}], "costed_requests": 0, "vendor_performance": []}, "occupancy_series_a": [{"month": "2026-11", "total_units": 4, "occupancy_rate": 50.00, "occupied_units": 2}, {"month": "2026-10", "total_units": 4, "occupancy_rate": 50.00, "occupied_units": 2}, {"month": "2026-09", "total_units": 4, "occupancy_rate": 100.00, "occupied_units": 4}, {"month": "2026-08", "total_units": 4, "occupancy_rate": 100.00, "occupied_units": 4}, {"month": "2026-07", "total_units": 4, "occupancy_rate": 100.00, "occupied_units": 4}, {"month": "2026-06", "total_units": 4, "occupancy_rate": 75.00, "occupied_units": 3}, {"month": "2026-05", "total_units": 4, "occupancy_rate": 75.00, "occupied_units": 3}, {"month": "2026-04", "total_units": 4, "occupancy_rate": 75.00, "occupied_units": 3}, {"month": "2026-03", "total_units": 4, "occupancy_rate": 50.00, "occupied_units": 2}, {"month": "2026-02", "total_units": 4, "occupancy_rate": 50.00, "occupied_units": 2}, {"month": "2026-01", "total_units": 4, "occupancy_rate": 75.00, "occupied_units": 3}, {"month": "2025-12", "total_units": 4, "occupancy_rate": 50.00, "occupied_units": 2}], "expenses_b_leap_day": {"categories": [{"amount": 7.00, "category": "repairs", "percentage": 100.00}], "total_amount": 7.00, "year_over_year_change": null, "year_over_year_prior_period": "2023-02-28/2023-02-28"}, "overview_a_open_end": {"overview": {"net_income": 86370.00, "total_revenue": 86400, "total_expenses": 30.00}, "lease_profitability": {"leases": [{"net": 1000.00, "expenses": 0, "lease_id": "d4000000-0000-4000-8000-0000000000a1", "tenant_name": "Ann North", "unit_number": "N1", "property_name": "North Court", "rent_received": 1000.00, "property_deleted": false}, {"net": -30.00, "expenses": 30.00, "lease_id": "d4000000-0000-4000-8000-00000000a012", "tenant_name": "Bea North", "unit_number": "N1", "property_name": "North Court", "rent_received": 0, "property_deleted": false}], "window": "2026-11-01/2026-11-02"}}, "expenses_b_unbounded": {"categories": [{"amount": 286.00, "category": "repairs", "percentage": 100.00}], "total_amount": 286.00, "year_over_year_change": null, "year_over_year_prior_period": null}, "expenses_b_open_ended": {"categories": [{"amount": 1149.00, "category": "repairs", "percentage": 100.00}], "total_amount": 1149.00, "year_over_year_change": null, "year_over_year_prior_period": null}, "expenses_b_spring_2025": {"categories": [{"amount": 150.00, "category": "repairs", "percentage": 100.00}], "total_amount": 150.00, "year_over_year_change": 25.00, "year_over_year_prior_period": "2024-03-01/2024-06-30"}, "overview_b_spring_2025": {"overview": {"net_income": 8250.00, "total_revenue": 8400, "total_expenses": 150.00}, "lease_profitability": {"leases": [{"net": -50.00, "expenses": 50.00, "lease_id": "d4000000-0000-4000-8000-0000000000b3", "tenant_name": "Hal West", "unit_number": "W1", "property_name": "West Place", "rent_received": 0, "property_deleted": false}, {"net": -100.00, "expenses": 100.00, "lease_id": "d4000000-0000-4000-8000-0000000000b2", "tenant_name": "Flo West", "unit_number": "W1", "property_name": "West Place", "rent_received": 0, "property_deleted": false}], "window": "2025-03-01/2025-06-30"}}, "expenses_c_year_to_date": {"categories": [{"amount": 357.50, "category": "repairs", "percentage": 92.26}, {"amount": 30.00, "category": "supplies", "percentage": 7.74}], "total_amount": 387.50, "year_over_year_change": 61.46, "year_over_year_prior_period": "2025-01-01/2025-11-02"}, "guard_refuses_another_owner": {"get_dashboard_stats": true, "get_expense_summary": true, "get_dashboard_data_v2": true, "get_financial_overview": true, "get_maintenance_analytics": true, "get_occupancy_trends_optimized": true}}';
const PRODUCTION_FIGURES_LINE =
	'{"today": "2026-11-02", "execute": {"public.get_dashboard_stats(uuid,date)": {"anon": true, "service_role": true, "authenticated": true}, "public.get_dashboard_data_v2(uuid,date)": {"anon": true, "service_role": true, "authenticated": true}, "public.get_maintenance_analytics(uuid,date)": {"anon": false, "service_role": true, "authenticated": true}, "public.dashboard_lease_position(uuid,date)": {"anon": false, "service_role": true, "authenticated": true}, "public.get_expense_summary(uuid,date,date,date)": {"anon": true, "service_role": true, "authenticated": true}, "public.get_financial_overview(uuid,date,date,date)": {"anon": true, "service_role": true, "authenticated": true}, "public.get_occupancy_trends_optimized(uuid,integer,date)": {"anon": true, "service_role": true, "authenticated": true}}, "maintenance_a": {"total_cost": 0, "average_cost": 0, "monthly_cost": [], "trendsOverTime": [], "vendor_performance": []}, "dashboard_v2_a": {"units": {"total": 4, "vacant": 2, "occupied": 2, "available": 2, "averageRent": 900.0000000000000000, "maintenance": 0, "occupancyRate": 50.00, "occupancyChange": 25.00, "totalActualRent": 2200, "totalPotentialRent": 3600}, "revenue": {"growth": 100.00, "yearly": 26400, "monthly": 2200}, "time_series": {"occupancy_rate": [{"date": "2026-10-04", "value": 25.00}, {"date": "2026-10-05", "value": 25.00}, {"date": "2026-10-06", "value": 25.00}, {"date": "2026-10-07", "value": 25.00}, {"date": "2026-10-08", "value": 25.00}, {"date": "2026-10-09", "value": 25.00}, {"date": "2026-10-10", "value": 25.00}, {"date": "2026-10-11", "value": 25.00}, {"date": "2026-10-12", "value": 25.00}, {"date": "2026-10-13", "value": 25.00}, {"date": "2026-10-14", "value": 25.00}, {"date": "2026-10-15", "value": 25.00}, {"date": "2026-10-16", "value": 25.00}, {"date": "2026-10-17", "value": 25.00}, {"date": "2026-10-18", "value": 25.00}, {"date": "2026-10-19", "value": 25.00}, {"date": "2026-10-20", "value": 25.00}, {"date": "2026-10-21", "value": 25.00}, {"date": "2026-10-22", "value": 25.00}, {"date": "2026-10-23", "value": 25.00}, {"date": "2026-10-24", "value": 25.00}, {"date": "2026-10-25", "value": 25.00}, {"date": "2026-10-26", "value": 25.00}, {"date": "2026-10-27", "value": 25.00}, {"date": "2026-10-28", "value": 50.00}, {"date": "2026-10-29", "value": 50.00}, {"date": "2026-10-30", "value": 50.00}, {"date": "2026-10-31", "value": 50.00}, {"date": "2026-11-01", "value": 50.00}, {"date": "2026-11-02", "value": 50.00}], "monthly_revenue": [{"date": "2026-10-04", "value": 1000}, {"date": "2026-10-05", "value": 1000}, {"date": "2026-10-06", "value": 1000}, {"date": "2026-10-07", "value": 1000}, {"date": "2026-10-08", "value": 1000}, {"date": "2026-10-09", "value": 1000}, {"date": "2026-10-10", "value": 1000}, {"date": "2026-10-11", "value": 1000}, {"date": "2026-10-12", "value": 1000}, {"date": "2026-10-13", "value": 1000}, {"date": "2026-10-14", "value": 1000}, {"date": "2026-10-15", "value": 1000}, {"date": "2026-10-16", "value": 1000}, {"date": "2026-10-17", "value": 1000}, {"date": "2026-10-18", "value": 1000}, {"date": "2026-10-19", "value": 1000}, {"date": "2026-10-20", "value": 1000}, {"date": "2026-10-21", "value": 1000}, {"date": "2026-10-22", "value": 1000}, {"date": "2026-10-23", "value": 1000}, {"date": "2026-10-24", "value": 1000}, {"date": "2026-10-25", "value": 1000}, {"date": "2026-10-26", "value": 1000}, {"date": "2026-10-27", "value": 1000}, {"date": "2026-10-28", "value": 2200}, {"date": "2026-10-29", "value": 2200}, {"date": "2026-10-30", "value": 2200}, {"date": "2026-10-31", "value": 2200}, {"date": "2026-11-01", "value": 2200}, {"date": "2026-11-02", "value": 2200}], "monthly_revenue_6mo": [{"month": "2026-06", "value": 1000}, {"month": "2026-07", "value": 1000}, {"month": "2026-08", "value": 1000}, {"month": "2026-09", "value": 1000}, {"month": "2026-10", "value": 2200}, {"month": "2026-11", "value": 2200}]}, "trend_revenue": {"trend": "up", "change": 1200, "current": 2200, "previous": 1000, "percentChange": 100.00}, "trend_tenants": {"trend": "up", "change": 1, "current": 2, "previous": 1, "percentChange": 100.00}, "trend_occupancy": {"trend": "up", "change": 25.00, "current": 50.00, "previous": 25.00, "percentChange": 100.00}, "maintenance_open": 2, "trend_maintenance": {"trend": "down", "change": -1, "current": 3, "previous": 4, "percentChange": -25.00}, "property_open_maintenance": {"North Court": 3}}, "dashboard_v2_b": {"units": {"total": 1, "vacant": 0, "occupied": 1, "available": 0, "averageRent": 700.0000000000000000, "maintenance": 0, "occupancyRate": 100.00, "occupancyChange": 100.00, "totalActualRent": 700, "totalPotentialRent": 700}, "revenue": {"growth": 0, "yearly": 8400, "monthly": 700}, "trend_revenue": {"trend": "up", "change": 700, "current": 700, "previous": 0, "percentChange": 0}, "trend_tenants": {"trend": "up", "change": 1, "current": 1, "previous": 0, "percentChange": 0}, "trend_occupancy": {"trend": "up", "change": 100.00, "current": 100.00, "previous": 0.00, "percentChange": 0}, "maintenance_open": 1, "trend_maintenance": {"trend": "up", "change": 1, "current": 2, "previous": 1, "percentChange": 100.00}, "property_open_maintenance": {"West Place": 1}}, "dashboard_v2_c": {"units": {"total": 3, "vacant": 2, "occupied": 1, "available": 2, "averageRent": 500.0000000000000000, "maintenance": 0, "occupancyRate": 33.33, "occupancyChange": 33.33, "totalActualRent": 500, "totalPotentialRent": 1500}, "revenue": {"growth": 0, "yearly": 6000, "monthly": 500}, "trend_revenue": {"trend": "up", "change": 500, "current": 500, "previous": 0, "percentChange": 0}, "trend_occupancy": {"trend": "up", "change": 33.33, "current": 33.33, "previous": 0.00, "percentChange": 0}}, "overview_b_2025": {"overview": {"net_income": 7251.00, "total_revenue": 8400, "total_expenses": 1149.00, "accounts_payable": 0, "accounts_receivable": 0}, "highlights": [{"label": "Monthly Revenue", "trend": null, "value": 700.0000000000000000}, {"label": "Operating Margin", "trend": null, "value": 86.3}, {"label": "Cash Position", "trend": null, "value": 7251.00}]}, "position_a_then": {"tenant_count": 3, "occupancy_rate": 100.00, "scheduled_rent": 3305}, "position_nobody": {"tenant_count": 0, "occupancy_rate": 0, "scheduled_rent": 0}, "position_a_today": {"tenant_count": 4, "occupancy_rate": 75.00, "scheduled_rent": 2470}, "dashboard_stats_a": {"units": {"total": 4, "vacant": 2, "occupied": 2, "available": 2, "averageRent": 900.0000000000000000, "maintenance": 0, "occupancyRate": 50.00, "occupancyChange": 0, "totalActualRent": 2200, "totalPotentialRent": 3600}, "revenue": {"growth": 0, "yearly": 86400, "monthly": 7200}, "maintenance_open": 2}, "dashboard_stats_b": {"units": {"total": 1, "vacant": 0, "occupied": 1, "available": 0, "averageRent": 700.0000000000000000, "maintenance": 0, "occupancyRate": 100.00, "occupancyChange": 0, "totalActualRent": 700, "totalPotentialRent": 700}, "revenue": {"growth": 0, "yearly": 8400, "monthly": 700}, "maintenance_open": 1}, "dashboard_stats_c": {"units": {"total": 3, "vacant": 2, "occupied": 1, "available": 2, "averageRent": 500.0000000000000000, "maintenance": 0, "occupancyRate": 33.33, "occupancyChange": 0, "totalActualRent": 500, "totalPotentialRent": 1500}, "revenue": {"growth": 0, "yearly": 6000, "monthly": 500}}, "overview_a_future": {"highlights": [{"label": "Monthly Revenue", "trend": null, "value": 7200.0000000000000000}, {"label": "Operating Margin", "trend": null, "value": 100.0}, {"label": "Cash Position", "trend": null, "value": 86391.00}]}, "overview_a_window": {"overview": {"net_income": 86039.50, "total_revenue": 86400, "total_expenses": 360.50, "accounts_payable": 0, "accounts_receivable": 0}, "highlights": [{"label": "Monthly Revenue", "trend": null, "value": 7200.0000000000000000}, {"label": "Operating Margin", "trend": null, "value": 99.6}, {"label": "Cash Position", "trend": null, "value": 86039.50}]}, "position_a_months": [{"months_ago": 1, "occupancy_rate": 100.00}, {"months_ago": 2, "occupancy_rate": 100.00}, {"months_ago": 3, "occupancy_rate": 100.00}, {"months_ago": 4, "occupancy_rate": 75.00}, {"months_ago": 5, "occupancy_rate": 75.00}, {"months_ago": 6, "occupancy_rate": 75.00}, {"months_ago": 7, "occupancy_rate": 50.00}, {"months_ago": 8, "occupancy_rate": 50.00}, {"months_ago": 9, "occupancy_rate": 75.00}, {"months_ago": 10, "occupancy_rate": 50.00}, {"months_ago": 11, "occupancy_rate": 50.00}], "maintenance_nobody": {"total_cost": 0, "average_cost": 0, "monthly_cost": [], "trendsOverTime": [], "vendor_performance": []}, "occupancy_series_a": [{"month": "2026-11", "total_units": 4, "occupancy_rate": 50.00, "occupied_units": 2}, {"month": "2026-10", "total_units": 4, "occupancy_rate": 125.00, "occupied_units": 5}, {"month": "2026-09", "total_units": 4, "occupancy_rate": 100.00, "occupied_units": 4}, {"month": "2026-08", "total_units": 4, "occupancy_rate": 100.00, "occupied_units": 4}, {"month": "2026-07", "total_units": 4, "occupancy_rate": 100.00, "occupied_units": 4}, {"month": "2026-06", "total_units": 4, "occupancy_rate": 100.00, "occupied_units": 4}, {"month": "2026-05", "total_units": 4, "occupancy_rate": 100.00, "occupied_units": 4}, {"month": "2026-04", "total_units": 4, "occupancy_rate": 100.00, "occupied_units": 4}, {"month": "2026-03", "total_units": 4, "occupancy_rate": 75.00, "occupied_units": 3}, {"month": "2026-02", "total_units": 4, "occupancy_rate": 100.00, "occupied_units": 4}, {"month": "2026-01", "total_units": 4, "occupancy_rate": 100.00, "occupied_units": 4}, {"month": "2025-12", "total_units": 4, "occupancy_rate": 75.00, "occupied_units": 3}], "expenses_b_leap_day": {"categories": [{"amount": 7.00, "category": "Gate Co", "percentage": 100.00}], "total_amount": 7.00, "year_over_year_change": null}, "overview_a_open_end": {"overview": {"net_income": 86279.00, "total_revenue": 86400, "total_expenses": 121.00, "accounts_payable": 0, "accounts_receivable": 0}, "highlights": [{"label": "Monthly Revenue", "trend": null, "value": 7200.0000000000000000}, {"label": "Operating Margin", "trend": null, "value": 99.9}, {"label": "Cash Position", "trend": null, "value": 86279.00}]}, "expenses_b_unbounded": {"categories": [{"amount": 286.00, "category": "Gate Co", "percentage": 100.00}], "total_amount": 286.00, "year_over_year_change": null}, "expenses_b_open_ended": {"categories": [{"amount": 1149.00, "category": "Gate Co", "percentage": 100.00}], "total_amount": 1149.00, "year_over_year_change": null}, "expenses_b_spring_2025": {"categories": [{"amount": 150.00, "category": "Gate Co", "percentage": 100.00}], "total_amount": 150.00, "year_over_year_change": null}, "overview_b_spring_2025": {"overview": {"net_income": 8250.00, "total_revenue": 8400, "total_expenses": 150.00, "accounts_payable": 0, "accounts_receivable": 0}, "highlights": [{"label": "Monthly Revenue", "trend": null, "value": 700.0000000000000000}, {"label": "Operating Margin", "trend": null, "value": 98.2}, {"label": "Cash Position", "trend": null, "value": 8250.00}]}, "expenses_c_year_to_date": {"categories": [{"amount": 386.00, "category": "Porch Co", "percentage": 89.25}, {"amount": 35.00, "category": "Other", "percentage": 8.09}, {"amount": 9.00, "category": "Cross Co", "percentage": 2.08}, {"amount": 2.50, "category": "   ", "percentage": 0.58}], "total_amount": 432.50, "year_over_year_change": null}, "guard_refuses_another_owner": {"get_dashboard_stats": true, "get_expense_summary": true, "get_dashboard_data_v2": true, "get_financial_overview": true, "get_maintenance_analytics": true, "get_occupancy_trends_optimized": true}}';

/** What the replay's blog-banlist fixture printed, and printed against production's body.
 * BLOG_LINE's two error-slug entries are what production's trigger returned for
 * them after 20261123162023, in a rolled-back transaction on 2026-11-23. */
const BLOG_LINE =
	'{"error-slug-published": {"state": "23514", "message": "slug pattern invalid: error-1773361842137 (error-<digits> is a failed generation, not a post)"}, "error-word-slug-published": {"state": "00000", "message": null}, "clean-in-review": {"state": "00000", "message": null}, "clean-published": {"state": "00000", "message": null}, "ownership-every-field": {"state": "00000", "message": null}, "persona-content-in-review": {"state": "23514", "message": "banlist hit: property owner (persona word found in content)"}, "persona-content-published": {"state": "23514", "message": "banlist hit: property owner (persona word found in content)"}, "persona-draft": {"state": "00000", "message": null}, "persona-excerpt-in-review": {"state": "23514", "message": "banlist hit: property owner (persona word found in excerpt)"}, "persona-excerpt-published": {"state": "23514", "message": "banlist hit: property owner (persona word found in excerpt)"}, "persona-title-in-review": {"state": "23514", "message": "banlist hit: property owner (persona word found in title)"}, "persona-title-published": {"state": "23514", "message": "banlist hit: property owner (persona word found in title)"}, "phrase-content-in-review": {"state": "23514", "message": "banlist hit: tenant portal (Phase 4 banlist phrase found in content)"}, "phrase-content-published": {"state": "23514", "message": "banlist hit: tenant portal (Phase 4 banlist phrase found in content)"}, "phrase-excerpt-in-review": {"state": "23514", "message": "banlist hit: autopay (Phase 4 banlist phrase found in excerpt)"}, "phrase-excerpt-published": {"state": "23514", "message": "banlist hit: autopay (Phase 4 banlist phrase found in excerpt)"}, "phrase-title-in-review": {"state": "23514", "message": "banlist hit: rent collection (Phase 4 banlist phrase found in title)"}, "phrase-title-published": {"state": "23514", "message": "banlist hit: rent collection (Phase 4 banlist phrase found in title)"}, "privileges": {"acl": "{postgres=X/postgres}", "config": ["search_path=public, pg_temp"], "volatility": "v", "security_definer": true}, "trigger": {"type": 23, "enabled": "O", "function": "validate_blog_post()"}, "update-draft-to-published": {"state": "23514", "message": "banlist hit: property owner (persona word found in excerpt)"}, "update-in-review-to-in-review": {"state": "23514", "message": "banlist hit: autopay (Phase 4 banlist phrase found in excerpt)"}, "update-null-status-to-published": {"state": "23514", "message": "banlist hit: property owner (persona word found in title)"}, "update-published-clean-edit": {"state": "00000", "message": null}, "update-published-legacy-category": {"state": "23514", "message": "banlist hit: property owner (persona word found in title)"}, "update-published-legacy-edit": {"state": "23514", "message": "banlist hit: property owner (persona word found in title)"}, "update-published-legacy-meta": {"state": "23514", "message": "banlist hit: property owner (persona word found in title)"}, "update-published-legacy-slug": {"state": "23514", "message": "banlist hit: property owner (persona word found in title)"}, "update-published-to-draft": {"state": "00000", "message": null}, "update-published-to-published": {"state": "23514", "message": "banlist hit: property owner (persona word found in title)"}, "update-published-ungated-field": {"state": "00000", "message": null}, "word-character-after": {"state": "00000", "message": null}}';
const PRODUCTION_BLOG_LINE =
	'{"clean-in-review": {"state": "00000", "message": null}, "clean-published": {"state": "00000", "message": null}, "ownership-every-field": {"state": "00000", "message": null}, "persona-content-in-review": {"state": "00000", "message": null}, "persona-content-published": {"state": "00000", "message": null}, "persona-draft": {"state": "00000", "message": null}, "persona-excerpt-in-review": {"state": "00000", "message": null}, "persona-excerpt-published": {"state": "00000", "message": null}, "persona-title-in-review": {"state": "00000", "message": null}, "persona-title-published": {"state": "00000", "message": null}, "phrase-content-in-review": {"state": "23514", "message": "banlist hit: tenant portal (Phase 4 banlist phrase found in content)"}, "phrase-content-published": {"state": "23514", "message": "banlist hit: tenant portal (Phase 4 banlist phrase found in content)"}, "phrase-excerpt-in-review": {"state": "00000", "message": null}, "phrase-excerpt-published": {"state": "00000", "message": null}, "phrase-title-in-review": {"state": "00000", "message": null}, "phrase-title-published": {"state": "00000", "message": null}, "privileges": {"acl": "{postgres=X/postgres}", "config": ["search_path=public, pg_temp"], "volatility": "v", "security_definer": true}, "trigger": {"type": 23, "enabled": "O", "function": "validate_blog_post()"}, "update-draft-to-published": {"state": "00000", "message": null}, "update-in-review-to-in-review": {"state": "00000", "message": null}, "update-null-status-to-published": {"state": "00000", "message": null}, "update-published-clean-edit": {"state": "00000", "message": null}, "update-published-legacy-category": {"state": "00000", "message": null}, "update-published-legacy-edit": {"state": "00000", "message": null}, "update-published-legacy-meta": {"state": "00000", "message": null}, "update-published-legacy-slug": {"state": "00000", "message": null}, "update-published-to-draft": {"state": "00000", "message": null}, "update-published-to-published": {"state": "00000", "message": null}, "update-published-ungated-field": {"state": "00000", "message": null}, "word-character-after": {"state": "00000", "message": null}}';

/** The local-day-and-trim fixture's line, written by hand in the fixture's key
 * order (Postgres prints jsonb keys by length, then bytes), with the values
 * replay run 47107134038 printed (see the assertions' tests), except
 * get_collection_rate's service_role, false since _collection_rate_month_lines
 * (fix list P0-2) revokes it. */
const LOCAL_DAY_LINE =
	'{"day-minus": {"offset": -1}, "day-plus": {"offset": 1}, "day-far": {"offset": 0}, "day-null": {"offset": 0}, "overview-window-in-range": {"offset": -1}, "overview-window-far": {"offset": 0}, "reversal-in-range": {"offset": -1}, "reversal-far": {"offset": 0}, "unit-insert-tab": {"state": "00000", "stored": "4B"}, "unit-insert-nbsp-variant": {"state": "23505", "constraint": "units_property_unit_number_key"}, "property-name-trim": {"state": "00000", "stored": "Trim Guard"}, "privileges-get_dashboard_data_v2": {"exists": true, "public": false, "anon": false, "authenticated": true, "service_role": true}, "privileges-get_dashboard_stats": {"exists": true, "public": false, "anon": false, "authenticated": true, "service_role": true}, "privileges-get_dashboard_time_series": {"exists": true, "public": false, "anon": false, "authenticated": false, "service_role": true}, "privileges-get_lease_stats": {"exists": true, "public": false, "anon": false, "authenticated": false, "service_role": true}, "privileges-calculate_monthly_metrics": {"exists": true, "public": false, "anon": false, "authenticated": false, "service_role": true}, "privileges-get_expense_summary": {"exists": true, "public": false, "anon": false, "authenticated": true, "service_role": true}, "privileges-get_financial_overview": {"exists": true, "public": false, "anon": false, "authenticated": true, "service_role": true}, "privileges-get_revenue_trends_optimized": {"exists": true, "public": false, "anon": false, "authenticated": true, "service_role": true}, "privileges-get_occupancy_trends_optimized": {"exists": true, "public": false, "anon": false, "authenticated": true, "service_role": true}, "privileges-get_maintenance_analytics": {"exists": true, "public": false, "anon": false, "authenticated": true, "service_role": true}, "privileges-get_property_performance_analytics": {"exists": true, "public": false, "anon": false, "authenticated": true, "service_role": true}, "privileges-get_collection_rate": {"exists": true, "public": false, "anon": false, "authenticated": true, "service_role": false}, "privileges-get_lease_ledger_summary": {"exists": true, "public": false, "anon": false, "authenticated": true, "service_role": true}, "privileges-reverse_charge": {"exists": true, "public": false, "anon": false, "authenticated": true, "service_role": true}, "privileges-reverse_receipt": {"exists": true, "public": false, "anon": false, "authenticated": true, "service_role": true}, "privileges-js_trim": {"exists": true, "public": false, "anon": false, "authenticated": true, "service_role": true}, "privileges-owner_local_day": {"exists": true, "public": false, "anon": false, "authenticated": true, "service_role": true}, "privileges-normalize_unit_number": {"exists": true, "public": false, "anon": false, "authenticated": false, "service_role": true}, "privileges-normalize_property_name": {"exists": true, "public": false, "anon": false, "authenticated": false, "service_role": true}, "old-signatures-present": {"count": 0, "present": null}}';

/** What the replay's subscription write-guard fixture printed, with 66.4's
 * expense_recurrences policy and create_expense_recurrence refusal written in
 * by hand (see the assertions' tests). */
const GUARD_LINE = String.raw`{"a-can-write": {"value": true}, "a-insert-property": {"hint": null, "state": "00000", "message": null}, "admin-can-write": {"value": true}, "admin-insert-property": {"hint": null, "state": "00000", "message": null}, "b-bulk-import-lease": {"hint": "subscription_inactive", "state": "42501", "message": "Your plan is inactive. Choose a plan to add new records."}, "b-can-write": {"value": false}, "b-create-application-link": {"hint": "subscription_inactive", "state": "42501", "message": "Your plan is inactive. Choose a plan to add new records."}, "b-create-expense-recurrence": {"hint": "subscription_inactive", "state": "42501", "message": "Your plan is inactive. Choose a plan to add new records."}, "b-delete-vendor": {"rows": 1, "state": "00000"}, "b-esign-usage": {"cap": 0, "used": 0, "unlimited": false}, "b-insert-lease": {"hint": "subscription_inactive", "state": "42501", "message": "Your plan is inactive. Choose a plan to add new records."}, "b-insert-property": {"hint": "subscription_inactive", "state": "42501", "message": "Your plan is inactive. Choose a plan to add new records."}, "b-insert-tenant": {"hint": "subscription_inactive", "state": "42501", "message": "Your plan is inactive. Choose a plan to add new records."}, "b-insert-unit": {"hint": "subscription_inactive", "state": "42501", "message": "Your plan is inactive. Choose a plan to add new records."}, "b-insert-vendor": {"hint": "subscription_inactive", "state": "42501", "message": "Your plan is inactive. Choose a plan to add new records."}, "b-past-due-esign-usage": {"cap": 0, "used": 0, "unlimited": false}, "b-past-due-insert-tenant": {"hint": null, "state": "00000", "message": null}, "b-start-lease-ledger": {"hint": "subscription_inactive", "state": "42501", "message": "Your plan is inactive. Choose a plan to add new records."}, "b-update-property": {"rows": 1, "state": "00000"}, "b-upload-avatar": {"hint": null, "state": "00000", "message": null}, "b-upload-tenant-document": {"hint": null, "state": "42501", "message": "new row violates row-level security policy \"objects_insert_requires_active_plan\" for table \"objects\""}, "esign-active-growth": {"cap": 25, "used": 0, "unlimited": false}, "esign-active-max": {"cap": 25, "used": 0, "unlimited": true}, "esign-active-starter": {"cap": 5, "used": 0, "unlimited": false}, "esign-canceled-growth": {"cap": 0, "used": 0, "unlimited": false}, "esign-expired-no-plan": {"cap": 0, "used": 0, "unlimited": false}, "esign-no-status-growth": {"cap": 0, "used": 0, "unlimited": false}, "esign-free-growth": {"cap": 0, "used": 0, "unlimited": false}, "limits-free-growth": {"units": 3, "is_admin": false, "properties": 3, "storage_gb": 1}, "free-can-write": {"value": true}, "ended-small": {"status": "free"}, "ended-large": {"status": "canceled"}, "ended-admin": {"status": "canceled"}, "esign-past-due-max": {"cap": 0, "used": 0, "unlimited": false}, "esign-trialing-growth-price": {"cap": 25, "used": 0, "unlimited": false}, "esign-trialing-max-price": {"cap": 25, "used": 0, "unlimited": true}, "esign-trialing-no-plan": {"cap": 0, "used": 0, "unlimited": false}, "limits-active-growth": {"units": 100, "is_admin": false, "properties": 20, "storage_gb": 50}, "limits-active-max": {"units": -1, "is_admin": false, "properties": -1, "storage_gb": -1}, "limits-active-starter": {"units": 25, "is_admin": false, "properties": 10, "storage_gb": 10}, "limits-admin": {"units": 5, "is_admin": true, "properties": 1, "storage_gb": -1}, "limits-canceled-growth": {"units": 5, "is_admin": false, "properties": 1, "storage_gb": 1}, "limits-canceled-max": {"units": 5, "is_admin": false, "properties": 1, "storage_gb": 1}, "limits-expired-no-plan": {"units": 5, "is_admin": false, "properties": 1, "storage_gb": 1}, "limits-no-status-growth": {"units": 5, "is_admin": false, "properties": 1, "storage_gb": 1}, "limits-past-due-max": {"units": -1, "is_admin": false, "properties": -1, "storage_gb": -1}, "limits-trialing-growth-price": {"units": 100, "is_admin": false, "properties": 20, "storage_gb": 50}, "limits-trialing-max-price": {"units": -1, "is_admin": false, "properties": -1, "storage_gb": -1}, "limits-trialing-no-plan": {"units": 25, "is_admin": false, "properties": 10, "storage_gb": 1}, "policies": {"public.units": {"check": "( SELECT assert_owner_can_write() AS assert_owner_can_write)", "roles": ["authenticated"], "command": "a", "permissive": false}, "public.leases": {"check": "( SELECT assert_owner_can_write() AS assert_owner_can_write)", "roles": ["authenticated"], "command": "a", "permissive": false}, "public.reports": {"check": "( SELECT assert_owner_can_write() AS assert_owner_can_write)", "roles": ["authenticated"], "command": "a", "permissive": false}, "public.tenants": {"check": "( SELECT assert_owner_can_write() AS assert_owner_can_write)", "roles": ["authenticated"], "command": "a", "permissive": false}, "public.vendors": {"check": "( SELECT assert_owner_can_write() AS assert_owner_can_write)", "roles": ["authenticated"], "command": "a", "permissive": false}, "public.expenses": {"check": "( SELECT assert_owner_can_write() AS assert_owner_can_write)", "roles": ["authenticated"], "command": "a", "permissive": false}, "public.expense_recurrences": {"check": "( SELECT assert_owner_can_write() AS assert_owner_can_write)", "roles": ["authenticated"], "command": "a", "permissive": false}, "storage.objects": {"check": "((bucket_id <> ALL (ARRAY['tenant-documents'::text, 'property-images'::text, 'maintenance-photos'::text, 'inspection-photos'::text])) OR ( SELECT owner_can_write() AS owner_can_write))", "roles": ["authenticated"], "command": "a", "permissive": false}, "public.documents": {"check": "( SELECT assert_owner_can_write() AS assert_owner_can_write)", "roles": ["authenticated"], "command": "a", "permissive": false}, "public.properties": {"check": "( SELECT assert_owner_can_write() AS assert_owner_can_write)", "roles": ["authenticated"], "command": "a", "permissive": false}, "public.inspections": {"check": "( SELECT assert_owner_can_write() AS assert_owner_can_write)", "roles": ["authenticated"], "command": "a", "permissive": false}, "public.rent_charges": {"check": "( SELECT assert_owner_can_write() AS assert_owner_can_write)", "roles": ["authenticated"], "command": "a", "permissive": false}, "public.lease_tenants": {"check": "( SELECT assert_owner_can_write() AS assert_owner_can_write)", "roles": ["authenticated"], "command": "a", "permissive": false}, "public.rent_receipts": {"check": "( SELECT assert_owner_can_write() AS assert_owner_can_write)", "roles": ["authenticated"], "command": "a", "permissive": false}, "public.property_images": {"check": "( SELECT assert_owner_can_write() AS assert_owner_can_write)", "roles": ["authenticated"], "command": "a", "permissive": false}, "public.inspection_rooms": {"check": "( SELECT assert_owner_can_write() AS assert_owner_can_write)", "roles": ["authenticated"], "command": "a", "permissive": false}, "public.inspection_photos": {"check": "( SELECT assert_owner_can_write() AS assert_owner_can_write)", "roles": ["authenticated"], "command": "a", "permissive": false}, "public.maintenance_requests": {"check": "( SELECT assert_owner_can_write() AS assert_owner_can_write)", "roles": ["authenticated"], "command": "a", "permissive": false}, "public.maintenance_request_photos": {"check": "( SELECT assert_owner_can_write() AS assert_owner_can_write)", "roles": ["authenticated"], "command": "a", "permissive": false}, "public.document_template_definitions": {"check": "( SELECT assert_owner_can_write() AS assert_owner_can_write)", "roles": ["authenticated"], "command": "a", "permissive": false}, "public.tenant_communications": {"check": "( SELECT assert_owner_can_write() AS assert_owner_can_write)", "roles": ["authenticated"], "command": "a", "permissive": false}, "public.property_key_dates": {"check": "( SELECT assert_owner_can_write() AS assert_owner_can_write)", "roles": ["authenticated"], "command": "a", "permissive": false}}, "privileges-assert_owner_can_write": {"acl": "{postgres=X/postgres,service_role=X/postgres,authenticated=X/postgres}", "config": ["search_path=public, pg_temp"], "volatility": "s", "security_definer": false}, "privileges-owner_can_write": {"acl": "{postgres=X/postgres,service_role=X/postgres,authenticated=X/postgres}", "config": ["search_path=public, pg_temp"], "volatility": "s", "security_definer": false}}`;

/** An EXECUTE row of the expenses fixture's `privileges-*` labels. */
function expensesExecute(authenticated: boolean): Record<string, boolean> {
	return {
		exists: true,
		public: false,
		anon: false,
		authenticated,
		service_role: true,
	};
}

/** A write the expenses fixture expects refused. */
function expensesRefusal(
	state: string,
	constraint: string | null,
	message: string,
): Record<string, string | null> {
	return { state, constraint, message };
}

/**
 * The expenses fixture's line on a chain that carries the expense
 * migrations (M1 to M10), the storage cleanup queue (M11), its attempt cap
 * (M13) and its parking (M14) (see REPLAYED_EXPENSES in the assertions'
 * tests): the values the first local replay printed (66.4-12; the M5 to M14
 * labels as 66.4-22's replays printed them), in the fixture's label order
 * rather than the jsonb key order Postgres prints.
 */
const EXPENSES_LINE = JSON.stringify({
	"property-expense-insert": {
		state: "00000",
		category: "insurance",
		unit_is_null: true,
	},
	"old-client-insert": {
		state: "00000",
		owner_is_a: true,
		property_is_pa1: true,
		unit_is_ua1: true,
		category: "repairs",
	},
	"mismatched-property-insert": expensesRefusal(
		"42501",
		null,
		"The expense must match its maintenance request",
	),
	"cross-owner-property-insert": expensesRefusal(
		"42501",
		null,
		"Cannot record an expense on a property owned by a different account",
	),
	"foreign-unit-insert": expensesRefusal(
		"23514",
		null,
		"The unit is not on this property",
	),
	"foreign-request-insert": expensesRefusal(
		"42501",
		null,
		'new row violates row-level security policy for table "expenses"',
	),
	"amount-zero-insert": expensesRefusal(
		"23514",
		"expenses_amount_positive_check",
		'new row for relation "expenses" violates check constraint "expenses_amount_positive_check"',
	),
	"bad-category-insert": expensesRefusal(
		"23514",
		"expenses_category_check",
		'new row for relation "expenses" violates check constraint "expenses_category_check"',
	),
	"b-select-a": { state: "00000", rows: 0 },
	"b-update-a": { state: "00000", rows: 0 },
	"b-delete-a": { state: "00000", rows: 0 },
	"lapsed-insert": {
		state: "42501",
		message: "Your plan is inactive. Choose a plan to add new records.",
		hint: "subscription_inactive",
	},
	"request-unit-move": {
		state: "00000",
		rows: 1,
		unit_is_ua2: true,
		property_is_pa2: true,
	},
	"unit-hard-delete": {
		state: "00000",
		request_expenses: 0,
		property_expense_kept: true,
		property_expense_unit_is_null: true,
	},
	"property-hard-delete": {
		state: "00000",
		generated: 1,
		seeded_expenses: 3,
		expenses_left: 0,
		rules_left: 0,
	},
	"property-vanished-update": {
		state: "00000",
		expense_state: "00000",
		rule_state: "00000",
		expense_move_state: "42501",
		rule_move_state: "42501",
		orphans_undone: true,
		triggers_undone: true,
	},
	"receipt-upload-a": { state: "00000", visible: 1 },
	"receipt-upload-b": { state: "42501" },
	"receipt-select-b": { state: "00000", rows: 0 },
	"receipt-owner": { state: "00000", is_owner_a: true },
	"orphan-cleanup": { state: "00000", orphan_kept: false, live_kept: true },
	"occurrence-dates": {
		state: "00000",
		monthly: "2026-01-31,2026-02-28,2026-03-31,2026-04-30",
		quarterly: "2025-11-30,2026-02-28,2026-05-30",
		yearly: "2024-02-29,2025-02-28,2026-02-28",
	},
	"create-catch-up": {
		state: "00000",
		rows: 3,
		months: "-2,-1,0",
		days: "1,1,1",
		next_due_month: 1,
		next_due_day: 1,
	},
	"create-future": { state: "00000", rows: 0, next_due_offset: 10 },
	"create-cap": {
		state: "22023",
		message: "The first date can be at most 12 months ago.",
	},
	"create-cross-owner": { state: "42501", message: "Access denied" },
	"create-anon": { state: "42501" },
	"direct-rule-insert": { state: "42501" },
	"rule-update-amount": { state: "00000", rows: 1 },
	"rule-update-frequency": { state: "42501" },
	"rule-reactivate": {
		stop_rows: 1,
		state: "42501",
		message: "A stopped recurring expense cannot be restarted",
	},
	"b-select-rule": { state: "00000", rows: 0 },
	"b-squat-recurrence": { state: "42501" },
	"generator-no-resurrect": {
		state: "00000",
		first: 0,
		second: 0,
		status: "inactive",
		rows_on_date: 1,
		hard_deleted_rows: 0,
		next_due_month: 1,
		next_due_day: 1,
	},
	"generator-catch-up": {
		state: "00000",
		first: 3,
		second: 0,
		returned: 3,
		active_rows: 3,
		stopped_rows: 0,
		ended_rows: 0,
		inactive_property_rows: 0,
		lapsed_owner_rows: 0,
		returned_owner_rows: 3,
	},
	"generator-auth": { state: "42501" },
	"generator-isolates-failure": {
		state: "00000",
		inserted: 3,
		failing_rows: 0,
		other_rows: 3,
		failing_next_due_month: -2,
		logs: 1,
		logged_failed: 1,
		logged_rule_is_failing: true,
		logged_sqlstate: "23514",
		undone: true,
	},
	"unit-move": {
		state: "00000",
		rows: 1,
		parked_state: "P0001",
		parked_rows: 1,
		request_expense_moved: true,
		unitless_request_expense_moved: true,
		unit_expense_moved: true,
		rule_moved: true,
		parked_rule_moved: true,
		parked_rule_active: false,
		soft_delete_state: "00000",
		soft_deleted_rows: 2,
		stop_state: "00000",
	},
	"rule-ended-extend": {
		state: "00000",
		clear_state: "42501",
		clear_message: "An ended recurring expense cannot be extended",
		extend_state: "42501",
		shorten_state: "00000",
		amount_state: "00000",
		running_extend_state: "00000",
		stop_state: "00000",
	},
	"property-soft-delete-stops-rules": {
		state: "00000",
		rule_active_after_delete: false,
		restore_state: "P0001",
		rule_active_after_restore: false,
		rows_after_run: 0,
		other_rule_active: true,
	},
	"unit-move-cross-owner": { state: "42501" },
	"unit-soft-delete-stops-rules": {
		rows: 1,
		state: "00000",
		restart_state: "42501",
		restore_state: "P0001",
		rows_after_run: 0,
		other_rule_active: true,
		rule_active_after_delete: false,
		rule_active_after_restore: false,
	},
	"rule-on-deleted-unit": {
		state: "00000",
		point_state: "23514",
		create_state: "23514",
		point_message: "The unit has been deleted",
		create_message: "The unit has been deleted",
		live_unit_state: "00000",
		rules_on_deleted_unit: 0,
	},
	"unit-hard-delete-stops-rules": {
		rows: 1,
		state: "00000",
		rule_kept: true,
		rule_active: false,
		rule_unit_is_null: true,
	},
	"generator-skips-deleted-unit": {
		rows: 0,
		state: "00000",
		undone: true,
		next_due_month: -2,
	},
	"category-defaults": {
		found: true,
		state: "00000",
		flip_state: "42501",
		label_rows: 1,
		slug_state: "42501",
		receipt_kept: true,
		reorder_state: "00000",
		delete_custom_rows: 1,
		delete_default_rows: 0,
	},
	"rule-last-date-before-entry": {
		state: "00000",
		before_state: "22023",
		monthly_rows: 3,
		before_message:
			"The last date must be on or after <date>, the date of the last entry already added.",
		no_entry_state: "00000",
		on_entry_state: "00000",
		quarterly_rows: 2,
		legacy_edit_state: "00000",
		quarterly_before_state: "22023",
		quarterly_on_entry_state: "00000",
		no_entry_before_start_state: "23514",
		before_message_date_is_entry: true,
	},
	"entry-location-locked": {
		state: "00000",
		clear_state: "00000",
		relink_state: "42501",
		request_state: "23514",
		entries_on_l11: 2,
		relink_message: "Only a recurring expense adds its own entries",
		rule_unit_state: "00000",
		unit_clear_state: "23514",
		insert_link_state: "42501",
		unit_change_state: "23514",
		unit_clear_message:
			"An entry of a recurring expense stays on its property and unit",
		same_location_state: "00000",
		old_entry_edit_state: "00000",
		property_change_state: "23514",
		move_after_clear_state: "00000",
		old_entry_delete_state: "00000",
		property_change_message:
			"An entry of a recurring expense stays on its property and unit",
	},
	"entry-follows-unit-move": {
		rows: 1,
		state: "00000",
		entries: 2,
		edit_state: "00000",
		rule_moved: true,
		entries_moved: 2,
	},
	"entry-unit-hard-delete": {
		rows: 1,
		state: "00000",
		rule_active: false,
		entries_kept: 2,
		entries_unit_is_null: 2,
	},
	"privileged-entry-link": {
		state: "00000",
		link_state: "00000",
		mismatch_state: "23514",
	},
	"entry-date-before-next-due": {
		state: "00000",
		entries: 3,
		on_next_state: "22023",
		on_next_message:
			"The date must be before <date>, the date of the next entry this recurring expense adds.",
		same_date_state: "00000",
		after_next_state: "22023",
		day_before_state: "00000",
		ended_rule_state: "22023",
		taken_slot_state: "23505",
		ended_rule_message:
			"The date must be on or before <date>, the last date of this recurring expense.",
		stopped_rule_state: "00000",
		ended_earlier_state: "00000",
		past_last_date_state: "22023",
		past_last_date_message:
			"The date must be before <date>, the date of the next entry this recurring expense adds.",
		before_first_date_state: "00000",
		rule_next_is_next_month: true,
		stopped_end_after_state: "22023",
		entries_on_or_after_next: 0,
		stopped_end_within_state: "00000",
		on_next_message_date_is_next: true,
		ended_rule_message_date_is_end: true,
		stopped_end_after_message_date_is_end: true,
	},
	"rule-last-date-after-moved-entry": {
		state: "00000",
		moved_state: "00000",
		between_state: "22023",
		on_entry_state: "00000",
		between_message:
			"The last date must be on or after <date>, the date of the last entry already added.",
		end_date_is_entry: true,
		deleted_entry_state: "22023",
		earlier_entry_state: "22023",
		between_message_date_is_entry: true,
		earlier_message_date_is_occurrence: true,
	},
	"entry-date-privileged": {
		state: "00000",
		back_state: "00000",
		move_state: "22023",
		later_state: "22023",
		insert_state: "00000",
		same_date_state: "00000",
	},
	"recurrence-bounds": {
		keys: "entry_bound,entry_bound_date,entry_latest_date,latest_entry_date",
		state: "00000",
		ended_bound: "last_date",
		future_bound: "next_entry",
		no_auth_state: "42501",
		running_bound: "next_entry",
		missing_is_null: true,
		no_auth_message: "Access denied",
		stopped_end_bound: "last_date",
		stopped_open_bound: "null",
		end_on_latest_state: "00000",
		ended_latest_is_end: true,
		future_latest_entry: "null",
		other_owner_is_null: true,
		stopped_open_latest: "null",
		entry_at_bound_state: "00000",
		future_latest_is_eve: true,
		running_latest_is_eve: true,
		entry_past_bound_state: "22023",
		end_before_latest_state: "22023",
		ended_bound_date_is_end: true,
		stopped_open_bound_date: "null",
		stopped_end_latest_is_end: true,
		running_bound_date_is_next: true,
		moved_latest_entry_is_moved: true,
		stopped_end_bound_date_is_end: true,
		running_latest_entry_is_occurrence: true,
		stopped_open_latest_entry_is_occurrence: true,
	},
	"refusal-hints": {
		state: "00000",
		first_date_cap: "22023 expense_recurrence_first_date_cap",
		last_date_order: "22023 expense_recurrence_last_date_order",
		entry_on_next_is_next: true,
		entry_past_end_is_end: true,
		last_date_before_entry_is_entry: true,
	},
	"privileges-create_expense_recurrence": expensesExecute(true),
	"privileges-generate_recurring_expenses": expensesExecute(false),
	"privileges-expenses_derive_and_check": expensesExecute(false),
	"privileges-propagate_maintenance_unit_to_expenses": expensesExecute(false),
	"privileges-expense_recurrences_check": expensesExecute(false),
	"privileges-expenses_check_recurrence_owner": expensesExecute(false),
	"privileges-expense_occurrence_date": expensesExecute(true),
	"privileges-propagate_unit_property_to_expenses": expensesExecute(false),
	"privileges-stop_expense_recurrences_on_property_delete":
		expensesExecute(false),
	"privileges-stop_expense_recurrences_on_unit_delete": expensesExecute(false),
	"privileges-expenses_check_recurrence_writer": expensesExecute(false),
	"privileges-expense_recurrence_running": expensesExecute(true),
	"privileges-expense_recurrence_latest_entry_date": expensesExecute(true),
	"privileges-get_expense_recurrence_bounds": expensesExecute(true),
	"privileges-enqueue_deleted_document_files": expensesExecute(false),
	"privileges-enqueue_deleted_maintenance_photo_files": expensesExecute(false),
	"privileges-delete_documents_of_deleted_parents": expensesExecute(false),
	"privileges-claim_storage_object_deletions": expensesExecute(false),
	"privileges-settle_storage_object_deletions": expensesExecute(false),
	"privileges-invoke_storage_cleanup": expensesExecute(false),
	"storage-queue-document-delete": { state: "00000", deleted: 1, queued: 1 },
	"storage-queue-blank-path": { state: "00000", deleted: 1 },
	"storage-queue-photo-delete": { state: "00000", deleted: 1, queued: 1 },
	"storage-queue-request-delete": {
		state: "00000",
		deleted: 1,
		expenses_left: 0,
		photos_left: 0,
		documents_left: 0,
		queued_request_document: 1,
		queued_receipt: 1,
		queued_photo: 1,
		other_document_kept: true,
	},
	"storage-queue-cross-owner": {
		document_state: "00000",
		document_deleted: 1,
		document_queued: 0,
		document_object_kept: true,
		photo_state: "00000",
		photo_deleted: 1,
		photo_queued: 0,
		photo_object_kept: true,
	},
	"storage-queue-server-actor": {
		actor_is_null: true,
		photo_deleted: 1,
		photo_queued: 1,
		document_deleted: 1,
		document_queued: 1,
	},
	"storage-queue-ownerless": {
		state: "00000",
		deleted: 4,
		path_owner_is_actor_queued: 1,
		path_owner_is_other_queued: 0,
		owner_id_is_actor_queued: 1,
		unparseable_path_queued: 0,
	},
	"storage-queue-missing-object": { state: "00000", deleted: 1, queued: 0 },
	"storage-queue-owner": {
		user_document_owner_is_a: true,
		user_photo_owner_is_a: true,
		user_path_owner_is_a: true,
		user_owner_id_is_a: true,
		server_photo_owner_is_b: true,
		server_document_owner_is_b: true,
		server_ownerless_deleted: 2,
		server_path_owner_is_b: true,
		server_unparseable_queued: 1,
		server_unparseable_owner_is_null: true,
	},
	"storage-queue-rolled-back": {
		rolled_back: true,
		object_exists: true,
		document_kept: true,
		queued: 0,
	},
	"storage-claim": {
		first_count: 2,
		first_paths: "claim/one.pdf,claim/two.jpg",
		first_buckets_match: true,
		live_paths_left: 0,
		backoff_count: 0,
		due_count: 1,
		due_path: "claim/one.pdf",
		limit_0: "22023",
		limit_1001: "22023",
		limit_null: "22023",
	},
	"storage-settle": {
		state: "00000",
		done_gone: true,
		failed_kept: true,
		failed_attempts: 2,
		parked: 0,
		failed_parked_at_is_null: true,
		failed_error: "boom",
		blank_error: "storage remove failed",
	},
	"storage-invoke": {
		url_seeded_blank: true,
		secret_is_64_hex: true,
		blank_url_requests: 0,
		set_url_requests: 1,
		request_is_bearer_post: true,
		empty_queue_requests: 0,
	},
	"storage-parking": {
		claim_result: "TABLE(id bigint, bucket_id text, object_path text)",
		settle_result: "integer",
		first_paths: "cap/fresh.jpg,cap/lost.pdf,cap/nine.pdf",
		settle_parked: 1,
		resettle_parked: 0,
		nine_attempts: 10,
		nine_parked: true,
		fresh_parked: false,
		second_paths: "cap/fresh.jpg,cap/lost.pdf",
		lost_attempts: 10,
		lost_parked: false,
		nine_second_claims: 0,
		parked_claims: 0,
		parked_kept: 2,
		live_parked_left: 0,
	},
	"storage-invoke-parked": {
		parked_queued: 1,
		parked_only_requests: 0,
		retry_requests: 1,
		retry_claimed: "cap/parked.pdf",
		retry_attempts: 0,
	},
	"storage-claim-order": {
		claimed: "order/never-claimed.pdf",
		attempts_after_claim: "0,0",
	},
	"storage-claim-owner": {
		claimed: 3,
		foreign_document_queued: true,
		foreign_document_claimed: true,
		own_document_queued: false,
		unknown_owner_queued: false,
		server_document_queued: false,
		foreign_lease_queued: true,
		own_lease_queued: false,
		foreign_photo_queued: true,
		own_photo_queued: false,
		unknown_photo_queued: false,
	},
	"storage-queue-access": {
		rls: true,
		policies: "service_role_only ALL {service_role}",
		client_table_privileges: 0,
		client_sequence_privileges: 0,
	},
	"storage-queue-triggers": {
		statement_level_with_old_table:
			"trg_documents_enqueue_deleted_files documents enqueue_deleted_document_files, trg_expenses_delete_documents expenses delete_documents_of_deleted_parents, trg_maintenance_request_photos_enqueue_deleted_files maintenance_request_photos enqueue_deleted_maintenance_photo_files, trg_maintenance_requests_delete_documents maintenance_requests delete_documents_of_deleted_parents, trg_property_images_enqueue_deleted_files property_images enqueue_deleted_property_image_files",
	},
	"storage-cleanup-job": {
		schedule: "2-59/10 * * * *",
		command: "select public.invoke_storage_cleanup()",
		active: true,
	},
	"readers-once": {
		state: "00000",
		summary_total: 1305,
		summary_insurance: 1200,
		summary_utilities: 75,
		overview_total: 1305,
		monthly: 1305,
		property_pa1: 1275,
		maintenance_total: 50,
		maintenance_delta: 0,
		lease_expenses: 75,
		lease_rows: 1,
	},
	"readers-future": {
		state: "00000",
		summary_total: 40,
		summary_series: 40,
		metrics_series: 40,
	},
});

/**
 * What scripts/migration-replay-rent-roll.sql printed on the local replayed
 * stack (2026-12-14), with the 66.5 follow-up's undated L2 charge and
 * l2_summary and P0-2's totals `collected` written in by hand (see
 * REPLAYED_RENT_ROLL_LINE in scripts/migration-replay-assertions.test.ts).
 */
const RENT_ROLL_LINE =
	'{"today": "2026-12-14", "late_on": {"l1": "2026-11-04", "l5": "2026-12-01", "lb": "2026-12-01"}, "a_current": {"month": "2026-12-01", "today": "2026-12-15", "totals": {"units": 5, "charged": 2710.00, "received": 1200.00, "collected": 1200.00, "properties": 2, "total_owed": 2810.00, "late_leases": 2, "vacant_units": 1, "month_balance": 1510.00, "tracked_leases": 3, "earlier_balance": 1300.00, "untracked_leases": 2}, "properties": [{"rows": [{"kind": "lease", "charged": 950.00, "tracked": true, "unit_id": "e2000000-0000-4000-8000-000000000101", "lease_id": "e4000000-0000-4000-8000-000000000001", "received": 400.00, "days_late": 41, "total_owed": 1850.00, "rent_amount": 1000, "tenant_name": "Ann Alpha", "unit_number": "101", "lease_status": "active", "month_balance": 550.00, "earlier_balance": 1300.00, "has_month_charge": true}, {"kind": "vacant", "charged": null, "tracked": null, "unit_id": "e2000000-0000-4000-8000-000000000102", "lease_id": null, "received": null, "days_late": null, "total_owed": null, "rent_amount": null, "tenant_name": null, "unit_number": "102", "lease_status": null, "month_balance": null, "earlier_balance": null, "has_month_charge": null}, {"kind": "lease", "charged": 860.00, "tracked": true, "unit_id": "e2000000-0000-4000-8000-000000000103", "lease_id": "e4000000-0000-4000-8000-000000000002", "received": 800.00, "days_late": null, "total_owed": 60.00, "rent_amount": 800, "tenant_name": "Bo Alpha", "unit_number": "103", "lease_status": "ended", "month_balance": 60.00, "earlier_balance": 0.00, "has_month_charge": true}, {"kind": "lease", "charged": null, "tracked": false, "unit_id": "e2000000-0000-4000-8000-000000000103", "lease_id": "e4000000-0000-4000-8000-000000000003", "received": null, "days_late": null, "total_owed": null, "rent_amount": 850, "tenant_name": "Cy Alpha", "unit_number": "103", "lease_status": "active", "month_balance": null, "earlier_balance": null, "has_month_charge": null}, {"kind": "lease", "charged": 900.00, "tracked": true, "unit_id": "e2000000-0000-4000-8000-000000000105", "lease_id": "e4000000-0000-4000-8000-000000000005", "received": 0.00, "days_late": 14, "total_owed": 900.00, "rent_amount": 900, "tenant_name": "Ed Alpha", "unit_number": "105", "lease_status": "active", "month_balance": 900.00, "earlier_balance": 0.00, "has_month_charge": true}], "subtotal": {"charged": 2710.00, "received": 1200.00, "total_owed": 2810.00, "month_balance": 1510.00, "tracked_leases": 3, "earlier_balance": 1300.00, "untracked_leases": 1}, "unit_count": 4, "property_id": "e1000000-0000-4000-8000-0000000000a1", "address_line1": "1 Roll St", "property_name": "Alpha Court"}, {"rows": [{"kind": "lease", "charged": null, "tracked": false, "unit_id": "e2000000-0000-4000-8000-000000000201", "lease_id": "e4000000-0000-4000-8000-000000000004", "received": null, "days_late": null, "total_owed": null, "rent_amount": 1500, "tenant_name": "Di Beta", "unit_number": "201", "lease_status": "active", "month_balance": null, "earlier_balance": null, "has_month_charge": null}], "subtotal": {"charged": null, "received": null, "total_owed": null, "month_balance": null, "tracked_leases": 0, "earlier_balance": null, "untracked_leases": 1}, "unit_count": 1, "property_id": "e1000000-0000-4000-8000-0000000000a2", "address_line1": "2 Roll St", "property_name": "Beta House"}], "earliest_month": "2026-11-01"}, "b_current": {"month": "2026-12-01", "today": "2026-12-15", "totals": {"units": 1, "charged": 700.00, "received": 0.00, "collected": 0.00, "properties": 1, "total_owed": 700.00, "late_leases": 1, "vacant_units": 0, "month_balance": 700.00, "tracked_leases": 1, "earlier_balance": 0.00, "untracked_leases": 0}, "properties": [{"rows": [{"kind": "lease", "charged": 700.00, "tracked": true, "unit_id": "e2000000-0000-4000-8000-0000000000b1", "lease_id": "e4000000-0000-4000-8000-0000000000b1", "received": 0.00, "days_late": 14, "total_owed": 700.00, "rent_amount": 700, "tenant_name": "Jo West", "unit_number": "W1", "lease_status": "active", "month_balance": 700.00, "earlier_balance": 0.00, "has_month_charge": true}], "subtotal": {"charged": 700.00, "received": 0.00, "total_owed": 700.00, "month_balance": 700.00, "tracked_leases": 1, "earlier_balance": 0.00, "untracked_leases": 0}, "unit_count": 1, "property_id": "e1000000-0000-4000-8000-0000000000b1", "address_line1": "4 Roll St", "property_name": "West Place"}], "earliest_month": "2026-11-01"}, "a_previous": {"month": "2026-11-01", "today": "2026-12-15", "totals": {"units": 5, "charged": 1900.00, "received": 900.00, "collected": 900.00, "properties": 2, "total_owed": 1300.00, "late_leases": 1, "vacant_units": 1, "month_balance": 1000.00, "tracked_leases": 2, "earlier_balance": 300.00, "untracked_leases": 2}, "properties": [{"rows": [{"kind": "lease", "charged": 1000.00, "tracked": true, "unit_id": "e2000000-0000-4000-8000-000000000101", "lease_id": "e4000000-0000-4000-8000-000000000001", "received": 0.00, "days_late": 41, "total_owed": 1300.00, "rent_amount": 1000, "tenant_name": "Ann Alpha", "unit_number": "101", "lease_status": "active", "month_balance": 1000.00, "earlier_balance": 300.00, "has_month_charge": true}, {"kind": "vacant", "charged": null, "tracked": null, "unit_id": "e2000000-0000-4000-8000-000000000102", "lease_id": null, "received": null, "days_late": null, "total_owed": null, "rent_amount": null, "tenant_name": null, "unit_number": "102", "lease_status": null, "month_balance": null, "earlier_balance": null, "has_month_charge": null}, {"kind": "lease", "charged": null, "tracked": false, "unit_id": "e2000000-0000-4000-8000-000000000103", "lease_id": "e4000000-0000-4000-8000-000000000002", "received": null, "days_late": null, "total_owed": null, "rent_amount": 800, "tenant_name": "Bo Alpha", "unit_number": "103", "lease_status": "ended", "month_balance": null, "earlier_balance": null, "has_month_charge": null}, {"kind": "lease", "charged": 900.00, "tracked": true, "unit_id": "e2000000-0000-4000-8000-000000000105", "lease_id": "e4000000-0000-4000-8000-000000000005", "received": 900.00, "days_late": null, "total_owed": 0.00, "rent_amount": 900, "tenant_name": "Ed Alpha", "unit_number": "105", "lease_status": "active", "month_balance": 0.00, "earlier_balance": 0.00, "has_month_charge": true}], "subtotal": {"charged": 1900.00, "received": 900.00, "total_owed": 1300.00, "month_balance": 1000.00, "tracked_leases": 2, "earlier_balance": 300.00, "untracked_leases": 1}, "unit_count": 4, "property_id": "e1000000-0000-4000-8000-0000000000a1", "address_line1": "1 Roll St", "property_name": "Alpha Court"}, {"rows": [{"kind": "lease", "charged": null, "tracked": false, "unit_id": "e2000000-0000-4000-8000-000000000201", "lease_id": "e4000000-0000-4000-8000-000000000004", "received": null, "days_late": null, "total_owed": null, "rent_amount": 1500, "tenant_name": "Di Beta", "unit_number": "201", "lease_status": "active", "month_balance": null, "earlier_balance": null, "has_month_charge": null}], "subtotal": {"charged": null, "received": null, "total_owed": null, "month_balance": null, "tracked_leases": 0, "earlier_balance": null, "untracked_leases": 1}, "unit_count": 1, "property_id": "e1000000-0000-4000-8000-0000000000a2", "address_line1": "2 Roll St", "property_name": "Beta House"}], "earliest_month": "2026-11-01"}, "anon_error": "42501", "l2_summary": {"late_count": 1, "late_amount": 300}}';

/**
 * What scripts/migration-replay-rent-late-alerts.sql printed on the local
 * replayed stack (2026-12-15), with the 66.5 follow-up's notification text
 * and batch key and the overflow guard's overflow key written in by hand (see
 * REPLAYED_RENT_LATE_ALERTS_LINE in
 * scripts/migration-replay-assertions.test.ts).
 */
const RENT_LATE_ALERTS_LINE =
	'{"batch": {"count": 1, "r13_alerted": true}, "today": "2026-12-15", "alerts": {"R1": {"lease": "L1", "owner": "a", "attempt_count": 1, "late_on_offset": -2, "delivery_status": "claimed", "notified_at_set": true}, "R7": {"lease": "L2", "owner": "a", "attempt_count": 0, "late_on_offset": -1, "delivery_status": "expired", "notified_at_set": true}, "R8": {"lease": "LB", "owner": "b", "attempt_count": 1, "late_on_offset": -1, "delivery_status": "claimed", "notified_at_set": true}, "R9": {"lease": "L2", "owner": "a", "attempt_count": 0, "late_on_offset": -2, "delivery_status": "expired", "notified_at_set": false}, "R10": {"lease": "L2", "owner": "a", "attempt_count": 1, "late_on_offset": -3, "delivery_status": "claimed", "notified_at_set": true}, "R11": {"lease": "L1", "owner": "a", "attempt_count": 0, "late_on_offset": -3, "delivery_status": "pending", "notified_at_set": true}, "R12": {"lease": "L1", "owner": "a", "attempt_count": 0, "late_on_offset": -4, "delivery_status": "expired", "notified_at_set": false}}, "counts": {"count1": 3, "count2": 0, "scoped": 1, "global_after": 1}, "labels": [{"input": "4B", "label": "Unit 4B"}, {"input": "Main House", "label": "Main House"}, {"input": "   ", "label": "Unnamed unit"}, {"input": "PH-A", "label": "Unit PH-A"}, {"input": "b2", "label": "Unit b2"}, {"input": "Loft", "label": "Loft"}, {"input": "#12", "label": "Unit #12"}, {"input": "\u00a04B", "label": "Unit 4B"}, {"input": null, "label": "Unnamed unit"}], "expired": ["R12", "R7", "R9"], "overflow": {"alerted": ["R14"], "claimed": ["R11", "R14"], "rx_alert": "expired", "claim_error": "none", "queue_count": 1, "queue_error": "none", "grace_30_error": "none", "grace_31_error": "23514", "due_infinite_error": "23514", "ledger_start_9999_error": "none", "ledger_start_294277_error": "23514"}, "claim_all": [{"ref": "R1", "owner": "a", "amount": 1000.00, "due_offset": -4, "grace_days": 2, "unit_label": "Unit 4B", "tenant_name": "Ada Lane", "attempt_count": 1, "property_name": "Elm Court", "late_on_offset": -2, "subscription_status": "active"}, {"ref": "R8", "owner": "b", "amount": 800.00, "due_offset": -1, "grace_days": 0, "unit_label": "Unit PH-A", "tenant_name": "Cy Moss", "attempt_count": 1, "property_name": "Oak Row", "late_on_offset": -1, "subscription_status": "canceled"}], "claim_scoped": ["R10"], "notifications": [{"type": "rent_late", "lease": "L1", "owner": "a", "title": "Rent is late", "message": "Rent of $1,000.00 due Dec 10, 2026 for Ada Lane at Elm Court, Unit 4B has not been paid in full.", "action_url": "/leases/f4000000-0000-4000-8000-000000000001?tab=ledger", "entity_type": "lease"}, {"type": "rent_late", "lease": "L1", "owner": "a", "title": "Rent is late", "message": "Rent of $1,000.00 due Dec 11, 2026 for Ada Lane at Elm Court, Unit 4B has not been paid in full.", "action_url": "/leases/f4000000-0000-4000-8000-000000000001?tab=ledger", "entity_type": "lease"}, {"type": "rent_late", "lease": "L2", "owner": "a", "title": "Rent is late", "message": "Rent of $900.00 due Dec 12, 2026 for Bo Reyes at Elm Court, Main House has not been paid in full.", "action_url": "/leases/f4000000-0000-4000-8000-000000000002?tab=ledger", "entity_type": "lease"}, {"type": "rent_late", "lease": "L2", "owner": "a", "title": "Rent is late", "message": "Rent of $900.00 due Dec 14, 2026 for Bo Reyes at Elm Court, Main House has not been paid in full.", "action_url": "/leases/f4000000-0000-4000-8000-000000000002?tab=ledger", "entity_type": "lease"}, {"type": "rent_late", "lease": "LB", "owner": "b", "title": "Rent is late", "message": "Rent of $800.00 due Dec 14, 2026 for Cy Moss at Oak Row, Unit PH-A has not been paid in full.", "action_url": "/leases/f4000000-0000-4000-8000-0000000000b1?tab=ledger", "entity_type": "lease"}], "scoped_alerted": ["R10"], "owner_a_visible": {"total": 6, "foreign": 0}, "owner_a_claim_error": "42501", "owner_a_queue_error": "42501", "owner_a_insert_error": "42501"}';

/**
 * What scripts/migration-replay-collection-rate.sql prints on a chain with
 * _collection_rate_month_lines (see REPLAYED_COLLECTION_RATE_LINE in
 * scripts/migration-replay-assertions.test.ts).
 */
const COLLECTION_RATE_LINE =
	'{"a_current": {"rate": 78.3, "collected": 1800.00, "scheduled": 2300.00, "tracked_leases": 3, "untracked_leases": 1}, "a_default": {"rate": 78.3, "collected": 1800.00, "scheduled": 2300.00, "tracked_leases": 3, "untracked_leases": 1}, "b_current": {"rate": 100.0, "collected": 500.00, "scheduled": 500.00, "tracked_leases": 1, "untracked_leases": 0}, "a_previous": {"rate": 100.0, "collected": 1000.00, "scheduled": 1000.00, "tracked_leases": 3, "untracked_leases": 1}, "anon_error": "42501", "b_previous": {"rate": 0, "collected": 0, "scheduled": 0, "tracked_leases": 0, "untracked_leases": 1}, "a_for_b_error": "42501", "roll_a_current": {"charged": 2300.00, "received": 1900.00, "collected": 1800.00, "tracked_leases": 3, "untracked_leases": 1}, "roll_b_current": {"charged": 500.00, "received": 700.00, "collected": 700.00, "tracked_leases": 1, "untracked_leases": 0}, "roll_a_previous": {"charged": 1000.00, "received": 1000.00, "collected": 1000.00, "tracked_leases": 3, "untracked_leases": 1}, "roll_b_previous": {"charged": null, "received": null, "collected": null, "tracked_leases": 0, "untracked_leases": 1}}';

/**
 * What scripts/migration-replay-revenue-trends.sql prints on 2026-12-20 on a
 * chain with _revenue_trends_calendar_months (see
 * REPLAYED_REVENUE_TRENDS_LINE in scripts/migration-replay-assertions.test.ts).
 */
const REVENUE_TRENDS_LINE =
	'{"today": "2026-12-20", "trends_a": [{"month": "2026-12", "revenue": 1850, "collections": 1000.00, "outstanding": 850.00}, {"month": "2026-11", "revenue": 850, "collections": 850.00, "outstanding": 0.00}, {"month": "2026-10", "revenue": 850, "collections": 0, "outstanding": 850}, {"month": "2026-09", "revenue": 1450, "collections": 0, "outstanding": 1450}, {"month": "2026-08", "revenue": 1400, "collections": 800.00, "outstanding": 600.00}, {"month": "2026-07", "revenue": 1400, "collections": 0, "outstanding": 1400}, {"month": "2026-06", "revenue": 1400, "collections": 0, "outstanding": 1400}, {"month": "2026-05", "revenue": 600, "collections": 0, "outstanding": 600}, {"month": "2026-04", "revenue": 600, "collections": 0, "outstanding": 600}, {"month": "2026-03", "revenue": 0, "collections": 0, "outstanding": 0}, {"month": "2026-02", "revenue": 0, "collections": 0, "outstanding": 0}, {"month": "2026-01", "revenue": 0, "collections": 0, "outstanding": 0}], "dashboard_6mo_a": [{"month": "2026-07", "value": 1400}, {"month": "2026-08", "value": 1400}, {"month": "2026-09", "value": 1450}, {"month": "2026-10", "value": 850}, {"month": "2026-11", "value": 850}, {"month": "2026-12", "value": 1850}], "guard_refuses_another_owner": true}';

/**
 * What scripts/migration-replay-occupancy-trends.sql prints on 2026-12-20 on
 * a chain with _occupancy_trends_calendar_months (see
 * REPLAYED_OCCUPANCY_TRENDS_LINE in scripts/migration-replay-assertions.test.ts).
 */
const OCCUPANCY_TRENDS_LINE =
	'{"today": "2026-12-20", "trends_a": [{"month": "2026-12", "total_units": 5, "occupancy_rate": 40.00, "occupied_units": 2}, {"month": "2026-11", "total_units": 5, "occupancy_rate": 60.00, "occupied_units": 3}, {"month": "2026-10", "total_units": 5, "occupancy_rate": 40.00, "occupied_units": 2}, {"month": "2026-09", "total_units": 5, "occupancy_rate": 40.00, "occupied_units": 2}, {"month": "2026-08", "total_units": 5, "occupancy_rate": 40.00, "occupied_units": 2}, {"month": "2026-07", "total_units": 5, "occupancy_rate": 40.00, "occupied_units": 2}, {"month": "2026-06", "total_units": 5, "occupancy_rate": 60.00, "occupied_units": 3}, {"month": "2026-05", "total_units": 5, "occupancy_rate": 60.00, "occupied_units": 3}, {"month": "2026-04", "total_units": 5, "occupancy_rate": 60.00, "occupied_units": 3}, {"month": "2026-03", "total_units": 5, "occupancy_rate": 40.00, "occupied_units": 2}, {"month": "2026-02", "total_units": 5, "occupancy_rate": 20.00, "occupied_units": 1}, {"month": "2026-01", "total_units": 5, "occupancy_rate": 20.00, "occupied_units": 1}], "dashboard_tile_a": 40.00, "position_months_a": [{"months_ago": 1, "occupancy_rate": 60.00}, {"months_ago": 2, "occupancy_rate": 40.00}, {"months_ago": 3, "occupancy_rate": 40.00}, {"months_ago": 4, "occupancy_rate": 40.00}, {"months_ago": 5, "occupancy_rate": 40.00}, {"months_ago": 6, "occupancy_rate": 60.00}, {"months_ago": 7, "occupancy_rate": 60.00}, {"months_ago": 8, "occupancy_rate": 60.00}, {"months_ago": 9, "occupancy_rate": 40.00}, {"months_ago": 10, "occupancy_rate": 20.00}, {"months_ago": 11, "occupancy_rate": 20.00}], "dashboard_occupancy_a": [{"date": "2026-11-21", "value": 60.00}, {"date": "2026-11-22", "value": 60.00}, {"date": "2026-11-23", "value": 60.00}, {"date": "2026-11-24", "value": 60.00}, {"date": "2026-11-25", "value": 60.00}, {"date": "2026-11-26", "value": 60.00}, {"date": "2026-11-27", "value": 60.00}, {"date": "2026-11-28", "value": 60.00}, {"date": "2026-11-29", "value": 60.00}, {"date": "2026-11-30", "value": 60.00}, {"date": "2026-12-01", "value": 80.00}, {"date": "2026-12-02", "value": 80.00}, {"date": "2026-12-03", "value": 80.00}, {"date": "2026-12-04", "value": 80.00}, {"date": "2026-12-05", "value": 80.00}, {"date": "2026-12-06", "value": 80.00}, {"date": "2026-12-07", "value": 80.00}, {"date": "2026-12-08", "value": 80.00}, {"date": "2026-12-09", "value": 80.00}, {"date": "2026-12-10", "value": 80.00}, {"date": "2026-12-11", "value": 80.00}, {"date": "2026-12-12", "value": 80.00}, {"date": "2026-12-13", "value": 80.00}, {"date": "2026-12-14", "value": 80.00}, {"date": "2026-12-15", "value": 80.00}, {"date": "2026-12-16", "value": 80.00}, {"date": "2026-12-17", "value": 80.00}, {"date": "2026-12-18", "value": 80.00}, {"date": "2026-12-19", "value": 80.00}, {"date": "2026-12-20", "value": 80.00}], "guard_refuses_another_owner": true}';

describe("exit codes", () => {
	it("exits 0 and annotates nothing when the chain is complete", () => {
		const { status, out } = run(["applied", "348", "348"]);
		expect(status).toBe(0);
		expect(out).not.toContain("::error::");
	});

	it("exits 1 with an error annotation on an incomplete replay", () => {
		const { status, out } = run(["applied", "348", "246"]);
		expect(status).toBe(1);
		expect(out).toContain("::error::");
		expect(out).toContain("246 of 348");
	});

	it("exits 1 when the count could not be read", () => {
		expect(run(["applied", "348", ""]).status).toBe(1);
	});

	it("exits 1 on zero migration files rather than passing vacuously", () => {
		expect(run(["applied", "0", "0"]).status).toBe(1);
	});

	it("exits 0 when the Stripe FDW steps skipped", () => {
		expect(run(["no-network", "1", "0", "0"]).status).toBe(0);
	});

	it("exits 1 when a migration created the Stripe server", () => {
		expect(run(["no-network", "1", "1", "0"]).status).toBe(1);
	});

	it("exits 0 on the correct seeded cast, read from stdin", () => {
		const { status, out } = run(["test-cast"], `${CORRECT_CAST}\n`);
		expect(status).toBe(0);
		expect(out).toContain("the test cast is correct");
	});

	it("exits 1 on the t/f spelling, naming psql's || rendering", () => {
		const tf = CORRECT_CAST.replace("|true|", "|t|").replaceAll(
			"|false|",
			"|f|",
		);
		const { status, out } = run(["test-cast"], `${tf}\n`);
		expect(status).toBe(1);
		expect(out).toContain("concatenated with `||`");
	});

	it("exits 1 on empty stdin rather than treating no rows as no problem", () => {
		expect(run(["test-cast"], "").status).toBe(1);
	});

	it("exits 0 on the billing-insights line the replayed stack printed", () => {
		const { status, out } = run(["billing-insights"], `${BILLING_LINE}\n`);
		expect(status).toBe(0);
		expect(out).not.toContain("::error::");
	});

	it("exits 1 on the hard-coded zeros, with an error annotation", () => {
		const zeros = BILLING_LINE.replace('"unpaidCount": 4', '"unpaidCount": 0')
			.replace('"unpaidTotal": 1185.50', '"unpaidTotal": 0')
			.replace('"lateFeeTotal": 115.00', '"lateFeeTotal": 0');
		const { status, out } = run(["billing-insights"], `${zeros}\n`);
		expect(status).toBe(1);
		expect(out).toContain("::error::");
		expect(out).toContain("hard-coded body");
	});

	it("exits 1 when the billing-insights fixture printed nothing", () => {
		expect(run(["billing-insights"], "").status).toBe(1);
	});

	it("exits 0 on the property-performance line the replayed stack printed", () => {
		const { status, out } = run(
			["property-performance"],
			`${PERFORMANCE_LINE}\n`,
		);
		expect(status).toBe(0);
		expect(out).not.toContain("::error::");
	});

	it("exits 1 on production's property-performance rows, with an error annotation", () => {
		const { status, out } = run(
			["property-performance"],
			`${PRODUCTION_PERFORMANCE_LINE}\n`,
		);
		expect(status).toBe(1);
		expect(out).toContain("::error::");
		expect(out).toContain("hard-coded body before 20261110123116");
	});

	it("exits 1 when the property-performance fixture printed nothing", () => {
		expect(run(["property-performance"], "").status).toBe(1);
	});

	it("exits 0 on the owner-figures line the replayed stack printed", () => {
		const { status, out } = run(["owner-figures"], `${FIGURES_LINE}\n`);
		expect(status).toBe(0);
		expect(out).not.toContain("::error::");
	});

	it("exits 1 on production's owner figures, with an error annotation", () => {
		const { status, out } = run(
			["owner-figures"],
			`${PRODUCTION_FIGURES_LINE}\n`,
		);
		expect(status).toBe(1);
		expect(out).toContain("::error::");
		expect(out).toContain("the body before 20261110123122");
	});

	it("exits 1 when the owner-figures fixture printed nothing", () => {
		expect(run(["owner-figures"], "").status).toBe(1);
	});

	it("exits 0 on the blog-banlist line the replayed stack printed", () => {
		const { status, out } = run(["blog-banlist"], `${BLOG_LINE}\n`);
		expect(status).toBe(0);
		expect(out).not.toContain("::error::");
	});

	it("exits 1 on production's blog trigger, with an error annotation", () => {
		const { status, out } = run(["blog-banlist"], `${PRODUCTION_BLOG_LINE}\n`);
		expect(status).toBe(1);
		expect(out).toContain("::error::");
		expect(out).toContain("read NEW.content only");
	});

	it("exits 1 when the blog-banlist fixture printed nothing", () => {
		expect(run(["blog-banlist"], "").status).toBe(1);
	});

	it("exits 0 on the subscription write-guard line the replayed stack printed", () => {
		const { status, out } = run(
			["subscription-write-guard"],
			`${GUARD_LINE}\n`,
		);
		expect(status).toBe(0);
		expect(out).not.toContain("::error::");
	});

	it("exits 1 when the canceled owner's inserts all went through", () => {
		const line = JSON.parse(GUARD_LINE);
		for (const label of [
			"b-insert-property",
			"b-insert-unit",
			"b-insert-tenant",
			"b-insert-lease",
			"b-insert-vendor",
		]) {
			line[label] = { state: "00000", message: null, hint: null };
		}
		const { status, out } = run(
			["subscription-write-guard"],
			`${JSON.stringify(line)}\n`,
		);
		expect(status).toBe(1);
		expect(out).toContain("::error::");
		expect(out).toContain("no INSERT policy reads the subscription");
	});

	it("exits 1 when the subscription write-guard fixture printed nothing", () => {
		expect(run(["subscription-write-guard"], "").status).toBe(1);
	});

	it("exits 0 on a local-day-and-trim line with the values the replayed stack printed", () => {
		const { status, out } = run(["local-day-and-trim"], `${LOCAL_DAY_LINE}\n`);
		expect(status).toBe(0);
		expect(out).not.toContain("::error::");
	});

	it("exits 1 when an authenticated owner's unit insert lacks js_trim's grant", () => {
		const line = JSON.parse(LOCAL_DAY_LINE);
		line["unit-insert-tab"] = { state: "42501", stored: null };
		const { status, out } = run(
			["local-day-and-trim"],
			`${JSON.stringify(line)}\n`,
		);
		expect(status).toBe(1);
		expect(out).toContain("::error::");
		expect(out).toContain("public.js_trim lacks EXECUTE for authenticated");
	});

	it("exits 1 when the local-day-and-trim fixture printed nothing", () => {
		const { status, out } = run(["local-day-and-trim"], "");
		expect(status).toBe(1);
		expect(out).toContain("empty local-day-and-trim output");
	});

	it("exits 0 on the expenses line the expense and storage cleanup migrations should print", () => {
		const { status, out } = run(["expenses"], `${EXPENSES_LINE}\n`);
		expect(status).toBe(0);
		expect(out).not.toContain("::error::");
	});

	it("exits 1 when the deployed client's maintenance expense insert is refused", () => {
		const line = JSON.parse(EXPENSES_LINE);
		line["old-client-insert"] = {
			state: "23502",
			owner_is_a: null,
			property_is_pa1: null,
			unit_is_ua1: null,
			category: null,
		};
		const { status, out } = run(["expenses"], `${JSON.stringify(line)}\n`);
		expect(status).toBe(1);
		expect(out).toContain("::error::");
		expect(out).toContain(
			"the deployed client's maintenance expense insert is refused",
		);
	});

	it("exits 1 when the expenses fixture printed nothing", () => {
		const { status, out } = run(["expenses"], "");
		expect(status).toBe(1);
		expect(out).toContain("empty expenses output");
	});

	it("exits 0 on the rent roll line the replayed stack printed", () => {
		const { status, out } = run(["rent-roll"], `${RENT_ROLL_LINE}\n`);
		expect(status).toBe(0);
		expect(out).not.toContain("::error::");
		expect(out).toContain("get_rent_roll returns");
	});

	it("exits 1 when a caller with no user gets a rent roll", () => {
		const line = JSON.parse(RENT_ROLL_LINE);
		line["anon_error"] = "none";
		const { status, out } = run(["rent-roll"], `${JSON.stringify(line)}\n`);
		expect(status).toBe(1);
		expect(out).toContain("::error::");
		expect(out).toContain("a caller with no user got");
	});

	it("exits 1 when the rent roll counts an undated charge late", () => {
		const line = JSON.parse(RENT_ROLL_LINE);
		const l2 = line["a_current"]["properties"][0]["rows"][2];
		expect(l2["lease_id"]).toBe("e4000000-0000-4000-8000-000000000002");
		l2["days_late"] = 14;
		const { status, out } = run(["rent-roll"], `${JSON.stringify(line)}\n`);
		expect(status).toBe(1);
		expect(out).toContain("::error::");
		expect(out).toContain("undated charge counted late");
	});

	it("exits 1 when the rent roll fixture printed nothing", () => {
		const { status, out } = run(["rent-roll"], "");
		expect(status).toBe(1);
		expect(out).toContain("empty rent roll output");
	});

	it("exits 0 on the late-rent alerts line the replayed stack printed", () => {
		const { status, out } = run(
			["rent-late-alerts"],
			`${RENT_LATE_ALERTS_LINE}\n`,
		);
		expect(status).toBe(0);
		expect(out).not.toContain("::error::");
		expect(out).toContain("queue_rent_late_alerts alerts each");
	});

	it("exits 1 when the second queue run alerted again", () => {
		const line = JSON.parse(RENT_LATE_ALERTS_LINE);
		line["counts"]["count2"] = 2;
		const { status, out } = run(
			["rent-late-alerts"],
			`${JSON.stringify(line)}\n`,
		);
		expect(status).toBe(1);
		expect(out).toContain("::error::");
		expect(out).toContain("queue alerted twice");
	});

	it("exits 1 when alerted charges filled the late-rent queue's batch", () => {
		const line = JSON.parse(RENT_LATE_ALERTS_LINE);
		line["batch"] = { count: 0, r13_alerted: false };
		const { status, out } = run(
			["rent-late-alerts"],
			`${JSON.stringify(line)}\n`,
		);
		expect(status).toBe(1);
		expect(out).toContain("::error::");
		expect(out).toContain("alerted charges filled the queue's batch");
	});

	it("exits 1 when an owner's row stopped the global late-rent queue", () => {
		const line = JSON.parse(RENT_LATE_ALERTS_LINE);
		line["overflow"]["queue_error"] = "22008";
		const { status, out } = run(
			["rent-late-alerts"],
			`${JSON.stringify(line)}\n`,
		);
		expect(status).toBe(1);
		expect(out).toContain("::error::");
		expect(out).toContain("an owner's row stopped the global queue");
	});

	it("exits 1 when a rent line due -infinity was accepted", () => {
		const line = JSON.parse(RENT_LATE_ALERTS_LINE);
		line["overflow"]["due_infinite_error"] = "none";
		const { status, out } = run(
			["rent-late-alerts"],
			`${JSON.stringify(line)}\n`,
		);
		expect(status).toBe(1);
		expect(out).toContain("::error::");
		expect(out).toContain("a rent line due -infinity was accepted");
	});

	it("exits 1 when the late-rent alerts fixture printed nothing", () => {
		const { status, out } = run(["rent-late-alerts"], "");
		expect(status).toBe(1);
		expect(out).toContain("empty late-rent alerts output");
	});

	it("exits 0 on the collection-rate line a correct stack prints", () => {
		const { status, out } = run(
			["collection-rate"],
			`${COLLECTION_RATE_LINE}\n`,
		);
		expect(status).toBe(0);
		expect(out).not.toContain("::error::");
		expect(out).toContain("get_collection_rate reads get_rent_roll");
	});

	it("exits 1 when the collection rate passes 100", () => {
		const line = JSON.parse(COLLECTION_RATE_LINE);
		line["b_current"] = { ...line["b_current"], collected: 700, rate: 140 };
		const { status, out } = run(
			["collection-rate"],
			`${JSON.stringify(line)}\n`,
		);
		expect(status).toBe(1);
		expect(out).toContain("::error::");
		expect(out).toContain("b_current reads a rate of 140, outside 0 to 100");
	});

	it("exits 1 when the collection-rate fixture printed nothing", () => {
		const { status, out } = run(["collection-rate"], "");
		expect(status).toBe(1);
		expect(out).toContain("empty collection-rate output");
	});

	it("exits 0 on the revenue-trends line a correct stack prints", () => {
		const { status, out } = run(["revenue-trends"], `${REVENUE_TRENDS_LINE}\n`);
		expect(status).toBe(0);
		expect(out).not.toContain("::error::");
		expect(out).toContain("get_revenue_trends_optimized returns");
	});

	it("exits 1 when a month's revenue is not the Dashboard's rule", () => {
		const line = JSON.parse(REVENUE_TRENDS_LINE);
		line["trends_a"][9]["revenue"] = 7;
		const { status, out } = run(
			["revenue-trends"],
			`${JSON.stringify(line)}\n`,
		);
		expect(status).toBe(1);
		expect(out).toContain("::error::");
		expect(out).toContain("trends_a[9].revenue: expected 0, got 7");
	});

	it("exits 1 when the revenue-trends fixture printed nothing", () => {
		const { status, out } = run(["revenue-trends"], "");
		expect(status).toBe(1);
		expect(out).toContain("empty revenue-trends output");
	});

	it("exits 0 on the occupancy-trends line a correct stack prints", () => {
		const { status, out } = run(
			["occupancy-trends"],
			`${OCCUPANCY_TRENDS_LINE}\n`,
		);
		expect(status).toBe(0);
		expect(out).not.toContain("::error::");
		expect(out).toContain("get_occupancy_trends_optimized returns");
	});

	it("exits 1 when a past month is not the helper's rule on its last day", () => {
		const line = JSON.parse(OCCUPANCY_TRENDS_LINE);
		line["trends_a"][2]["occupied_units"] = 3;
		const { status, out } = run(
			["occupancy-trends"],
			`${JSON.stringify(line)}\n`,
		);
		expect(status).toBe(1);
		expect(out).toContain("::error::");
		expect(out).toContain("trends_a[2].occupied_units: expected 2, got 3");
	});

	it("exits 1 when the occupancy-trends fixture printed nothing", () => {
		const { status, out } = run(["occupancy-trends"], "");
		expect(status).toBe(1);
		expect(out).toContain("empty occupancy-trends output");
	});

	it("exits 2 on misuse, which is neither a pass nor a gate failure", () => {
		expect(run(["applied", "348"]).status).toBe(2);
		expect(run(["no-network", "1", "0"]).status).toBe(2);
		expect(run(["nonsense"]).status).toBe(2);
		expect(run([]).status).toBe(2);
	});

	it("prints the usage text on misuse", () => {
		expect(run(["nonsense"]).out).toContain(
			"bun scripts/assert-migration-replay.ts",
		);
	});
});
