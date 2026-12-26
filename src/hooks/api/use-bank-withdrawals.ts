"use client";

/** Hooks over `query-keys/bank-withdrawal-keys.ts` (phase 66.7, BANK-02). */

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { createMutationCallbacks } from "#hooks/create-mutation-callbacks";
import { bankDepositMutations } from "./query-keys/bank-deposit-keys";
import { bankImportKeys } from "./query-keys/bank-import-keys";
import {
	bankWithdrawalMutations,
	type MatchWithdrawalInput,
} from "./query-keys/bank-withdrawal-keys";
import { expenseFanout } from "./use-expense-mutations";

export function useMatchWithdrawalMutation() {
	const queryClient = useQueryClient();
	return useMutation({
		...bankWithdrawalMutations.match(),
		...createMutationCallbacks<void, MatchWithdrawalInput>(queryClient, {
			invalidate: [bankImportKeys.all, ...expenseFanout()],
			successMessage: (_done, { expense }) =>
				typeof expense === "string" ? "Withdrawal matched" : "Expense saved",
			errorContext: "Match withdrawal",
		}),
	});
}

export function useUndoWithdrawalMutation() {
	const queryClient = useQueryClient();
	return useMutation({
		...bankDepositMutations.undo(),
		...createMutationCallbacks(queryClient, {
			invalidate: [bankImportKeys.all, ...expenseFanout()],
			successMessage: "Back in review",
			errorContext: "Undo withdrawal",
		}),
	});
}

export function useIgnoreWithdrawalMutation() {
	const queryClient = useQueryClient();
	return useMutation({
		...bankDepositMutations.ignore(),
		...createMutationCallbacks(queryClient, {
			invalidate: [bankImportKeys.all],
			successMessage: "Marked as not an expense",
			errorContext: "Mark withdrawal as not an expense",
		}),
	});
}
