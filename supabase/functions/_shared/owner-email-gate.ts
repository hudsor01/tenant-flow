// The owner email gate (66.5-03, D-14): every owner notification email passes
// it: lease reminders (category "leases"), late-rent alerts (category
// "rent_late"), key dates (category "key_dates") and, without the tier layer, maintenance (category
// "maintenance") and the monthly summary (category "monthly_summary"). Extracted from send-lease-reminders so both drains apply one
// rule rather than two copies that drift. The pure layers live in the
// import-free leaf owner-email-gate-decision.ts, which Vitest runs;
// __tests__/owner-email-gate-decision.test.ts pins this file's layer order.

import type { SupabaseClient } from "@supabase/supabase-js";
import { captureWebhookError } from "./errors.ts";
import {
	isEmailEntitled,
	OWNER_EMAIL_CATEGORIES,
	type OwnerEmailCategory,
	type OwnerEmailSettingsRow,
	settingsAllowEmail,
} from "./owner-email-gate-decision.ts";
import { GROWTH_AND_MAX_PLANS } from "./tier-gate.ts";

/** The owner fields the gate reads. */
export interface EmailGateOwner {
	id: string;
	email: string;
	subscription_status: string | null;
	subscription_plan: string | null;
}

/** PostgREST returns the selected columns as an object; anything else is a
 *  shape the gate cannot read, so the gate answers "error" (never "send"). */
function isSettingsRow(value: unknown): value is Partial<OwnerEmailSettingsRow> {
	return typeof value === "object" && value !== null;
}

/** What the gate concluded. "error" is a lookup that failed, kept apart from a
 *  real refusal ("skip") so a drain can retry it instead of recording it. */
type OwnerEmailDecision = "send" | "skip" | "error";

/** Ordered email suppression gate (REMIND-03). Cheap -> expensive. Anything but
 *  "send" suppresses the EMAIL only; the in-app notification is created
 *  regardless (A1). Layer 2 (is_notification_suppressed) is the
 *  CI-synthetic-owner guard re-ported from the notify_n8n_lease_reminder
 *  trigger being dropped in Plan 04 — it MUST be live here before the flag
 *  flips (Pitfall 1).
 *
 *  Returns "send" when every layer allows the email, "skip" when a layer
 *  refuses it, and "error" when a read failed or returned a shape the gate
 *  cannot read. "error" never sends (fail closed); the late-rent drain leaves
 *  its row claimed for the reclaim, while shouldEmailOwner folds it into false. */
export async function ownerEmailDecision(
	supabase: SupabaseClient,
	owner: EmailGateOwner,
	category: OwnerEmailCategory,
): Promise<OwnerEmailDecision> {
	// (1) tier: active/trialing AND Growth/Max (D-02). Reuse GROWTH_AND_MAX_PLANS
	//     only; never call the per-request tier-gate helper. Pure in-memory check
	//     on the owner fields the caller already read, so it has no error path.
	if (
		!isEmailEntitled(
			owner.subscription_status,
			owner.subscription_plan,
			GROWTH_AND_MAX_PLANS,
		)
	) {
		return "skip";
	}
	return ownerEmailSuppression(supabase, owner, category);
}

/** Layers 2 to 4 alone, for an owner email every plan gets. Same answers, and
 *  the same fail-closed rule, as ownerEmailDecision. */
export async function ownerEmailSuppression(
	supabase: SupabaseClient,
	owner: Pick<EmailGateOwner, "id" | "email">,
	category: OwnerEmailCategory,
): Promise<OwnerEmailDecision> {
	// The category is interpolated into the settings select below: refuse any
	// value outside the known columns (a caller typed loosely at runtime).
	if (!OWNER_EMAIL_CATEGORIES.includes(category)) return "skip";

	// Every DB/RPC suppression layer below FAILS CLOSED (Pitfall 1): a suppression
	// check that errors must never let an email through. If we cannot prove the
	// address is safe, the answer is "error" (never "send"), and the error is
	// captured for observability (never a raw err.message to a client).
	// The in-app notification (A1) is created upstream and is NOT gated by this.

	// (2) CI-synthetic-owner guard (re-ported from notify_n8n_lease_reminder).
	const { data: suppressed, error: suppressedError } = await supabase.rpc(
		"is_notification_suppressed",
		{ p_email: owner.email },
	);
	if (suppressedError) {
		captureWebhookError(suppressedError, {
			action: "should_email_is_notification_suppressed",
			owner_id: owner.id,
			category,
		});
		return "error";
	}
	if (suppressed === true) return "skip";

	// (3) hard bounce / complaint.
	const { data: bounced, error: bouncedError } = await supabase
		.from("email_suppressions")
		.select("email")
		.eq("email", owner.email)
		.maybeSingle();
	if (bouncedError) {
		// This GET's URL carries the owner's address, and a failed request's
		// error can quote that URL: the log gets a fixed Error.
		captureWebhookError(
			new Error(
				`email_suppressions lookup failed${bouncedError.code ? ` (${bouncedError.code})` : ""}`,
			),
			{
				action: "should_email_email_suppressions",
				owner_id: owner.id,
				category,
			},
		);
		return "error";
	}
	if (bounced) return "skip";

	// (4) per-owner opt-out: the global email switch AND the category's own
	//     column (the column name equals the category). An absent row =
	//     defaults true = send.
	const { data: settings, error: settingsError } = await supabase
		.from("notification_settings")
		.select(`email, ${category}`)
		.eq("user_id", owner.id)
		.maybeSingle();
	if (settingsError) {
		captureWebhookError(settingsError, {
			action: "should_email_notification_settings",
			owner_id: owner.id,
			category,
		});
		return "error";
	}
	const raw: unknown = settings ?? null;
	const row = raw === null ? null : isSettingsRow(raw) ? raw : undefined;
	if (row === undefined) return "error";
	return settingsAllowEmail(row, category) ? "send" : "skip";
}

/** The gate as a yes/no: true only for "send", so a lookup error stays a
 *  suppression for callers that record one (send-lease-reminders). */
export async function shouldEmailOwner(
	supabase: SupabaseClient,
	owner: EmailGateOwner,
	category: OwnerEmailCategory,
): Promise<boolean> {
	return (await ownerEmailDecision(supabase, owner, category)) === "send";
}
