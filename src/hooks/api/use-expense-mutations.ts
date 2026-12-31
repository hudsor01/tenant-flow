/**
 * Expense hooks: the expense list, the tax documents, and every expense
 * write (66.4 D-23). Financial statement hooks remain in use-financials.ts.
 *
 * Query keys and queryOptions factories live in query-keys/expense-keys.ts;
 * the write factories in query-keys/expense-mutation-options.ts.
 *
 * INVALIDATION FANOUT (`expenseFanout`): every expense write invalidates each
 * query that reads expenses, so a saved, edited or deleted expense never
 * leaves a stale figure behind for a query's staleTime, and beside them only
 * the dashboard root every domain mutation refreshes:
 *   - `expenseKeys.all`: the expense lists (/expenses) and the recurring
 *     rules;
 *   - `maintenanceQueries.expenseCards()`: each request's Expenses card and
 *     the spend to date it sums (a request's detail, stats, photos and status
 *     history read no expense: get_maintenance_stats counts requests);
 *   - `financialKeys.all`: the expense summary, the income statement, cash
 *     flow and balance sheet (get_expense_summary) and the tax documents,
 *     whose key shares the `financials` root;
 *   - the financial, property, maintenance and year-end reports
 *     (`reportKeys.financialReports()`, `propertyReports()`,
 *     `maintenanceReports()`, `yearEndReports()`: get_expense_summary,
 *     get_property_performance_analytics, get_maintenance_analytics); the
 *     revenue, occupancy and tenant reports read none;
 *   - the financial, lease profitability, maintenance, overview and property
 *     performance pages (`analyticsQueries.financial()`, `lease()`,
 *     `maintenance()`, `overview()`, `propertyPerformance()`:
 *     get_financial_overview, get_expense_summary, get_maintenance_analytics);
 *     the occupancy page and the payment summary read none;
 *   - `ownerDashboardKeys.all`: the dashboard's revenue and expenses chart
 *     (get_expense_summary); get_dashboard_data_v2 and the collection rate
 *     read none, and refresh under it because every domain mutation includes
 *     the dashboard root (CLAUDE.md, Data layer);
 *   - `propertyQueries.performances()`: each property's Performance card
 *     (get_property_performance_analytics); a property's detail reads none.
 * `expense-invalidation.test.tsx` seeds one key of each reader, and of each
 * query beside them that reads no expense, and pins the modules that read
 * expenses (EXPENSE_READERS). Adding a rule uses the same fan-out: a new rule
 * adds its entries up to the owner's day. Editing or stopping one changes no
 * expense (an edit applies to entries added from then on), so it refreshes
 * the rules under `expenseKeys.all` and the dashboard root only
 * (`ruleWriteInvalidation`).
 *
 * The single success or failure toast is fired by `createMutationCallbacks`;
 * a form must not toast again, and logs only in its own catch.
 */

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createMutationCallbacks } from "#hooks/create-mutation-callbacks";
import { useLocalToday } from "#hooks/use-local-today";
import { formatCount } from "#lib/formatters/count";
import { formatDate } from "#lib/formatters/date";
import { isPostgrestNotFound } from "#lib/postgrest-error-handler";
import {
	isExpenseDateRefusal,
	isRecurrenceLastDateRefusal,
} from "#lib/validation/expense-refusals";
import {
	expenseKeys,
	expenseQueries,
	financialTaxQueries,
} from "./query-keys/expense-keys";
import {
	type CreateExpenseSplitInput,
	expenseMutations,
} from "./query-keys/expense-mutation-options";
import {
	type CreateExpenseRecurrenceInput,
	expenseRecurrenceMutations,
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
		maintenanceQueries.expenseCards(),
		financialKeys.all,
		reportKeys.financialReports(),
		reportKeys.propertyReports(),
		reportKeys.maintenanceReports(),
		reportKeys.yearEndReports(),
		analyticsQueries.financial(),
		analyticsQueries.lease(),
		analyticsQueries.maintenance(),
		analyticsQueries.overview(),
		analyticsQueries.propertyPerformance(),
		ownerDashboardKeys.all,
		propertyQueries.performances(),
	];
}

/**
 * What editing or stopping a recurring expense changes: the rule and its
 * date limits, under `expenseKeys.all`, and no expense (an edit applies to
 * entries added from then on). The dashboard root is the one every domain
 * mutation refreshes (CLAUDE.md, Data layer).
 */
