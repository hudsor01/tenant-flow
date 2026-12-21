// meta-capi's second mode (pre-campaign fix list P0-4 follow-up): the
// sign-up of an account created with Google sign-in, reported by that
// account's own signed-in browser from its first page load in the app
// (src/components/analytics/signup-attribution-claim.tsx). index.ts hands a
// request here when its body is a signed-in report (readSignedInReport: an
// ad_measurement Boolean and no user_id), after the preflight, the method
// check, the per-IP limit, the environment check and Global Privacy Control,
// which hold for both modes.
//
// SERVER ONLY. The pixel never loads in the app (META_PIXEL_EXCLUDED_PREFIXES),
// so there is no browser copy for Meta to pair this one with. It still
// carries the event id every sign-up derives from its account (the SHA-256
// of "registration:<user id>"), so a browser copy would be dropped if one
// were ever sent.
//
// IDENTITY FROM THE TOKEN, NEVER THE BODY. The account is the user the
// request's Bearer session token verifies (validateBearerAuth). The body
// names none. A missing, invalid or expired token sends nothing.
//
// WHAT IT SENDS FOR (decideSignedInRegistration): an account in its first
// hour, that the sign-up dialog made no report key for (an account with
// meta_report_key_hash is the other mode's to report), whose reporting
// browser states that it allows ad measurement now (the pixel's own test,
// Global Privacy Control included; an account made with Google saved no
// choice at sign-up) and whose creating browser did not refuse it.
//
// THE SAME LIMIT AS THE OTHER MODE: one send per account per clock hour,
// under the same key, so the two modes together cannot send more. An account
// is reportable here for an hour, which crosses at most one hour boundary:
// at most two server copies per account. A breach and a limiter error both
// answer 204 without sending.
//
// THE PAGE is the sign-in page on the app's own origin (signInPageAddress),
// where the account was created; the dashboard's address is never sent, and
// a page address in the body is ignored. The client IP, the user agent and
// Meta's two cookies go as in the other mode.
//
// -> 204 for every signed-in report, whatever was decided: sent, refused
//    (the token, the account's age, the other mode's account, the choice,
//    the account limit) or failed at Meta (logged)
// -> 500 (index.ts's handler) when something here throws

import { validateBearerAuth } from "../_shared/auth.ts";
import { getCorsHeaders } from "../_shared/cors.ts";
import { captureWebhookError } from "../_shared/errors.ts";
import {
	buildRegistrationEvent,
	decideSignedInRegistration,
	metaEventsRequest,
	metaReplySummary,
	type SignedInReport,
	signInPageAddress,
} from "../_shared/meta-capi-event.ts";
import { getClientIp, rateLimit } from "../_shared/rate-limit.ts";
import { normalizeForwardedIp } from "../_shared/rate-limit-decision.ts";
import { createAdminClient } from "../_shared/supabase-client.ts";

/** How long Meta may take to answer before the function gives up. */
const META_TIMEOUT_MS = 5000;

/** What index.ts's one validateEnv call read, handed on. */
interface SignedInConfig {
	supabaseUrl: string;
	serviceRoleKey: string;
	appUrl: string;
	pixelId: string;
	accessToken: string;
	testEventCode: string | null;
}

function noContent(req: Request): Response {
	return new Response(null, { status: 204, headers: getCorsHeaders(req) });
}

export async function reportSignedInRegistration(
	req: Request,
	report: SignedInReport,
	config: SignedInConfig,
): Promise<Response> {
	const supabase = createAdminClient(config.supabaseUrl, config.serviceRoleKey);
	const auth = await validateBearerAuth(req, supabase);
	const account = "error" in auth ? null : auth.user;

	const decision = decideSignedInRegistration({
		adMeasurement: report.adMeasurement,
		account: account
			? {
					id: account.id,
					email: account.email ?? null,
					createdAt: account.created_at ?? null,
					reportKeyHash: account.user_metadata?.meta_report_key_hash,
					signUpAdMeasurement: account.user_metadata?.ad_measurement,
				}
			: null,
		userAgent: req.headers.get("user-agent"),
		nowMs: Date.now(),
	});
	if (!decision.send) return noContent(req);

	// The other mode's limit and key: one send per account per clock hour,
	// whichever mode asks. Only after the decision, so a refused report never
	// uses it up.
	const accountLimited = await rateLimit(req, {
		identifier: decision.userId,
		prefix: "meta-capi-account",
		maxRequests: 1,
		windowMs: 3_600_000,
	});
	if (accountLimited) return noContent(req);

	const event = await buildRegistrationEvent({
		userId: decision.userId,
		email: decision.email,
		userAgent: decision.userAgent,
		clientIp: normalizeForwardedIp(getClientIp(req)),
		fbp: report.fbp,
		fbc: report.fbc,
		eventSourceUrl: signInPageAddress(config.appUrl),
		nowMs: Date.now(),
	});
	try {
		const request = metaEventsRequest(event, {
			pixelId: config.pixelId,
			accessToken: config.accessToken,
			testEventCode: config.testEventCode,
		});
		const response = await fetch(request.url, {
			method: "POST",
			body: new URLSearchParams(request.fields),
			signal: AbortSignal.timeout(META_TIMEOUT_MS),
		});
		const reply: unknown = await response.json().catch(() => null);
		if (!response.ok) {
			// The status, Meta's error code and its trace id only: never the
			// event, the IP address or the email.
			captureWebhookError(
				new Error(`meta_capi_failed: HTTP ${response.status}`),
				{ event: "meta_capi_failed", ...metaReplySummary(response.status, reply) },
				{ event: "meta_capi_failed" },
			);
		}
	} catch (err) {
		// As in index.ts: the error is logged, the reply is the same 204.
		captureWebhookError(
			err,
			{ event: "meta_capi_failed", status: 0 },
			{ event: "meta_capi_failed" },
		);
	}

	return noContent(req);
}
