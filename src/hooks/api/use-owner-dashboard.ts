"use client";

/**
 * Owner Dashboard Keys, Options & Fetcher.
 * Derived hooks in use-dashboard-hooks.ts.
 */

import { DiagnosticError } from "#lib/diagnostic-error";
import { handlePostgrestError } from "#lib/postgrest-error-handler";
import { jsonObject } from "#lib/rpc-shape";
import { createClient } from "#lib/supabase/client";
import { getCachedUser } from "#lib/supabase/get-cached-user";
import type { ActivityItem } from "#types/activity";
import type {
	MetricTrend,
	MonthlyRevenuePoint,
	TimeSeriesDataPoint,
} from "#types/analytics";
import type { PropertyPerformance } from "#types/core";
import type { PropertyPerformanceRpcResponse } from "#types/database-rpc";
import type { DashboardStats } from "#types/stats";
import type { Database } from "#types/supabase";
import { mapMetricTrend } from "./query-keys/analytics-mappers";
import { ownerDashboardKeys } from "./query-keys/owner-dashboard-keys";

// Types exported for use-dashboard-hooks.ts
export interface DashboardStatsData {
	stats: DashboardStats;
	metricTrends: {
		occupancyRate: MetricTrend | null;
		activeTenants: MetricTrend | null;
		monthlyRevenue: MetricTrend | null;
		openMaintenance: MetricTrend | null;
	};
}

// IN-01 (Phase 01 review): `metricTrends` is co-located with `timeSeries` on
// the raw `OwnerDashboardData` shape but ships through `DashboardStatsData`
// in the selector seam (it's metric-level data, not chart-series data).
// Future readers expecting "charts data" to include trend deltas should
// reach for `useDashboardStats().metricTrends`, not this interface.
export interface DashboardChartsData {
	timeSeries: {
		occupancyRate: TimeSeriesDataPoint[];
		monthlyRevenue: TimeSeriesDataPoint[];
		monthlyRevenue6mo: MonthlyRevenuePoint[];
	};
}

export interface DashboardActivityData {
	activities: ActivityItem[];
}

export type OwnerDashboardData = {
	stats: DashboardStats;
	activity: ActivityItem[];
	metricTrends: {
		occupancyRate: MetricTrend | null;
		activeTenants: MetricTrend | null;
		monthlyRevenue: MetricTrend | null;
		openMaintenance: MetricTrend | null;
	};
	timeSeries: {
		occupancyRate: TimeSeriesDataPoint[];
		monthlyRevenue: TimeSeriesDataPoint[];
		monthlyRevenue6mo: MonthlyRevenuePoint[];
	};
	propertyPerformance: PropertyPerformance[];
};

// Narrow the raw `string` status field to the typed union without `as`.
// Migration `20260523234221_phase2_property_perf_address_status_type.sql`
// derives `status` server-side via a closed CASE expression returning
// exactly one of `'NO_UNITS' | 'vacant' | 'FULL' | 'PARTIAL'`. The throw
// is defense-in-depth — it surfaces silent contract drift if a future
// migration introduces a new status value the union doesn't cover.
// Unreachable in normal operation against the current server contract.
// The get_dashboard_data_v2 RPC emits activity rows with the DB's snake_case
// column names (`title`, `description`, `entity_type`, `entity_id`, `created_at`
// — see 20260301070000_unified_dashboard_rpc.sql `recent_activities`), NOT the
// camelCase `ActivityItem` shape. Map at this boundary so downstream consumers
// (useDashboardActivity → DashboardActivityCard) read populated fields instead
// of `undefined`. Never `as unknown as` (CLAUDE.md rule #8).
// Alias of the generated activity table Row (the RPC's recent_activities
// projects exactly the table's columns) — never redeclare (CLAUDE.md rule #3).
type RawDashboardActivityRow = Database["public"]["Tables"]["activity"]["Row"];

// Typed PostgREST boundary mapper (C9). NOT NULL fields (id / user_id / title)
// throw if absent rather than silently emitting undefined into the activity
// feed, mirroring mapNotificationRow / mapDocumentRow (CLAUDE.md "RPC /
// PostgREST Return Typing"). Exported for direct unit coverage. No
// `as unknown as` (rule #8).
export function mapDashboardActivityRow(
	raw: Record<string, unknown>,
): ActivityItem {
	function requireString(field: string): string {
		const value = raw[field];
		if (typeof value !== "string") {
			throw new DiagnosticError(
				`mapDashboardActivityRow: NOT NULL field '${field}' missing or non-string from get_dashboard_data_v2 response`,
			);
		}
		return value;
	}
	const description = (raw.description as string | null) ?? null;
	return {
		id: requireString("id"),
		user_id: requireString("user_id"),
		action: requireString("title"),
		entityType: (raw.entity_type as string | null) ?? "",
		entityId: (raw.entity_id as string | null) ?? "",
		entityName: description ?? "",
		created_at: (raw.created_at as string | null) ?? "",
		...(description ? { description } : {}),
	};
}

