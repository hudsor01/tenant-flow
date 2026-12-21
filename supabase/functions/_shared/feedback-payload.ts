/**
 * What an owner's feedback request may carry, as a pure function.
 *
 * A dependency-free leaf, like `trial-lifecycle.ts`: no import statement and
 * no runtime global, so `__tests__/send-feedback-contract.test.ts` imports and
 * runs it under Vitest. The `send-feedback` Edge Function reads Deno's env and
 * the database and cannot be imported from Node. Do not add an import here.
 *
 * The same bounds are stated three times and must change together: here, the
 * form's schema (`src/lib/validation/feedback.ts`) and the CHECK constraints
 * on `public.owner_feedback`. The contract test holds the three equal.
 */

/** The longest answer kept, in characters, after trimming. */
const FEEDBACK_ANSWER_MAX = 2000;

/** One feedback submission, ready to store. An absent answer is null. */
export interface FeedbackInput {
	liked: string | null;
	disliked: string | null;
	wanted: string | null;
	/** A whole number from 1 to 5, or null when the owner gave none. */
	rating: number | null;
}

/**
 * An answer: a trimmed string, null when absent or blank, or `undefined`
 * when the value is not a string or is longer than the cap.
 */
function answer(value: unknown): string | null | undefined {
	if (value === undefined || value === null) return null;
	if (typeof value !== "string") return undefined;
	const trimmed = value.trim();
	if (trimmed.length > FEEDBACK_ANSWER_MAX) return undefined;
	return trimmed === "" ? null : trimmed;
}

/** A rating: a whole number from 1 to 5, null when absent, else `undefined`. */
function rating(value: unknown): number | null | undefined {
	if (value === undefined || value === null) return null;
	if (typeof value !== "number" || !Number.isInteger(value)) return undefined;
	return value >= 1 && value <= 5 ? value : undefined;
}

/**
 * The validated body, or null when it is not an object, an answer is not a
 * string or is over the cap, the rating is not a whole number from 1 to 5,
 * or nothing at all was answered. Only `liked`, `disliked`, `wanted` and
 * `rating` are read: whatever else the body carries (an account id, an
 * email) is ignored, so the caller's identity can only come from the token.
 */
export function parseFeedbackRequest(body: unknown): FeedbackInput | null {
	if (typeof body !== "object" || body === null || Array.isArray(body)) {
		return null;
	}
	const fields: Record<string, unknown> = { ...body };
	const liked = answer(fields["liked"]);
	const disliked = answer(fields["disliked"]);
	const wanted = answer(fields["wanted"]);
	const score = rating(fields["rating"]);
	if (
		liked === undefined ||
		disliked === undefined ||
		wanted === undefined ||
		score === undefined
	) {
		return null;
	}
	if (liked === null && disliked === null && wanted === null && score === null) {
		return null;
	}
	return { liked, disliked, wanted, rating: score };
}
