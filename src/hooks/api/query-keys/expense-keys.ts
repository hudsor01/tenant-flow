import { queryOptions } from "@tanstack/react-query";
import { DiagnosticError } from "#lib/diagnostic-error";
import { handlePostgrestError } from "#lib/postgrest-error-handler";
import { createClient } from "#lib/supabase/client";
import { getCachedUser } from "#lib/supabase/get-cached-user";
import type { ExpenseRecord, PropertyStatus } from "#types/core";
import type { TaxDocumentsResult } from "#types/financial-statements";
import {
	type ExpenseCategory,
	expenseCategoryLabel,
} from "../../../../supabase/functions/_shared/expense-categories";
import { mapExpenseRow } from "./expense-mappers";
import { fetchRentReceivedInYear, financialKeys } from "./financial-keys";

export const financialTaxQueries = {
	taxDocuments: (year: number, today: string) =>
		queryOptions({
			queryKey: [...financialKeys.all, "tax-documents", year, today] as const,
			queryFn: async (): Promise<TaxDocumentsResult> => {
				const supabase = createClient();
				const user = await getCachedUser();
				const userId = user?.id;
				if (!userId) throw new Error("Not authenticated");

				// A cash-basis tax year: rent received from the rent ledger, less
				// the year's expenses. Before part L the income was today's
				// scheduled rent times twelve (get_dashboard_stats), for any year.
				const [rentReceived, expenseResult] = await Promise.all([
					fetchRentReceivedInYear(userId, year, "tax documents"),
					supabase.rpc("get_expense_summary", {
						p_user_id: userId,
						p_start_date: `${year}-01-01`,
						p_end_date: `${year}-12-31`,
						p_today: today,
					}),
				]);

				if (expenseResult.error)
					handlePostgrestError(expenseResult.error, "tax documents expenses");
				if (rentReceived === null) {
					return { status: "ledger-unavailable" };
				}

				const totalIncome = rentReceived;
				const expenseSummary = expenseResult.data as Record<
					string,
					unknown
				> | null;
				const totalExpenses = Number(expenseSummary?.total_amount ?? 0);
				const netIncome = Math.round((totalIncome - totalExpenses) * 100) / 100;

				return {
					status: "ready",
					documents: {
						period: {
							start_date: `${year}-01-01`,
							end_date: `${year}-12-31`,
							label: `Tax Year ${year}`,
						},
						taxYear: year,
						totals: { totalIncome, totalExpenses, netIncome },
						// Each category's expenses for the year, labelled from the shared
						// list: TenantFlow does not decide which are deductible
						// (DEDUCTIBILITY_NOTE).
						expenseCategories: (
							(expenseSummary?.categories ?? []) as Array<
								Record<string, unknown>
							>
						).map((c) => ({
							category: expenseCategoryLabel(c.category),
							amount: Number(c.amount ?? 0),
							percentage: Number(c.percentage ?? 0),
						})),
					},
				};
			},
			staleTime: 2 * 60 * 1000,
			gcTime: 10 * 60 * 1000,
		}),
};

// Separate root from financialKeys to preserve cache structure across consumers.
// The recurring rules sit under the same root, so expenseFanout's
// `expenseKeys.all` refreshes them with every expense write.
export const expenseKeys = {
	all: ["expenses"] as const,
	list: () => [...expenseKeys.all, "list"] as const,
	recurrences: () => [...expenseKeys.all, "recurrences"] as const,
};

// Real columns plus the property and unit through direct to-one embeds (one
// FK each, so unambiguous: RESEARCH Pitfall 11). Typed `string` so supabase-js
// returns a generic row shape validated at the mapExpenseRow boundary.
const EXPENSE_SELECT: string =
	"id, amount, description, expense_date, vendor_name, category, property_id, unit_id, maintenance_request_id, recurrence_id, status, created_at, properties(name, status), units(unit_number)";

/**
 * Select-scoped view of an expenses row: a Pick of the canonical
 * `ExpenseRecord = Tables<"expenses">` (no duplicate type, Rule #3), with
 * `category` narrowed to the shared slugs and the derived property name and
 * status and unit number from the embeds. `maintenance_request_id` is null
 * for a property expense.
 */
export type ExpenseRow = Pick<
	ExpenseRecord,
	| "id"
	| "amount"
	| "description"
	| "expense_date"
	| "vendor_name"
	| "property_id"
	| "unit_id"
	| "maintenance_request_id"
	| "recurrence_id"
	| "status"
	| "created_at"
> & {
	category: ExpenseCategory;
	property_name: string | null;
	property_status: PropertyStatus | null;
	unit_number: string | null;
};

/** A maintenance request's Expenses card row (maintenanceQueries.expenses). */
export type ExpenseCardRow = Pick<
	ExpenseRow,
	| "id"
	| "amount"
	| "description"
	| "expense_date"
	| "vendor_name"
	| "category"
	| "maintenance_request_id"
	| "status"
	| "created_at"