function mapPropertyPerformanceStatus(
	raw: string,
): PropertyPerformance["status"] {
	if (
		raw === "NO_UNITS" ||
		raw === "vacant" ||
		raw === "FULL" ||
		raw === "PARTIAL"
	) {
		return raw;
	}
	throw new DiagnosticError(
		`Unexpected property_performance.status value from get_dashboard_data_v2: ${raw}`,
	);
}

// Fetcher for unified dashboard payload — single RPC call. `today` is the
// owner's local day (useLocalToday): every "this month" and trend window in
// the payload is resolved from it, not from the database's UTC day.
const fetchOwnerDashboardData = async (
	today: string,
): Promise<OwnerDashboardData> => {
	const supabase = createClient();
	const user = await getCachedUser();
	if (!user) throw new Error("Not authenticated");

	const { data, error } = await supabase.rpc("get_dashboard_data_v2", {
		p_user_id: user.id,
		p_today: today,
	});

	if (error) handlePostgrestError(error, "analytics");

	if (
		!data ||
		typeof data !== "object" ||
		!("stats" in data) ||
		!("trends" in data) ||
		!("time_series" in data)
	) {
		throw new DiagnosticError(
			"Dashboard RPC returned unexpected shape — verify get_dashboard_data_v2 is deployed",
		);
	}

	const result = jsonObject<{
		stats: DashboardStats;
		trends: Record<string, unknown>;
		time_series: Record<string, TimeSeriesDataPoint[]> & {
			monthly_revenue_6mo?: MonthlyRevenuePoint[];
		};
		property_performance: PropertyPerformanceRpcResponse[];
		activities: RawDashboardActivityRow[];
	}>(data);

	// The get_dashboard_data_v2 RPC emits property_performance rows with
	// `property_name` / `address` keys (see PropertyPerformanceRpcResponse).
	// The downstream PropertyPerformance type uses `property` / `address_line1`,
	// so map the RPC shape onto it here. Without this map the dashboard sort
	// crashes with "Cannot read properties of undefined (reading 'localeCompare')"
	// because every row's `property` field is undefined at runtime.
	const propertyPerformance: PropertyPerformance[] = (
		result.property_performance ?? []
	).map((row) => ({
		property: row.property_name,
		property_id: row.property_id,
		totalUnits: row.total_units,
		occupiedUnits: row.occupied_units,
		vacantUnits: row.vacant_units,
		occupancyRate: row.occupancy_rate,
		revenue: row.annual_revenue,
		monthlyRevenue: row.monthly_revenue,
		potentialRevenue: row.potential_revenue,
		address_line1: row.address,
		property_type: row.property_type,
		status: mapPropertyPerformanceStatus(row.status),
		// No `trend` or `trendPercentage`: get_dashboard_data_v2 reports no
		// property's change over time, and they were written "stable" and 0
		// for every row and read by no screen (66.2-39).
		// Defensive: until the `perf_open_maintenance` migration is applied in
		// prod (see 20260523223626_phase2_open_maintenance_per_property.sql),
		// the RPC may return undefined for this field. `?? 0` keeps the
		// frontend deploy safe even if a future revert temporarily removes
		// the field from the RPC return shape.
		open_maintenance: row.open_maintenance ?? 0,
	}));

	return {
		stats: result.stats,
		activity: (result.activities ?? []).map(mapDashboardActivityRow),
		// Each trend at the boundary (mapMetricTrend): its window is the marker
		// the chips key on, and a null percentChange means no prior figure.
		metricTrends: {
			occupancyRate: mapMetricTrend(result.trends?.occupancy_rate),
			activeTenants: mapMetricTrend(result.trends?.active_tenants),
			monthlyRevenue: mapMetricTrend(result.trends?.monthly_revenue),
			openMaintenance: mapMetricTrend(result.trends?.open_maintenance),
		},
		timeSeries: {
			occupancyRate: result.time_series?.occupancy_rate ?? [],
			monthlyRevenue: result.time_series?.monthly_revenue ?? [],
			monthlyRevenue6mo: result.time_series?.monthly_revenue_6mo ?? [],
		},
		propertyPerformance,
	};
};

/**
 * The unified dashboard query for the owner's local day. A function, not a
 * constant, because the key varies by day: the select hooks in
 * use-dashboard-hooks.ts pass the same `useLocalToday()` value, so they still
 * share one fetch.
 */
export function dashboardBaseQueryOptions(today: string) {
	return {
		queryKey: ownerDashboardKeys.analytics.pageData(today),
		queryFn: () => fetchOwnerDashboardData(today),
		staleTime: 2 * 60 * 1000,
		gcTime: 10 * 60 * 1000,
		refetchIntervalInBackground: false,
		structuralSharing: true,
	} as const;
}
