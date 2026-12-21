"use client";

import { useEffect } from "react";
import {
	type AttributionRecord,
	readAttribution,
} from "#lib/analytics/attribution";
import { reportSignedInRegistration } from "#lib/analytics/meta-pixel";
import { createLogger } from "#lib/frontend-logger";
import { createClient } from "#lib/supabase/client";
import { getCachedUser } from "#lib/supabase/get-cached-user";
import { isFirstHourAccount } from "../../../supabase/functions/_shared/meta-capi-event";

const logger = createLogger({ component: "SignupAttributionClaim" });

/**
 * The localStorage key holding the account whose campaign record this
 * browser has handed over, so a later page load asks nothing more. Its own
 * key, apart from the Meta report's (`tf-meta-registration`): one of the two
 * failing or being skipped does not stop the other.
 */
const RECORD_CLAIMED_KEY = "tf-attribution-claimed";

/**
 * Takes the one claim of `userId`'s campaign record for this browser: false
 * when it was already taken. Taken before the request, so a second run of the
 * effect (React's StrictMode) finds it; `releaseRecordClaim` gives it back
 * when the request brought no answer. Where storage refuses the write,
 * nothing can remember the claim, so it goes ahead each time; the database
 * writes the row once whatever is asked (`claim_signup_attribution`).
 */
function takeRecordClaim(userId: string): boolean {
	try {
		if (window.localStorage.getItem(RECORD_CLAIMED_KEY) === userId) {
			return false;
		}
		window.localStorage.setItem(RECORD_CLAIMED_KEY, userId);
	} catch {
		// The write was refused: nothing can remember the claim, so it goes
		// ahead.
	}
	return true;
}

/**
 * Gives `userId`'s claim back, so the account's next page load inside its
 * first hour asks again. Another account's claim is left alone.
 */
function releaseRecordClaim(userId: string): void {
	try {
		if (window.localStorage.getItem(RECORD_CLAIMED_KEY) === userId) {
			window.localStorage.removeItem(RECORD_CLAIMED_KEY);
		}
	} catch {
		// Storage is unreadable: there is no claim to give back.
	}
}

/** The session's access token, or null without a session. Only the Bearer token is read. */
async function sessionAccessToken(): Promise<string | null> {
	const { data } = await createClient().auth.getSession();
	return data.session?.access_token ?? null;
}

/**
 * Hands `record` to `claim_signup_attribution`, which saves it as the
 * signed-in account's row when the account is under an hour old and has none
 * (an email sign-up has one already, and gets `false`). Resolves to whether
 * the function answered: a 200 with `true` or `false`, either of which means
 * this browser has done its part. No answer is a missing session, a refused
 * request (a 404 until the migration is applied, a 401 on an expired token)
 * or a reply that is not the function's; a request that fails rejects.
 *
 * Called on PostgREST directly, not through `supabase.rpc`: the function is
 * newer than the generated `src/types/supabase.ts`, which only a production
 * regeneration can change.
 */
async function claimRecord(record: AttributionRecord): Promise<boolean> {
	const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
	const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
	if (!supabaseUrl || !publishableKey) return false;
	const accessToken = await sessionAccessToken();
	if (!accessToken) return false;
	const response = await fetch(
		`${supabaseUrl}/rest/v1/rpc/claim_signup_attribution`,
		{
			method: "POST",
			headers: {
				"Content-Type": "application/json",
				apikey: publishableKey,
				Authorization: `Bearer ${accessToken}`,
			},
			body: JSON.stringify({ p_attribution: record }),
		},
	);
	if (!response.ok) {
		logger.warn("Campaign record claim refused", {
			action: "claim_signup_attribution",
			metadata: { status: response.status },
		});
		return false;
	}
	const answer: unknown = await response.json();
	return typeof answer === "boolean";
}

/**
 * What a new account's first page load in the app does, each part at most
 * once per account in this browser, and nothing at all for an account past
 * its first hour:
 * - with a campaign record in this browser, hands it to the database;
 * - asks our server to report the sign-up to Meta
 *   (`reportSignedInRegistration`, which asks only while ad measurement is
 *   allowed, and not for a sign-up the pricing page's dialog reported).
 * A failure of either is logged and never shown; neither stops the other.
 * A part that got no answer gives its claim back, and the account's next page
 * load inside the hour asks again.
 */
async function claimNewAccount(): Promise<void> {
	const user = await getCachedUser();
	if (!user || !isFirstHourAccount(user.created_at, Date.now())) return;

	const record = readAttribution();
	if (record && takeRecordClaim(user.id)) {
		let answered = false;
		try {
			answered = await claimRecord(record);
		} catch (error) {
			logger.warn("Campaign record claim failed", {
				action: "claim_signup_attribution",
				metadata: { error: error instanceof Error ? error.name : "unknown" },
			});
		}
		if (!answered) releaseRecordClaim(user.id);
	}

	try {
		await reportSignedInRegistration({
			userId: user.id,
			createdAt: user.created_at,
			reportedAtSignUp: user.user_metadata?.meta_report_key_hash != null,
			accessToken: sessionAccessToken,
		});
	} catch (error) {
		logger.warn("Sign-up report request failed", {
			action: "meta_capi_signed_in",
			metadata: { error: error instanceof Error ? error.name : "unknown" },
		});
	}
}

/**
 * Saves the campaign record of an account created with Google sign-in, and
 * has its sign-up reported to Meta (pre-campaign fix list P0-4 follow-up).
 * Such an account never passes the pricing page's sign-up dialog, which does
 * both for an email sign-up, so the owner shell does them on the account's
 * first page load. Mounted once, in `AppShell`. Renders nothing.
 */
export function SignupAttributionClaim() {
	useEffect(() => {
		claimNewAccount().catch(() => undefined);
	}, []);
	return null;
}
