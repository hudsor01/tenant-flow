/**
 * The analytics overview's page data holds what the page renders (66.2-39
 * fix round 1, part R).
 *
 * analyticsQueries.overviewPageData fetched get_financial_overview,
 * get_maintenance_analytics and the occupancy series, and returned a
 * financial, a maintenance and a lease slice; the overview page reads
 * `financial.metrics` alone. The lease slice was occupancyAsLeaseAnalytics:
 * its metrics written 0 and its renewal rates, distribution, lifecycle and
 * status breakdown written [], read nowhere. The query now makes the one call
 * the page needs and returns the slice it reads.
 *
 * Each analytics leaf keys on the owner's local day, last, and sends it as
 * p_today (66.3.1, DATE-01).
 */
import { QueryClient } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { mockRpc } = vi.hoisted(() => ({ mockRpc: vi.fn() }));

vi.mock("#lib/supabase/client", () => ({
	createClient: () => ({ rpc: mockRpc }),
}));
vi.mock("#lib/supabase/get-cached-user", () => ({
	getCachedUser: async () => ({ id: "owner-1" }),
}));

import { analyticsQueries } from "../use-analytics";

/** The owner's local day at 23:30 CST, already the next day in UTC. */
const TODAY = "2026-12-01";

/**
 * The owner-day clock: Chicago at 23:30 on December 1, when the UTC day is
 * December 2. A leaf that computed its own UTC day would send 2026-12-02.
 */
function atOwnerLateEvening() {
	vi.useFakeTimers({ toFake: ["Date"] });
	vi.setSystemTime(new Date(2026, 11, 1, 23, 30));
}

beforeEach(() => {
	mockRpc.mockReset();
	atOwnerLateEvening();
});

afterEach(() => {
	vi.useRealTimers();
});

describe("analyticsQueries.overviewPageData", () => {
	it("reads the overview and the revenue months, and returns the margin the page renders", async () => {
		mockRpc.mockImplementation((name: string) =>
			Promise.resolve(
				name === "get_financial_overview"
					? {
							data: {
								overview: {
									total_revenue: 120000,
									total_expenses: 30000,
									net_income: 90000,
								},
							},
							error: null,
						}
					: name === "get_revenue_trends_optimized"
						? {
								data: [
									{ month: "2026-12", revenue: 40000 },
									{ month: "2026-11", revenue: 40000 },
									{ month: "2025-12", revenue: 99999 },
								],
								error: null,
							}
						: { data: null, error: null },
			),
		);
		const options = analyticsQueries.overviewPageData(TODAY);
		expect(options.queryKey).toEqual(["analytics", "overview", TODAY]);
		const data = await new QueryClient().query(options);
		expect(mockRpc.mock.calls.map(([name]) => name)).toEqual([
			"get_financial_overview",
			"get_revenue_trends_optimized",
		]);
		expect(mockRpc).toHaveBeenCalledWith("get_financial_overview", {
			p_user_id: "owner-1",
			p_today: TODAY,
		});
		expect(mockRpc).toHaveBeenCalledWith("get_revenue_trends_optimized", {
			p_user_id: "owner-1",
			p_months: 12,
			p_today: TODAY,
		});
		// The financial page's Scheduled Margin (fix list P1-1): this year's
		// 80000 scheduled less 30000, over 80000; never the year of rent's 75%.
		expect(data).toEqual({
			financial: { metrics: { profitMargin: 62.5 } },
		});
	});
});

describe("the analytics leaves on the owner's day (DATE-01)", () => {
	it("lease profitability keys on the day and sends it to get_financial_overview", async () => {
		mockRpc.mockResolvedValue({ data: null, error: null });
		const options = analyticsQueries.leaseProfitability(TODAY);
		expect(options.queryKey).toEqual([
			"analytics",
			"lease",
			"profitability",
			TODAY,
		]);
		await new QueryClient().query(options);
		expect(mockRpc.mock.calls).toEqual([
			["get_financial_overview", { p_user_id: "owner-1", p_today: TODAY }],
		]);
	});

	it("maintenance keys on the day and sends it to get_maintenance_analytics", async () => {
		mockRpc.mockResolvedValue({ data: null, error: null });
		const options = analyticsQueries.maintenancePageData(TODAY);
		expect(options.queryKey).toEqual(["analytics", "maintenance", TODAY]);
		await new QueryClient().query(options);
		expect(mockRpc.mock.calls).toEqual([
			["get_maintenance_analytics", { user_id: "owner-1", p_today: TODAY }],
		]);
	});

	it("occupancy keys on the day and sends it to get_occupancy_trends_optimized", async () => {
		mockRpc.mockResolvedValue({ data: [], error: null });
		const options = analyticsQueries.occupancyPageData(TODAY);
		expect(options.queryKey).toEqual(["analytics", "occupancy", TODAY]);
		await new QueryClient().query(options);
		expect(mockRpc.mock.calls).toEqual([
			[
				"get_occupancy_trends_optimized",
				{ p_owner_id: "owner-1", p_months: 12, p_today: TODAY },
			],
		]);
	});

	it("keeps each leaf under its invalidation prefix", () => {
		for (const [prefix, key] of [
			[
				analyticsQueries.financial(),
				analyticsQueries.financialPageData(TODAY).queryKey,
			],
			[
				analyticsQueries.lease(),
				analyticsQueries.leaseProfitability(TODAY).queryKey,
			],
			[
				analyticsQueries.maintenance(),
				analyticsQueries.maintenancePageData(TODAY).queryKey,
			],
			[
				analyticsQueries.occupancy(),
				analyticsQueries.occupancyPageData(TODAY).queryKey,
			],
			[
				analyticsQueries.overview(),
				analyticsQueries.overviewPageData(TODAY).queryKey,
			],
			[
				analyticsQueries.propertyPerformance(),
				analyticsQueries.propertyPerformancePageData(TODAY).queryKey,
			],
		] as const) {
			expect(key.slice(0, prefix.length)).toEqual([...prefix]);
			expect(key.at(-1)).toBe(TODAY);
		}
	});
});
