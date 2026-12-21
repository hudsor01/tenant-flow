// Meta Conversions API Edge Function (pre-campaign fix list P0-1).
// Sends Meta the server copy of the CompleteRegistration event the browser
// pixel sends when the pricing page's sign-up dialog creates an account. Meta
// keeps one of the two: both carry the event id derived from the account
// (_shared/meta-capi-event.ts), which this function computes itself. An event
// id in the body is ignored.
//
// IDENTITY FROM THE BODY: THE ONE EXCEPTION TO CLAUDE.md's "never identity
// from the body". While email confirmation is on, a new account has no
// session, so the browser can only name the account it created. The body's
// user_id is believed only within bounds this function checks through the
// admin API (decideRegistration):
//   - without a Bearer token, the account must be unconfirmed and created at
//     most ten minutes ago: the account the dialog has just created;
//   - without a Bearer token, the report must also carry the report key whose
//     SHA-256 the sign-up saved with the account (meta_report_key_hash), so
//     only the browser that created the account can report it;
//   - a confirmed account needs a Bearer token, and a token must belong to the
//     same account (an invalid or expired token counts as none);
//   - the email Meta matches on comes from that account, never the body.
// The account keeps only the key's hash because Supabase Auth hands an
// unconfirmed account back to whoever repeats its sign-up: v2.200.0's signup
// handler (internal/api/signup.go) does not update an existing unconfirmed
// user ("do not update the user because we can't be sure of their claimed
// identity") and answers with that user, its id and user metadata included.
//
// BOUND TO THE CREATING BROWSER'S CHOICE. The sign-up dialog saves in the
// account's user metadata whether its browser allowed ad measurement at that
// moment (ad_measurement: no Global Privacy Control, no "no" under Your
// Privacy Choices), and nothing is sent for an account whose flag is not
// true, whoever reports it. A caller's own Sec-GPC header cannot speak for
// the account. A repeat signUp for the address cannot change the flag or the
// key's hash, by the same GoTrue code: it leaves the unconfirmed user as it
// is. An acceptance step checks that on the hosted service.
//
// AT MOST TWO SERVER COPIES PER ACCOUNT. A forged report can only resend a new
// account's own sign-up, and Meta documents no rule that drops a repeat from
// the same side. So a second limiter allows one send per account per hour:
// check_rate_limit's windows are aligned to the clock, and with a limit of one
// the previous window carries nothing over. The ten minutes in which an
// account can be reported cross at most one hour boundary, so at most two
// server copies of one account's sign-up reach Meta.
//
// Sends nothing under Global Privacy Control (Sec-GPC: 1). Both limiters are
// Postgres sliding windows and fail CLOSED: 10 requests/min per IP answers
// 429, and the per-account limit, on a breach and on a limiter error alike,
// answers the same 204 as every other outcome without sending. The access
// token goes in the POST body, never the URL.
//
// A SECOND MODE, FOR GOOGLE SIGN-UPS (./signed-in.ts). An account created
// with Google sign-in never passes the sign-up dialog, so its own signed-in
// browser reports it from its first page load in the app: a body with an
// ad_measurement Boolean and no user_id (readSignedInReport). That mode
// takes its account from the Bearer session token alone, never the body, and
// is read after the same preflight, method check, per-IP limit, environment
// check and Global Privacy Control check as this one. A body with a user_id
// never reaches it, so the dialog's report is handled exactly as before.
//
// OPTIONS -> the CORS preflight (_shared/cors.ts); any method but POST -> 405
// POST { user_id, report_key?, event_source_url, fbp?, fbc? }
// (or POST { ad_measurement, fbp?, fbc? } with a Bearer session token: the
// second mode, which answers 204 for every such report; see ./signed-in.ts)
// -> 204 under GPC, and for every well-formed report past the per-IP limit
//    and the account lookup: sent, refused (the identity rule, the account's
//    choice, the account limit) or failed at Meta (logged). The status never
//    says which; only the time can, since a send waits for Meta (up to 5 s)
// -> 400 { error: 'Invalid event' }: no report in the body
// -> 429 { error: 'Too many requests' }: the per-IP limit, on a breach and on
//    a limiter error alike
// -> 500 { error: 'An error occurred' }: a missing secret, or the auth
//    service failing on the account lookup, before anything is decided

import { getCorsHeaders, handleCorsOptions } from "../_shared/cors.ts";
import { validateEnv } from "../_shared/env.ts";
import { captureWebhookError, errorResponse } from "../_shared/errors.ts";
import {
	buildRegistrationEvent,
	decideRegistration,
	isGpcSignal,
	metaEventsRequest,
	metaReplySummary,
	readRegistrationReport,
	readReportKeyHash,
	readSignedInReport,
} from "../_shared/meta-capi-event.ts";
import { getClientIp, rateLimit } from "../_shared/rate-limit.ts";
import { normalizeForwardedIp } from "../_shared/rate-limit-decision.ts";
import { createAdminClient } from "../_shared/supabase-client.ts";
import { timingSafeEqualStr } from "../_shared/timing-safe.ts";
import { reportSignedInRegistration } from "./signed-in.ts";

/** A report is a few hundred bytes; anything bigger is not one. */
const MAX_BODY_BYTES = 2048;

/** How long Meta may take to answer before the function gives up. */
const META_TIMEOUT_MS = 5000;

function noContent(req: Request): Response {
	return new Response(null, { status: 204, headers: getCorsHeaders(req) });
}

