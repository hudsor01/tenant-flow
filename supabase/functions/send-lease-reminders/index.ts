// Supabase Edge Function: send-lease-reminders
//
// In-house renewal-reminder drainer. Replaces the dead n8n hop
// (trg_lease_reminders_notify_n8n -> wf-lease-reminder): pg_cron invokes this
// function, which drains the lease_reminders queue and delivers the sold
// Growth/Max renewal reminders directly through Resend.
//
// Machine-invoked (verify_jwt=false): the cron caller is authenticated by a
// constant-time shared-secret Bearer compare (REMINDERS_INVOKE_SECRET, mirrored
// into app_config.reminders.drain_secret). While app_config.reminders_delivery_enabled
// != 'true' the function early-returns and sends nothing (D-07 physical gate),
// so deploying it before the go-flip (Plan 04) is a safe no-op.
//
// Per claimed row it ALWAYS creates the in-app notification (create_notification,
// all tiers, A1) and then conditionally sends exactly one email through the
// ordered suppression stack (tier -> is_notification_suppressed -> email_suppressions
// -> notification_settings, shared with the late-rent drain in
// _shared/owner-email-gate.ts). Sends carry Resend Idempotency-Key = lease_reminders.id
// and stamp delivery_status, so a stamped row is never re-sent; a row whose stamp
// never lands stays 'claimed' and the next daily run can send it again, as 4c
// below explains (REMIND-01..03, REMIND-05).

import type { SupabaseClient } from "@supabase/supabase-js";
import { getJsonHeaders, handleCorsOptions } from "../_shared/cors.ts";
import { validateEnv } from "../_shared/env.ts";
import { captureWebhookError, errorResponse, logEvent } from "../_shared/errors.ts";
import { escapeHtml } from "../_shared/escape-html.ts";
import {
	emailButton,
	emailHeading,
	emailNote,
	emailStrong,
	emailText,
	wrapEmailLayout,
} from "../_shared/email-layout.ts";
import { drainKeyDateReminders } from "../_shared/key-date-reminders.ts";
import { shouldEmailOwner } from "../_shared/owner-email-gate.ts";
import { sendEmail } from "../_shared/resend.ts";
import { createAdminClient } from "../_shared/supabase-client.ts";
import { timingSafeEqualStr } from "../_shared/timing-safe.ts";

/** A row returned by the claim_lease_reminders RPC (subset used by the drainer). */
interface ClaimedReminder {
	id: string;
	lease_id: string;
	reminder_type: string;
	/** The lease end date the reminder was queued for (migration 20261127152624). */
	lease_end_date: string;
	attempt_count: number;
}

interface OwnerRow {
	id: string;
	email: string;
	full_name: string | null;
	subscription_status: string | null;
	subscription_plan: string | null;
}

interface LeaseJoinRow {
	id: string;
	end_date: string | null;
	owner_user_id: string;
	users: OwnerRow | null;
	// Property is reached via units.property_id — `leases` has NO property_id
	// column (its FKs are owner_user_id, primary_tenant_id, unit_id). Mirrors the
	// units:unit_id(properties:property_id(name)) embed used in the lookup below.
	units: { properties: { name: string | null } | null } | null;
}

/** Dependency seam so the unit test can inject a fake SupabaseClient. */
export interface DrainDeps {
	createClient?: (url: string, key: string) => SupabaseClient;
}

const STAMP_ATTEMPTS = 3;

/** Key date emails stop this long into a run, inside the 150 s limit. */
const KEY_DATES_DEADLINE_MS = 110_000;

/**
 * Stamp the outcome sendEmail returned ('failed' includes a request that got
 * no answer, which Resend may have accepted). A failed write is tried again,
 * up to STAMP_ATTEMPTS in all: a row left 'claimed' after Resend accepted it
 * is re-sent by the next daily run, past the idempotency window.
 */
