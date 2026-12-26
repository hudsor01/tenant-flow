"use client";

/** Hooks over `query-keys/bank-import-keys.ts` (phase 66.7, BANK-03). */

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { createMutationCallbacks } from "#hooks/create-mutation-callbacks";
import { formatCount } from "#lib/formatters/count";
import {
	bankImportKeys,
	bankImportMutations,
} from "./query-keys/bank-import-keys";

export function useSaveBankRowsMutation() {
	const queryClient = useQueryClient();
	return useMutation({
		...bankImportMutations.save(),
		...createMutationCallbacks(queryClient, {
			invalidate: [bankImportKeys.all],
			successMessage: ({ added }: { added: number }) =>
				added === 0
					? "Nothing new: every transaction was already saved"
					: `${formatCount(added, "transaction")} saved`,
			errorContext: "Save transactions",
		}),
	});
}

export function useRemoveBankImportMutation() {
	const queryClient = useQueryClient();
	return useMutation({
		...bankImportMutations.remove(),
		...createMutationCallbacks(queryClient, {
			invalidate: [bankImportKeys.all],
			successMessage: "Import removed",
			errorContext: "Remove import",
		}),
	});
}