function ruleWriteInvalidation(): ReadonlyArray<readonly unknown[]> {
	return [expenseKeys.all, ownerDashboardKeys.all];
}

/**
 * Every active (non-soft-deleted) expense, latest date first, paged past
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

/**
 * Adds an expense; `mutateAsync` resolves to the new expense's id. A one-off
 * expense has no recurring expense (`recurrence_id`), so no date refusal can
 * reach it (66.4-22 review cycle 27): every failure is the one toast.
 */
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
 * Adds one receipt as an expense on each property it is split across;
 * `mutateAsync` resolves to the expense its receipt is stored under.
 */
export function useCreateExpenseSplitMutation() {
	const queryClient = useQueryClient();

	return useMutation({
		...expenseMutations.createSplit(),
		...createMutationCallbacks(queryClient, {
			invalidate: expenseFanout(),
			successMessage: (_id: string, input: CreateExpenseSplitInput) =>
				`Receipt split into ${formatCount(input.parts.length, "expense")}`,
			errorContext: "Save split receipt",
		}),
	});
}

/**
 * A write that matched no row: the expense was deleted, or the recurring
 * expense stopped (or its property deleted), meanwhile. The updates' and the
 * stop's `goneError`, and what their dialogs check to close.
 */
export function isEditTargetGone(error: unknown): boolean {
	return isPostgrestNotFound(error);
}

/**
 * Saves an expense's edits. A date already taken by another entry of the same
 * recurring expense, or past its rule's bound, is the form's to show on its
 * date field, not a toast (`expenseDateRefusal`). An expense deleted
 * meanwhile (another tab) matches no row: that is said in its own toast, not
 * reported as a failure, and every expense reader is read again
 * (`expenseFanout`), so it leaves the lists and the figures.
 */
export function useUpdateExpenseMutation() {
	const queryClient = useQueryClient();

	return useMutation({
		...expenseMutations.update(),
		...createMutationCallbacks(queryClient, {
			invalidate: expenseFanout(),
			successMessage: "Changes saved",
			errorContext: "Update expense",
			inlineError: isExpenseDateRefusal,
			goneError: {
				when: isEditTargetGone,
				notice: "This expense was deleted, so it can't be edited.",
			},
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
 * day adds nothing yet, so the toast names its first entry's date. Not the
 * day it is added (66.4-22 review cycle 31): the 05:15 UTC run adds it the
 * evening before for an owner west of UTC.
 */
function recurrenceSavedMessage(
	_ruleId: string,
	input: CreateExpenseRecurrenceInput,
): string {
	return input.expense_date > input.today
		? `Recurring expense saved. Its first entry is dated ${formatDate(input.expense_date)}.`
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
			// The dialog shows a first date past the cap on its date field.
			inlineError: isExpenseDateRefusal,
		}),
	});
}

/**
 * Saves a recurring expense's edits; entries already added keep theirs. A
 * rule stopped meanwhile is said in its own toast, not reported as a
 * failure, and the rules are read again.
 */
export function useUpdateExpenseRecurrenceMutation() {
	const queryClient = useQueryClient();

	return useMutation({
		...expenseRecurrenceMutations.update(),
		...createMutationCallbacks(queryClient, {
			invalidate: ruleWriteInvalidation(),
			successMessage: "Changes saved",
			errorContext: "Update recurring expense",
			// The dialog shows a last date before an added entry on its field.
			inlineError: isRecurrenceLastDateRefusal,
			goneError: {
				when: isEditTargetGone,
				notice: "This recurring expense was stopped, so it can't be edited.",
			},
		}),
	});
}

/**
 * Stops a recurring expense for good; entries already added stay. One
 * stopped meanwhile is said in its own toast, not reported as a failure, and
 * the rules are read again.
 */
export function useStopExpenseRecurrenceMutation() {
	const queryClient = useQueryClient();

	return useMutation({
		...expenseRecurrenceMutations.stop(),
		...createMutationCallbacks(queryClient, {
			invalidate: ruleWriteInvalidation(),
			successMessage: "Recurring expense stopped",
			errorContext: "Stop recurring expense",
			goneError: {
				when: isEditTargetGone,
				notice: "This recurring expense was already stopped.",
			},
		}),
	});
}
