// In-process test of the invoice.paid handler: no network, no database.
//
// Run: deno test --allow-all --no-check \
//   --import-map=supabase/functions/deno.json \
//   supabase/functions/tests/stripe-invoice-paid-test.ts

import { assertEquals, assertRejects } from "jsr:@std/assert@1";
import Stripe from "stripe";
import { handleInvoicePaid } from "../stripe-webhooks/handlers/invoice-paid.ts";
import { reportTrialStart } from "../stripe-webhooks/handlers/report-to-meta.ts";
import { fakeSupabaseClient } from "./fake-supabase-client.ts";

const stripe = new Stripe("unused");

interface Options {
	owner?: boolean;
	writeError?: boolean;
	/** The account's saved ad choice. */
	choice?: boolean;
	earlierPayment?: boolean;
	metaStatus?: number | "down";
}

Deno.env.set("META_PIXEL_ID", "123");
Deno.env.set("META_CAPI_ACCESS_TOKEN", "test-token");

function setup(options: Options = {}) {
	const sent: Array<Record<string, unknown>> = [];
	globalThis.fetch = (_url, init) => {
		const fields = new URLSearchParams(String(init?.body));
		sent.push(...JSON.parse(fields.get("data") ?? "[]"));
		if (options.metaStatus === "down") return Promise.reject(new Error("down"));
		return Promise.resolve(
			new Response("{}", { status: options.metaStatus ?? 200 }),
		);
	};
	const writes: unknown[] = [];
	const client = fakeSupabaseClient({
		rpc: () => {
			throw new Error("no rpc expected");
		},
		auth: {
			admin: {
				getUserById: () =>
					Promise.resolve({
						data: {
							user: {
								email: "owner@example.com",
								user_metadata: { ad_measurement: options.choice },
							},
						},
						error: null,
					}),
			},
		},
		from: (table: string) => ({
			select: () => ({
				eq: (_column: string, value: string) => ({
					neq: () => ({
						limit: () =>
							Promise.resolve({
								data: options.earlierPayment
									? [{ stripe_invoice_id: "in_0" }]
									: [],
								error: null,
							}),
					}),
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
	return { client, writes, sent };
}

function paid(amount: number): Stripe.Event {
	return JSON.parse(
		JSON.stringify({
			id: "evt_1",
			type: "invoice.paid",
			livemode: true,
			created: 1_798_000_000,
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

Deno.test("reports the first payment to Meta, before tax, when the owner allowed it", async () => {
	const { client, sent } = setup({ choice: true });
	const event = paid(2057);
	Object.assign(event.data.object, { total_excluding_tax: 1900 });
	await handleInvoicePaid(client, stripe, event);
	assertEquals(sent.length, 1);
	assertEquals(sent[0]?.event_name, "Subscribe");
	assertEquals(sent[0]?.custom_data, { value: 19, currency: "USD" });
});

Deno.test("reports no later payment, no refused or unsaved choice, no test-mode event", async () => {
	for (const options of [
		{ choice: true, earlierPayment: true },
		{ choice: false },
		{},
	]) {
		const { client, writes, sent } = setup(options);
		await handleInvoicePaid(client, stripe, paid(1900));
		assertEquals([writes.length, sent.length], [1, 0]);
	}
	const { client, sent } = setup({ choice: true });
	await handleInvoicePaid(client, stripe, { ...paid(1900), livemode: false });
	assertEquals(sent, []);
});

Deno.test("a failure at Meta never fails the webhook", async () => {
	for (const metaStatus of [400, "down"] as const) {
		const { client, writes, sent } = setup({ choice: true, metaStatus });
		await handleInvoicePaid(client, stripe, paid(1900));
		assertEquals([writes.length, sent.length], [1, 1]);
	}
});

Deno.test("reports a subscription that starts in a trial, and no other", async () => {
	for (const [status, count] of [
		["trialing", 1],
		["active", 0],
		["incomplete", 0],
	] as const) {
		const { client, sent } = setup({ choice: true });
		const event = paid(0);
		event.data.object = JSON.parse(
			JSON.stringify({ id: "sub_1", status, customer: "cus_1" }),
		);
		await reportTrialStart(client, event);
		assertEquals(sent.map((e) => e.event_name), Array(count).fill("StartTrial"));
	}
});
