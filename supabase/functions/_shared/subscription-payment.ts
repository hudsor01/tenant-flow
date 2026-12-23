/**
 * What a paid Stripe invoice records in `public.subscription_payments`.
 *
 * Import-free and `Deno`-free, so the unit project can test it.
 */

/** The fields read from a `Stripe.Invoice`, which satisfies this. */
export interface PaidInvoice {
	id?: string;
	currency: string;
	/** Cents actually paid: a credit balance or a trial leaves 0. */
	amount_paid: number;
	total: number;
	total_excluding_tax: number | null;
	created: number;
	status_transitions: { paid_at: number | null };
}

export interface SubscriptionPayment {
	stripe_invoice_id: string;
	/** Dollars, sales tax included. */
	amount: number;
	/** Dollars of `amount` that are sales tax. */
	tax_amount: number;
	paid_at: string;
}

/**
 * The payment an `invoice.paid` invoice stands for, or null when no money
 * changed hands. Throws on one it cannot record as dollars, so the webhook
 * fails, reports it and is retried, rather than saving a wrong amount.
 */
export function readSubscriptionPayment(
	invoice: PaidInvoice,
): SubscriptionPayment | null {
	if (invoice.amount_paid <= 0) return null;
	if (!invoice.id) throw new Error("paid invoice has no id");
	if (invoice.currency !== "usd") {
		throw new Error(`paid invoice is in ${invoice.currency}, not usd`);
	}
	const tax = invoice.total - (invoice.total_excluding_tax ?? invoice.total);
	return {
		stripe_invoice_id: invoice.id,
		amount: invoice.amount_paid / 100,
		// A credit balance can leave less paid than the invoice's tax.
		tax_amount: Math.min(Math.max(tax, 0), invoice.amount_paid) / 100,
		paid_at: new Date(
			(invoice.status_transitions.paid_at ?? invoice.created) * 1000,
		).toISOString(),
	};
}
