/**
 * Expense hooks: the expense list, the tax documents, and every expense
 * write (66.4 D-23). Financial statement hooks remain in use-financials.ts.
 *
 * Query keys and queryOptions factories live in query-keys/expense-keys.ts;
 * the write factories in query-keys/expense-mutation-options.ts.
 *
 * INVALIDATION FANOUT (`expenseFanout`): every expense write invalidates each
 * query that reads expenses, so a saved, edited or deleted expense never
 * leaves a stale figure behind for a query's staleTime:
 *   - `expenseKeys.all`: the expense list (/expenses);
 *   - `maintenanceQueries.all()`: a request's Expenses card
 *     (`[maintenance, id, "expenses"]`), its detail's spend to date and the
 *     maintenance stats;
 *   - `financialKeys.all`: the expense summary, the income statement, cash
 *     flow and balance sheet (get_expense_summary) and the tax documents,
 *     whose key shares the `financials` root;
 *   - `reportKeys.all`: the financial report's expense breakdown, the
 *     property and maintenance reports and the year-end summary
 *     (get_expense_summary, get_maintenance_analytics,
 *     get_property_performance_analytics);
 *   - `analyticsQueries.all()`: the financial, maintenance, lease
 *     profitability and property performance pages (get_financial_overview,
 *     get_expense_summary, get_maintenance_analytics);
 *   - `ownerDashboardKeys.all`: the dashboard's revenue and expenses chart
 *     (get_expense_summary) and its stats;
 *   - `propertyQueries.details()`: each property's Performance card, whose
 *     key sits under its detail key.
 * `expense-invalidation.test.tsx` seeds one key of each reader and pins the
 * modules that read expenses (EXPENSE_READERS).
 *
 * The single success or failure toast is fired by `createMutationCallbacks`;
 * a form must not toast again, and logs only in its own catch.
 */

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createMutationCallbacks } from "#hooks/create-mutation-callbacks";
import { useLocalToday } from "#hooks/use-local-today";
import {
	expenseKeys,
	expenseQueries,
	financialTaxQueries,
} from "./query-keys/expense-keys";
import {
	expenseMutations,
	isExpenseDateTaken,
} from "./query-keys/expense-mutation-options";
import { financialKeys } from "./query-keys/financial-keys";
import { maintenanceQueries } from "./query-keys/maintenance-keys";
import { ownerDashboardKeys } from "./query-keys/owner-dashboard-keys";
import { propertyQueries } from "./query-keys/property-keys";
import { reportKeys } from "./query-keys/report-keys";
import { analyticsQueries } from "./use-analytics";

/** Every query an expense write can change (INVALIDATION FANOUT). */
function expenseFanout(): ReadonlyArray<readonly unknown[]> {
	return [
		expenseKeys.all,
		maintenanceQueries.all(),
		financialKeys.all,
		reportKeys.all,
		analyticsQueries.all(),
		ownerDashboardKeys.all,
		propertyQueries.details(),
	];
}

/**
 * Returns the active (non-soft-deleted) expense list. Bounded by
 * EXPENSES_LIST_DEFAULT_LIMIT inside `expenseQueries.list` so the SELECT is
 * never unbounded. Callers that need server-side pagination should call
 * `expenseQueries.list({ limit, offset })` directly via useQuery — there is
 * no separate paginated hook because no caller currently needs one (YAGNI).
 */
export function useExpenses(options?: { enabled?: boolean }) {
	return useQuery({
		...expenseQueries.list(options),
		select: (page) => page.data,
	});
}

export function useTaxDocuments(taxYear?: number) {
	const today = useLocalToday();
	const year = taxYear ?? Number(today.slice(0, 4));
	return useQuery(financialTaxQueries.taxDocuments(year, today));
}

/** Adds an expense; `mutateAsync` resolves to the new expense's id. */
export function useCreateExpenseMutation() {
	const queryClient = useQueryClient();

	return useMutation({
		...expenseMutations.create(),
		...createMutationCallbacks(queryClient, {
			invalidate: expenseFanout(),
			successMessage: "Expense saved",
			errorContext: "Save expense",
		}),
	});
}

/**
 * Saves an expense's edits. A date already taken by another entry of the same
 * recurring expense is the form's to show on its date field, not a toast.
 */
export function useUpdateExpenseMutation() {
	const queryClient = useQueryClient();

	return useMutation({
		...expenseMutations.update(),
		...createMutationCallbacks(queryClient, {
			invalidate: expenseFanout(),
			successMessage: "Changes saved",
			errorContext: "Update expense",
			inlineError: isExpenseDateTaken,
		}),
	});
}

/** Soft deletes an expense (`status = 'inactive'`). */
export function useDeleteExpenseMutation() {
	const queryClient = useQueryClient();

	return useMutation({
		...expenseMutations.softDelete(),
		...createMutationCallbacks(queryClient, {
			invalidate: expenseFanout(),
			successMessage: "Expense deleted",
			errorContext: "Delete expense",
		}),
	});
}
