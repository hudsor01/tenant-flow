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
 * modules that read expenses (EXPENSE_READERS). The recurring rules list sits
 * under `expenseKeys.all`, and a rule write uses the same fan-out: a new rule
 * adds its entries up to the owner's day.
 *
 * The single success or failure toast is fired by `createMutationCallbacks`;
 * a form must not toast again, and logs only in its own catch.
 */

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createMutationCallbacks } from "#hooks/create-mutation-callbacks";
import { useLocalToday } from "#hooks/use-local-today";
import { formatDate } from "#lib/formatters/date";
import {
	expenseKeys,
	expenseQueries,
	financialTaxQueries,
} from "./query-keys/expense-keys";
import {
	expenseMutations,
	isExpenseDateTaken,
} from "./query-keys/expense-mutation-options";
import {
	type CreateExpenseRecurrenceInput,
	expenseRecurrenceMutations,
	isRecurrenceCapError,
	isRecurrenceLastDateError,
} from "./query-keys/expense-recurrence-keys";
import { financialKeys } from "./query-keys/financial-keys";
import { maintenanceQueries } from "./query-keys/maintenance-keys";
import { ownerDashboardKeys } from "./query-keys/owner-dashboard-keys";
import { propertyQueries } from "./query-keys/property-keys";
import { reportKeys } from "./query-keys/report-keys";
import { analyticsQueries } from "./use-analytics";

/**
 * Every query an expense write can change (INVALIDATION FANOUT). The writes
 * that change expenses through the database use it too: a unit moved to
 * another property (`useUpdateUnitMutation`), a maintenance request moved to
 * another unit or deleted (`use-maintenance.ts`). A write that only stops
 * rules or relabels rows refreshes `expenseKeys.all` instead. Every client
 * write path is classified in `expense-invalidation.test.tsx`
 * (EXPENSE_WRITE_PATHS).
 */
export function expenseFanout(): ReadonlyArray<readonly unknown[]> {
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
 * Every active (non-soft-deleted) expense, newest first, paged past
 * PostgREST's max_rows inside `expenseQueries.list` (the Expense Report's
 * table, search and CSV). A bounded, filtered list is
 * `expenseQueries.filtered`.
 */
export function useExpenses(options?: { enabled?: boolean }) {
	return useQuery(expenseQueries.list(options));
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

/**
 * The create toast (UI-SPEC): a rule whose first date is after the owner's
 * day adds nothing yet, so the toast names the day its first entry is added.
 */
function recurrenceSavedMessage(
	_ruleId: string,
	input: CreateExpenseRecurrenceInput,
): string {
	return input.expense_date > input.today
		? `Recurring expense saved. The first entry is added on ${formatDate(input.expense_date)}.`
		: "Recurring expense saved";
}

/**
 * Adds a recurring expense and its entries up to the owner's day (pass
 * `today` from useLocalToday); `mutateAsync` resolves to the rule id. A first
 * date past the 12-month cap is the form's to show on its date field.
 */
export function useCreateExpenseRecurrenceMutation() {
	const queryClient = useQueryClient();

	return useMutation({
		...expenseRecurrenceMutations.create(),
		...createMutationCallbacks(queryClient, {
			invalidate: expenseFanout(),
			successMessage: recurrenceSavedMessage,
			errorContext: "Save recurring expense",
			inlineError: isRecurrenceCapError,
		}),
	});
}

/** Saves a recurring expense's edits; entries already added keep theirs. */
export function useUpdateExpenseRecurrenceMutation() {
	const queryClient = useQueryClient();

	return useMutation({
		...expenseRecurrenceMutations.update(),
		...createMutationCallbacks(queryClient, {
			invalidate: expenseFanout(),
			successMessage: "Changes saved",
			errorContext: "Update recurring expense",
			// The dialog shows a last date before an added entry on its field.
			inlineError: isRecurrenceLastDateError,
		}),
	});
}

/** Stops a recurring expense for good; entries already added stay. */
export function useStopExpenseRecurrenceMutation() {
	const queryClient = useQueryClient();

	return useMutation({
		...expenseRecurrenceMutations.stop(),
		...createMutationCallbacks(queryClient, {
			invalidate: expenseFanout(),
			successMessage: "Recurring expense stopped",
			errorContext: "Stop recurring expense",
		}),
	});
}
