"use client";

import * as Sentry from "@sentry/nextjs";
import type { PostgrestError } from "@supabase/supabase-js";
import type { DefaultOptions, DehydratedState } from "@tanstack/react-query";
import {
	focusManager,
	HydrationBoundary,
	keepPreviousData,
	onlineManager,
	QueryClient,
} from "@tanstack/react-query";
import { PersistQueryClientProvider } from "@tanstack/react-query-persist-client";
import type { ReactNode } from "react";
import { useEffect, useState } from "react";
import { trackSaveOutcomes } from "#hooks/api/use-pending-mutations";
import { isExpectedRefusal } from "#lib/expected-refusal-error";
import { createLogger } from "#lib/frontend-logger";
import { isPostgrestNotFound } from "#lib/postgrest-error-handler";
import { createQueryErrorHandlers } from "./query-error-handler";

function isClientError(error: unknown): boolean {
	if (
		typeof error === "object" &&
		error !== null &&
		"code" in error &&
		"message" in error &&
		"details" in error
	) {
		const postgrestError = error as PostgrestError;
		return /^4/.test(postgrestError.code ?? "");
	}
	return false;
}

import { buildPersistOptions, createIdbPersister } from "./query-persistence";

const logger = createLogger({ component: "QueryProvider" });
const queryErrorHandlers = createQueryErrorHandlers(logger);

interface QueryProviderProps {
	children: ReactNode;
	dehydratedState?: DehydratedState;
}

