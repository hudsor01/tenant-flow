/**
 * Bank withdrawals to match to expenses (phase 66.7, BANK-02): the review
 * list and its write. Undoing a match and setting a row aside are the
 * deposits' (`bankDepositMutations`): one table, one rule. Dollars throughout,
 * a withdrawal as a positive amount.
 */

import { mutationOptions, queryOptions } from "@tanstack/react-query";
import { z } from "zod";
import type { BankReviewRow } from "#lib/bank-import/review-row";
import type {
	ExpenseChoices,
	RecordedExpense,
} from "#lib/bank-import/suggest-withdrawal";
import { ExpectedRefusalError } from "#lib/expected-refusal-error";
import { handlePostgrestError } from "#lib/postgrest-error-handler";
import {
	asRow,
	nullableString,
	type PostgrestRow,
	requireBoolean,
	requireNumeric,
	requireString,
} from "#lib/row-shape";
import { jsonArray } from "#lib/rpc-shape";
import { createClient } from "#lib/supabase/client";
import { uuidSchema } from "#lib/validation/common";
import { expenseFormSchema } from "#lib/validation/expenses";
import { parseInput } from "#lib/validation/parse-input";
import { isExpenseCategory } from "../../../../supabase/functions/_shared/expense-categories";
import { mutationKeys } from "../mutation-keys";
import { toReviewRow } from "./bank-deposit-keys";
import { bankImportKeys } from "./bank-import-keys";

export interface ReviewedWithdrawal extends BankReviewRow {
	/** What it was matched to; null when the owner said it isn't an expense. */
	expense:
		| (Omit<RecordedExpense, "id" | "expenseDate"> & {
				/** The match added this expense, so undoing it deletes it. */
				recorded: boolean;
		  })
		| null;
}

export interface BankWithdrawals {
	/** The newest to review, of `reviewTotal`. */
	review: BankReviewRow[];
	reviewTotal: number;
	reviewed: ReviewedWithdrawal[];
	choices: ExpenseChoices;
}

/** A new expense, for the withdrawal's own amount and day. */
export const withdrawalExpenseSchema = expenseFormSchema.pick({
	property_id: true,
	unit_id: true,
	category: true,
	vendor_name: true,
});
export type WithdrawalExpenseValues = z.input<typeof withdrawalExpenseSchema>;

const matchSchema = z.object({
	withdrawalId: uuidSchema,
	/** One already recorded, by id, or one to add. */
	expense: z.union([uuidSchema, withdrawalExpenseSchema]),
});
export type MatchWithdrawalInput = z.input<typeof matchSchema>;

const MAPPER = "get_bank_withdrawals";
const rowsOf = (row: PostgrestRow, field: string) =>
	jsonArray<unknown>(row[field]).map((item) => asRow(MAPPER, item));

function costOf(row: PostgrestRow) {
	const category = requireString(MAPPER, row, "category");
	return {
		category: isExpenseCategory(category) ? category : ("other" as const),
		payee: nullableString(MAPPER, row, "vendor_name"),
		property: requireString(MAPPER, row, "property"),
		unit: nullableString(MAPPER, row, "unit"),
	};
}

function mapBankWithdrawals(data: unknown): BankWithdrawals {
	const row = asRow(MAPPER, data);
	return {
		reviewTotal: requireNumeric(MAPPER, row, "review_total"),
		review: rowsOf(row, "review").map((item) => toReviewRow(MAPPER, item)),
		reviewed: rowsOf(row, "reviewed").map((item) => {
			const expense =
				item.expense === null ? null : asRow(MAPPER, item.expense);
			return {
				...toReviewRow(MAPPER, item),
				expense: expense && {
					...costOf(expense),
					amount: requireNumeric(MAPPER, expense, "amount"),
					recorded: requireBoolean(MAPPER, expense, "recorded"),
				},
			};
		}),
		choices: {
			expenses: rowsOf(row, "expenses").map((expense) => ({
				...costOf(expense),
				id: requireString(MAPPER, expense, "id"),
				amount: requireNumeric(MAPPER, expense, "amount"),
				expenseDate: requireString(MAPPER, expense, "expense_date"),
			})),
			history: rowsOf(row, "history").map((last) => ({
				...costOf(last),
				said: nullableString(MAPPER, last, "said"),
				propertyId: requireString(MAPPER, last, "property_id"),
				unitId: nullableString(MAPPER, last, "unit_id"),
			})),
		},
	};
}

export const bankWithdrawalQueries = {
	/** An expense added or deleted elsewhere changes it: always read again. */
	list: () =>
		queryOptions({
			queryKey: [...bankImportKeys.all, "withdrawals"] as const,
			queryFn: async (): Promise<BankWithdrawals> => {
				const { data, error } = await createClient().rpc(
					"get_bank_withdrawals",
				);
				if (error) handlePostgrestError(error, "bank withdrawals");
				return mapBankWithdrawals(data);
			},
			staleTime: 0,
		}),
};

export const bankWithdrawalMutations = {
	match: () =>
		mutationOptions<void, Error, MatchWithdrawalInput>({
			mutationKey: mutationKeys.bankImports.match,
			mutationFn: async (input) => {
				const { withdrawalId, expense } = parseInput(matchSchema, input);
				const { error } = await createClient().rpc("match_bank_withdrawal", {
					p_transaction_id: withdrawalId,
					...(typeof expense === "string"
						? { p_expense_id: expense }
						: {
								p_property_id: expense.property_id,
								...(expense.unit_id ? { p_unit_id: expense.unit_id } : {}),
								p_category: expense.category,
								p_vendor_name: expense.vendor_name,
							}),
				});
				// What changed since the list was read, in the function's own words.
				if (error?.code === "22023")
					throw new ExpectedRefusalError(error.message);
				if (error) handlePostgrestError(error, "bank withdrawals");
			},
		}),
};
