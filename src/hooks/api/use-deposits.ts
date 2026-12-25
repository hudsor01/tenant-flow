"use client";

/**
 * Hooks over `query-keys/deposit-keys.ts` (66.6 DEP-01, DEP-02). Every entry
 * changes the three financial statements. A deduction can pay rent, and a
 * reversal can undo that payment, so those two refresh everything that reads
 * the rent ledger, the statements included.
 */

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { createMutationCallbacks } from "#hooks/create-mutation-callbacks";
import { depositKeys, depositMutations } from "./query-keys/deposit-keys";
import { financialKeys } from "./query-keys/financial-keys";
import { ledgerFanout } from "./use-rent-ledger";

export function useRecordDepositMutation(leaseId: string) {
	const queryClient = useQueryClient();
	return useMutation({
		...depositMutations.record(),
		...createMutationCallbacks(queryClient, {
			invalidate: [depositKeys.forLease(leaseId), financialKeys.all],
			successMessage: "Deposit recorded",
			errorContext: "Record deposit",
		}),
	});
}

export function useDeductDepositMutation(leaseId: string) {
	const queryClient = useQueryClient();
	return useMutation({
		...depositMutations.deduct(),
		...createMutationCallbacks(queryClient, {
			invalidate: [depositKeys.forLease(leaseId), ...ledgerFanout(leaseId)],
			successMessage: "Deduction recorded",
			errorContext: "Record deduction",
		}),
	});
}

export function useReturnDepositMutation(leaseId: string) {
	const queryClient = useQueryClient();
	return useMutation({
		...depositMutations.giveBack(),
		...createMutationCallbacks(queryClient, {
			invalidate: [depositKeys.forLease(leaseId), financialKeys.all],
			successMessage: "Return recorded",
			errorContext: "Record return",
		}),
	});
}

export function useSetMovedOutMutation(leaseId: string) {
	const queryClient = useQueryClient();
	return useMutation({
		...depositMutations.setMovedOut(),
		...createMutationCallbacks(queryClient, {
			invalidate: [depositKeys.forLease(leaseId)],
			successMessage: "Move-out day saved",
			errorContext: "Save move-out day",
		}),
	});
}

export function useReverseDepositMutation(leaseId: string) {
	const queryClient = useQueryClient();
	return useMutation({
		...depositMutations.reverse(),
		...createMutationCallbacks(queryClient, {
			invalidate: [depositKeys.forLease(leaseId), ...ledgerFanout(leaseId)],
			successMessage: "Deposit entry reversed",
			errorContext: "Reverse deposit entry",
		}),
	});
}
