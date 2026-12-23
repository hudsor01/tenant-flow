// In-process test of the invoice.paid handler: no network, no database.
//
// Run: deno test --allow-all --no-check \
//   --import-map=supabase/functions/deno.json \
//   supabase/functions/tests/stripe-invoice-paid-test.ts

import { assertEquals, assertRejects } from "jsr:@std/assert@1";
import Stripe from "stripe";
import { handleInvoicePaid } from "../stripe-webhooks/handlers/invoice-paid.ts";
import { fakeSupabaseClient } from "./fake-supabase-client.ts";

const stripe = new Stripe("unused");

function setup(options: { owner?: boolean; writeError?: boolean } = {}) {
	const writes: unknown[] = [];
	const client = fakeSupabaseClient({
		rpc: () => {
			throw new Error("no rpc expected");
		},
		from: (table: string) => ({
			select: () => ({
				eq: (_column: string, value: string) => ({
					maybeSingle: () =>
						Promise.resolve({
							data:
								options.owner !== false && value === "cus_1"
									? { id: "owner-1" }
									: null,
							error: null,
						}),
				}),
			}),
			upsert: (row: unknown, opts: unknown) => {
				writes.push({ table, row, opts });
				return Promise.resolve({
					error: options.writeError ? new Error("db down") : null,
				});
			},
		}),
	});
	return { client, writes };
}

function paid(amount: number): Stripe.Event {
	return JSON.parse(
		JSON.stringify({
			id: "evt_1",
			type: "invoice.paid",
			data: {
				object: {
					id: "in_1",
					customer: "cus_1",
					currency: "usd",
					amount_paid: amount,
					total: amount,
					total_excluding_tax: amount,
					created: 1_798_000_000,
					status_transitions: { paid_at: 1_798_000_000 },
				},
			},
		}),
	);
}

Deno.test("saves one payment, and a repeat adds nothing", async () => {
	const { client, writes } = setup();
	await handleInvoicePaid(client, stripe, paid(1900));
	assertEquals(writes, [
		{
			table: "subscription_payments",
			row: {
				stripe_invoice_id: "in_1",
				amount: 19,
				tax_amount: 0,
				paid_at: new Date(1_798_000_000_000).toISOString(),
				user_id: "owner-1",
			},
			opts: { onConflict: "stripe_invoice_id", ignoreDuplicates: true },
		},
	]);
});

Deno.test("saves nothing for a 0.00 invoice or an unknown customer", async () => {
	const zero = setup();
	await handleInvoicePaid(zero.client, stripe, paid(0));
	assertEquals(zero.writes, []);
	const unknown = setup({ owner: false });
	await handleInvoicePaid(unknown.client, stripe, paid(1900));
	assertEquals(unknown.writes, []);
});

Deno.test("throws when the save fails, so Stripe retries", async () => {
	const { client } = setup({ writeError: true });
	await assertRejects(
		() => handleInvoicePaid(client, stripe, paid(1900)),
		Error,
		"db down",
	);
});
