/**
 * Starter's price changed on 2026-12-28 ($19 to $15 a month, $190 to $144 a
 * year). The site and checkout sell the new Stripe prices only, and a page
 * left open from before is charged the new price, never the old one.
 */

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { PRICING_PLANS } from "#config/pricing";
import {
	ALLOWED_CHECKOUT_PRICE_IDS,
	currentPriceId,
	priceIdToTier,
} from "../_shared/plan-tier";

const RETIRED = {
	monthly: "price_1TVTaAP3WCR53SdoYMUZN7Vf",
	annual: "price_1TVTaEP3WCR53Sdo7pbg6BCW",
} as const;

describe("Starter's Stripe prices", () => {
	it("sells, at checkout, every price the site shows and no retired one", () => {
		for (const key of ["STARTER", "GROWTH", "TENANTFLOW_MAX"]) {
			const ids = PRICING_PLANS[key]?.stripePriceIds;
			expect(ALLOWED_CHECKOUT_PRICE_IDS.has(ids?.monthly ?? "")).toBe(true);
			expect(ALLOWED_CHECKOUT_PRICE_IDS.has(ids?.annual ?? "")).toBe(true);
		}
		expect(ALLOWED_CHECKOUT_PRICE_IDS.size).toBe(6);
		expect(ALLOWED_CHECKOUT_PRICE_IDS.has(RETIRED.monthly)).toBe(false);
		expect(ALLOWED_CHECKOUT_PRICE_IDS.has(RETIRED.annual)).toBe(false);
	});

	it("charges the new price for a retired id, and any other id as sent", () => {
		const ids = PRICING_PLANS["STARTER"]?.stripePriceIds;
		expect(currentPriceId(RETIRED.monthly)).toBe(ids?.monthly);
		expect(currentPriceId(RETIRED.annual)).toBe(ids?.annual);
		expect(currentPriceId("price_other")).toBe("price_other");
		const checkout = readFileSync(
			"supabase/functions/stripe-checkout/index.ts",
			"utf8",
		);
		expect(checkout).toContain("const priceId = currentPriceId(");
	});

	it("reads old and new ids as Starter", () => {
		const ids = PRICING_PLANS["STARTER"]?.stripePriceIds;
		for (const id of [RETIRED.monthly, RETIRED.annual, ids?.monthly, ids?.annual])
			expect(priceIdToTier(id)).toBe("starter");
	});
});
