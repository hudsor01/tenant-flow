/**
 * mapDashboardStats: get_dashboard_data_v2's stats, validated at the
 * boundary (CLAUDE.md rule #8; dashboard audit 2026-12-12).
 */
import { describe, expect, it } from "vitest";
import { mapDashboardStats } from "../dashboard-stats-mapper";

function rawStats(): Record<string, unknown> {
	return {
		properties: {
			total: 2,
			occupied: 2,
			vacant: 0,
			occupancyRate: 100,
			totalMonthlyRent: 3550,
			averageRent: null,
		},
		tenants: { total: 3, active: 3, inactive: 0, newThisMonth: 3 },
		units: {
			total: 5,
			occupied: 3,
			vacant: 2,
			maintenance: 0,
			available: 2,
			averageRent: 1520,
			occupancyRate: 60,
			occupancyChange: 0,
			occupancyChangeWindow: "2026-11-12/2026-12-12",
			totalPotentialRent: 7700,
			totalActualRent: 5000,
		},
		leases: { total: 3, active: 3, expired: 0, expiringSoon: 1 },
		maintenance: {
			total: 2,
			open: 2,
			inProgress: 0,
			completed: 0,
			completedToday: 0,
			avgResolutionTime: 0,
			byPriority: { low: 1, normal: 0, high: 0, urgent: 1 },
		},
		revenue: {
			monthly: 5000,
			yearly: 60000,
			growth: null,
			growthWindow: "2026-11-12/2026-12-12",
		},
	};
}

describe("mapDashboardStats", () => {
	it("keeps every figure, priorities under the RPC's own names", () => {
		const stats = mapDashboardStats(rawStats());
		expect(stats.maintenance.byPriority).toEqual({
			low: 1,
			normal: 0,
			high: 0,
			urgent: 1,
		});
		expect(stats.units.vacant).toBe(2);
		expect(stats.revenue.monthly).toBe(5000);
	});

	it("reads a null aggregate as zero", () => {
		expect(mapDashboardStats(rawStats()).properties.averageRent).toBe(0);
	});

	it("fails loudly, naming the path, when a key is renamed", () => {
		const raw = rawStats();
		(raw.maintenance as { byPriority: Record<string, number> }).byPriority = {
			low: 1,
			medium: 0,
			high: 0,
			emergency: 1,
		};
		expect(() => mapDashboardStats(raw)).toThrow(
			/stats shape at maintenance\.byPriority\.normal/,
		);
	});

	it("fails on a non-object", () => {
		expect(() => mapDashboardStats(null)).toThrow(/stats shape/);
	});
});
