/**
 * What a paid Stripe invoice records (phase 66.8, plan 02): dollars, the tax
 * inside them, and nothing for an invoice no money was paid on. Also pins the
 * table to the service role.
 */

import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { readSubscriptionPayment } from "../_shared/subscription-payment";

const PAID = {
	id: "in_1",
	currency: "usd",
	amount_paid: 2057,
	total: 2057,
	total_excluding_tax: 1900,
	created: 1_798_000_000,
	status_transitions: { paid_at: 1_798_000_060 },
};

describe("readSubscriptionPayment", () => {
	it("records dollars, the tax within them and when it was paid", () => {
		expect(readSubscriptionPayment(PAID)).toEqual({
			stripe_invoice_id: "in_1",
			amount: 20.57,
			tax_amount: 1.57,
			paid_at: new Date(1_798_000_060_000).toISOString(),
		});
	});

	it("records no payment for a trial's 0.00 invoice", () => {
		expect(
			readSubscriptionPayment({
				...PAID,
				amount_paid: 0,
				total: 0,
				total_excluding_tax: 0,
			}),
		).toBeNull();
	});

	it("takes an invoice without tax figures as untaxed", () => {
		expect(
			readSubscriptionPayment({ ...PAID, total_excluding_tax: null })
				?.tax_amount,
		).toBe(0);
	});

	it("never records more tax than was paid", () => {
		expect(readSubscriptionPayment({ ...PAID, amount_paid: 100 })).toMatchObject(
			{ amount: 1, tax_amount: 1 },
		);
	});

	it("uses the invoice's own date when Stripe gives no paid date", () => {
		expect(
			readSubscriptionPayment({
				...PAID,
				status_transitions: { paid_at: null },
			})?.paid_at,
		).toBe(new Date(1_798_000_000_000).toISOString());
	});

	it("refuses another currency rather than saving it as dollars", () => {
		expect(() => readSubscriptionPayment({ ...PAID, currency: "jpy" })).toThrow(
			"jpy",
		);
	});
});

describe("subscription_payments migration", () => {
	const file = readdirSync("supabase/migrations").find((name) =>
		/^\d{14}_subscription_payments\.sql$/.test(name),
	);
	const sql = readFileSync(`supabase/migrations/${file}`, "utf8");

	it("is readable by the service role alone", () => {
		expect(sql).toContain(
			"alter table public.subscription_payments enable row level security;",
		);
		expect(sql).toContain(
			"revoke all on table public.subscription_payments from public, anon, authenticated;",
		);
		expect(sql.match(/create policy/g)).toHaveLength(1);
		expect(sql).toContain("for all to service_role");
		expect(sql).not.toMatch(/^\s*grant /im);
	});
});
