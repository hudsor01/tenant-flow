/**
 * Analytics Hooks & Query Options
 * TanStack Query hooks for analytics data with colocated query options
 *
 * React 19 + TanStack Query v5 patterns
 */

import { queryOptions } from "@tanstack/react-query";
import { unitStatusLabel } from "#lib/constants/status-types";
import { handlePostgrestError } from "#lib/postgrest-error-handler";
import { jsonArrayOrEmpty, jsonObjectOrEmpty } from "#lib/rpc-shape";
import { createClient } from "#lib/supabase/client";
import { getCachedUser } from "#lib/supabase/get-cached-user";
import type {
	FinancialMetricSummary,
	LeaseProfitability,
	PropertyPerformanceEntry,
} from "#types/analytics";
import type {
	FinancialAnalyticsPageData,
	MaintenanceInsightsPageData,
	OccupancyAnalyticsPageData,
	PropertyPerformancePageData,
} from "#types/analytics-page-data";
import type { OwnerPaymentSummaryResponse } from "#types/api-contracts";
import { fetchOccupancyTrends } from "./query-keys/analytics-keys";
import {
	mapFinancialOverview,
	mapLeaseProfitability,
	mapMaintenanceAnalytics,
	mapOccupancyAnalytics,
} from "./query-keys/analytics-mappers";
import {
	bestPerformerName,
	fetchCountedUnits,
	fetchEveryPropertyPerformanceRow,
	mapPropertyPerformance,
	unitCountsByProperty,
} from "./query-keys/property-performance-mappers";

/**
 * Analytics query factory
 */
