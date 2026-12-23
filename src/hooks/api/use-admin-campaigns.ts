import { useMutation, useQueryClient } from "@tanstack/react-query";
import { createMutationCallbacks } from "#hooks/create-mutation-callbacks";
import {
	adminCampaignKeys,
	adminCampaignMutations,
} from "./query-keys/admin-campaign-keys";

/** Saves a parsed ad spend file; the results reload with it. */
export function useImportAdSpendMutation() {
	const queryClient = useQueryClient();
	return useMutation({
		...adminCampaignMutations.importSpend(),
		...createMutationCallbacks(queryClient, {
			invalidate: [adminCampaignKeys.all],
			successMessage: "Ad spend imported",
			errorContext: "Import ad spend",
		}),
	});
}