Deno.serve(async (req: Request) => {
	const optionsResponse = handleCorsOptions(req);
	if (optionsResponse) return optionsResponse;

	if (req.method !== "POST") {
		return new Response("Method Not Allowed", {
			status: 405,
			headers: getCorsHeaders(req),
		});
	}

	const rateLimited = await rateLimit(req, {
		maxRequests: 10,
		windowMs: 60_000,
		prefix: "meta-capi",
	});
	if (rateLimited) return rateLimited;

	try {
		const env = validateEnv({
			required: [
				"SUPABASE_URL",
				"SUPABASE_SERVICE_ROLE_KEY",
				"META_PIXEL_ID",
				"META_CAPI_ACCESS_TOKEN",
				"NEXT_PUBLIC_APP_URL",
			],
			// SENTRY_DSN and CLIENT_IP_FORWARD_SECRET are read directly via
			// Deno.env.get by _shared/errors.ts and _shared/rate-limit.ts.
			// META_TEST_EVENT_CODE is set only while Events Manager's Test Events
			// tab is checking the setup.
			optional: ["SENTRY_DSN", "CLIENT_IP_FORWARD_SECRET", "META_TEST_EVENT_CODE"],
		});

		if (isGpcSignal(req.headers.get("sec-gpc"))) return noContent(req);

		const text = await req.text();
		let body: unknown = null;
		if (text.length <= MAX_BODY_BYTES) {
			try {
				body = JSON.parse(text);
			} catch {
				body = null;
			}
		}
		// The second mode (./signed-in.ts): a signed-in browser reporting its
		// own new account, made with Google sign-in. Its body names no account,
		// so a body with a user_id never comes this way and everything below is
		// as it was for the sign-up dialog's report.
		const signedIn = readSignedInReport(body);
		if (signedIn) {
			return await reportSignedInRegistration(req, signedIn, {
				supabaseUrl: env.SUPABASE_URL,
				serviceRoleKey: env.SUPABASE_SERVICE_ROLE_KEY,
				appUrl: env.NEXT_PUBLIC_APP_URL,
				pixelId: env.META_PIXEL_ID,
				accessToken: env.META_CAPI_ACCESS_TOKEN,
				testEventCode: env.META_TEST_EVENT_CODE ?? null,
			});
		}

		const report = readRegistrationReport(body, env.NEXT_PUBLIC_APP_URL);
		if (!report) {
			return new Response(JSON.stringify({ error: "Invalid event" }), {
				status: 400,
				headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
			});
		}

		const supabase = createAdminClient(
			env.SUPABASE_URL,
			env.SUPABASE_SERVICE_ROLE_KEY,
		);

		const { data: found, error: lookupError } =
			await supabase.auth.admin.getUserById(report.userId);
		// No such account answers 404, which is a report to drop. Anything else
		// is the auth service failing, which the logs and Sentry should show.
		if (lookupError && lookupError.status !== 404) {
			throw new Error(
				`getUserById failed: HTTP ${lookupError.status ?? "unknown"}`,
			);
		}
		const user = found.user;

		const header = req.headers.get("Authorization") ?? "";
		const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
		let bearerUserId: string | null = null;
		if (token) {
			const { data } = await supabase.auth.getUser(token);
			bearerUserId = data.user?.id ?? null;
		}

		const decision = await decideRegistration(
			{
				reportedUserId: report.userId,
				reportKey: report.reportKey,
				account: user
					? {
							id: user.id,
							email: user.email ?? null,
							createdAt: user.created_at ?? null,
							emailConfirmedAt: user.email_confirmed_at ?? null,
							adMeasurement: user.user_metadata?.ad_measurement === true,
							reportKeyHash: readReportKeyHash(
								user.user_metadata?.meta_report_key_hash,
							),
						}
					: null,
				bearerUserId,
				userAgent: req.headers.get("user-agent"),
				nowMs: Date.now(),
			},
			// The constant-time compare, which the leaf takes as a parameter to
			// keep no import; the contract test pins it here.
			timingSafeEqualStr,
		);
		if (!decision.send) return noContent(req);

		// One send per account per clock hour, so at most two per account
		// (header). A breach and a limiter error both answer the same 204,
		// without sending.
		const accountLimited = await rateLimit(req, {
			identifier: report.userId,
			prefix: "meta-capi-account",
			maxRequests: 1,
			windowMs: 3_600_000,
		});
		if (accountLimited) return noContent(req);

		const event = await buildRegistrationEvent({
			userId: report.userId,
			email: decision.email,
			userAgent: decision.userAgent,
			clientIp: normalizeForwardedIp(getClientIp(req)),
			fbp: report.fbp,
			fbc: report.fbc,
			eventSourceUrl: report.eventSourceUrl,
			nowMs: Date.now(),
		});
		try {
			const request = metaEventsRequest(event, {
				pixelId: env.META_PIXEL_ID,
				accessToken: env.META_CAPI_ACCESS_TOKEN,
				testEventCode: env.META_TEST_EVENT_CODE ?? null,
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
			// A META_PIXEL_ID that is not a number, a network failure or the
			// timeout. The error itself is logged: none of these can carry the
			// token, which is a form field, and the URL holds only the dataset
			// id. The reply is the same 204 as for every other outcome.
			captureWebhookError(
				err,
				{ event: "meta_capi_failed", status: 0 },
				{ event: "meta_capi_failed" },
			);
		}

		return noContent(req);
	} catch (err) {
		return errorResponse(req, 500, err, { action: "meta_capi" });
	}
});
