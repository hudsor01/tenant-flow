"use client";

/** Hooks over `query-keys/tenant-communication-keys.ts` (phase 67). */

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { createMutationCallbacks } from "#hooks/create-mutation-callbacks";
import {
	tenantCommunicationKeys,
	tenantCommunicationMutations,
} from "./query-keys/tenant-communication-keys";

export function useLogCommunicationMutation() {
	const queryClient = useQueryClient();
	return useMutation({
		...tenantCommunicationMutations.log(),
		...createMutationCallbacks(queryClient, {
			invalidate: [tenantCommunicationKeys.all],
			successMessage: "Added to the history",
			errorContext: "Log communication",
		}),
	});
}

export function useDeleteCommunicationMutation() {
	const queryClient = useQueryClient();
	return useMutation({
		...tenantCommunicationMutations.delete(),
		...createMutationCallbacks(queryClient, {
			invalidate: [tenantCommunicationKeys.all],
			successMessage: "Entry deleted",
			errorContext: "Delete communication",
		}),
	});
}

/**
 * Sends an email to a tenant. The dialog shows its own message for each
 * refusal; the history refreshes either way, since a send that failed is
 * recorded too.
 */
export function useSendTenantEmailMutation() {
	const queryClient = useQueryClient();
	return useMutation({
		...tenantCommunicationMutations.sendEmail(),
		onSettled: () =>
			queryClient.invalidateQueries({ queryKey: tenantCommunicationKeys.all }),
	});
}
