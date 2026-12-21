"use client";

/**
 * Financial chart sub-feature for the owner dashboard. Calls
 * `get_revenue_trends_optimized` and shapes the response into
 * `FinancialChartDatum[]` for the analytics financial chart.
 *
 * Extracted from `use-owner-dashboard.ts` during Phase 4 cycle-1 review.
 * Shares the canonical `ownerDashboardKeys` factory so cache invalidation
 * via `ownerDashboardKeys.financial.all()` flushes this query alongside
 * the rest of the financial section.
 */

import { queryOptions, useQuery } from "@tanstack/react-query";
import { useLocalToday } from "#hooks/use-local-today";
import { QUERY_CACHE_TIMES } from "#lib/constants/query-config";
import { DiagnosticError } from "#lib/diagnostic-error";
import { handlePostgrestError } from "#lib/postgrest-error-handler";
import { jsonArray, jsonObject } from "#lib/rpc-shape";
import { createClient } from "#lib/supabase/client";
import { getCachedUser } from "#lib/supabase/get-cached-user";
import { mapExpenseMonthlyTotals } from "./query-keys/expense-mappers";
import { ownerDashboardKeys } from "./query-keys/owner-dashboard-keys";

export interface FinancialChartDatum {
	date: string;
	/**
	 * SCHEDULED rent for the month (D-07): the rent of the leases running on
	 * the calendar month's last day (today, for this month), the rule of the
	 * Dashboard's 6-month chart. `get_revenue_trends_optimized` measured
	 * rolling windows labelled by the month they start in, so a lease counted
	 * a month early, until _revenue_trends_calendar_months (fix list P0-3).
	 */
	revenue: number;
	/**
	 * COLLECTED for the month: receipts actually recorded in the rent ledger
	 * (D-07). A separate figure with a separate meaning — it is NEVER summed
	 * with `revenue`, and `profit` deliberately stays revenue − expenses.
	 */
	collected: number;
	expenses: number;
	profit: number;
}

/**
 * The owner's current-month collection figures, the Rent Roll's own (D-08,
 * fix list P0-2): `get_collection_rate` reads `get_rent_roll`'s totals. All
 * money is DOLLARS and `rate` arrives from SQL as a percentage from 0 to 100,
 * already rounded to one decimal: never scale either again.
 *
 * The wire names stay `scheduled` and `collected` so a client deployed
 * before the migration keeps reading them; what they hold is:
 *   scheduled: what is due this month on tracked leases, the roll's Charged
 *     (the month's lines, credits subtracting), never below 0;
 *   collected: what was paid toward those lines, each line counted up to
 *     its amount, never above `scheduled`;
 *   trackedLeases / untrackedLeases: the month's leases with and without rent
 *     tracking, the roll's counts (collection-coverage.ts grades on them).
 */
export interface CollectionRateSummary {
	scheduled: number;
	collected: number;
	rate: number;
	trackedLeases: number;
	untrackedLeases: number;
}

/** No ledger rows yet: honest zeros, never a fabricated rate (D-08). */
const EMPTY_COLLECTION_RATE: CollectionRateSummary = {
	scheduled: 0,
	collected: 0,
	rate: 0,
	trackedLeases: 0,
	untrackedLeases: 0,
};

function toFiniteNumber(raw: Record<string, unknown>, field: string): number {
	const value = raw[field];
	// PostgREST can serialise `numeric` as a JSON string to preserve precision.
	const parsed = typeof value === "string" ? Number(value) : value;
	if (typeof parsed !== "number" || !Number.isFinite(parsed)) {
		throw new DiagnosticError(
			`mapCollectionRateRow: field '${field}' is missing or not a finite number`,
		);
	}
	return parsed;
}

function toCount(raw: Record<string, unknown>, field: string): number {
	const value = raw[field];
	if (typeof value !== "number" || !Number.isInteger(value) || value < 0) {
		throw new DiagnosticError(
			`mapCollectionRateRow: field '${field}' is missing or not a whole number of leases`,
		);
	}
	return value;
}

/**
 * Typed boundary mapper for one `get_collection_rate` row: no blind casts,
 * and a row that breaks the definition fails here, loudly, rather than
 * reaching the tile as a grade (the body before fix list P0-2 could return
 * more collected than due and a rate above 100).
 */
export function mapCollectionRateRow(
	raw: Record<string, unknown>,
): CollectionRateSummary {
	const summary: CollectionRateSummary = {
		scheduled: toFiniteNumber(raw, "scheduled"),
		collected: toFiniteNumber(raw, "collected"),
		rate: toFiniteNumber(raw, "rate"),
		trackedLeases: toCount(raw, "tracked_leases"),
		untrackedLeases: toCount(raw, "untracked_leases"),
	};
	const { scheduled, collected, rate } = summary;
	if (scheduled < 0 || collected < 0 || collected > scheduled) {
		throw new DiagnosticError(
			`mapCollectionRateRow: collected ${collected} of ${scheduled} due is outside 0 to what was due`,
		);
	}
	if (rate < 0 || rate > 100 || (scheduled === 0 && rate !== 0)) {
		throw new DiagnosticError(
			`mapCollectionRateRow: rate ${rate} is outside 0 to 100, or is not 0 with nothing due`,
		);
	}
	return summary;
}

export type FinancialTimeRange = "3m" | "6m" | "1y";

