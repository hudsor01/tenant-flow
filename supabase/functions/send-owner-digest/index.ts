// Supabase Edge Function: send-owner-digest
//
// Emails each owner a monthly summary: last month's rent, occupancy, leases
// ending soon and open maintenance (Phase 71). The text is
// _shared/owner-digest.ts, the figures the owner_digest RPC.
//
// Machine-invoked (verify_jwt=false): pg_cron calls invoke_send_owner_digest()
// hourly over the first days of a month, which POSTs here with
// `Bearer <app_config owner_digest.secret>`. The function holds the same value
// as its OWNER_DIGEST_INVOKE_SECRET secret: change both together. While
// app_config owner_digest.enabled != 'true' it sends nothing, except to the
// one owner a caller holding the secret names in `{ "owner_id": "<uuid>" }`.
//
// Exactly once: claim_owner_digests takes a row per owner and month, whose id
// is Resend's Idempotency-Key. A send that may work later leaves the row
// 'claimed', and the next hourly run takes it again. Every plan gets this
// email, so the gate is the suppression layers and the owner's own switch.
//
// The caller hangs up after a few seconds (pg_net), so the run is registered
// with EdgeRuntime.waitUntil. It stops claiming after RUN_BUDGET_MS, inside
// the 150 s wall-clock limit; the next hourly run goes on.

import type { SupabaseClient } from "@supabase/supabase-js";
import { getJsonHeaders, handleCorsOptions } from "../_shared/cors.ts";
import {
	emailDivider,
	emailFigures,
	emailHeading,
	emailLink,
	emailNote,
	emailSubheading,
	emailText,
	SUPPORT_EMAIL,
	wrapEmailLayout,
} from "../_shared/email-layout.ts";
import { validateEnv } from "../_shared/env.ts";
import { captureWebhookError, errorResponse, logEvent } from "../_shared/errors.ts";
import { escapeHtml } from "../_shared/escape-html.ts";
import {
	type OwnerDigest,
	ownerDigestCopy,
	readOwnerDigest,
} from "../_shared/owner-digest.ts";
import { ownerEmailSuppression } from "../_shared/owner-email-gate.ts";
import { sendEmail } from "../_shared/resend.ts";
import { createAdminClient } from "../_shared/supabase-client.ts";
import { timingSafeEqualStr } from "../_shared/timing-safe.ts";
import { isUndeliverableTestAddress } from "../_shared/trial-lifecycle.ts";

const BATCH = 25;
const RUN_BUDGET_MS = 90_000;
const SEND_TIMEOUT_MS = 15_000;
/** Two sends a second, Resend's default limit. */
const SEND_SPACING_MS = 500;
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

interface Claim {
	id: string;
	owner_user_id: string;
	email: string;
	first_name: string | null;
	month: string;
}

export interface OwnerDigestDeps {
	createClient?: (url: string, key: string) => SupabaseClient;
	now?: () => number;
	send?: typeof sendEmail;
	wait?: (ms: number) => Promise<void>;
}

function json(req: Request, status: number, body: unknown): Response {
	return new Response(JSON.stringify(body), { status, headers: getJsonHeaders(req) });
}

export function renderOwnerDigest(
	digest: OwnerDigest,
	month: string,
	firstName: string | null,
	appUrl: string,
): { subject: string; html: string } {
	const copy = ownerDigestCopy(digest, month, firstName);
	const body = [
		emailHeading(copy.heading),
		emailText(escapeHtml(copy.greeting)),
		...copy.sections.flatMap((section) => [
			emailSubheading(section.title),
			...(section.rows.length > 0 ? [emailFigures(section.rows)] : []),
			...(section.note ? [emailNote(escapeHtml(section.note))] : []),
			emailNote(emailLink(`${appUrl}${section.link.path}`, section.link.label)),
		]),
		emailDivider(),
		emailNote(
			`You get this once a month. To stop it, turn off Monthly Summary in ${emailLink(`${appUrl}/settings?tab=notifications`, "Settings")}.`,
		),
	].join("\n");
	return {
		subject: copy.subject,
		html: wrapEmailLayout(body, {
			postalAddress: true,
			preheader: copy.preheader,
			title: copy.subject,
		}),
	};
}

/** Keeps the instance running until `run` settles, as storage-cleanup does. */
function keepRunning(run: Promise<unknown>): void {
	const runtime: unknown = Reflect.get(globalThis, "EdgeRuntime");
	const waitUntil =
		typeof runtime === "object" && runtime !== null
			? Reflect.get(runtime, "waitUntil")
			: undefined;
	if (typeof waitUntil === "function") Reflect.apply(waitUntil, runtime, [run]);
}

