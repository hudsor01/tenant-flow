/**
 * Supabase Auth refusals the person caused, by the refusal's `code`: what
 * they typed, or something they have not done yet. The form tells them what
 * to do; nothing in the app failed, so none of these may open a Sentry issue
 * (TENANT-FLOW-1Q, 2026-12-08: two mistyped passwords on /login opened one).
 *
 * - invalid_credentials: a wrong email or password (sign-in, re-auth).
 * - email_not_confirmed: the address is not confirmed yet (sign-in).
 * - mfa_verification_failed: a wrong two-factor code.
 * - mfa_challenge_expired: a two-factor code entered after its challenge ran
 *   out.
 * - weak_password, same_password: a new password Auth's policy refuses.
 *
 * Every other refusal (a rate limit, an outage, the network, a code not
 * listed) is a failure and is reported as one.
 */

import { isAuthError } from "@supabase/supabase-js";

const PERSON_CAUSED_AUTH_REFUSAL_CODES: ReadonlySet<string> = new Set([
	"invalid_credentials",
	"email_not_confirmed",
	"mfa_verification_failed",
	"mfa_challenge_expired",
	"weak_password",
	"same_password",
]);

/** True for an Auth refusal the person caused (see the module header). */
export function isPersonCausedAuthRefusal(error: unknown): boolean {
	return (
		isAuthError(error) &&
		error.code !== undefined &&
		PERSON_CAUSED_AUTH_REFUSAL_CODES.has(error.code)
	);
}

/** True when the password a sign-in or re-auth sent is not the account's. */
export function isWrongPassword(error: unknown): boolean {
	return isAuthError(error) && error.code === "invalid_credentials";
}