// Actual return shape of public.get_revenue_trends_optimized after the
// post-#749 repair migration (20260528231201_repair_analytics_rpcs.sql).
// Was previously typed as `FinancialMetrics` with a `.period` key, but
// the RPC has never emitted `period` -- it emits `month` (YYYY-MM string).
// The mismatch crashed `<ChartAreaInteractive>` on `/analytics/overview`
// and `/properties/units` (which no longer embeds it: QA 2026-11-29 F21
// folded that page into `/units`) with "Cannot read properties of undefined
// (reading 'localeCompare')" until cycle-1 review caught it.
interface RevenueTrendRow {
	month: string;
	revenue: number;
	collections: number;
	outstanding: number;
}

// Month windows only. The old `7d`/`30d` toggles both mapped to 1 → the chart
// collapsed to a single partial-month bucket (the schema has no day-level
// revenue: revenue = monthly expected MRR via get_revenue_trends_optimized).
// Mirrors the sibling analytics `revenue-expense-chart.tsx` range vocabulary.
const timeRangeToMonths: Record<FinancialTimeRange, number> = {
	"3m": 3,
	"6m": 6,
	"1y": 12,
};

const dashboardFinancialQueries = {
	/**
	 * `today` is the owner's local day (`YYYY-MM-DD`, useLocalToday). The year
	 * comes from it rather than a render-time `new Date()`, and both RPCs
	 * resolve their month windows from it as `p_today`.
	 */
	chartData: (timeRange: FinancialTimeRange, today: string) => {
		const months = timeRangeToMonths[timeRange] ?? 6;
		const currentYear = Number(today.slice(0, 4));
		return queryOptions({
			queryKey: ownerDashboardKeys.financial.chartData(
				currentYear,
				timeRange,
				months,
				today,
			),
			queryFn: async (): Promise<FinancialChartDatum[]> => {
				const supabase = createClient();
				const user = await getCachedUser();
				if (!user) throw new Error("Not authenticated");

				// Revenue (monthly MRR trend) and real per-month expenses in
				// parallel. Both RPCs key months as 'YYYY-MM' and both are dollars,
				// so they join cleanly by month.
				const [revenueResult, expenseResult] = await Promise.all([
					supabase.rpc("get_revenue_trends_optimized", {
						p_user_id: user.id,
						p_months: 12,
						p_today: today,
					}),
					supabase.rpc("get_expense_summary", {
						p_user_id: user.id,
						p_today: today,
					}),
				]);
				if (revenueResult.error)
					handlePostgrestError(revenueResult.error, "analytics");
				if (expenseResult.error)
					handlePostgrestError(expenseResult.error, "analytics expenses");

				const revenueData = revenueResult.data;
				if (!Array.isArray(revenueData) || revenueData.length === 0) return [];

				const trimmed = jsonArray<RevenueTrendRow>(revenueData)
					.sort((a, b) => a.month.localeCompare(b.month))
					.slice(-months);

				const expenseByMonth = new Map<string, number>(
					mapExpenseMonthlyTotals(expenseResult.data).map(
						(row): [string, number] => [row.month, row.amount],
					),
				);

				// Real expenses joined per month; profit = revenue - expenses.
				// (Previously hardcoded `expenses: 0` / `profit: revenue`, which
				// rendered a permanent, meaningless 100% margin.)
				//
				// D-07: `collected` rides alongside as a SEPARATE figure. It is not
				// added to `revenue` and `profit` is deliberately NOT re-based on it
				// — scheduled minus expenses stays the profit definition.
				return trimmed.map((item) => ({
					date: item.month,
					revenue: item.revenue ?? 0,
					collected: item.collections ?? 0,
					expenses: expenseByMonth.get(item.month) ?? 0,
					profit: (item.revenue ?? 0) - (expenseByMonth.get(item.month) ?? 0),
				}));
			},
			staleTime: 2 * 60 * 1000,
			gcTime: 10 * 60 * 1000,
			structuralSharing: true,
		});
	},

	/**
	 * Current-month collection rate from the rent roll's month lines
	 * (LEDGER-08, D-08, fix list P0-2). `today` is the owner's local day:
	 * `p_month` is omitted and the RPC derives the owner's month from
	 * `p_today`, which is also the cache key, so the key and the figure never
	 * disagree on the month.
	 */
	collectionRate: (today: string) =>
		queryOptions({
			queryKey: ownerDashboardKeys.financial.collectionRate(today),
			queryFn: async (): Promise<CollectionRateSummary> => {
				const supabase = createClient();
				const user = await getCachedUser();
				if (!user) throw new Error("Not authenticated");

				const { data, error } = await supabase.rpc("get_collection_rate", {
					p_user_id: user.id,
					p_today: today,
				});
				if (error) handlePostgrestError(error, "collection rate");

				const row = data?.[0];
				return row
					? mapCollectionRateRow(jsonObject<Record<string, unknown>>(row))
					: { ...EMPTY_COLLECTION_RATE };
			},
			...QUERY_CACHE_TIMES.STATS,
		}),
};

/**
 * Revenue/expense chart data fetched from the financial analytics RPC.
 * Uses server-calculated revenue/expense/netIncome so the chart reflects
 * actual expenses instead of placeholders.
 */
export function useFinancialChartData(timeRange: FinancialTimeRange = "6m") {
	const today = useLocalToday();
	return useQuery(dashboardFinancialQueries.chartData(timeRange, today));
}

/**
 * Collection rate (collected ÷ due) for the owner's current month, from the
 * rent roll's month lines, with the roll's tracked and untracked lease
 * counts. An owner with no ledger data gets an honest zero: the RPC returns
 * `rate = 0` when nothing is due rather than inventing a number (D-08).
 */
export function useCollectionRate() {
	const today = useLocalToday();
	return useQuery(dashboardFinancialQueries.collectionRate(today));
}
