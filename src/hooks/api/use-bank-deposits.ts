"use client";

/** Hooks over `query-keys/bank-deposit-keys.ts` (phase 66.7, BANK-02). */

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { createMutationCallbacks } from "#hooks/create-mutation-callbacks";
import {
	bankDepositMutations,
	type MatchDepositInput,
	type UndoBankMatchInput,
} from "./query-keys/bank-deposit-keys";
import { bankImportKeys } from "./query-keys/bank-import-keys";
import { ledgerFanout } from "./use-rent-ledger";

export function useMatchDepositMutation() {
	const queryClient = useQueryClient();
	return useMutation({
		...bankDepositMutations.match(),
		...createMutationCallbacks<void, MatchDepositInput>(queryClient, {
			invalidate: ({ leaseIds }) => [
				bankImportKeys.all,
				...ledgerFanout(...leaseIds),
			],
			successMessage: "Deposit matched",
			errorContext: "Match deposit",
		}),
	});
}

export function useUndoDepositMutation() {
	const queryClient = useQueryClient();
	return useMutation({
		...bankDepositMutations.undo(),
		...createMutationCallbacks<void, UndoBankMatchInput>(queryClient, {
			invalidate: ({ leaseIds }) => [
				bankImportKeys.all,
				...ledgerFanout(...leaseIds),
			],
			successMessage: "Back in review",
			errorContext: "Undo deposit",
		}),
	});
}

export function useIgnoreDepositMutation() {
	const queryClient = useQueryClient();
	return useMutation({
		...bankDepositMutations.ignore(),
		...createMutationCallbacks(queryClient, {
			invalidate: [bankImportKeys.all],
			successMessage: "Marked as not rent",
			errorContext: "Mark deposit as not rent",
		}),
	});
}

export function useForgetPayerMutation() {
	const queryClient = useQueryClient();
	return useMutation({
		...bankDepositMutations.forget(),
		...createMutationCallbacks(queryClient, {
			invalidate: [bankImportKeys.all],
			successMessage: "Payer removed",
			errorContext: "Remove remembered payer",
		}),
	});
}
