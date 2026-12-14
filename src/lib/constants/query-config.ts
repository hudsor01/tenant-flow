/**
 * TanStack Query Cache Configuration Constants
 *
 * Centralized cache times for consistent data freshness across the app.
 * All times are in milliseconds.
 *
 * Strategy:
 * - DETAIL: Short staleTime (5min) for frequently viewed single items
 * - LIST: Medium staleTime (10min) for paginated lists
 * - STATS: Medium staleTime (10min) for dashboard analytics
 * - REALTIME: No staleTime, auto-refetch every 30s
 * - SECURITY: Short staleTime (2min) for auth-related data
 */
export const QUERY_CACHE_TIMES = {
	/**
	 * Detail/single item queries (e.g., propertyQueries.detail(id))
	 * Used when viewing a specific entity
	 */
	DETAIL: {
		staleTime: 5 * 60 * 1000, // 5 minutes
		gcTime: 10 * 60 * 1000, // 10 minutes
	},

	/**
	 * List queries (e.g., usePropertyList(), useTenantList())
	 * Used for paginated tables and list views
	 */
	LIST: {
		staleTime: 10 * 60 * 1000, // 10 minutes
		gcTime: 30 * 60 * 1000, // 30 minutes
	},

	/**
	 * Statistics and analytics queries
	 * Used for dashboard widgets and summary cards
	 */
	STATS: {
		staleTime: 3 * 60 * 1000, // 3 minutes – reduces refetch churn
		gcTime: 5 * 60 * 1000, // 5 minutes
	},

	/**
	 * Analytics queries (longer cache for report data)
	 * Used for property analytics, financial reports
	 */
	ANALYTICS: {
		staleTime: 15 * 60 * 1000, // 15 minutes
		gcTime: 30 * 60 * 1000, // 30 minutes
	},

	/**
	 * Real-time data queries
	 * Used for live updates (e.g., notifications, activity feeds)
	 */
	REALTIME: {
		staleTime: 0, // Always stale, refetch on mount
		refetchInterval: 30 * 1000, // 30 seconds
		gcTime: 5 * 60 * 1000, // 5 minutes
	},

	/**
	 * Security-sensitive queries (auth, session, user profile)
	 * Shorter staleTime for fresher auth state
	 */
	SECURITY: {
		staleTime: 2 * 60 * 1000, // 2 minutes
		gcTime: 5 * 60 * 1000, // 5 minutes
	},

	/**
	 * Blog content queries (public marketing content)
	 * Shorter staleTime because n8n publishes new posts every hour
	 */
	BLOG: {
		staleTime: 2 * 60 * 1000, // 2 minutes
		gcTime: 10 * 60 * 1000, // 10 minutes
	},
} as const;

/**
 * `placeholderData` for a query keyed by one record (a property's units, a
 * request's expenses): no placeholder, so another record's result never
 * stands in while this one loads, as the app's default keepPreviousData
 * would let it (66.4-22 review cycle 35: each reader undid it on its own).
 * A function rather than `undefined`, which overrides the default the same
 * way but widens the query's inferred data type.
 */
export function noPlaceholder(): undefined {
	return undefined;
}
