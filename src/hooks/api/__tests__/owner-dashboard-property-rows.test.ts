/**
 * The dashboard's property rows carry what get_dashboard_data_v2 reports
 * (66.2-39 fix round 1, part R).
 *
 * Each row was given `trend: "stable"` and `trendPercentage: 0`: the function
 * reports no property's change over time, and no screen read either field.
 * Both went from PropertyPerformance (#types/core) and the fetcher.
 *
 * The payload is keyed and fetched on the owner's local day (66.3.1 DATE-01).
 * TZ is pinned to America/Chicago so that at 23:30 CST on Dec 1 the UTC day is
 * already Dec 2, and a UTC day would fail the assertions.
 */
import { QueryClient } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createTestWrapper } from "#test/utils/test-render";

const { mockRpc } = vi.hoisted(() => ({ mockRpc: vi.fn() }));

vi.mock("#lib/supabase/client", () => ({
	createClient: () => ({ rpc: mockRpc }),
}));
vi.mock("#lib/supabase/get-cached-user", () => ({
	getCachedUser: async () => ({ id: "owner-1" }),
}));

import { ownerDashboardKeys } from "../query-keys/owner-dashboard-keys";
import {
	useDashboardActivity,
	useDashboardCharts,
	useDashboardStats,
	usePropertyPerformance,
} from "../use-dashboard-hooks";
import { dashboardBaseQueryOptions } from "../use-owner-dashboard";

const ROW = {
	property_id: "p1",
	property_name: "Maple Court",
	total_units: 3,
	occupied_units: 2,
	vacant_units: 1,
	occupancy_rate: 66.7,
	annual_revenue: 21600,
	monthly_revenue: 1800,
	potential_revenue: 2700,
	address: "1 Main St",
	property_type: "APARTMENT",
	status: "PARTIAL",
	open_maintenance: 1,
};

/** A complete stats object: the payload's stats are validated (mapDashboardStats). */
const STATS = {
	properties: {
		total: 1,
		occupied: 1,
		vacant: 0,
		occupancyRate: 100,
		totalMonthlyRent: 0,
		averageRent: 0,
	},
	tenants: { total: 0, active: 0, inactive: 0, newThisMonth: 0 },
	units: {
		total: 0,
		occupied: 0,
		vacant: 0,
		maintenance: 0,
		available: 0,
		averageRent: 0,
		occupancyRate: 0,
		totalPotentialRent: 0,
		totalActualRent: 0,
	},
	leases: { total: 0, active: 0, expired: 0, expiringSoon: 0 },
	maintenance: {
		total: 0,
		open: 0,
		inProgress: 0,
		completed: 0,
		completedToday: 0,
		avgResolutionTime: 0,
		byPriority: { low: 0, normal: 0, high: 0, urgent: 0 },
	},
	revenue: { monthly: 0, yearly: 0 },
};

beforeEach(() => {
	mockRpc.mockReset();
	mockRpc.mockResolvedValue({
		data: {
			stats: STATS,
			trends: {},
			time_series: {},
			activities: [],
			property_performance: [ROW],
		},
		error: null,
	});
});

describe("the dashboard's property rows", () => {
	it("carry the function's figures, and no trend it does not report", async () => {
		const data = await new QueryClient().query(
			dashboardBaseQueryOptions("2026-12-01"),
		);
		const [row] = data.propertyPerformance;
		expect(row).toEqual({
			property: "Maple Court",
			property_id: "p1",
			totalUnits: 3,
			occupiedUnits: 2,
			vacantUnits: 1,
			occupancyRate: 66.7,
			revenue: 21600,
			monthlyRevenue: 1800,
			potentialRevenue: 2700,
			address_line1: "1 Main St",
			property_type: "APARTMENT",
			status: "PARTIAL",
			open_maintenance: 1,
		});
	});
});

describe("the dashboard payload on the owner's local day", () => {
	beforeEach(() => {
		// The zone took effect: 03:30 UTC on Dec 2 is still Dec 1 in Chicago.
		expect(new Date(Date.UTC(2026, 11, 2, 3, 30)).getDate()).toBe(1);
		vi.useFakeTimers({ toFake: ["Date"] });
		vi.setSystemTime(new Date(2026, 11, 1, 23, 30));
	});

	afterEach(() => {
		vi.useRealTimers();
	});

	it("keys on the day and sends it as p_today", async () => {
		const options = dashboardBaseQueryOptions("2026-12-01");
		expect(options.queryKey).toEqual([
			...ownerDashboardKeys.analytics.all(),
			"page-data",
			"2026-12-01",
		]);
		await new QueryClient().query(options);
		expect(mockRpc).toHaveBeenCalledTimes(1);
		expect(mockRpc).toHaveBeenCalledWith("get_dashboard_data_v2", {
			p_user_id: "owner-1",
			p_today: "2026-12-01",
		});
	});

	it("the four select hooks read the local day's key and share one fetch", async () => {
		expect(new Date().toISOString().slice(0, 10)).toBe("2026-12-02");
		const { Wrapper, queryClient } = createTestWrapper();
		const { result } = renderHook(
			() => ({
				stats: useDashboardStats(),
				charts: useDashboardCharts(),
				performance: usePropertyPerformance(),
				activity: useDashboardActivity(),
			}),
			{ wrapper: Wrapper },
		);
		await waitFor(() => {
			expect(result.current.stats.isSuccess).toBe(true);
			expect(result.current.charts.isSuccess).toBe(true);
			expect(result.current.performance.isSuccess).toBe(true);
			expect(result.current.activity.isSuccess).toBe(true);
		});
		expect(mockRpc).toHaveBeenCalledTimes(1);
		expect(mockRpc).toHaveBeenCalledWith("get_dashboard_data_v2", {
			p_user_id: "owner-1",
			p_today: "2026-12-01",
		});
		const keys = queryClient
			.getQueryCache()
			.getAll()
			.map((q) => q.queryKey);
		expect(keys).toEqual([
			[...ownerDashboardKeys.analytics.all(), "page-data", "2026-12-01"],
		]);
	});
});
