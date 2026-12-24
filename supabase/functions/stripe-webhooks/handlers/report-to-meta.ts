import Stripe from "stripe";
import { captureWebhookError, captureWebhookWarning } from "../../_shared/errors.ts";
import {
	type BillingStep,
	billingEventEmail,
	buildBillingEvent,
	metaEventsRequest,
	metaReplySummary,
} from "../../_shared/meta-capi-event.ts";
import type { SupabaseAdmin } from "./types.ts";

/** How long Meta may take to answer before the webhook moves on. */
const META_TIMEOUT_MS = 5000;

/**
 * Tell Meta about a billing step, when the account's saved choice allows it
 * (phase 66.8, CAMP-04). It NEVER THROWS: the billing work is already done, so
 * a failure here is logged and must not make Stripe send the event again.
 */
export async function reportToMeta(
	supabase: SupabaseAdmin,
	event: Stripe.Event,
	userId: string,
	step: BillingStep,
): Promise<void> {
	// A test-mode subscription is not a customer.
	if (!event.livemode) return;
	try {
		const { data, error } = await supabase.auth.admin.getUserById(userId);
		if (error) throw error;
		const email = billingEventEmail(data.user);
		if (!email) return;

		const pixelId = Deno.env.get("META_PIXEL_ID");
		const accessToken = Deno.env.get("META_CAPI_ACCESS_TOKEN");
		if (!pixelId || !accessToken) {
			captureWebhookWarning("[WEBHOOK] Meta secrets are not set", {
				event: "meta_capi_not_configured",
			});
			return;
		}
		const request = metaEventsRequest(
			await buildBillingEvent(step, email, event.created),
			{
				pixelId,
				accessToken,
				testEventCode: Deno.env.get("META_TEST_EVENT_CODE") ?? null,
			},
		);
		const response = await fetch(request.url, {
			method: "POST",
			body: new URLSearchParams(request.fields),
			signal: AbortSignal.timeout(META_TIMEOUT_MS),
		});
		const reply: unknown = await response.json().catch(() => null);
		if (!response.ok) {
			// Meta's status, code and trace id only: never the event or the email.
			captureWebhookError(
				new Error(`meta_capi_failed: HTTP ${response.status}`),
				{
					event: "meta_capi_failed",
					meta_event: step.name,
					...metaReplySummary(response.status, reply),
				},
			);
		}
	} catch (err) {
		captureWebhookError(err, {
			event: "meta_capi_failed",
			meta_event: step.name,
			status: 0,
		});
	}
}

/**
 * Report StartTrial for a subscription that begins in a trial: the owner chose
 * a plan and put a card on file. The free trial at sign-up has neither and is
 * reported as CompleteRegistration.
 */
export async function reportTrialStart(
	supabase: SupabaseAdmin,
	event: Stripe.Event,
): Promise<void> {
	const sub = event.data.object as Stripe.Subscription;
	if (sub.status !== "trialing") return;
	const { data: owner, error } = await supabase
		.from("users")
		.select("id")
		.eq(
			"stripe_customer_id",
			typeof sub.customer === "string" ? sub.customer : sub.customer.id,
		)
		.maybeSingle();
	if (error) {
		captureWebhookError(error, {
			event: "meta_capi_failed",
			meta_event: "StartTrial",
		});
		return;
	}
	if (!owner) return;
	await reportToMeta(supabase, event, owner.id, {
		name: "StartTrial",
		subscriptionId: sub.id,
	});
}