/** Sends one claimed summary and records the outcome. */
async function deliver(
	supabase: SupabaseClient,
	claim: Claim,
	appUrl: string,
	send: typeof sendEmail,
): Promise<"sent" | "skipped" | "failed" | "later"> {
	const finish = async (
		status: "sent" | "skipped" | "failed",
		messageId?: string,
	) => {
		const { error } = await supabase
			.from("owner_digests")
			.update({
				status,
				finished_at: new Date().toISOString(),
				...(messageId ? { resend_message_id: messageId } : {}),
			})
			.eq("id", claim.id)
			.eq("status", "claimed");
		if (error) throw error;
		return status;
	};

	if (isUndeliverableTestAddress(claim.email)) return finish("skipped");
	const gate = await ownerEmailSuppression(
		supabase,
		{ id: claim.owner_user_id, email: claim.email },
		"monthly_summary",
	);
	if (gate === "error") return "later";
	if (gate === "skip") return finish("skipped");

	const { data, error } = await supabase.rpc("owner_digest", {
		p_owner_id: claim.owner_user_id,
		p_month: claim.month,
	});
	if (error) throw error;
	const { subject, html } = renderOwnerDigest(
		readOwnerDigest(data),
		claim.month,
		claim.first_name,
		appUrl,
	);
	const result = await send({
		to: [claim.email],
		subject,
		html,
		tags: [{ name: "category", value: "owner_digest" }],
		idempotencyKey: `owner-digest-${claim.id}`,
		replyTo: SUPPORT_EMAIL,
		timeoutMs: SEND_TIMEOUT_MS,
	});
	if (result.success) return finish("sent", result.id);
	captureWebhookError(new Error("Monthly summary send failed"), {
		action: "owner_digest_send",
		owner_id: claim.owner_user_id,
		message: result.error,
	});
	return result.retryable ? "later" : finish("failed");
}

export async function handleRequest(
	req: Request,
	deps: OwnerDigestDeps = {},
): Promise<Response> {
	const optionsResponse = handleCorsOptions(req);
	if (optionsResponse) return optionsResponse;

	const authHeader = req.headers.get("Authorization") ?? "";
	if (!/^Bearer \S/.test(authHeader)) {
		return json(req, 401, { error: "unauthorized" });
	}

	try {
		const env = validateEnv({
			required: [
				"SUPABASE_URL",
				"NEXT_PUBLIC_APP_URL",
				"RESEND_API_KEY",
				"OWNER_DIGEST_INVOKE_SECRET",
			],
		});
		if (
			!timingSafeEqualStr(authHeader, `Bearer ${env["OWNER_DIGEST_INVOKE_SECRET"]}`)
		) {
			return json(req, 401, { error: "unauthorized" });
		}
		const dbKey =
			Deno.env.get("SUPABASE_SECRET_KEY") ??
			Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
		if (!dbKey) throw new Error("send-owner-digest: no database key");
		const supabase = (deps.createClient ?? createAdminClient)(
			env["SUPABASE_URL"],
			dbKey,
		);

		// A body names one owner, or there is none. Anything else is refused, so
		// a mistyped request never becomes a run for everyone.
		const text = await req.text();
		let ownerId: string | null = null;
		if (text.trim() && text.trim() !== "{}") {
			let body: unknown = null;
			try {
				body = JSON.parse(text);
			} catch {
				// Refused below.
			}
			const id =
				typeof body === "object" && body !== null
					? Reflect.get(body, "owner_id")
					: undefined;
			if (typeof id !== "string" || !UUID.test(id)) {
				return json(req, 400, { error: "invalid_request" });
			}
			ownerId = id;
		}

		if (ownerId === null) {
			const { data, error } = await supabase
				.from("app_config")
				.select("value")
				.eq("key", "owner_digest.enabled")
				.maybeSingle();
			if (error) throw error;
			if (data?.value !== "true") {
				return json(req, 200, { ok: true, skipped: "disabled" });
			}
		}

		const now = deps.now ?? Date.now;
		const wait =
			deps.wait ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
		const appUrl = env["NEXT_PUBLIC_APP_URL"].replace(/\/$/, "");
		const startedAt = now();

		const run = (async () => {
			const counts = { sent: 0, skipped: 0, failed: 0, later: 0 };
			while (now() - startedAt < RUN_BUDGET_MS) {
				const { data, error } = await supabase.rpc("claim_owner_digests", {
					p_limit: BATCH,
					p_owner_id: ownerId,
				});
				if (error) throw error;
				const claims = (data ?? []) as Claim[];
				for (const claim of claims) {
					// Out of time: the row stays claimed for the next run.
					if (now() - startedAt >= RUN_BUDGET_MS) {
						counts.later++;
						continue;
					}
					try {
						const outcome = await deliver(
							supabase,
							claim,
							appUrl,
							deps.send ?? sendEmail,
						);
						counts[outcome]++;
						if (outcome !== "skipped") await wait(SEND_SPACING_MS);
					} catch (rowError) {
						counts.later++;
						captureWebhookError(rowError, {
							action: "owner_digest_owner",
							owner_id: claim.owner_user_id,
						});
					}
				}
				if (claims.length < BATCH || ownerId !== null) break;
			}
			logEvent("send-owner-digest run complete", counts);
			return counts;
		})();
		keepRunning(run);
		return json(req, 200, { ok: true, ...(await run) });
	} catch (err) {
		return errorResponse(req, 500, err, { fn: "send-owner-digest" });
	}
}

if (!Deno.env.get("DENO_TEST_NO_SERVE")) {
	Deno.serve((req: Request) => handleRequest(req));
}
