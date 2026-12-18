// Supabase Edge Function: send-rent-late-alerts
//
// The email half of the late-rent alert (ROLL-02, D-13, D-14, D-24). The SQL
// queue (queue_rent_late_alerts, 06:20 UTC) inserts one rent_late_alerts row
// per charge that went late and writes the in-app alert in the same
// transaction, so the in-app alert never waits on this function. pg_cron calls
// this drain at 06:45 UTC through invoke_send_rent_late_alerts(); it claims
// pending rows and emails the owner once per charge.
//
// Machine-invoked (verify_jwt=false): the caller is authenticated by a
// constant-time compare of the whole Authorization header against
// `Bearer ${RENT_LATE_INVOKE_SECRET}` (mirrored into
// app_config.rent_late.drain_secret). While
// app_config.rent_late_delivery_enabled != 'true' the cron call returns
// 200 skipped and claims nothing, so deploying it sends nothing.
//
// The single-send verification seam: a secret-holding caller may POST
// `{ "charge_id": "<uuid>" }`. That one charge is claimed alone, skipping only
// the flag; the owner email gate, the claim's expiry rules and the idempotency
// key all still apply. It exists for the one verified send before the flag is
// turned on (plan 26).
//
// Per claimed row: the shared owner email gate (_shared/owner-email-gate.ts,
// category "rent_late": Growth/Max active or trialing, both suppression
// layers, notification_settings email and rent_late) decides. A refusal
// stamps 'suppressed'. A gate lookup that failed stamps nothing: the row stays
// 'claimed' for the claim's 1-hour reclaim, as does a row that throws or comes
// back malformed. Otherwise one email goes out with Resend Idempotency-Key
// `rent-late-<charge_id>` and the row is stamped 'sent', or 'failed' when
// Resend refuses the message (a 4xx other than 401, 403, 409 and 429). A
// retryable answer (401, 403, 409, 429, 5xx, or no answer within the send
// timeout) stamps nothing and leaves the row 'claimed' for the next daily run,
// and a cause that outlasts the claim's 3-day window ends it 'expired'. When
// Resend had in fact accepted such a send (one that got no answer, or a 5xx),
// a later run that reclaims the row emails it again unless Resend's 24-hour
// idempotency window still holds the first send. Every stamp is conditioned on
// the row still being 'claimed'.
//
// The run outlives its caller: invoke_send_rent_late_alerts() hangs up after
// 5 s (pg_net), so the run is registered with EdgeRuntime.waitUntil, as
// storage-cleanup's is, and only the wall-clock limit (150 s) ends it. Its
// claims are sized to the time left, no row is admitted to a send past
// SEND_DEADLINE_MS and each send waits at most SEND_TIMEOUT_MS for Resend's
// answer, so a run ends inside that limit; an instance shut down with a run
// still going reports it (action rent_late_drain_cut_short).

