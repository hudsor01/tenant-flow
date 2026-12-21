/**
 * Owner feedback hooks (pre-campaign fix list P0-5).
 */

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { createMutationCallbacks } from "#hooks/create-mutation-callbacks";
import {
	adminFeedbackKeys,
	feedbackMutations,
} from "./query-keys/feedback-keys";

/**
 * Sends the /feedback form. No success toast: the page replaces the form
 * with its thank-you. A failure gets the one sanitized toast
 * (handleMutationError), and the form keeps the owner's answers.
 */
export function useSendFeedbackMutation() {
	const queryClient = useQueryClient();
	return useMutation({
		...feedbackMutations.send(),
		...createMutationCallbacks(queryClient, {
			// An admin who sends feedback sees it in the admin list at once.
			invalidate: [adminFeedbackKeys.all],
			errorContext: "Send feedback",
		}),
	});
}
