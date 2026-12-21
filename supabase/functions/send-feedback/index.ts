// Supabase Edge Function: send-feedback
//
// Saves the feedback an owner sends from the app's /feedback page and emails
// it to the support inbox (pre-campaign fix list P0-5): what they like, what
// they do not, what they would change or add, and an optional 1-5 rating.
//
// Owner-authenticated (verify_jwt=false): validateBearerAuth resolves the
// caller from the Bearer token, and the owner id comes only from that user,
// never from the body (parseFeedbackRequest reads the four answer fields and
// nothing else). The service-role client bypasses RLS, so the one insert and
// the one read are scoped here to that user's id.
//
// Steps, in order: 405 for anything but POST; 401 without a valid Bearer; 400
// invalid_request for a body that is not the four fields within their bounds,
// or that answers nothing; 429 past 5 submissions per owner per hour (the
// shared limiter fails closed, and counts only a request that passed the
// checks before it); the insert into public.owner_feedback; the email.
//
// THE INSERT IS THE SUCCESS CONDITION. Once the row is saved the reply is
// 200 { success: true }, whatever happens to the email: a failed account read
// or a failed send is captured (ids only) and the owner is not asked to send
// their answers again. The admin page reads the row either way.
//
// The email goes from TenantFlow's noreply address to the support inbox, with
// Reply-To set to the owner when their address is a single plain one, and
// Resend Idempotency-Key owner-feedback-<row id>. Every value that came from
// the owner or their account passes through escapeHtml on its way into the
// HTML. Clients see fixed codes or the generic error only; logs and Sentry
// carry ids only, never an answer, a name or an address.

import type { SupabaseClient } from "@supabase/supabase-js";
import { validateBearerAuth } from "../_shared/auth.ts";
import {
	getCorsHeaders,
	getJsonHeaders,
	handleCorsOptions,
} from "../_shared/cors.ts";
import {
	emailDivider,
	emailHeading,
	emailNote,
	emailText,
	SUPPORT_EMAIL,
	wrapEmailLayout,
} from "../_shared/email-layout.ts";
import { validateEnv } from "../_shared/env.ts";
import {
	captureWebhookError,
	errorResponse,
	logEvent,
} from "../_shared/errors.ts";
import { escapeHtml } from "../_shared/escape-html.ts";
import {
	type FeedbackInput,
	parseFeedbackRequest,
} from "../_shared/feedback-payload.ts";
import { rateLimit } from "../_shared/rate-limit.ts";
import { sendEmail } from "../_shared/resend.ts";
import { createAdminClient } from "../_shared/supabase-client.ts";

/** Dependency seam so the Deno test can inject a fake SupabaseClient. */
export interface SendFeedbackDeps {
	createClient?: (url: string, key: string) => SupabaseClient;
}

/** Where feedback is read: the support inbox, the one public address. */
const FEEDBACK_INBOX = SUPPORT_EMAIL;

/** The form's questions, repeated in the email above each answer. */
const QUESTIONS = {
	liked: "What do you like?",
	disliked: "What don't you like?",
	wanted: "What would you change or add?",
	rating: "How likely are you to keep using TenantFlow?",
} as const;

