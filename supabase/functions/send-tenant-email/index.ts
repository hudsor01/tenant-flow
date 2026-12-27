// Supabase Edge Function: send-tenant-email
//
// Emails a tenant a message the owner wrote on the tenant's page, and records
// it in the communication log (phase 67, COMMS-02). Built on the same rules as
// send-tenant-notice, which emails the late notice PDF.
//
// Owner-authenticated (verify_jwt=false): validateBearerAuth resolves the
// caller from the Bearer token, and the owner id comes only from that user.
// The service-role client bypasses RLS, so the tenant read is compared with
// the caller here; another owner's tenant, a deleted one and a missing one all
// answer 404 not_found.
//
// Refusals, in order: 400 invalid_request; 404 not_found; 402 for a plan
// without tenant emails (checkTierEntitlement, feature tenant_notice: the one
// gate for every email to a tenant); 422 no_tenant_email; 422 email_suppressed
// (both suppression layers; a failed lookup refuses with the generic 500); 429
// past 50 attempts per owner per day, 10 while trialing (the shared limiter
// fails closed); 409
// already_sent when this messageId was recorded before.
//
// messageId is made by the browser once per message and becomes the row's id,
// so a request repeated after a lost answer cannot email the tenant twice.
//
// The row is written pending before anything leaves, then sent or failed. The
// email goes from TenantFlow's noreply address with Reply-To set to the owner,
// so the tenant's answer reaches the owner's own inbox: TenantFlow holds no
// conversation. The message is plain text and is escaped. It must never read
// as TenantFlow's own: a fixed first line names the landlord and their account
// email, the From name is "<name> via TenantFlow", the logo and support address
// are left out, and a name posing as TenantFlow or its staff is not shown. Logs and Sentry
// carry ids only, never the address or the message.

import type { SupabaseClient } from "@supabase/supabase-js";
import { validateBearerAuth } from "../_shared/auth.ts";
import { getJsonHeaders, handleCorsOptions } from "../_shared/cors.ts";
import {
	emailNote,
	emailText,
	wrapEmailLayout,
} from "../_shared/email-layout.ts";
import { validateEnv } from "../_shared/env.ts";
import {
	captureWebhookError,
	errorResponse,
	logEvent,
} from "../_shared/errors.ts";
import { escapeHtml } from "../_shared/escape-html.ts";
import { rateLimit } from "../_shared/rate-limit.ts";
import { sendEmail } from "../_shared/resend.ts";
import { createAdminClient } from "../_shared/supabase-client.ts";
import {
	checkTierEntitlement,
	GROWTH_AND_MAX_PLANS,
} from "../_shared/tier-gate.ts";

/** Dependency seam so the Deno test can inject a fake SupabaseClient. */
export interface TenantEmailDeps {
	createClient?: (url: string, key: string) => SupabaseClient;
}

const MAX_SUBJECT = 150;
const MAX_MESSAGE = 5000;
const UNIQUE_VIOLATION = "23505";
const STAMP_ATTEMPTS = 3;
const DAILY_LIMIT = 50;
const TRIAL_DAILY_LIMIT = 10;
/** Words, compared as bare letters, that would pass a landlord off as us. */
const IMPERSONATING_RE =
	/tenantflow|support|security|billing|helpdesk|customerservice|noreply|administrator/;

const UUID_RE =
	/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** One address: no whitespace (so no CR/LF), no list or header punctuation. */
