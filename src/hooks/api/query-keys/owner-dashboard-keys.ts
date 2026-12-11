/**
 * Owner dashboard query-key factory. Hierarchical keys keyed off the
 * "owner-dashboard" root enable targeted cache invalidation (e.g.
 * `queryClient.invalidateQueries({ queryKey: ownerDashboardKeys.all })`).
 *
 * Lives in `query-keys/` per CLAUDE.md "Query Key Factories" — extracted
 * from `use-owner-dashboard.ts` during Phase 4 cycle-1 review to bring the
 * hook file under the 300-line cap.
 *
 * Only leaves with live consumers are included (per cycle-5 dead-code
 * pruning): `all` (invalidation sites), `analytics.pageData(today)`
 * (dashboardBaseQueryOptions), and `financial.chartData()` /
 * `financial.collectionRate()` (dashboardFinancialQueries). New keys should
 * be added when (not before) their first consumer lands.
 */
export const ownerDashboardKeys = {
	all: ["owner-dashboard"] as const,

	analytics: {
		all: () => [...ownerDashboardKeys.all, "analytics"] as const,
		/**
		 * The unified get_dashboard_data_v2 payload for the owner's local day
		 * (`YYYY-MM-DD`, 66.3.1 DATE-01). The day is the last element, so the
		 * cache rolls over with it and `ownerDashboardKeys.all` still prefixes it.
		 */
		pageData: (today: string) =>
			[...ownerDashboardKeys.analytics.all(), "page-data", today] as const,
	},

	financial: {
		all: () => [...ownerDashboardKeys.all, "financial"] as const,
		/**
		 * Every revenue/expense chart (`chartData`): the dashboard reader an
		 * expense write changes (get_expense_summary).
		 */
		charts: () =>
			[...ownerDashboardKeys.financial.all(), "revenue-trends"] as const,
		/**
		 * The revenue/expense chart for the owner's local day (`YYYY-MM-DD`, the
		 * last element): both RPCs resolve their month windows from it.
		 */
		chartData: (
			year: number,
			timeRange: string,
			months: number,
			today: string,
		) =>
			[
				...ownerDashboardKeys.financial.charts(),
				year,
				timeRange,
				months,
				today,
			] as const,
		/**
		 * Ledger-derived collection rate, keyed on the owner's local day
		 * (`YYYY-MM-DD`). get_collection_rate derives the owner's month from the
		 * same day (`p_today`), so the key and the figure roll over together.
		 * Sits under `financial` so every ledger mutation's
		 * `ownerDashboardKeys.all` fanout (55-05) already flushes the dashboard KPI.
		 */
		collectionRate: (today: string) =>
			[
				...ownerDashboardKeys.financial.all(),
				"collection-rate",
				today,
			] as const,
	},
};