export const analyticsQueries = {
	// Base keys for cache invalidation
	all: () => ["analytics"] as const,
	financial: () => [...analyticsQueries.all(), "financial"] as const,
	lease: () => [...analyticsQueries.all(), "lease"] as const,
	maintenance: () => [...analyticsQueries.all(), "maintenance"] as const,
	occupancy: () => [...analyticsQueries.all(), "occupancy"] as const,
	overview: () => [...analyticsQueries.all(), "overview"] as const,
	propertyPerformance: () =>
		[...analyticsQueries.all(), "property-performance"] as const,
	paymentSummary: () => [...analyticsQueries.all(), "payment-summary"] as const,

	// Query options
	financialPageData: (today: string) =>
		queryOptions({
			queryKey: [...analyticsQueries.financial(), today] as const,
			queryFn: async (): Promise<FinancialAnalyticsPageData> => {
				const supabase = createClient();
				const user = await getCachedUser();
				if (!user) throw new Error("Not authenticated");
				const userId = user.id;
				// get_financial_overview carries the headline totals and the lease
				// profitability; the monthly chart, the expense breakdown and the
				// Scheduled Net chart need the revenue-trend + expense series joined
				// by month (TYPE-02). Fetch all three in one round-trip, then map at
				// the boundary — no blind cast to a shape the RPC never returns.
				const [overviewResult, revenueResult, expenseResult] =
					await Promise.all([
						supabase.rpc("get_financial_overview", {
							p_user_id: userId,
							p_today: today,
						}),
						supabase.rpc("get_revenue_trends_optimized", {
							p_user_id: userId,
							p_months: 12,
							p_today: today,
						}),
						supabase.rpc("get_expense_summary", {
							p_user_id: userId,
							p_today: today,
						}),
					]);
				if (overviewResult.error)
					handlePostgrestError(overviewResult.error, "analytics");
				if (revenueResult.error)
					handlePostgrestError(revenueResult.error, "analytics");
				if (expenseResult.error)
					handlePostgrestError(expenseResult.error, "analytics expenses");
				return mapFinancialOverview(overviewResult.data, {
					revenueRows: jsonArrayOrEmpty<Record<string, unknown>>(
						revenueResult.data,
					),
					expenseSummary: expenseResult.data,
				});
			},
			staleTime: 2 * 60 * 1000,
			gcTime: 10 * 60 * 1000,
		}),

	/**
	 * Each lease's rent received less its expenses, the year to the owner's
	 * day (get_financial_overview's default period): the leases page's table,
	 * through the mapper the financial analytics page's reads.
	 */
	leaseProfitability: (today: string) =>
		queryOptions({
			queryKey: [...analyticsQueries.lease(), "profitability", today] as const,
			queryFn: async (): Promise<LeaseProfitability> => {
				const supabase = createClient();
				const user = await getCachedUser();
				if (!user) throw new Error("Not authenticated");
				const { data, error } = await supabase.rpc("get_financial_overview", {
					p_user_id: user.id,
					p_today: today,
				});
				if (error) handlePostgrestError(error, "analytics");
				return mapLeaseProfitability(data);
			},
			staleTime: 2 * 60 * 1000,
			gcTime: 10 * 60 * 1000,
		}),

	maintenancePageData: (today: string) =>
		queryOptions({
			queryKey: [...analyticsQueries.maintenance(), today] as const,
			queryFn: async (): Promise<MaintenanceInsightsPageData> => {
				const supabase = createClient();
				const user = await getCachedUser();
				if (!user) throw new Error("Not authenticated");
				const { data, error } = await supabase.rpc(
					"get_maintenance_analytics",
					{
						user_id: user.id,
						p_today: today,
					},
				);
				if (error) handlePostgrestError(error, "analytics");
				return mapMaintenanceAnalytics(data);
			},
			staleTime: 2 * 60 * 1000,
			gcTime: 10 * 60 * 1000,
		}),

	occupancyPageData: (today: string) =>
		queryOptions({
			queryKey: [...analyticsQueries.occupancy(), today] as const,
			queryFn: async (): Promise<OccupancyAnalyticsPageData> => {
				// DATA-01: get_occupancy_trends_optimized returns a jsonb ARRAY
				// (month DESC); the properties insights' chart plots each month.
				return mapOccupancyAnalytics(await fetchOccupancyTrends(12, today));
			},
			staleTime: 2 * 60 * 1000,
			gcTime: 10 * 60 * 1000,
		}),

	/**
	 * The analytics overview's headline figure: it reads only
	 * `financial.metrics`' scheduled margin, the financial page's Scheduled
	 * Margin (fix list P1-1): this year's scheduled rent, from the revenue
	 * trend's months, less this year's expenses (get_financial_overview), over
	 * that rent. It also fetched get_maintenance_analytics and the occupancy
	 * series for a maintenance and a lease slice read by no screen; both went
	 * in 66.2-39, and the financial slice's empty charts, lease profitability
	 * and unread figures in fix round 3.
	 */
	overviewPageData: (today: string) =>
		queryOptions({
			queryKey: [...analyticsQueries.overview(), today] as const,
			queryFn: async (): Promise<{
				financial: {
					metrics: Pick<FinancialMetricSummary, "profitMargin">;
				};
			}> => {
				const supabase = createClient();
				const user = await getCachedUser();
				if (!user) throw new Error("Not authenticated");
				const [overviewResult, revenueResult] = await Promise.all([
					supabase.rpc("get_financial_overview", {
						p_user_id: user.id,
						p_today: today,
					}),
					supabase.rpc("get_revenue_trends_optimized", {
						p_user_id: user.id,
						p_months: 12,
						p_today: today,
					}),
				]);
				if (overviewResult.error)
					handlePostgrestError(overviewResult.error, "analytics");
				if (revenueResult.error)
					handlePostgrestError(revenueResult.error, "analytics");
				// The never-throw mapper derives `metrics` as the financial page
				// does (TYPE-02 sibling), so the two pages state one margin.
				const { profitMargin } = mapFinancialOverview(overviewResult.data, {
					revenueRows: jsonArrayOrEmpty<Record<string, unknown>>(
						revenueResult.data,
					),
				}).metrics;
				return { financial: { metrics: { profitMargin: profitMargin ?? 0 } } };
			},
			staleTime: 2 * 60 * 1000,
			gcTime: 10 * 60 * 1000,
		}),

	propertyPerformancePageData: (today: string) =>
		queryOptions({
			queryKey: [...analyticsQueries.propertyPerformance(), today] as const,
			queryFn: async (): Promise<PropertyPerformancePageData> => {
				const user = await getCachedUser();
				if (!user) throw new Error("Not authenticated");
				// The trailing 30 days ending on the owner's day, named rather than
				// left to the default, so the window the page states is the one it
				// asked for; every property, as the page totals and lists them
				// all. Beside it the
				// owner's counted units (not soft-deleted, on a property that is
				// not), which give each property's units and occupancy count, the
				// portfolio's, the unit statistics and the active units list: the
				// RPC carries none of them, and they read 0, "0/0" and empty.
				const [performanceRows, countedUnits] = await Promise.all([
					fetchEveryPropertyPerformanceRow({
						p_user_id: user.id,
						p_timeframe: "30d",
						p_today: today,
					}),
					fetchCountedUnits(user.id),
				]);
				if (performanceRows.error)
					handlePostgrestError(performanceRows.error, "analytics");
				if (countedUnits.error)
					handlePostgrestError(countedUnits.error, "analytics units");
				const units = countedUnits.data ?? [];
				const byProperty = unitCountsByProperty(units);
				// Rent received is null, never 0, when the server's body predates
				// 20261110123116 (property-performance-mappers.ts).
				const result = mapPropertyPerformance(performanceRows.data);
				const occupancy =
					result.status === "ready" ? result.properties : result.occupancy;
				const received =
					result.status === "ready"
						? new Map(
								result.properties.map((p) => [p.propertyId, p.rentReceived]),
							)
						: null;
				const statusCount = (status: string) =>
					units.filter((u) => u.status === status).length;
				const performance = occupancy.map((r): PropertyPerformanceEntry => {
					const counts = byProperty.get(r.propertyId);
					return {
						property_id: r.propertyId,
						propertyName: r.propertyName,
						occupancyRate: r.occupancyRate,
						rentReceived: received?.get(r.propertyId) ?? null,
						totalUnits: counts?.total ?? 0,
						occupiedUnits: counts?.occupied ?? 0,
					};
				});
				const occupiedUnits = statusCount("occupied");
				return {
					metrics: {
						totalProperties: occupancy.length,
						totalUnits: units.length,
						occupiedUnits,
						// The portfolio's occupied share of its units, the figure its
						// "N of M occupied" line and the dashboard show (QA 2026-11-29
						// F47): a mean of per-property rates counted a property with
						// no units as 0% and weighted a 1-unit house like a 40-unit
						// building.
						averageOccupancy:
							units.length > 0 ? (occupiedUnits / units.length) * 100 : 0,
						rentReceived:
							result.status === "ready"
								? result.properties.reduce((sum, p) => sum + p.rentReceived, 0)
								: null,
						rentReceivedWindow:
							result.status === "ready" ? result.window : null,
						bestPerformer: bestPerformerName(performance),
					},
					performance,
					units: units.map((u) => ({
						property_id: u.property_id,
						unit_number: u.unit_number,
						status: u.status,
						bedrooms: u.bedrooms,
						bathrooms: u.bathrooms,
						rent: u.rent_amount,
					})),
					// Each status's count, under the units page's labels. The
					// maintenance count is named for what it counts (fix list
					// P1-8): units whose status is maintenance, never open
					// maintenance requests, which the dashboard counts.
					unitStats: [
						{ label: "Units", value: units.length },
						...(
							["occupied", "available", "reserved", "maintenance"] as const
						).map((status) => ({
							label:
								status === "maintenance"
									? "Units in maintenance"
									: unitStatusLabel(status),
							value: statusCount(status),
						})),
					],
				};
			},
			staleTime: 2 * 60 * 1000,
			gcTime: 10 * 60 * 1000,
		}),

	ownerPaymentSummary: () =>
		queryOptions({
			queryKey: analyticsQueries.paymentSummary(),
			queryFn: async (): Promise<OwnerPaymentSummaryResponse> => {
				const supabase = createClient();
				const user = await getCachedUser();
				if (!user) throw new Error("Not authenticated");
				const { data, error } = await supabase.rpc("get_billing_insights", {
					owner_id_param: user.id,
				});
				if (error) handlePostgrestError(error, "analytics");
				// Dollars from the rent ledger, and counts (20261110123114). A null
				// payload is "no data yet"; any other non-object throws, so the page
				// shows its error state rather than a summary of zeros.
				const raw = jsonObjectOrEmpty<Record<string, unknown>>(data, {});
				return {
					lateFeeTotal:
						typeof raw.lateFeeTotal === "number" ? raw.lateFeeTotal : 0,
					unpaidTotal:
						typeof raw.unpaidTotal === "number" ? raw.unpaidTotal : 0,
					unpaidCount:
						typeof raw.unpaidCount === "number" ? raw.unpaidCount : 0,
					tenantCount:
						typeof raw.tenantCount === "number" ? raw.tenantCount : 0,
				};
			},
			staleTime: 2 * 60 * 1000,
			gcTime: 10 * 60 * 1000,
		}),
};
