"use client";

/** Hooks over `query-keys/deposit-keys.ts` (66.6 DEP-01). */

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { createMutationCallbacks } from "#hooks/create-mutation-callbacks";
import { depositMutations, depositQueries } from "./query-keys/deposit-keys";

export function useRecordDepositMutation(leaseId: string) {
	const queryClient = useQueryClient();
	return useMutation({
		...depositMutations.record(),
		...createMutationCallbacks(queryClient, {
			invalidate: [depositQueries.entries(leaseId).queryKey],
			successMessage: "Deposit recorded",
			errorContext: "Record deposit",
		}),
	});
}

export function useReverseDepositMutation(leaseId: string) {
	const queryClient = useQueryClient();
	return useMutation({
		...depositMutations.reverse(),
		...createMutationCallbacks(queryClient, {
			invalidate: [depositQueries.entries(leaseId).queryKey],
			successMessage: "Deposit entry reversed",
			errorContext: "Reverse deposit entry",
		}),
	});
}