import type { SupabaseClient } from "@supabase/supabase-js";
import { getJsonHeaders, handleCorsOptions } from "../_shared/cors.ts";
import {
	emailButton,
	emailHeading,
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
import { ownerEmailDecision } from "../_shared/owner-email-gate.ts";
import { formatReportCell } from "../_shared/report-format.ts";
import { sendEmail } from "../_shared/resend.ts";
import { createAdminClient } from "../_shared/supabase-client.ts";
import { timingSafeEqualStr } from "../_shared/timing-safe.ts";

/** A claim_rent_late_alerts row, narrowed to the fields the drain uses. */
interface ClaimedAlert {
	charge_id: string;
	lease_id: string;
	owner_user_id: string;
	owner_email: string;
	subscription_status: string | null;
	subscription_plan: string | null;
	tenant_name: string | null;
	property_name: string | null;
	unit_label: string;
	amount: number;
	due_date: string;
	grace_days: number;
}

/** Dependency seam so the Deno test can inject a fake SupabaseClient. */
export interface DrainDeps {
	createClient?: (url: string, key: string) => SupabaseClient;
	/** The run's clock; Date.now unless a test sets it. */
	now?: () => number;
	/** The least time between two sends; SEND_SPACING_MS unless a test sets it. */
	sendSpacingMs?: number;
}

const UUID_RE =
	/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const YMD_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

const MONTHS = [
	"January",
	"February",
	"March",
	"April",
	"May",
	"June",
	"July",
	"August",
	"September",
	"October",
	"November",
	"December",
] as const;

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

function optionalText(value: unknown): string | null {
	return typeof value === "string" && value.trim() !== "" ? value : null;
}

/** PostgREST sends numeric as a JSON number; accept a numeric string too. */
function toFiniteNumber(value: unknown): number | null {
	const n =
		typeof value === "number"
			? value
			: typeof value === "string" && value.trim() !== ""
				? Number(value)
				: Number.NaN;
	return Number.isFinite(n) ? n : null;
}

/** Narrow one claim row; null when a field the email needs is missing. */
function toClaimedAlert(value: unknown): ClaimedAlert | null {
	if (!isRecord(value)) return null;
	const {
		charge_id,
		lease_id,
		owner_user_id,
		owner_email,
		unit_label,
		due_date,
	} = value;
	const amount = toFiniteNumber(value.amount);
	const grace = toFiniteNumber(value.grace_days);
	if (
		typeof charge_id !== "string" ||
		!UUID_RE.test(charge_id) ||
		typeof lease_id !== "string" ||
		!UUID_RE.test(lease_id) ||
		typeof owner_user_id !== "string" ||
		owner_user_id === "" ||
		typeof owner_email !== "string" ||
		owner_email.trim() === "" ||
		typeof unit_label !== "string" ||
		unit_label.trim() === "" ||
		typeof due_date !== "string" ||
		!YMD_RE.test(due_date) ||
		amount === null
	) {
		return null;
	}
	return {
		charge_id,
		lease_id,
		owner_user_id,
		owner_email,
		subscription_status: optionalText(value.subscription_status),
		subscription_plan: optionalText(value.subscription_plan),
		tenant_name: optionalText(value.tenant_name),
		property_name: optionalText(value.property_name),
		unit_label,
		amount,
		due_date,
		grace_days: grace !== null && grace > 0 ? Math.trunc(grace) : 0,
	};
}

/** A date-only column as "December 10, 2026", read from its own digits (no
 *  Date parsing, so no runtime time zone can shift the day). */
function formatDueDate(ymd: string): string {
	const match = YMD_RE.exec(ymd);
	const month = match ? MONTHS[Number(match[2]) - 1] : undefined;
	if (!match || !month) return ymd;
	return `${month} ${Number(match[3])}, ${match[1]}`;
}

/** "Elm Court, Unit 4B", or the unit label alone when the property has no name. */
function placeLabel(alert: ClaimedAlert): string {
	return alert.property_name
		? `${alert.property_name}, ${alert.unit_label}`
		: alert.unit_label;
}

/** The owner email (UI-SPEC S9). Every value is escaped on its way in. */
function buildLateRentEmail(alert: ClaimedAlert, ctaUrl: string): string {
	const amount = formatReportCell(alert.amount, "money");
	const due = formatDueDate(alert.due_date);
	const tenant = alert.tenant_name ? ` for ${alert.tenant_name}` : "";
	const state =
		alert.grace_days > 0
			? `is past its ${alert.grace_days}-day grace period`
			: "is past due";
	const sentence = `Rent of ${amount} due ${due}${tenant} at ${placeLabel(alert)} ${state} and has not been paid in full.`;
	const body = [
		emailHeading("Rent is late"),
		emailText(escapeHtml(sentence)),
		emailButton(ctaUrl, "Open the ledger"),
		emailText(
			escapeHtml(
				"From the ledger you can record a payment or send your tenant a late rent notice.",
			),
		),
		emailNote(
			escapeHtml(
				"You get this email because Late Rent emails are on in Settings > Notifications. Turning them off there keeps the in-app alert.",
			),
		),
	].join("\n");
	return wrapEmailLayout(body, { preheader: sentence, title: "Rent is late" });
}

/** The verification seam's charge id, or null for the cron path. The body is
 *  never echoed back. */
async function singleChargeId(req: Request): Promise<string | null> {
	let text: string;
	try {
		text = await req.text();
	} catch {
		return null;
	}
	if (text.trim() === "") return null;
	let parsed: unknown;
	try {
		parsed = JSON.parse(text);
	} catch {
		return null;
	}
	if (!isRecord(parsed)) return null;
	const chargeId = parsed.charge_id;
	return typeof chargeId === "string" && UUID_RE.test(chargeId)
		? chargeId
		: null;
}

function isFlagRow(value: unknown): value is { value: string } {
	return isRecord(value) && typeof value.value === "string";
}

const STAMP_ATTEMPTS = 3;

/** Rows per claim at most. */
const CLAIM_BATCH = 100;

/**
 * No new batch is claimed once a run has spent this long, and each claim
 * takes no more rows than the time left allows at ROW_BUDGET_MS a row.
 */
const DRAIN_BUDGET_MS = 100_000;

/** The time a row is planned at: the gate's reads, the spaced send, the stamp. */
const ROW_BUDGET_MS = 1_000;

/**
 * A row reached once a run has spent this long is not sent and stays
 * 'claimed' for a later run; one admitted just before still runs its gate
 * reads and spacing wait, so its send can start shortly after. With that one
 * send after it, the run ends inside the 150 s wall-clock limit even when rows
 * run slower than ROW_BUDGET_MS.
 */
const SEND_DEADLINE_MS = 120_000;

/**
 * The longest a send waits for Resend's answer (sendEmail's timeoutMs); past
 * it the send counts as no answer, which is retryable, so the row stays
 * 'claimed'. This drain is sendEmail's only caller that sets a timeout: it
 * keeps the run's last send inside the wall-clock limit.
 */
const SEND_TIMEOUT_MS = 15_000;

/** The least time between two sends: 2 a second, Resend's default team limit. */
const SEND_SPACING_MS = 500;

const sleep = (ms: number) =>
	new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Stamp a terminal outcome, only while this run still holds the claim. A
 * failed write is tried again, up to STAMP_ATTEMPTS in all: a row left
 * 'claimed' after Resend accepted it is reclaimed by the next daily run, about
 * 24 hours later and so at or past Resend's idempotency window, and emailed
 * again.
 */
async function stamp(
	supabase: SupabaseClient,
	chargeId: string,
	payload: Record<string, string>,
): Promise<void> {
	let lastError: { message: string } | null = null;
	for (let attempt = 1; attempt <= STAMP_ATTEMPTS; attempt += 1) {
		const { error } = await supabase
			.from("rent_late_alerts")
			.update(payload)
			.eq("charge_id", chargeId)
			.eq("delivery_status", "claimed");
		if (!error) return;
		lastError = error;
		if (attempt < STAMP_ATTEMPTS) {
			await new Promise((resolve) => setTimeout(resolve, 250 * attempt));
		}
	}
	captureWebhookError(new Error(lastError?.message ?? "stamp failed"), {
		action: "rent_late_stamp",
		charge_id: chargeId,
		delivery_status: payload.delivery_status,
		attempts: STAMP_ATTEMPTS,
	});
}

/** Runs still going in this instance (see the beforeunload report). */
let runsInFlight = 0;

/**
 * Keeps the instance running until `run` settles, past a caller that stops
 * waiting (EdgeRuntime.waitUntil; absent outside the Edge runtime, where the
 * run goes on as any promise does). storage-cleanup's pattern.
 */
function keepRunning(run: Promise<unknown>): void {
	runsInFlight++;
	const done = () => {
		runsInFlight--;
	};
	run.then(done, done);
	const runtime: unknown = Reflect.get(globalThis, "EdgeRuntime");
	const waitUntil =
		typeof runtime === "object" && runtime !== null
			? Reflect.get(runtime, "waitUntil")
			: undefined;
	if (typeof waitUntil === "function") {
		Reflect.apply(waitUntil, runtime, [run]);
	}
}

/** Core request handler. Exported so the Deno test can drive it with a fake
 *  Request and an injected client, without binding a listener. */
export async function handleRequest(
	req: Request,
	deps: DrainDeps = {},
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
				"RENT_LATE_INVOKE_SECRET",
			],
		});

		// 1. Machine-caller auth, first after env: constant-time compare of the
		//    whole Authorization header.
		const authHeader = req.headers.get("Authorization") ?? "";
		const expected = `Bearer ${env["RENT_LATE_INVOKE_SECRET"]}`;
		if (!timingSafeEqualStr(authHeader, expected)) {
			return new Response(JSON.stringify({ error: "unauthorized" }), {
				status: 401,
				headers: getJsonHeaders(req),
			});
		}

		const appUrl = env["NEXT_PUBLIC_APP_URL"].replace(/\/$/, "");
		const makeClient = deps.createClient ?? createAdminClient;
		const supabase = makeClient(
			env["SUPABASE_URL"],
			env["SUPABASE_SERVICE_ROLE_KEY"],
		);

		// 2. The delivery flag gates the cron path. Only the secret-holding
		//    caller naming one charge skips it, and that charge still passes
		//    every gate below. A flag read error reads as "off".
		const chargeId = await singleChargeId(req);
		if (chargeId === null) {
			const { data: flag } = await supabase
				.from("app_config")
				.select("value")
				.eq("key", "rent_late_delivery_enabled")
				.maybeSingle();
			if (!isFlagRow(flag) || flag.value !== "true") {
				return new Response(JSON.stringify({ ok: true, skipped: true }), {
					status: 200,
					headers: getJsonHeaders(req),
				});
			}
		}

		// 3. Claim. The RPC expires rows that are no longer late or are past the
		//    3-day window, then claims pending (or 1-hour-stale claimed) rows
		//    FOR UPDATE SKIP LOCKED, so overlapping runs never share a row. The
		//    daily run claims batch after batch until one comes back short or
		//    the time budget is spent: one batch a day would cap the mail at
		//    CLAIM_BATCH a day, and a rent-day spike past three days' worth
		//    would expire unmailed. A row this run leaves 'claimed' is not
		//    claimed again within the hour, so the loop always ends.
		const now = deps.now ?? Date.now;
		const spacingMs = deps.sendSpacingMs ?? SEND_SPACING_MS;
		const run = (async (): Promise<Response> => {
			const startedAt = now();
			let lastSendAt = 0;
			let processed = 0;
			let sent = 0;
			for (;;) {
				const limit =
					chargeId === null
						? Math.min(
								CLAIM_BATCH,
								Math.floor((DRAIN_BUDGET_MS - (now() - startedAt)) / ROW_BUDGET_MS),
							)
						: 1;
				if (limit < 1) break;
				const { data: claimed, error: claimError } = await supabase.rpc(
					"claim_rent_late_alerts",
					chargeId === null
						? { p_limit: limit }
						: { p_limit: 1, p_charge_id: chargeId },
				);
				if (claimError) {
					return errorResponse(req, 500, claimError, { action: "claim" });
				}
				const rows: unknown[] = Array.isArray(claimed) ? claimed : [];
				processed += rows.length;

				for (const raw of rows) {
					const alert = toClaimedAlert(raw);
					if (!alert) {
						// Left 'claimed': the claim reclaims it after an hour and expires it
						// after the 3-day window.
						captureWebhookError(new Error("malformed rent_late_alerts claim row"), {
							action: "rent_late_claim_row",
						});
						continue;
					}
					// Past the send deadline the rest of the batch stays 'claimed' for
					// a later run, so the run ends inside the wall-clock limit.
					if (now() - startedAt >= SEND_DEADLINE_MS) continue;
					// Per-row try/catch: one bad row never aborts the batch, and a row
					// that throws stays 'claimed' for the 1-hour reclaim.
					try {
						const owner = {
							id: alert.owner_user_id,
							email: alert.owner_email,
							subscription_status: alert.subscription_status,
							subscription_plan: alert.subscription_plan,
						};
						const decision = await ownerEmailDecision(supabase, owner, "rent_late");
						// A gate lookup failed (already captured by the gate): send nothing
						// and stamp nothing, so the reclaim retries this row within the
						// claim's 3-day window.
						if (decision === "error") {
							continue;
						}
						if (decision !== "send") {
							await stamp(supabase, alert.charge_id, {
								delivery_status: "suppressed",
							});
							continue;
						}

						// At-least-once residual (accepted, as in send-lease-reminders): a
						// crash between Resend accepting and the stamp, a stamp that fails
						// every attempt, or a retryable answer to a send Resend in fact
						// accepted (no answer within the send timeout, or a 5xx) leaves the
						// row 'claimed'. The next daily run reclaims it while the charge is
						// still late and emails again; that run is about 24 hours later, at
						// or past Resend's 24-hour idempotency window, so the same
						// Idempotency-Key may not collapse the duplicate.
						//
						// Sends are spaced SEND_SPACING_MS apart, under Resend's per-team
						// rate limit, which the other drains and auth email share.
						const wait = lastSendAt + spacingMs - now();
						if (wait > 0) await sleep(wait);
						lastSendAt = now();
						const result = await sendEmail({
							to: [alert.owner_email],
							subject: `Rent is late: ${placeLabel(alert)}`,
							html: buildLateRentEmail(
								alert,
								`${appUrl}/leases/${alert.lease_id}?tab=ledger`,
							),
							tags: [{ name: "type", value: "rent_late" }],
							idempotencyKey: `rent-late-${alert.charge_id}`,
							timeoutMs: SEND_TIMEOUT_MS,
						});

						if (result.success) {
							await stamp(supabase, alert.charge_id, {
								delivery_status: "sent",
								emailed_at: new Date().toISOString(),
								resend_message_id: result.id,
							});
							sent++;
						} else if (result.retryable) {
							// A retryable answer (401, 403, 409, 429, 5xx, or no answer
							// within the send timeout) stamps nothing: the row stays
							// 'claimed' for the next daily run, and a cause that outlasts
							// the claim's 3-day window ends it 'expired'. sendEmail
							// captured the cause.
							continue;
						} else {
							// Resend refused the message (a 4xx other than those above):
							// terminal, as in send-lease-reminders. sendEmail already
							// captured the cause.
							await stamp(supabase, alert.charge_id, { delivery_status: "failed" });
						}
					} catch (rowErr) {
						captureWebhookError(rowErr, {
							action: "rent_late_drain_row",
							charge_id: alert.charge_id,
						});
					}
				}

				// The one-charge seam claims its one charge, once.
				if (
					chargeId !== null ||
					rows.length < limit ||
					now() - startedAt >= DRAIN_BUDGET_MS
				) {
					break;
				}
			}

			logEvent("send-rent-late-alerts drain complete", {
				processed,
				sent,
				single_charge: chargeId !== null,
			});
			return new Response(
				JSON.stringify({ ok: true, processed, sent }),
				{ status: 200, headers: getJsonHeaders(req) },
			);
		})();
		keepRunning(run);
		return await run;
	} catch (err) {
		return errorResponse(req, 500, err, { fn: "send-rent-late-alerts" });
	}
}

// The unit test sets DENO_TEST_NO_SERVE=1 and imports this module to drive
// handleRequest() directly; in production the variable is never set.
if (!Deno.env.get("DENO_TEST_NO_SERVE")) {
	// An instance shut down (the wall-clock limit) with a run still going:
	// its claimed rows wait for the 1-hour reclaim, and a send Resend accepted
	// before its stamp may go again. Say so, by count.
	addEventListener("beforeunload", (event) => {
		if (runsInFlight === 0) return;
		const detail: unknown = Reflect.get(event, "detail");
		const reason =
			typeof detail === "object" && detail !== null
				? Reflect.get(detail, "reason")
				: undefined;
		captureWebhookError(new Error("rent late drain run cut short"), {
			action: "rent_late_drain_cut_short",
			runs: runsInFlight,
			reason: typeof reason === "string" ? reason : "unknown",
		});
	});
	Deno.serve((req: Request) => handleRequest(req));
}
