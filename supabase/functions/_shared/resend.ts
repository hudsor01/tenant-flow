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
	/** Base64-encoded file attachments (e.g. a signed lease PDF). */
	attachments?: Array<{ filename: string; content: string }>;
}

/**
 * `retryable` is true when the same send may succeed later: Resend's rate
 * limit (429), a Resend server error (5xx) or a request that never got an
 * answer. A 4xx validation answer, or a missing API key, is not retryable.
 */
export type SendEmailResult =
	| { success: true; id: string }
	| { success: false; error: string; retryable: boolean };

const RESEND_API_URL = "https://api.resend.com/emails";
const FROM_ADDRESS = "TenantFlow <noreply@tenantflow.app>";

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
			from: FROM_ADDRESS,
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
				retryable: res.status === 429 || res.status >= 500,
			};
		}

		const data = (await res.json()) as { id: string };
		return { success: true, id: data.id };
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