async function stampAfterSend(
	supabase: SupabaseClient,
	reminderId: string,
	payload: Record<string, string>,
): Promise<void> {
	let lastError: { message: string } | null = null;
	for (let attempt = 1; attempt <= STAMP_ATTEMPTS; attempt += 1) {
		const { error } = await supabase
			.from("lease_reminders")
			.update(payload)
			.eq("id", reminderId);
		if (!error) return;
		lastError = error;
		if (attempt < STAMP_ATTEMPTS) {
			await new Promise((resolve) => setTimeout(resolve, 250 * attempt));
		}
	}
	captureWebhookError(new Error(lastError?.message ?? "stamp failed"), {
		action: "reminder_stamp",
		reminder_id: reminderId,
		delivery_status: payload.delivery_status,
		attempts: STAMP_ATTEMPTS,
	});
}

/** Human-facing days-remaining label derived from the queued reminder_type — NOT
 *  from now() (Pitfall 5: the drainer never recomputes thresholds, it drains what
 *  queue_lease_reminders already enqueued at the 30/7/1 cadence). */
function reminderDaysLabel(reminderType: string): string {
	switch (reminderType) {
		case "30_days":
			return "30 days";
		case "7_days":
			return "7 days";
		case "1_day":
			return "1 day";
		default:
			return reminderType.replace(/_/g, " ");
	}
}

/** The NEW reminder-specific email template (D-05): own subject/copy, built on
 *  the shared rail — escapeHtml on every user value + a table-CTA button that
 *  deep-links the absolute lease URL — wrapped in wrapEmailLayout. No emojis. */
function buildReminderEmail(params: {
	ownerName: string;
	propertyLabel: string;
	daysLabel: string;
	ctaUrl: string;
}): string {
	const body = [
		emailHeading("Your lease is coming up for renewal"),
		emailText(
			`Hi ${escapeHtml(params.ownerName)}, the lease for ${emailStrong(params.propertyLabel)} ends in ${emailStrong(params.daysLabel)}. Now is a good time to review the terms and decide whether to renew, adjust, or let it expire.`,
		),
		emailButton(params.ctaUrl, "Review lease and renewal options"),
		emailNote(
			"You are receiving this because lease reminders are enabled for your account. Manage reminder emails anytime from your notification settings.",
		),
	].join("\n");
	return wrapEmailLayout(body, {
		preheader: `The lease for ${params.propertyLabel} ends in ${params.daysLabel}.`,
		title: "Your lease is coming up for renewal",
	});
}

/** Core request handler. Exported so the unit test can drive it with a fake
 *  Request + injected client without binding a real HTTP listener. */
