/**
 * The feedback form's values (pre-campaign fix list P0-5).
 *
 * The same bounds are stated three times and must change together: here, the
 * send-feedback Edge Function's `parseFeedbackRequest`
 * (`supabase/functions/_shared/feedback-payload.ts`) and the CHECK
 * constraints on `public.owner_feedback`. The function's contract test holds
 * the three equal.
 */

import { z } from "zod";

/** The longest answer kept, in characters, after trimming. */
export const FEEDBACK_ANSWER_MAX = 2000;

/** The rating's ends: 1 is "Not likely", 5 is "Very likely". */
export const FEEDBACK_RATINGS = [1, 2, 3, 4, 5] as const;

export const FEEDBACK_EMPTY_MESSAGE =
	"Answer at least one question before sending.";

const answerSchema = z
	.string()
	.trim()
	.max(FEEDBACK_ANSWER_MAX, "Use 2,000 characters or fewer.");

/**
 * What the form holds while the owner types: each answer within its cap and
 * an optional 1-5 rating. Nothing is required here, so an untouched form is
 * valid; `feedbackSubmissionSchema` adds the one rule that applies on send.
 */
export const feedbackFormSchema = z.object({
	liked: answerSchema,
	disliked: answerSchema,
	wanted: answerSchema,
	rating: z.number().int().min(1).max(5).nullable(),
});

/**
 * What is sent: the answers trimmed, and at least one of the three answers
 * or the rating present.
 */
export const feedbackSubmissionSchema = feedbackFormSchema.refine(
	(value) =>
		value.liked !== "" ||
		value.disliked !== "" ||
		value.wanted !== "" ||
		value.rating !== null,
	{ error: FEEDBACK_EMPTY_MESSAGE },
);

export type FeedbackSubmission = z.infer<typeof feedbackSubmissionSchema>;
