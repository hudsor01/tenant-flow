// Shared Resend email helper for Supabase Edge Functions
// Sends emails via Resend REST API using fetch().
// NEVER throws -- all errors returned as { success: false, error: string }.
// Logs errors via captureWebhookError (Sentry + structured console.error).
// Neither the log nor the returned error carries a recipient, the subject or
// Resend's error text (which can echo an address): the status and Resend's
// error name only. Callers log their own ids, and some log `error` as is.

import { captureWebhookError } from "./errors.ts";

export interface SendEmailParams {
	to: string[];
	subject: string;
	html: string;
	tags?: Array<{ name: string; value: string }>;
	idempotencyKey?: string;
	/** Where replies go. Without it a reply goes to the noreply From address. */
	replyTo?: string;
	/**
	 * The sender name on a message a user wrote, shown as "<name> via
	 * TenantFlow". The address stays noreply. Everything but letters, digits,
	 * spaces and . ' - & is dropped, so it cannot add an address or a header.
	 */
	fromPerson?: string;
	/** Base64-encoded file attachments (e.g. a signed lease PDF). */
	attachments?: Array<{ filename: string; content: string }>;
	/**
	 * The longest this send waits for Resend's answer before it is abandoned
	 * as no answer (retryable). Only the late-rent drain sets it, to fit its
	 * wall clock; other callers wait for Resend's answer.
	 */
	timeoutMs?: number;
}

/**
 * `retryable` is true when the same send may succeed later: Resend's rate
 * limit (429), a key or domain it does not accept yet (401, 403: account
 * setup, not this message), a concurrent request with the same idempotency
 * key (409), a Resend server error (5xx), or a request that got no answer (it
 * failed in transit, or the caller's timeoutMs passed). Any other 4xx is about
 * the message itself, and a missing API key is a deploy error: neither is
 * retryable.
 *
 * A 2xx whose body cannot be read is still a send Resend accepted: success,
 * with an empty id, never a failure that would send it again.
 */
export type SendEmailResult =
	| { success: true; id: string }
	| { success: false; error: string; retryable: boolean };

const RESEND_API_URL = "https://api.resend.com/emails";

/** Statuses whose same send may succeed later (see SendEmailResult). */
const RETRYABLE_STATUSES: ReadonlySet<number> = new Set([401, 403, 409, 429]);
const FROM_ADDRESS = "TenantFlow <noreply@tenantflow.app>";

function personAddress(name: string): string {
	const safe = name
		.replace(/[^\p{L}\p{M}\p{N} .'&-]/gu, "")
		.replace(/\s+/g, " ")
		.trim()
		.slice(0, 60);
	return safe === ""
		? FROM_ADDRESS
		: `"${safe} via TenantFlow" <noreply@tenantflow.app>`;
}

/**
 * Base64-encode bytes in fixed-size chunks. `btoa(String.fromCharCode(...bytes))`
 * spreads the ENTIRE array onto the call stack and overflows on large buffers
 * (a signed lease PDF is tens of KB); accumulate the binary string in bounded
 * 32KB slices instead, which stays well under the argument-count limit.
 */
export function uint8ToBase64(bytes: Uint8Array): string {
	let binary = "";
	const CHUNK = 0x8000;
	for (let i = 0; i < bytes.length; i += CHUNK) {
		binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
	}
	return btoa(binary);
}

/**
 * Resend's error `name` (e.g. `validation_error`, `rate_limit_exceeded`): a
 * fixed code, unlike its `message`, which can quote the request. Null when
 * the body is not JSON or the name is not a plain snake_case code.
 */
async function resendErrorName(res: Response): Promise<string | null> {
	try {
		const body: unknown = await res.json();
		if (typeof body !== "object" || body === null || !("name" in body)) {
			return null;
		}
		const name = body.name;
		return typeof name === "string" && /^[a-z_]{1,64}$/.test(name)
			? name
			: null;
	} catch {
		return null;
	}
}

/**
 * The id of a send Resend accepted, or "" when its body cannot be read: an
 * unreadable body is captured, never turned into a failure that would send
 * the email again.
 */
async function acceptedId(res: Response): Promise<string> {
	try {
		const body: unknown = await res.json();
		if (typeof body === "object" && body !== null && "id" in body) {
			const id = body.id;
			if (typeof id === "string") return id;
		}
	} catch {
		// Fall through to the capture below.
	}
	captureWebhookError(new Error("Resend accepted a send with an unreadable body"), {
		message: "[RESEND_ERROR] Unreadable 2xx body",
		status: res.status,
	});
	return "";
}

/**
 * Sends an email via the Resend REST API.
 * Returns a result object -- never throws.
 * Resend automatically checks its suppression list on every send;
 * suppressed recipients get a suppressed status, not an error.
 */
export async function sendEmail(
	params: SendEmailParams,
): Promise<SendEmailResult> {
	try {
		const apiKey = Deno.env.get("RESEND_API_KEY");

		if (!apiKey) {
			captureWebhookError(new Error("RESEND_API_KEY not configured"), {
				message: "[RESEND_ERROR] RESEND_API_KEY not configured",
			});
			return {
				success: false,
				error: "RESEND_API_KEY not configured",
				retryable: false,
			};
		}

		const body: Record<string, unknown> = {
			from: params.fromPerson
				? personAddress(params.fromPerson)
				: FROM_ADDRESS,
			to: params.to,
			subject: params.subject,
			html: params.html,
		};

		if (params.replyTo) {
			body.reply_to = params.replyTo;
		}

		if (params.tags && params.tags.length > 0) {
			body.tags = params.tags;
		}

		if (params.attachments && params.attachments.length > 0) {
			body.attachments = params.attachments;
		}

		const headers: Record<string, string> = {
			"Content-Type": "application/json",
			Authorization: `Bearer ${apiKey}`,
		};

		if (params.idempotencyKey) {
			headers["Idempotency-Key"] = params.idempotencyKey;
		}

		const res = await fetch(RESEND_API_URL, {
			method: "POST",
			headers,
			body: JSON.stringify(body),
			signal:
				params.timeoutMs === undefined
					? undefined
					: AbortSignal.timeout(params.timeoutMs),
		});

		if (!res.ok) {
			const errorName = await resendErrorName(res);
			const error = `Resend API error ${res.status}${errorName ? `: ${errorName}` : ""}`;
			captureWebhookError(new Error(error), {
				message: "[RESEND_ERROR] Resend API non-OK response",
				status: res.status,
				error_name: errorName,
			});
			return {
				success: false,
				error,
				retryable: RETRYABLE_STATUSES.has(res.status) || res.status >= 500,
			};
		}

		// Accepted: whatever its body says, the email is on its way.
		const id = await acceptedId(res);
		return { success: true, id };
	} catch (err) {
		// The cause goes to the log; callers get a fixed string, since a
		// thrown message is not ours to vouch for.
		captureWebhookError(err, {
			message: "[RESEND_ERROR] Unexpected error",
		});
		return {
			success: false,
			error: "Resend request failed",
			retryable: true,
		};
	}
}
