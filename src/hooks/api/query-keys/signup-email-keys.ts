import { queryOptions } from "@tanstack/react-query";

/** A bounce is usually known within seconds, so ask often, then less so. */
const QUICK_MS = 5_000;
const QUICK_ASKS = 6;
const SLOW_MS = 30_000;
const MAX_ASKS = 12;

/** Under "auth", which is never saved to this browser (query-persistence.ts). */
const signupEmailKeys = {
	all: ["auth", "signup-email"] as const,
	bounced: (userId: string) => [...signupEmailKeys.all, userId] as const,
};

/**
 * Whether the confirmation email came back. False when the server cannot say:
 * the page then keeps its usual "check your email".
 */
async function fetchSignupEmailBounced(userId: string): Promise<boolean> {
	try {
		const response = await fetch(
			`${process.env.NEXT_PUBLIC_SUPABASE_URL}/functions/v1/signup-email-status`,
			{
				method: "POST",
				headers: {
					"Content-Type": "application/json",
					apikey: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "",
				},
				body: JSON.stringify({ user_id: userId }),
			},
		);
		if (!response.ok) return false;
		const body: unknown = await response.json();
		return (
			typeof body === "object" &&
			body !== null &&
			"bounced" in body &&
			body.bounced === true
		);
	} catch {
		return false;
	}
}

export const signupEmailQueries = {
	/** Asks for about three and a half minutes, or until the email came back. */
	bounced: (userId: string) =>
		queryOptions({
			queryKey: signupEmailKeys.bounced(userId),
			queryFn: () => fetchSignupEmailBounced(userId),
			staleTime: 0,
			placeholderData: false,
			refetchInterval: ({ state }) => {
				if (state.data === true || state.dataUpdateCount >= MAX_ASKS) {
					return false;
				}
				return state.dataUpdateCount < QUICK_ASKS ? QUICK_MS : SLOW_MS;
			},
		}),
};