export function QueryProvider({
	children,
	dehydratedState,
}: QueryProviderProps) {
	// Created once, synchronously: the provider renders the same root
	// component type from its first render (L-01; see createIdbPersister).
	// Page content waits for the restore it starts (AfterCacheRestore), so no
	// page hydrates against server HTML the restored cache disagrees with.
	const [persister] = useState(() =>
		createIdbPersister(logger, QUERY_CACHE_KEY),
	);
	const [queryClient] = useState(() => {
		const client = new QueryClient({
			defaultOptions: {
				queries: {
					// Structural sharing for automatic re-render optimization
					structuralSharing: true,

					// Stale time - data is fresh for 5 minutes
					staleTime: 5 * 60 * 1000,

					// Cache time - unused data kept in cache for 10 minutes
					gcTime: 10 * 60 * 1000,

					// Advanced retry logic with jittered exponential backoff
					retry: queryErrorHandlers.retry,
					retryDelay: queryErrorHandlers.retryDelay,

					// Smart refetch behavior
					refetchOnWindowFocus: true,
					refetchOnReconnect: "always",
					refetchOnMount: true,

					// Network mode for offline support
					networkMode: "online",

					// Throw errors in render (better error boundaries)
					throwOnError: false,

					// Keep previous data during refetch (official v5 helper)
					placeholderData: keepPreviousData,
				},
				mutations: {
					// Network mode
					networkMode: "online",

					// Global mutation cache
					gcTime: 5 * 60 * 1000,

					// Global mutation events
					onSuccess: queryErrorHandlers.onMutationSuccess,
					onError: queryErrorHandlers.onMutationError,
				},
			},
		});
		// The sync indicator's "Not saved" outlives the failed mutation's gc
		// only if it saw the failure settle: record from the first moment.
		trackSaveOutcomes(client);
		return client;
	});

	// Configure focus and online managers for advanced UX
	useEffect(() => {
		// Focus manager: refetch queries when window regains focus
		focusManager.setEventListener((handleFocus) => {
			if (typeof window !== "undefined") {
				const handleFocusIn = () => handleFocus(true);
				const handleFocusOut = () => handleFocus(false);

				window.addEventListener("focus", handleFocusIn);
				window.addEventListener("blur", handleFocusOut);

				return () => {
					window.removeEventListener("focus", handleFocusIn);
					window.removeEventListener("blur", handleFocusOut);
				};
			}
			return () => {}; // No-op cleanup for SSR
		});

		// Online manager: pause/resume queries based on network status
		onlineManager.setEventListener((setOnline) => {
			if (typeof window !== "undefined") {
				const handleOnline = () => setOnline(true);
				const handleOffline = () => setOnline(false);

				window.addEventListener("online", handleOnline);
				window.addEventListener("offline", handleOffline);

				// Set initial online status
				setOnline(navigator.onLine);

				return () => {
					window.removeEventListener("online", handleOnline);
					window.removeEventListener("offline", handleOffline);
				};
			}
			return () => {}; // No-op cleanup for SSR
		});
	}, []);

	useEffect(() => {
		if (
			typeof window === "undefined" ||
			process.env.NODE_ENV === "production"
		) {
			return;
		}

		const defaults = queryClient.getDefaultOptions();
		window.__TENANTFLOW_QUERY_DEFAULTS__ = defaults as Pick<
			DefaultOptions,
			"queries" | "mutations"
		>;
		window.__TENANTFLOW_QUERY_CLIENT__ = queryClient;
		window.__TENANTFLOW_QUERY_CACHE_KEY__ = QUERY_CACHE_KEY;

		return () => {
			delete window.__TENANTFLOW_QUERY_DEFAULTS__;
			delete window.__TENANTFLOW_QUERY_CLIENT__;
			delete window.__TENANTFLOW_QUERY_CACHE_KEY__;
		};
	}, [queryClient]);

	// Capture query and mutation errors to Sentry
	useEffect(() => {
		// Capture query errors to Sentry (skip expected 4xx client errors)
		const queryUnsubscribe = queryClient.getQueryCache().subscribe((event) => {
			if (event.type === "updated" && event.query.state.status === "error") {
				const error = event.query.state.error;
				// 4xx errors are expected (auth errors, validation) - not bugs, and
				// neither is a `.single()` read that found no row (not found).
				if (isClientError(error) || isPostgrestNotFound(error)) return;
				Sentry.captureException(error, {
					tags: { source: "react-query" },
					contexts: {
						react_query: {
							queryKey: JSON.stringify(event.query.queryKey),
							queryHash: event.query.queryHash,
						},
					},
				});
			}
		});

		// Capture mutation errors to Sentry (skip expected 4xx client errors)
		const mutationUnsubscribe = queryClient
			.getMutationCache()
			.subscribe((event) => {
				if (
					event.type === "updated" &&
					event.mutation.state.status === "error"
				) {
					const error = event.mutation.state.error;
					// 4xx errors are expected (validation, conflicts) - not bugs, and
					// neither is a refusal the app explains (a plan limit, a wrong
					// password, a bank row already reviewed).
					if (isClientError(error) || isExpectedRefusal(error)) return;
					Sentry.captureException(error, {
						tags: { source: "react-query-mutation" },
						contexts: {
							react_query: {
								mutationKey: event.mutation.options.mutationKey
									? JSON.stringify(event.mutation.options.mutationKey)
									: undefined,
							},
						},
					});
				}
			});

		return () => {
			queryUnsubscribe();
			mutationUnsubscribe();
		};
	}, [queryClient]);

	const hydrateContent = (
		<HydrationBoundary state={dehydratedState}>{children}</HydrationBoundary>
	);

	return (
		<PersistQueryClientProvider
			client={queryClient}
			persistOptions={buildPersistOptions({
				persister,
				maxAge: QUERY_CACHE_MAX_AGE,
				buster: QUERY_CACHE_BUSTER,
			})}
			// Restored rows paint at once, then every query revalidates: a
			// reload shows what changed since it was cached (another tab, a
			// webhook, a signature) instead of waiting out the 5-minute
			// staleTime. TanStack's documented restore pattern; the queries
			// are not mounted yet, so each refetches when it subscribes.
			onSuccess={() => {
				void queryClient.invalidateQueries();
			}}
		>
			{hydrateContent}
		</PersistQueryClientProvider>
	);
}

