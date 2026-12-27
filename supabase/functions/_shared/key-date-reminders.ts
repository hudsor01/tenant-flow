/**
 * The key date emails (phase 69, COMPLY-02). queue_key_date_reminders (cron,
 * 06:25 UTC) has already written the in-app reminder with each row, so this
 * half only emails: it claims the rows still due, asks the owner email gate
 * (category "key_dates") and sends one email per row, keyed by the row's id.
 *
 * send-lease-reminders runs it after its own batch, behind the same flag and
 * secret. A lookup that failed or a retryable send leaves the row 'claimed';
 * the next daily run takes it again while it still holds, up to 3 days.
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import {
	emailButton,
	emailHeading,
	emailNote,
	emailText,
	wrapEmailLayout,
} from "./email-layout.ts";
import { captureWebhookError } from "./errors.ts";
import { escapeHtml } from "./escape-html.ts";
import { ownerEmailDecision } from "./owner-email-gate.ts";
import { sendEmail } from "./resend.ts";

const STAMP_ATTEMPTS = 3;
/** The longest one send waits for an answer; past it the row is retried. */
const SEND_TIMEOUT_MS = 15_000;
/** Resend allows 2 sends a second; the other drains share that limit. */
const SEND_SPACING_MS = 500;
const CLAIM_BATCH = 50;
/** Past this many in one run, an owner's reminders stay in the app only. */
const MAX_EMAILS_PER_OWNER = 20;

interface KeyDateReminder {
	id: string;
	owner_user_id: string;
	owner_email: string;
	owner_name: string | null;
	subscription_status: string | null;
	subscription_plan: string | null;
	property_id: string;
	property_name: string;
	key_date_name: string;
	due_date: string;
	days_left: number;
}

const text = (value: unknown): string | null =>
	typeof value === "string" && value.trim() !== "" ? value : null;

/** Narrow one claimed row; null when a field the email needs is missing. */
function toReminder(value: unknown): KeyDateReminder | null {
	if (typeof value !== "object" || value === null) return null;
	const row = value as Record<string, unknown>;
	const id = text(row.id);
	const owner_user_id = text(row.owner_user_id);
	const owner_email = text(row.owner_email);
	const property_id = text(row.property_id);
	const property_name = text(row.property_name);
	const key_date_name = text(row.key_date_name);
	const due_date = text(row.due_date);
	if (
		!id ||
		!owner_user_id ||
		!owner_email ||
		!property_id ||
		!property_name ||
		!key_date_name ||
		!due_date ||
		typeof row.days_left !== "number"
	) {
		return null;
	}
	return {
		id,
		owner_user_id,
		owner_email,
		owner_name: text(row.owner_name),
		subscription_status: text(row.subscription_status),
		subscription_plan: text(row.subscription_plan),
		property_id,
		property_name,
		key_date_name,
		due_date,
		days_left: row.days_left,
	};
}

/** "January 5, 2027" from a date-only value, whatever the server's zone. */
function longDate(ymd: string): string {
	return new Date(`${ymd}T00:00:00Z`).toLocaleDateString("en-US", {
		dateStyle: "long",
		timeZone: "UTC",
	});
}

function whenLabel(daysLeft: number): string {
	if (daysLeft <= 0) return "today";
	return daysLeft === 1 ? "tomorrow" : `in ${daysLeft} days`;
}

function buildEmail(reminder: KeyDateReminder, appUrl: string): string {
	const sentence = `${reminder.key_date_name} for ${reminder.property_name} is due ${whenLabel(reminder.days_left)}, ${longDate(reminder.due_date)}.`;
	const body = [
		emailHeading("A key date is coming up"),
		emailText(escapeHtml(`Hi ${reminder.owner_name ?? "there"},`)),
		emailText(escapeHtml(sentence)),
		emailButton(
			`${appUrl}/properties/${reminder.property_id}`,
			"Open the property",
		),
		emailText(
			escapeHtml(
				"Once it is taken care of, mark it done on the property's page.",
			),
		),
		emailNote(
			escapeHtml(
				"You get this email because Key Dates emails are on in Settings > Notifications. Turning them off there keeps the in-app reminder.",
			),
		),
	].join("\n");
	return wrapEmailLayout(body, {
		preheader: sentence,
		title: "A key date is coming up",
	});
}

