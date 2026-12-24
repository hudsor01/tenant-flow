import Stripe from "stripe";
import { captureWebhookError, logEvent } from "../../_shared/errors.ts";
import { readSubscriptionPayment } from "../../_shared/subscription-payment.ts";
import { reportToMeta } from "./report-to-meta.ts";
import type { SupabaseAdmin } from "./types.ts";

/**
 * Handle invoice.paid: record the payment in subscription_payments (phase
 * 66.8). It changes no subscription state; customer.subscription.updated does.
 * A database error is thrown, so Stripe retries until the payment is saved.
 * The owner's first payment is then reported to Meta as Subscribe.
 */
export async function handleInvoicePaid(
	supabase: SupabaseAdmin,
	_stripe: Stripe,
	event: Stripe.Event,
): Promise<void> {
	const invoice = event.data.object as Stripe.Invoice;
	const payment = readSubscriptionPayment(invoice);
	if (!payment) return;

	const customerId =
		typeof invoice.customer === "string"
			? invoice.customer
			: invoice.customer?.id;
	const { data: owner, error: ownerError } = await supabase
		.from("users")
		.select("id")
		.eq("stripe_customer_id", customerId ?? "")
		.maybeSingle();
	if (ownerError) throw ownerError;

	// Checkout saves stripe_customer_id before Stripe can take a payment, so a
	// retry would not find one either.
	if (!owner) {
		captureWebhookError(new Error("Paid invoice matches no user"), {
			message: "[WEBHOOK] invoice.paid: no user found for customer",
			invoice_id: payment.stripe_invoice_id,
			customer_id: customerId,
		});
		return;
	}

	const { error } = await supabase
		.from("subscription_payments")
		.upsert(
			{ ...payment, user_id: owner.id },
			{ onConflict: "stripe_invoice_id", ignoreDuplicates: true },
		);
	if (error) throw error;

	logEvent("[WEBHOOK] invoice.paid recorded", { user_id: owner.id });

	const { data: others, error: othersError } = await supabase
		.from("subscription_payments")
		.select("stripe_invoice_id")
		.eq("user_id", owner.id)
		.neq("stripe_invoice_id", payment.stripe_invoice_id)
		.limit(1);
	if (othersError) {
		// The payment is saved: only the report is given up.
		captureWebhookError(othersError, {
			event: "meta_capi_failed",
			meta_event: "Subscribe",
		});
		return;
	}
	if (others.length > 0) return;
	await reportToMeta(supabase, event, owner.id, {
		name: "Subscribe",
		userId: owner.id,
		value: Math.round((payment.amount - payment.tax_amount) * 100) / 100,
	});
}
