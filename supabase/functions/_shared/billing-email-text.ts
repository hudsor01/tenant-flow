/**
 * What the two Stripe billing emails say, apart from the greeting. Plain text;
 * `billing-email.ts` escapes it and puts it in the branded layout.
 *
 * A dependency-free leaf (no import, no runtime global), so
 * `__tests__/billing-email-claims.test.ts` runs it and holds each claim to the
 * code it describes. Do not add an import here.
 */

export interface BillingEmailCopy {
	subject: string;
	/** The inbox preview line. */
	preheader: string;
	heading: string;
	paragraphs: string[];
	ctaLabel: string;
}

/**
 * `invoice.payment_failed`. The owner's Revenue recovery settings in Stripe
 * retry a failed payment and cancel the subscription when every retry fails;
 * the paid features stop at the first failure, since their gates admit only
 * active and trialing. The retry schedule is not known here, so the email
 * names no count or duration, and it says nothing of the invoice. Changing
 * those settings in Stripe means changing this copy (66.2-39, Part 8o).
 */
export function paymentFailedCopy(): BillingEmailCopy {
	return {
		subject: "Action Required: Subscription Payment Failed",
		preheader: "Update your payment method to keep access.",
		heading: "Your payment failed",
		paragraphs: [
			"Your TenantFlow subscription payment failed. Update your payment method to keep access.",
			"We'll retry the payment. Until it goes through, you can't send new e-signature requests, and Growth and Max plans can't export the Year-End, Tax Documents or Financial Analytics reports, send renewal reminder or late rent alert emails, or email late rent notices to tenants.",
			"If every retry fails, your subscription is canceled. An account with up to 3 properties and 3 units then moves to the Free plan; for a larger one, every page except Settings closes until you choose a plan again.",
		],
		ctaLabel: "Update Payment Method",
	};
}

/**
 * `customer.subscription.trial_will_end`. Stripe sends it whether or not a
 * payment method is on file, so it states both outcomes. `end` is
 * `trialEndCopy`'s subject and first line.
 */
export function trialWillEndCopy(end: {
	subject: string;
	lead: string;
}): BillingEmailCopy {
	return {
		subject: end.subject,
		preheader: "What happens to your plan when the trial ends.",
		heading: "Your trial is ending",
		paragraphs: [
			end.lead,
			"When the trial ends, your plan continues and is billed to your payment method on file.",
			"If you removed it, add one in Billing Settings before then. Without one, your subscription is canceled when the trial ends. An account with up to 3 properties and 3 units then moves to the Free plan; for a larger one, every page except Settings closes until you choose a plan.",
		],
		ctaLabel: "Open Billing Settings",
	};
}
