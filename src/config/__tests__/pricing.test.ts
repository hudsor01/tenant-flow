/**
 * calculateAnnualSavings unit tests — Phase 7 CONS-10 math pin.
 *
 * Pins the Phase 5 tier savings: Starter $38, Growth $98, Max $298.
 * PricingCardFeatured and PricingCardStandard both render their per-card
 * "Save $X/year" line via calculateAnnualSavings (WR-02 removed the
 * duplicated inline `monthly * 2`), so this test directly guards the
 * numbers the cards ship.
 *
 * Also pins the trial's feature list: it has the rent ledger, the rent roll
 * and the in-app late-rent alert, which check no plan, and neither lease
 * e-sign nor the renewal and late-rent emails, which need Growth or Max (a
 * trial with no plan chosen has no subscription_plan). Growth names the two
 * emails in one line, which Max carries through "Everything in Growth,
 * plus:", and Starter names neither. Each plan's lines that name email or an
 * inbox are pinned as a closed set, which needs no reminder words, and the
 * email matcher picks out Growth's reminder line among them. Max carries
 * Growth's support line the same way: its support is Growth's, so it lists
 * none of its own. And every line that states a limit or level carries the
 * dimensions it covers, which the upgrade dialog reads to drop a lower
 * tier's line that a higher tier's line replaces.
 */

import { describe, expect, it } from "vitest";
import {
	calculateAnnualSavings,
	getPaidPricingPlans,
	PRICING_PLANS,
} from "#config/pricing";
import {
	namesEmail,
	namesReminderEmail,
} from "#test/utils/reminder-email-matcher";

/** A plan's feature lines, by name. */
function lineNames(key: string): string[] {
	return (PRICING_PLANS[key]?.features ?? []).map((feature) => feature.name);
}

describe("calculateAnnualSavings (Phase 7 CONS-10 math)", () => {
	const price = (key: string) => {
		const plan = PRICING_PLANS[key];
		if (!plan) throw new Error(`no ${key} plan`);
		return plan.price;
	};
	it("saves at least the two months the yearly toggle promises", () => {
		for (const key of ["STARTER", "GROWTH", "TENANTFLOW_MAX"])
			expect(calculateAnnualSavings(price(key))).toBeGreaterThanOrEqual(
				price(key).monthly * 2,
			);
	});
	it("Starter $15/mo or $144/year -> $36/year", () => {
		expect(calculateAnnualSavings(price("STARTER"))).toBe(36);
	});
	it("Growth $49/mo -> $98/year", () => {
		expect(calculateAnnualSavings(price("GROWTH"))).toBe(98);
	});
	it("Max $149/mo -> $298/year", () => {
		expect(calculateAnnualSavings(price("TENANTFLOW_MAX"))).toBe(298);
	});
});

describe("the trial's feature list", () => {
	const features = lineNames("FREETRIAL");

	it("names rent tracking with the monthly rent roll and in-app late-rent alerts", () => {
		expect(features).toEqual(
			expect.arrayContaining([
				"Rent tracking with a monthly rent roll",
				"In-app late-rent alerts",
			]),
		);
	});

	it("names neither lease e-sign nor the renewal and late-rent emails, which start on Growth or Max", () => {
		expect(features.filter((feature) => /e-?sign/i.test(feature))).toEqual([]);
		expect(features.filter(namesEmail)).toEqual(["Email support"]);
	});
});

describe("the Free plan", () => {
	it("has the trial's features at its own size, and no trial", () => {
		const own = /^Up to|^14-day/;
		expect(lineNames("FREE").filter((name) => !own.test(name))).toEqual(
			lineNames("FREETRIAL").filter((name) => !own.test(name)),
		);
		expect(PRICING_PLANS["FREE"]?.limits).toEqual({
			properties: 3,
			units: 3,
			storage: 1,
			leaseESignsPerMonth: 0,
		});
	});

	it("is not for sale: only plans with a price reach checkout", () => {
		expect(getPaidPricingPlans().map((plan) => plan.planId)).toEqual([
			"starter",
			"growth",
			"max",
		]);
	});
});

describe("the renewal and late-rent emails", () => {
	it("are one Growth line, which Max carries through its lead-in and does not repeat", () => {
		expect(lineNames("GROWTH").filter(namesEmail)).toEqual([
			"Renewal, key date and late-rent reminders by email",
			"Late rent notices emailed to your tenants",
			"Priority email support",
		]);
		expect(lineNames("GROWTH").filter(namesReminderEmail)).toEqual([
			"Renewal, key date and late-rent reminders by email",
			"Late rent notices emailed to your tenants",
		]);
		expect(PRICING_PLANS["TENANTFLOW_MAX"]?.includesPrevious).toBe(
			"Everything in Growth, plus:",
		);
		expect(lineNames("TENANTFLOW_MAX").filter(namesEmail)).toEqual([]);
	});

	it("are on no Starter line, while Starter keeps the in-app alert", () => {
		const starter = lineNames("STARTER");
		expect(starter).toContain("In-app late-rent alerts");
		expect(starter.filter(namesEmail)).toEqual(["Email support"]);
	});
});

describe("Max's support", () => {
	it("is Growth's, so Max lists no support line and carries Growth's through its lead-in", () => {
		const max = PRICING_PLANS["TENANTFLOW_MAX"];
		expect(max?.support).toBe(PRICING_PLANS["GROWTH"]?.support);
		expect(max?.includesPrevious).toBe("Everything in Growth, plus:");
		expect(lineNames("GROWTH").filter((name) => /support/i.test(name))).toEqual(
			["Priority email support"],
		);
		expect(
			(max?.features ?? []).filter(
				(line) => /support/i.test(line.name) || line.dims?.includes("support"),
			),
		).toEqual([]);
	});
});

describe("the feature lines' dimensions", () => {
	it("are set on every line that states a limit or level, and on no other line", () => {
		const plans = Object.values(PRICING_PLANS);
		expect(plans.map((plan) => plan.planId)).toEqual([
			"trial",
			"free",
			"starter",
			"growth",
			"max",
		]);
		// A number, "Unlimited" or a support level is a limit or level.
		const statesLimit = (name: string) => /\d|unlimited|support/i.test(name);
		for (const plan of plans) {
			for (const line of plan.features) {
				expect(Boolean(line.dims?.length), `${plan.name}: ${line.name}`).toBe(
					statesLimit(line.name),
				);
			}
		}
	});

	it("cover properties, units and esign on Max's unlimited line", () => {
		const max = PRICING_PLANS["TENANTFLOW_MAX"]?.features ?? [];
		expect(
			max.find(
				(line) =>
					line.name === "Unlimited properties, units, and lease e-signs",
			)?.dims,
		).toEqual(["properties", "units", "esign"]);
	});
});