>;

export interface PaginatedExpenses {
	data: ExpenseRow[];
	total: number;
}

/**
 * Default ceiling applied when a caller doesn't specify `limit`. Matches the
 * PostgREST `max-rows` ceiling we run with project-wide and satisfies CLAUDE.md's
 * "all list queries MUST have .limit() or .range()" rule even on the legacy
 * useExpenses() path. Paginated callers pass an explicit limit + offset and
 * skip this fallback.
 */
const EXPENSES_LIST_DEFAULT_LIMIT = 1000;

/**
 * The /expenses list's filters (D-22): each applied only when set. `from` and
 * `to` are local YYYY-MM-DD days, inclusive. `limit` is required and at most
 * PostgREST's max_rows (1000), past which it truncates silently.
 */
interface ExpenseListFilters {
	propertyId?: string | null;
	category?: ExpenseCategory | null;
	from?: string | null;
	to?: string | null;
	limit: number;
	offset?: number;
}

function mapExpenseRows(data: unknown[] | null): ExpenseRow[] {
	return (data ?? []).map((row) =>
		mapExpenseRow(row as Record<string, unknown>),
	);
}

export const expenseQueries = {
	list: (options?: { enabled?: boolean; limit?: number; offset?: number }) =>
		queryOptions({
			queryKey: [
				...expenseKeys.list(),
				{ limit: options?.limit ?? null, offset: options?.offset ?? null },
			] as const,
			queryFn: async (): Promise<PaginatedExpenses> => {
				const supabase = createClient();

				// Always request the exact count so `total` is the true row count on
				// every path (CLAUDE.md: use `count`, never `data.length`). This is
				// the same unconditional COUNT(*) every other list factory pays.
				let q = supabase
					.from("expenses")
					.select(EXPENSE_SELECT, { count: "exact" })
					.neq("status", "inactive")
					.order("expense_date", { ascending: false })
					.order("id", { ascending: false });

				if (options?.limit !== undefined) {
					if (options?.offset !== undefined) {
						q = q.range(options.offset, options.offset + options.limit - 1);
					} else {
						q = q.limit(options.limit);
					}
				} else if (options?.offset !== undefined) {
					// CLAUDE.md: list queries MUST be bounded. Refuse offset-without-limit
					// rather than silently returning the full table under a paginated key.
					throw new DiagnosticError(
						"expenseQueries.list: offset requires limit (unbounded list queries are not allowed)",
					);
				} else {
					// No caller-supplied bound: apply the default ceiling so the SELECT
					// is never unbounded, even on the legacy non-paginated path.
					q = q.limit(EXPENSES_LIST_DEFAULT_LIMIT);
				}

				const { data, error, count } = await q;
				if (error) handlePostgrestError(error, "expenses");
				return { data: mapExpenseRows(data), total: count ?? 0 };
			},
			staleTime: 2 * 60 * 1000,
			gcTime: 10 * 60 * 1000,
			enabled: options?.enabled ?? true,
		}),

	/**
	 * The /expenses list and a property's recent expenses, filtered on the
	 * server (D-22): newest first, bounded by `.range()`, with the exact count
	 * of every matching row (never `rows.length`). The filters are the key.
	 */
	filtered: (filters: ExpenseListFilters) => {
		const key = {
			propertyId: filters.propertyId ?? null,
			category: filters.category ?? null,
			from: filters.from ?? null,
			to: filters.to ?? null,
			limit: filters.limit,
			offset: filters.offset ?? 0,
		};
		return queryOptions({
			queryKey: [...expenseKeys.list(), "filtered", key] as const,
			queryFn: async (): Promise<{ rows: ExpenseRow[]; total: number }> => {
				if (
					!Number.isInteger(key.limit) ||
					key.limit < 1 ||
					key.limit > EXPENSES_LIST_DEFAULT_LIMIT ||
					!Number.isInteger(key.offset) ||
					key.offset < 0
				) {
					throw new DiagnosticError(
						`filtered expense list: limit must be 1-${EXPENSES_LIST_DEFAULT_LIMIT} and offset a non-negative integer`,
					);
				}
				const supabase = createClient();
				let q = supabase
					.from("expenses")
					.select(EXPENSE_SELECT, { count: "exact" })
					.neq("status", "inactive");
				if (key.propertyId !== null) q = q.eq("property_id", key.propertyId);
				if (key.category !== null) q = q.eq("category", key.category);
				if (key.from !== null) q = q.gte("expense_date", key.from);
				if (key.to !== null) q = q.lte("expense_date", key.to);

				const { data, error, count } = await q
					.order("expense_date", { ascending: false })
					.order("id", { ascending: false })
					.range(key.offset, key.offset + key.limit - 1);
				if (error) handlePostgrestError(error, "expenses");
				return { rows: mapExpenseRows(data), total: count ?? 0 };
			},
			staleTime: 2 * 60 * 1000,
			gcTime: 10 * 60 * 1000,
		});
	},
};
