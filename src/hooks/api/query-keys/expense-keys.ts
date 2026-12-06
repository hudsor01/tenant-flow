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
import {
	POSTGREST_MAX_ROWS,
	readAllPages,
} from "../../../../supabase/functions/_shared/read-all-pages";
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

/**
 * Newest first, as every expense list shows them: by date, then by id, the
 * order the server-side reads use (`expense_date desc, id desc`). Ids are
 * uuids, whose text order is Postgres's order for them, so they compare as
 * strings (not `localeCompare`, which may weigh the hyphens differently).
 */
export function compareExpensesNewestFirst(
	a: Pick<ExpenseRow, "expense_date" | "id">,
	b: Pick<ExpenseRow, "expense_date" | "id">,
): number {
	if (a.expense_date !== b.expense_date) {
		return a.expense_date < b.expense_date ? 1 : -1;
	}
	return a.id === b.id ? 0 : a.id < b.id ? 1 : -1;
}

/**
 * The /expenses list's filters (D-22): each applied only when set. `from` and
 * `to` are local YYYY-MM-DD days, inclusive. `limit` is required and at most
 * PostgREST's max_rows (POSTGREST_MAX_ROWS), past which it truncates
 * silently. `withTotal`
 * (default true) asks for the exact count of every match, which /expenses
 * prints; a reader that never shows it (a property's 5 newest) turns it off
 * and skips the count.
 */
interface ExpenseListFilters {
	propertyId?: string | null;
	category?: ExpenseCategory | null;
	from?: string | null;
	to?: string | null;
	limit: number;
	offset?: number;
	withTotal?: boolean;
}

function mapExpenseRows(data: unknown[] | null): ExpenseRow[] {
	return (data ?? []).map((row) =>
		mapExpenseRow(row as Record<string, unknown>),
	);
}

export const expenseQueries = {
	/**
	 * Every active expense, newest first (the Expense Report's table, search
	 * and CSV), so nothing past PostgREST's max_rows is dropped while the stat
	 * cards (get_expense_summary) count every row. `readAllPages` reads it in
	 * keyset pages on id, one after another, then the rows are sorted newest
	 * first (`compareExpensesNewestFirst`). A row that exists for the whole
	 * read is in it exactly once, whatever the owner adds, edits or deletes
	 * meanwhile: offset pages over the date order, read in parallel (review
	 * cycle 3), repeated or skipped a row when one was added or deleted
	 * before a page boundary, or when an edit moved a row's date across one
	 * (review cycle 4). An owner's expenses fit one page in practice, so the
	 * one-at-a-time pages cost a request only past 1000 rows.
	 *
	 * The report keeps every row in the browser on purpose: its search spans
	 * description, payee, the "(deleted)" property name and the category
	 * label, and its CSV exports every match, so server paging would need a
	 * second search and an export path.
	 */
	list: (options?: { enabled?: boolean }) =>
		queryOptions({
			queryKey: [...expenseKeys.list(), "all"] as const,
			queryFn: async (): Promise<ExpenseRow[]> => {
				const supabase = createClient();
				const rows = await readAllPages(async (afterId) => {
					let q = supabase
						.from("expenses")
						.select(EXPENSE_SELECT)
						.neq("status", "inactive");
					if (afterId !== null) q = q.gt("id", afterId);
					const { data, error } = await q
						.order("id", { ascending: true })
						.limit(POSTGREST_MAX_ROWS);
					if (error) handlePostgrestError(error, "expenses");
					return mapExpenseRows(data);
				});
				return rows.sort(compareExpensesNewestFirst);
			},
			staleTime: 2 * 60 * 1000,
			gcTime: 10 * 60 * 1000,
			enabled: options?.enabled ?? true,
		}),

	/**
	 * The /expenses list and a property's recent expenses, filtered on the
	 * server (D-22): newest first, bounded by `.range()`. With `withTotal`
	 * (the default) `total` is the exact count of every matching row (never
	 * `rows.length`); without it no count runs and `total` is null. Every
	 * option is in the key, so a counted and an uncounted read never share a
	 * cache entry.
	 */
	filtered: (filters: ExpenseListFilters) => {
		const key = {
			propertyId: filters.propertyId ?? null,
			category: filters.category ?? null,
			from: filters.from ?? null,
			to: filters.to ?? null,
			limit: filters.limit,
			offset: filters.offset ?? 0,
			withTotal: filters.withTotal ?? true,
		};
		return queryOptions({
			queryKey: [...expenseKeys.list(), "filtered", key] as const,
			queryFn: async (): Promise<{
				rows: ExpenseRow[];
				total: number | null;
			}> => {
				if (
					!Number.isInteger(key.limit) ||
					key.limit < 1 ||
					key.limit > POSTGREST_MAX_ROWS ||
					!Number.isInteger(key.offset) ||
					key.offset < 0
				) {
					throw new DiagnosticError(
						`filtered expense list: limit must be 1-${POSTGREST_MAX_ROWS} and offset a non-negative integer`,
					);
				}
				const supabase = createClient();
				let q = supabase
					.from("expenses")
					.select(
						EXPENSE_SELECT,
						key.withTotal ? { count: "exact" } : undefined,
					)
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
				return {
					rows: mapExpenseRows(data),
					total: key.withTotal ? (count ?? 0) : null,
				};
			},
			staleTime: 2 * 60 * 1000,
			gcTime: 10 * 60 * 1000,
		});
	},
};