const SINGLE_EMAIL_RE = /^[^\s@,;:<>()[\]"\\]+@[^\s@,;:<>()[\]"\\]+\.[^\s@,;:<>()[\]"\\]+$/;
const CONTROL_CHARS_RE = /[\u0000-\u001f\u007f-\u009f]+/g;

type TenantEmailCode =
	| "invalid_request"
	| "not_found"
	| "no_tenant_email"
	| "email_suppressed"
	| "already_sent"
	| "email_failed";

interface TenantEmailRequest {
	messageId: string;
	tenantId: string;
	subject: string;
	message: string;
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

/** One line: control characters (CR, LF, tab and the rest) folded to spaces. */
function oneLine(value: string): string {
	return value.replace(CONTROL_CHARS_RE, " ").replace(/\s+/g, " ").trim();
}

function codeResponse(
	req: Request,
	status: number,
	code: TenantEmailCode,
): Response {
	return new Response(JSON.stringify({ error: "An error occurred", code }), {
		status,
		headers: getJsonHeaders(req),
	});
}

/** The validated body, or null. Ids come back lower-case, as Postgres prints a uuid. */
function parseRequest(body: unknown): TenantEmailRequest | null {
	if (!isRecord(body)) return null;
	const { messageId, tenantId } = body;
	if (typeof messageId !== "string" || !UUID_RE.test(messageId)) return null;
	if (typeof tenantId !== "string" || !UUID_RE.test(tenantId)) return null;
	const subject = oneLine(text(body.subject) ?? "");
	const message = (text(body.message) ?? "").replace(/\r\n?/g, "\n");
	if (subject === "" || subject.length > MAX_SUBJECT) return null;
	if (message === "" || message.length > MAX_MESSAGE) return null;
	return {
		messageId: messageId.toLowerCase(),
		tenantId: tenantId.toLowerCase(),
		subject,
		message,
	};
}

/** The owner's name, unless it poses as TenantFlow or its staff. */
export function senderName(fullName: string | null): string {
	const name = oneLine(fullName ?? "");
	const letters = name
		.normalize("NFKD")
		.toLowerCase()
		.replace(/0/g, "o")
		.replace(/[1|]/g, "l")
		.replace(/[^\p{L}]/gu, "");
	return letters === "" || IMPERSONATING_RE.test(letters)
		? "Your landlord"
		: name;
}

/** The email: who sent it, then the owner's words, a blank line starting a new paragraph. */
export function buildTenantEmail(params: {
	subject: string;
	message: string;
	ownerName: string;
	ownerEmail: string;
}): string {
	const paragraphs = params.message
		.split(/\n{2,}/)
		.map((paragraph) => paragraph.trim())
		.filter((paragraph) => paragraph !== "")
		.map((paragraph) =>
			emailText(escapeHtml(paragraph).replace(/\n/g, "<br>")),
		);
	return wrapEmailLayout(
		[
			emailNote(
				escapeHtml(
					`Message from ${params.ownerName} (${params.ownerEmail}), a landlord who uses TenantFlow.`,
				),
			),
			...paragraphs,
			emailNote(
				escapeHtml(
					"Reply to this email to reach the sender directly. TenantFlow delivered this message and did not write it. If you don't know the sender, don't open links in it, and report it to support@tenantflow.app.",
				),
			),
		].join("\n"),
		{
			preheader: `A message from ${params.ownerName}`,
			title: params.subject,
			fromPerson: true,
		},
	);
}

/**
 * Record the outcome. A failed write is tried again, then captured, never
 * thrown: the email has already left, so the caller still reports it sent, and
 * the log shows the entry as unconfirmed.
 */
async function stampEmail(
	supabase: SupabaseClient,
	messageId: string,
	payload: Record<string, string>,
): Promise<void> {
	let lastError: { message: string } | null = null;
	for (let attempt = 1; attempt <= STAMP_ATTEMPTS; attempt += 1) {
		const { error } = await supabase
			.from("tenant_communications")
			.update(payload)
			.eq("id", messageId);
		if (!error) return;
		lastError = error;
		if (attempt < STAMP_ATTEMPTS) {
			await new Promise((resolve) => setTimeout(resolve, 250 * attempt));
		}
	}
	captureWebhookError(new Error(lastError?.message ?? "stamp failed"), {
		action: "send-tenant-email-stamp",
		communication_id: messageId,
		email_status: payload.email_status,
	});
}

/** Core request handler. Exported so the Deno test can drive it with a fake
 *  Request and an injected client, without binding a listener. */
export async function handleRequest(
	req: Request,
	deps: TenantEmailDeps = {},
): Promise<Response> {
	const optionsResponse = handleCorsOptions(req);
	if (optionsResponse) return optionsResponse;

	try {
		const env = validateEnv({
			required: [
				"SUPABASE_URL",
				"SUPABASE_SERVICE_ROLE_KEY",
				"NEXT_PUBLIC_APP_URL",
				"RESEND_API_KEY",
			],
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

		// 2. The body.
		const raw: unknown = await req.json().catch(() => null);
		const input = parseRequest(raw);
		if (!input) return codeResponse(req, 400, "invalid_request");

		// 3. The caller's own tenant.
		const { data: tenant, error: tenantError } = await supabase
			.from("tenants")
			.select("id, owner_user_id, email")
			.eq("id", input.tenantId)
			.neq("status", "inactive")
			.maybeSingle();
		if (tenantError) throw tenantError;
		if (!isRecord(tenant) || tenant.owner_user_id !== user.id) {
			return codeResponse(req, 404, "not_found");
		}

		// 4. The paid-email gate: Growth or Max, active or trialing.
		const entitlementBlock = await checkTierEntitlement(req, supabase, user.id, {
			feature: "tenant_notice",
			upgrade_source: "tenant_notice_gate",
			entitled_plans: GROWTH_AND_MAX_PLANS,
		});
		if (entitlementBlock) return entitlementBlock;

		// 5. A deliverable tenant address, and the owner's for replies.
		const tenantEmail = text(tenant.email);
		if (!tenantEmail || !SINGLE_EMAIL_RE.test(tenantEmail)) {
			return codeResponse(req, 422, "no_tenant_email");
		}
		const { data: owner, error: ownerError } = await supabase
			.from("users")
			.select("full_name, email, subscription_status")
			.eq("id", user.id)
			.maybeSingle();
		if (ownerError) throw ownerError;
		const ownerEmail = isRecord(owner) ? text(owner.email) : null;
		if (!ownerEmail || !SINGLE_EMAIL_RE.test(ownerEmail)) {
			return errorResponse(req, 500, new Error("owner email unusable"), {
				action: "send-tenant-email-owner-email",
			});
		}
		const ownerName = senderName(isRecord(owner) ? text(owner.full_name) : null);
		const trialing = isRecord(owner) && owner.subscription_status === "trialing";

		// 6. Both suppression layers (addresses stored lower-case by
		//    resend-webhook). A lookup that fails refuses: nothing is sent.
		const lookupEmail = tenantEmail.toLowerCase();
		const { data: suppressed, error: suppressedError } = await supabase.rpc(
			"is_notification_suppressed",
			{ p_email: lookupEmail },
		);
		if (suppressedError) {
			return errorResponse(req, 500, suppressedError, {
				action: "send-tenant-email-suppression",
				tenant_id: input.tenantId,
			});
		}
		if (suppressed === true) return codeResponse(req, 422, "email_suppressed");
		const { data: bounced, error: bouncedError } = await supabase
			.from("email_suppressions")
			.select("email")
			.eq("email", lookupEmail)
			.maybeSingle();
		if (bouncedError) {
			// This GET's URL carries the tenant's address, and a failed
			// request's error can quote that URL: the log gets a fixed Error.
			return errorResponse(
				req,
				500,
				new Error(
					`email_suppressions lookup failed${bouncedError.code ? ` (${bouncedError.code})` : ""}`,
				),
				{
					action: "send-tenant-email-email-suppressions",
					tenant_id: input.tenantId,
				},
			);
		}
		if (bounced) return codeResponse(req, 422, "email_suppressed");

		// 7. The attempts per owner per day, counted only for a request that
		//    passed every refusal above; the limiter denies on any error.
		const limited = await rateLimit(req, {
			maxRequests: trialing ? TRIAL_DAILY_LIMIT : DAILY_LIMIT,
			windowMs: 86_400_000,
			prefix: "tenant-email",
			identifier: user.id,
		});
		if (limited) return limited;

		// 8. Record the message before anything leaves. A messageId seen before
		//    is a repeated request: it is refused, never sent again.
		const { error: insertError } = await supabase
			.from("tenant_communications")
			.insert({
				id: input.messageId,
				owner_user_id: user.id,
				tenant_id: input.tenantId,
				channel: "email",
				subject: input.subject,
				body: input.message,
				sent_to: tenantEmail,
				email_status: "pending",
			});
		if (insertError) {
			if (insertError.code === UNIQUE_VIOLATION) {
				return codeResponse(req, 409, "already_sent");
			}
			// A refused insert's message can quote the row it refused, message
			// and address included: the log gets a fixed Error.
			return errorResponse(
				req,
				500,
				new Error(
					`tenant_communications insert failed${insertError.code ? ` (${insertError.code})` : ""}`,
				),
				{ action: "send-tenant-email-record", tenant_id: input.tenantId },
			);
		}

		// 9. Send.
		const result = await sendEmail({
			to: [tenantEmail],
			replyTo: ownerEmail,
			subject: input.subject,
			html: buildTenantEmail({
				subject: input.subject,
				message: input.message,
				ownerName,
				ownerEmail,
			}),
			fromPerson: ownerName,
			idempotencyKey: `tenant-email-${input.messageId}`,
			tags: [{ name: "type", value: "tenant_email" }],
		});
		if (!result.success) {
			await stampEmail(supabase, input.messageId, { email_status: "failed" });
			captureWebhookError(new Error("tenant email send failed"), {
				action: "send-tenant-email-send",
				communication_id: input.messageId,
			});
			return codeResponse(req, 502, "email_failed");
		}

		await stampEmail(supabase, input.messageId, {
			email_status: "sent",
			resend_message_id: result.id,
		});
		logEvent("tenant email sent", { communication_id: input.messageId });
		return new Response(JSON.stringify({ success: true }), {
			status: 200,
			headers: getJsonHeaders(req),
		});
	} catch (err) {
		return errorResponse(req, 500, err, { action: "send-tenant-email" });
	}
}

// The Deno test sets DENO_TEST_NO_SERVE=1 and drives handleRequest()
// directly; in production the variable is never set.
if (!Deno.env.get("DENO_TEST_NO_SERVE")) {
	Deno.serve((req: Request) => handleRequest(req));
}