/** One address: no whitespace (so no CR/LF), no list or header punctuation. */
const SINGLE_EMAIL_RE = /^[^\s@,;:<>()[\]"\\]+@[^\s@,;:<>()[\]"\\]+\.[^\s@,;:<>()[\]"\\]+$/;
const CONTROL_CHARS_RE = /[\u0000-\u001f\u007f-\u009f]+/g;

/** What the email says about the account, each value as the database holds it. */
interface FeedbackOwner {
	email: string | null;
	fullName: string | null;
	plan: string | null;
	status: string | null;
	signedUpAt: string | null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** A trimmed non-empty string, or null. */
function text(value: unknown): string | null {
	if (typeof value !== "string") return null;
	const trimmed = value.trim();
	return trimmed === "" ? null : trimmed;
}

/** A value on one line: control characters (CR, LF, tab and the rest) folded to spaces. */
function oneLine(value: string): string {
	return value.replace(CONTROL_CHARS_RE, " ").replace(/\s+/g, " ").trim();
}

/** "2026-12-14" from a timestamp, or null when it does not parse. */
function utcDay(value: string | null): string | null {
	if (!value) return null;
	const ms = Date.parse(value);
	return Number.isNaN(ms) ? null : new Date(ms).toISOString().slice(0, 10);
}

function invalidRequest(req: Request): Response {
	return new Response(
		JSON.stringify({ error: "An error occurred", code: "invalid_request" }),
		{ status: 400, headers: getJsonHeaders(req) },
	);
}

/**
 * The account behind the feedback, read with the service role by the
 * caller's own id. Null when the row is missing; a failed read throws.
 */
async function loadFeedbackOwner(
	supabase: SupabaseClient,
	userId: string,
): Promise<FeedbackOwner | null> {
	const { data, error } = await supabase
		.from("users")
		.select("email, full_name, subscription_plan, subscription_status, created_at")
		.eq("id", userId)
		.maybeSingle();
	if (error) throw new Error(`users read failed${error.code ? ` (${error.code})` : ""}`);
	if (!isRecord(data)) return null;
	return {
		email: text(data.email),
		fullName: text(data.full_name),
		plan: text(data.subscription_plan),
		status: text(data.subscription_status),
		signedUpAt: text(data.created_at),
	};
}

/** An answer as HTML: escaped, its line breaks kept. */
function answerHtml(value: string | null): string {
	if (value === null) return escapeHtml("No answer");
	return escapeHtml(value).replace(/\r?\n/g, "<br>");
}

/**
 * The email to the support inbox. Every value from the owner or their
 * account is escaped here, on its way in; the questions and labels are fixed.
 */
function buildFeedbackEmail(params: {
	input: FeedbackInput;
	ownerEmail: string;
	ownerName: string | null;
	plan: string | null;
	status: string | null;
	signedUp: string | null;
	adminUrl: string;
}): string {
	const { input } = params;
	const from = params.ownerName
		? `${escapeHtml(params.ownerName)} (${escapeHtml(params.ownerEmail)})`
		: escapeHtml(params.ownerEmail);
	const plan = `${escapeHtml(params.plan ?? "No plan")} (${escapeHtml(params.status ?? "no status")})`;
	const signedUp = escapeHtml(
		params.signedUp ? `${params.signedUp} (UTC)` : "Unknown",
	);
	const score =
		input.rating === null
			? escapeHtml("No rating")
			: `${escapeHtml(String(input.rating))} of 5 (1 is not likely, 5 is very likely)`;
	const safeAdminUrl = escapeHtml(params.adminUrl);
	const body = [
		emailHeading("New feedback"),
		emailText(`<strong>From:</strong> ${from}`),
		emailText(`<strong>Plan:</strong> ${plan}`),
		emailText(`<strong>Signed up:</strong> ${signedUp}`),
		emailDivider(),
		emailText(`<strong>${escapeHtml(QUESTIONS.liked)}</strong><br>${answerHtml(input.liked)}`),
		emailText(`<strong>${escapeHtml(QUESTIONS.disliked)}</strong><br>${answerHtml(input.disliked)}`),
		emailText(`<strong>${escapeHtml(QUESTIONS.wanted)}</strong><br>${answerHtml(input.wanted)}`),
		emailText(`<strong>${escapeHtml(QUESTIONS.rating)}</strong><br>${score}`),
		emailDivider(),
		emailNote(
			`All feedback, with each account's campaign: <a href="${safeAdminUrl}" style="color:inherit;text-decoration:underline;">${safeAdminUrl}</a>`,
		),
	].join("\n");
	return wrapEmailLayout(body, {
		preheader: "An owner sent feedback from the app.",
		title: "New feedback",
	});
}

/**
 * Email the saved feedback to the support inbox. Never throws: the row is
 * already saved, so every failure here is captured with ids only and the
 * caller still answers success.
 */
async function notifySupport(
	supabase: SupabaseClient,
	userId: string,
	tokenEmail: string | null,
	feedbackId: string,
	input: FeedbackInput,
	appUrl: string,
): Promise<void> {
	try {
		let owner: FeedbackOwner | null = null;
		try {
			owner = await loadFeedbackOwner(supabase, userId);
		} catch (err) {
			captureWebhookError(err, {
				action: "send-feedback-owner",
				feedback_id: feedbackId,
				user_id: userId,
			});
		}
		const address = oneLine(owner?.email ?? tokenEmail ?? "") || "unknown address";
		const result = await sendEmail({
			to: [FEEDBACK_INBOX],
			subject: `Feedback from ${address}`,
			html: buildFeedbackEmail({
				input,
				ownerEmail: address,
				ownerName: owner?.fullName ? oneLine(owner.fullName) : null,
				plan: owner?.plan ?? null,
				status: owner?.status ?? null,
				signedUp: utcDay(owner?.signedUpAt ?? null),
				adminUrl: `${appUrl}/admin/feedback`,
			}),
			...(SINGLE_EMAIL_RE.test(address) ? { replyTo: address } : {}),
			idempotencyKey: `owner-feedback-${feedbackId}`,
			tags: [{ name: "type", value: "owner_feedback" }],
		});
		if (!result.success) {
			captureWebhookError(new Error("owner feedback email failed"), {
				action: "send-feedback-email",
				feedback_id: feedbackId,
				user_id: userId,
			});
		}
	} catch (err) {
		captureWebhookError(
			new Error(
				`owner feedback email threw${err instanceof Error ? ` (${err.name})` : ""}`,
			),
			{
				action: "send-feedback-email",
				feedback_id: feedbackId,
				user_id: userId,
			},
		);
	}
}

/** Core request handler. Exported so the Deno test can drive it with a fake
 *  Request and an injected client, without binding a listener. */
export async function handleRequest(
	req: Request,
	deps: SendFeedbackDeps = {},
): Promise<Response> {
	const optionsResponse = handleCorsOptions(req);
	if (optionsResponse) return optionsResponse;

	if (req.method !== "POST") {
		return new Response("Method Not Allowed", {
			status: 405,
			headers: getCorsHeaders(req),
		});
	}

	try {
		const env = validateEnv({
			required: [
				"SUPABASE_URL",
				"SUPABASE_SERVICE_ROLE_KEY",
				"NEXT_PUBLIC_APP_URL",
				"RESEND_API_KEY",
			],
			// Read directly via Deno.env.get by _shared/errors.ts, not through
			// validateEnv. Declared here so this function's env surface is in
			// one place.
			optional: ["SENTRY_DSN"],
		});
		const makeClient = deps.createClient ?? createAdminClient;
		const supabase = makeClient(
			env["SUPABASE_URL"],
			env["SUPABASE_SERVICE_ROLE_KEY"],
		);

		// 1. The caller, from the Bearer token only.
		const auth = await validateBearerAuth(req, supabase);
		if ("error" in auth) {
			return new Response(JSON.stringify({ error: auth.error }), {
				status: auth.status,
				headers: getJsonHeaders(req),
			});
		}
		const { user } = auth;

		// 2. The body: the four answer fields, trimmed and bounded, at least
		//    one present. Nothing else in it is read.
		const raw: unknown = await req.json().catch(() => null);
		const input = parseFeedbackRequest(raw);
		if (!input) return invalidRequest(req);

		// 3. 5 submissions per owner per hour, counted only for a request that
		//    passed the checks above; the limiter denies on any error.
		const limited = await rateLimit(req, {
			maxRequests: 5,
			windowMs: 3_600_000,
			prefix: "owner-feedback",
			identifier: user.id,
		});
		if (limited) return limited;

		// 4. Save it, against the token's user. This is the success condition.
		const { data: saved, error: insertError } = await supabase
			.from("owner_feedback")
			.insert({
				owner_user_id: user.id,
				liked: input.liked,
				disliked: input.disliked,
				wanted: input.wanted,
				rating: input.rating,
			})
			.select("id")
			.single();
		if (insertError || !isRecord(saved) || typeof saved.id !== "string") {
			// A fixed Error, never the raw one: a failed insert's details can
			// quote the row, which holds the owner's answers.
			return errorResponse(
				req,
				500,
				new Error(
					insertError
						? `owner_feedback insert failed${insertError.code ? ` (${insertError.code})` : ""}`
						: "owner_feedback insert returned no id",
				),
				{ action: "send-feedback-record", user_id: user.id },
			);
		}
		const feedbackId = saved.id;

		// 5. Tell the support inbox. A failure is captured, never returned.
		await notifySupport(
			supabase,
			user.id,
			text(user.email),
			feedbackId,
			input,
			env["NEXT_PUBLIC_APP_URL"].replace(/\/$/, ""),
		);

		logEvent("owner feedback saved", {
			feedback_id: feedbackId,
			user_id: user.id,
		});
		return new Response(JSON.stringify({ success: true }), {
			status: 200,
			headers: getJsonHeaders(req),
		});
	} catch (err) {
		return errorResponse(req, 500, err, { action: "send-feedback" });
	}
}

// The handler registers Deno.serve() as a module side effect, like every Edge
// Function here. The Deno test sets DENO_TEST_NO_SERVE=1 and drives
// handleRequest() directly; in production the variable is never set.
if (!Deno.env.get("DENO_TEST_NO_SERVE")) {
	Deno.serve((req: Request) => handleRequest(req));
}