const QUERY_CACHE_KEY = "tenantflow-query-cache";
// Bump when a persisted query's return shape changes (CLAUDE.md, Data layer).
// v2: financialQueries.balanceSheet returns BalanceSheetResult
// ({ status, sheet }), not a { data, success } wrapper of BalanceSheetData; a
// v1 entry read back from IndexedDB is neither shape the page knows and
// rendered as a $0 sheet.
// v3: the rent-ledger statements and rent received. financialQueries.
// incomeStatement and .cashFlow return IncomeStatementResult / CashFlowResult
// ({ status, statement | report }), not that wrapper; reportAnalyticsQueries.
// yearEnd YearEndResult and financialTaxQueries.taxDocuments
// TaxDocumentsResult; propertyQueries.performance a PropertyPerformanceResult;
// and analyticsQueries.propertyPerformancePageData and reportAnalyticsQueries.
// properties name rent received where they held `monthlyRevenue`/`revenue`. A
// v2 entry of any of them would render as an empty or $0 report.
// v4: the computed dashboard, expense and maintenance figures (part M). The
// owner dashboard payload carries the overview's windowed trends,
// financialQueries.expenseSummary yearOverYear, analyticsQueries.
// maintenancePageData costs and nullable trends, reportAnalyticsQueries.
// maintenance costs, and the financial metrics no cashFlow. A v3 entry would draw the overview's and the
// expenses page's trends as unavailable and crash the insights tab on its
// missing costs until the refetch landed.
// v5: part N's shapes. The owner dashboard payload's metricTrends carry a
// window and a nullable percentChange; analyticsQueries.financialPageData
// carries leaseProfitability (and .leaseProfitability() is new); the income
// statement's expenses, the cash flow's activities and the balance sheet's
// groups lost their no-source lines; reportAnalyticsQueries.yearEnd and
// .properties rows carry `deleted`, .properties lost its literal summary
// counts and trends, .financial is the expense breakdown alone (by vendor
// until v19) and .tenants the three figures with a source. A v4 entry would
// read as a sheet, statement or table missing the fields the pages now expect
// until the refetch landed.
// v6: part Q's shapes. financialTaxQueries.taxDocuments' totals are
// totalIncome, totalExpenses and netIncome, and its expense rows lost
// `deductible`, with no Schedule E, depreciation or mortgage-interest fields
// (none had a source); analyticsQueries.propertyPerformancePageData lost its
// visitor analytics and revenue trends and its rows their literal trend, and
// fills its units from the counted units. A v5 entry would read as a page with
// no expenses or net figure, or as "0 of 0" units, until the refetch landed.
// v7: fix round 3 dropped the fields no screen or export reads.
// analyticsQueries' financial, overview, maintenance, occupancy, lease
// profitability and property performance page data, reportKeys.revenue,
// .properties and .yearEnd, and financialQueries.incomeStatement (no gross
// profit, operating income, profit margin or previous period) all lost
// fields, unitQueries.list's rows gained `propertyName`, from the property
// the list now embeds, maintenanceQueries.list's rows gained `propertyName`,
// `unitNumber` and `tenantName`, from the unit, property and tenant it now
// embeds, maintenanceQueries.detail gained the same and `tenantEmail` and
// `tenantPhone`, and leaseQueries.detail carries `tenant` and `unit` (with
// the unit's `property`) in place of its raw `tenants` and `units` embeds.
// A v6 entry would carry the old shapes until the refetch landed.
// v8: fix round 4 dropped what the ledger-unavailable results carried that
// no page read: financialTaxQueries.taxDocuments' taxYear,
// financialQueries.balanceSheet's asOfDate, .cashFlow's and .incomeStatement's
// period, and reportAnalyticsQueries.yearEnd's year. A v7 entry would carry
// them until the refetch landed.
// v9: tenantQueries' rows (list, allTenants, withLease, detail) carry
// `move_out_date` and `move_out_reason`, the record "Mark as moved out" now
// saves. A v8 entry would show a moved-out tenant with no move-out record
// until the refetch landed.
// v10: maintenanceQueries' list rows carry `vendorName` and its detail rows
// `vendorTrade`, `vendorPhone` and `vendorEmail` (vendor assignment). A v9
// entry would show an assigned request with no vendor until the refetch
// landed.
// v11: rentLedgerQueries' entry rows carry `lateAfter` (the due date plus the
// lease's grace period, from get_lease_ledger). A v10 entry has none, so no
// charge would read as late until the refetch landed.
// v12: maintenanceQueries.expenses' rows carry `created_at`, the time the
// request's timeline shows an expense added at. A v11 entry has none, so its
// expenses would show at their expense date until the refetch landed.
// v13: leaseQueries.list's rows are LeaseListRow, the ten columns its readers
// use plus the tenant and unit embeds, not every leases column (QA API-05). A
// v12 entry carries the full row the list no longer selects.
// v14: inspectionQueries.detailQuery carries `property` and `unit` (the
// header names both), and the property performance metrics carry
// `bestPerformer` and a unit-weighted occupancy. A v13 entry has neither.
// v15: tenantQueries' rows carry each lease's `unit_id`, which the
// maintenance form's tenant picker filters on (QA 2026-11-29 F40). A v14
// entry has none, so the picker would offer no tenant until the refetch
// landed.
// v16: the owner dashboard payload lost the overview's separate windowed
// trends; the overview reads metricTrends, as the dashboard does (66.3 FIX-03).
// analyticsQueries.financialPageData's expense breakdown rows lost the
// always-null `change` no list drew. A v15 entry carries the dropped fields
// until the refetch landed.
// v17: rentLedgerQueries.entries' rows gained `createdAt` (get_lease_ledger,
// 20261201125304), which dates a reversal on the lease timeline. A v16 entry
// has none, so a reversal would sit at the reversed charge's date until the
// refetch landed.
// v18: owner-day figures are keyed by the owner's local day (66.3.1), which
// each sends as p_today. A v17 entry, keyed without the day, matches no query
// any more; the bump drops those entries instead of leaving them in IndexedDB
// until the 24-hour max age.
// v19: get_expense_summary categories are category slugs (labelled from
// supabase/functions/_shared/expense-categories.ts), expense list rows
// carry property_id, unit_id, category, recurrence_id, property_status and
// unit_number, and maintenanceQueries.expenses' rows carry category (Phase
// 66.4). A v18 entry would print vendor names as categories and list rows
// with none of the new fields until the refetch landed.
// v20: the owner notification settings gained categories.rentLate (Phase
// 66.5, the Late Rent switch). A v19 entry has none, so the switch would
// fall back to its default until the refetch landed.
// v21: the collection rate gained trackedLeases and untrackedLeases and now
// holds the Rent Roll's figures (fix list P0-2), the analytics overview's
// headline figures became the year-to-date scheduled margin and the
// financial page's metrics the year-to-date scheduled rent and net (P1-1),
// and the analytics revenue months moved to calendar months (P0-3). A v20
// entry would paint the tile's start-tracking state (no counts), an
// annualized margin and net, and the month-early series until the refetch
// landed.
// v22: leaseQueries.expiringEnriched's rows carry `lease_status` and
// `tenant_signed_at`, which the dashboard's Renew dialog reads (UX-17). A v21
// entry has neither, so a signed lease's rent would read as open to change
// until the refetch landed.
// v23: maintenance requests carry `completion_notes` (LEFT-03). A v22 entry has
// none, so a completed request would hide its note until the refetch landed.
// v24: the balance sheet, income statement and cash flow carry security
// deposits (66.6 DEP-04). A v23 entry has none of those figures, so a line
// would format undefined until the refetch landed.
// v25: the year-end summary and the tax documents carry the deposit money kept
// in the year. A v24 entry has none, so that line would format undefined.
// v26: expenses carry `split_id` (phase 77). A v25 entry has none, so a part
// of a split receipt would open without its note and shared receipt.
// v27: the rent roll's upcoming ledgers carry their start day. A v26 entry is a
// list of ids, so a lease that starts later would read "Start tracking".
const QUERY_CACHE_BUSTER = "tenantflow-cache-v27";
const QUERY_CACHE_MAX_AGE = 1000 * 60 * 60 * 24; // 24 hours

declare global {
	interface Window {
		__TENANTFLOW_QUERY_DEFAULTS__?: Pick<
			DefaultOptions,
			"queries" | "mutations"
		>;
		__TENANTFLOW_QUERY_CLIENT__?: QueryClient;
		__TENANTFLOW_QUERY_CACHE_KEY__?: string;
	}
}