/** Record the outcome while this run holds the claim; retried, since a row
 *  left 'claimed' after a send is emailed again the next day. */
async function stamp(
	supabase: SupabaseClient,
	id: string,
	payload: Record<string, string>,
): Promise<void> {
	let message = "";
	for (let attempt = 1; attempt <= STAMP_ATTEMPTS; attempt += 1) {
		const { error } = await supabase
			.from("property_key_date_reminders")
			.update(payload)
			.eq("id", id)
			.eq("delivery_status", "claimed");
		if (!error) return;
		message = error.message;
		if (attempt < STAMP_ATTEMPTS) {
			await new Promise((resolve) => setTimeout(resolve, 250 * attempt));
		}
	}
	captureWebhookError(new Error(message), {
		action: "key_date_stamp",
		reminder_id: id,
		delivery_status: payload.delivery_status,
	});
}

/** Claim batch after batch until none is left or `deadline` passes, so no
 *  owner's reminders wait behind another's. Rows not reached stay 'claimed'
 *  for the next daily run. Never throws: a failure is captured, so the lease
 *  reminders sent before it still report their result. */
export async function drainKeyDateReminders(
	supabase: SupabaseClient,
	appUrl: string,
	{
		deadline,
		spacingMs = SEND_SPACING_MS,
	}: { deadline: number; spacingMs?: number },
): Promise<{ processed: number; sent: number }> {
	let processed = 0;
	let sent = 0;
	let lastSendAt = 0;
	const emailsTo = new Map<string, number>();
	try {
		while (Date.now() < deadline) {
			const { data, error } = await supabase.rpc("claim_key_date_reminders", {
				p_limit: CLAIM_BATCH,
			});
			if (error) throw error;
			const rows: unknown[] = Array.isArray(data) ? data : [];
			for (const raw of rows) {
				if (Date.now() >= deadline) break;
				processed += 1;
				const reminder = toReminder(raw);
				if (!reminder) {
					captureWebhookError(new Error("malformed key date claim row"), {
						action: "key_date_claim_row",
					});
					continue;
				}
				try {
					const owner = reminder.owner_user_id;
					const already = emailsTo.get(owner) ?? 0;
					const decision =
						already >= MAX_EMAILS_PER_OWNER
							? "skip"
							: await ownerEmailDecision(
									supabase,
									{
										id: owner,
										email: reminder.owner_email,
										subscription_status: reminder.subscription_status,
										subscription_plan: reminder.subscription_plan,
									},
									"key_dates",
								);
					if (decision === "error") continue;
					if (decision === "skip") {
						await stamp(supabase, reminder.id, {
							delivery_status: "suppressed",
						});
						continue;
					}
					const wait = lastSendAt + spacingMs - Date.now();
					if (wait > 0) {
						await new Promise((resolve) => setTimeout(resolve, wait));
					}
					lastSendAt = Date.now();
					emailsTo.set(owner, already + 1);
					const result = await sendEmail({
						to: [reminder.owner_email],
						subject: `${reminder.key_date_name} due ${whenLabel(reminder.days_left)}: ${reminder.property_name}`,
						html: buildEmail(reminder, appUrl),
						idempotencyKey: `key-date-${reminder.id}`,
						tags: [{ name: "type", value: "key_date_due" }],
						timeoutMs: SEND_TIMEOUT_MS,
					});
					if (result.success) {
						await stamp(supabase, reminder.id, {
							delivery_status: "sent",
							delivered_at: new Date().toISOString(),
							resend_message_id: result.id,
						});
						sent += 1;
					} else if (!result.retryable) {
						await stamp(supabase, reminder.id, { delivery_status: "failed" });
					}
				} catch (rowError) {
					captureWebhookError(rowError, {
						action: "key_date_row",
						reminder_id: reminder.id,
					});
				}
			}
			if (rows.length < CLAIM_BATCH) break;
		}
	} catch (error) {
		captureWebhookError(error, { action: "key_date_drain" });
	}
	return { processed, sent };
}