export async function handleRequest(
	req: Request,
	deps: DrainDeps = {},
): Promise<Response> {
	const startedAt = Date.now();
	const optionsResponse = handleCorsOptions(req);
	if (optionsResponse) return optionsResponse;

	try {
		const env = validateEnv({
			required: [
				"SUPABASE_URL",
				"SUPABASE_SERVICE_ROLE_KEY",
				"NEXT_PUBLIC_APP_URL",
				"RESEND_API_KEY",
				"REMINDERS_INVOKE_SECRET",
			],
		});

		// 1. Machine-caller auth (verify_jwt=false -> self-check the shared secret).
		//    Constant-time compare of the full Authorization header. FIRST after env.
		const authHeader = req.headers.get("Authorization") ?? "";
		const expected = `Bearer ${env["REMINDERS_INVOKE_SECRET"]}`;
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

		// 2. D-07 physical kill-switch — early-return while delivery is disabled.
		//    Nothing below (claim, notify, send) runs until Plan 04 flips the flag.
		const { data: flag } = await supabase
			.from("app_config")
			.select("value")
			.eq("key", "reminders_delivery_enabled")
			.maybeSingle();
		if ((flag as { value: string } | null)?.value !== "true") {
			return new Response(JSON.stringify({ ok: true, skipped: "disabled" }), {
				status: 200,
				headers: getJsonHeaders(req),
			});
		}

		// 3. Claim a batch exactly-once (REMIND-02). The RPC flips pending -> claimed
		//    FOR UPDATE SKIP LOCKED and increments attempt_count server-side, so
		//    overlapping drain runs never double-claim and a 'sent' row is never
		//    re-claimed.
		const { data: claimed, error: claimError } = await supabase.rpc(
			"claim_lease_reminders",
			{ p_limit: 100 },
		);
		if (claimError) {
			return errorResponse(req, 500, claimError, { action: "claim" });
		}
		const rows = (claimed ?? []) as ClaimedReminder[];

		let sent = 0;
		for (const row of rows) {
			// Per-row try/catch: one bad row never aborts the batch.
			try {
				const { data: leaseData, error: leaseError } = await supabase
					.from("leases")
					.select(
						"id, end_date, owner_user_id, users:owner_user_id(id, email, full_name, subscription_status, subscription_plan), units:unit_id(properties:property_id(name))",
					)
					.eq("id", row.lease_id)
					.maybeSingle();
				const lease = leaseData as LeaseJoinRow | null;
				const owner = lease?.users ?? null;

				// A TRANSIENT lookup error (network blip, PostgREST hiccup) must NOT be
				// mistaken for a deleted lease: stamping 'failed' would drop the reminder
				// permanently (claim_lease_reminders never reclaims 'failed'). Leave the
				// row 'claimed' so the >1h stale-claim reaper (WR-02) retries it.
				if (leaseError) {
					captureWebhookError(leaseError, {
						action: "drain_lookup_error",
						reminder_id: row.id,
						lease_id: row.lease_id,
					});
					continue;
				}

				// The lease or owner genuinely vanished (deleted between queue + drain):
				// can neither notify nor email. Stamp failed and move on.
				if (!lease || !owner) {
					await supabase
						.from("lease_reminders")
						.update({ delivery_status: "failed" })
						.eq("id", row.id);
					captureWebhookError(new Error("lease or owner not found for reminder"), {
						action: "drain_lookup",
						reminder_id: row.id,
						lease_id: row.lease_id,
					});
					continue;
				}

				// The lease moved on since the reminder was queued: renewed (a new
				// end date, which queues its own reminders) or terminated (end date
				// set to the day it ended). The queued end date no longer holds, so
				// neither the in-app notification nor the email may announce it.
				if (lease.end_date !== row.lease_end_date) {
					await supabase
						.from("lease_reminders")
						.update({ delivery_status: "expired" })
						.eq("id", row.id);
					logEvent("send-lease-reminders: reminder expired, end date changed", {
						reminder_id: row.id,
						lease_id: row.lease_id,
					});
					continue;
				}

				const daysLabel = reminderDaysLabel(row.reminder_type);
				const propertyName = lease.units?.properties?.name ?? null;

				// 4a. ALWAYS create the in-app notification (A1, all tiers) — the free
				//     expiry-awareness channel is created before (and regardless of)
				//     the email gate. action_url stays app-relative (open-redirect guard).
				//     Existence-guard first (F3): the WR-02 reaper reclaims rows stuck
				//     'claimed' > 1h, and create_notification is a plain INSERT with no
				//     dedup — a run that crashed after create_notification but before the
				//     terminal stamp would otherwise duplicate this notification on
				//     reclaim. Skip creation only when a matching row already exists; on an
				//     existence-check error we fall through and create (fail open toward
				//     the A1 guarantee).
				//
				//     TIME-BOUND the guard to the reclaim window ONLY (F1). All three
				//     reminders in a lease's 30/7/1-day series share (user_id,
				//     entity_id=lease_id, notification_type), and notifications persist
				//     90d+ (the retention cron). An UNBOUNDED existence check would treat
				//     the later 7_days (~23d after 30_days) and 1_day (~29d after) reminders
				//     as duplicates of the first notification and collapse the whole series
				//     into ONE stale "ends in 30 days" notice — violating REMIND-05 (each
				//     delivered reminder creates its own in-app notification) and worst for
				//     in-app-only Starter/trial owners (D-02). A 3-day window dedups only a
				//     reclaim of the SAME reminder row (reaper threshold 1h, daily cron ->
				//     reclaim ~24h) while staying well below the 6-day minimum gap between
				//     distinct series reminders (7_days vs 1_day), so each distinct reminder
				//     still creates its own notification.
				const dedupSince = new Date(
					Date.now() - 3 * 24 * 60 * 60 * 1000,
				).toISOString();
				const { data: existingNotification, error: existingNotifyError } =
					await supabase
						.from("notifications")
						.select("id")
						.eq("user_id", owner.id)
						.eq("entity_id", row.lease_id)
						.eq("notification_type", "lease_renewal_reminder")
						.gt("created_at", dedupSince)
						.limit(1)
						.maybeSingle();
				if (existingNotifyError) {
					captureWebhookError(existingNotifyError, {
						action: "notification_existence_check",
						reminder_id: row.id,
					});
				}
				if (!existingNotification) {
					const { error: notifyError } = await supabase.rpc("create_notification", {
						p_user_id: owner.id,
						p_type: "lease_renewal_reminder",
						p_title: "Lease renewal reminder",
						p_message: `${propertyName ?? "A property"} — lease ends in ${daysLabel}`,
						p_entity_type: "lease",
						p_entity_id: row.lease_id,
						p_action_url: "/leases/" + row.lease_id,
					});
					if (notifyError) {
						captureWebhookError(notifyError, {
							action: "create_notification",
							reminder_id: row.id,
						});
					}
				}

				// 4b. Email gate (REMIND-03). Any suppression -> stamp suppressed;
				//     the in-app notification above is already recorded.
				const emailAllowed = await shouldEmailOwner(supabase, owner, "leases");
				if (!emailAllowed) {
					await supabase
						.from("lease_reminders")
						.update({ delivery_status: "suppressed" })
						.eq("id", row.id);
					continue;
				}

				// 4c. Build + send the reminder email (D-04/D-05). CTA is absolute.
				//     At-least-once residual (ACCEPTED): if the isolate is torn down in
				//     the ms window between Resend accepting this send and the 4d stamp
				//     below, or the stamp fails every attempt, the row stays 'claimed',
				//     the WR-02 reaper reclaims it, and the next daily run re-sends. That
				//     run is about 24 hours later, at or past Resend's 24h idempotency
				//     window, so the Idempotency-Key = row.id may not collapse the
				//     duplicate. Documented rather than guarded with a two-phase send
				//     (over-engineering for a sub-second crash window).
				const plainPropertyLabel = propertyName ?? "your property";
				const result = await sendEmail({
					to: [owner.email],
					subject: `Renewal reminder: ${plainPropertyLabel} lease ends in ${daysLabel}`,
					html: buildReminderEmail({
						ownerName: owner.full_name ?? "there",
						propertyLabel: plainPropertyLabel,
						daysLabel,
						ctaUrl: `${appUrl}/leases/${row.lease_id}`,
					}),
					idempotencyKey: row.id, // === lease_reminders.id (exactly-once anchor)
					tags: [{ name: "type", value: "lease_renewal_reminder" }],
				});

				// 4d. Stamp the terminal delivery state.
				if (result.success) {
					await stampAfterSend(supabase, row.id, {
						delivery_status: "sent",
						delivered_at: new Date().toISOString(),
						resend_message_id: result.id,
					});
					sent++;
				} else {
					await stampAfterSend(supabase, row.id, {
						delivery_status: "failed",
					});
					captureWebhookError(new Error(result.error), {
						action: "send_reminder",
						reminder_id: row.id,
					});
				}
			} catch (rowErr) {
				captureWebhookError(rowErr, {
					action: "drain_row",
					reminder_id: row.id,
				});
			}
		}

		// 5. The key date emails share this run, its flag and its secret.
		const keyDates = await drainKeyDateReminders(supabase, appUrl, {
			deadline: startedAt + KEY_DATES_DEADLINE_MS,
		});

		logEvent("send-lease-reminders drain complete", {
			processed: rows.length,
			sent,
			key_dates_processed: keyDates.processed,
			key_dates_sent: keyDates.sent,
		});
		return new Response(
			JSON.stringify({ ok: true, processed: rows.length, sent, keyDates }),
			{ status: 200, headers: getJsonHeaders(req) },
		);
	} catch (err) {
		return errorResponse(req, 500, err, { fn: "send-lease-reminders" });
	}
}

// Register the HTTP handler as a module side-effect (matches every other edge fn
// in this repo). The unit test sets DENO_TEST_NO_SERVE=1 and dynamic-imports this
// module, driving handleRequest() directly — so no real listener binds during
// `deno test`. In prod the var is never set, so Deno.serve always runs.
if (!Deno.env.get("DENO_TEST_NO_SERVE")) {
	Deno.serve((req: Request) => handleRequest(req));
}
