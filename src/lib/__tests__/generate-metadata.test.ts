/**
 * SEO-03 regression pin for `getJsonLd()`.
 *
 * The site emits both `Organization` and `SoftwareApplication` JSON-LD
 * site-wide via `<SeoJsonLd />` in the root layout. This test pins the
 * exact shape so a refactor cannot drop either entity, regress the E.164
 * vanity-phone fix, or break the `AggregateOffer` shape Google Merchant
 * validates against.
 *
 * Mock `#env` (which `getSiteUrl()` reads) — NOT `#lib/generate-metadata`
 * itself, since `generate-metadata` is the SUT.
 */
import { describe, expect, it, vi } from "vitest";

vi.mock("#env", () => ({
	env: {
		NEXT_PUBLIC_APP_URL: "https://tenantflow.app",
		VERCEL_URL: undefined,
	},
}));

import { getPricingPlan } from "#config/pricing";
import {
	generateSiteMetadata,
	getJsonLd,
	getOrganizationJsonLd,
	getSoftwareApplicationJsonLd,
	organizationRef,
} from "#lib/generate-metadata";

/** schema-dts readonly result -> plain JSON for assertions */
function toPlain(value: unknown): Record<string, unknown> {
	return JSON.parse(JSON.stringify(value)) as Record<string, unknown>;
}

function asRecord(value: unknown): Record<string, unknown> {
	if (value === null || typeof value !== "object" || Array.isArray(value)) {
		throw new Error("Expected a plain object");
	}
	return value as Record<string, unknown>;
}

describe("getJsonLd", () => {
	it("returns exactly two JSON-LD entities", () => {
		const result = getJsonLd();
		expect(result).toHaveLength(2);
	});

	it("element 0 is a valid Organization whose contactPoint is email-only", () => {
		const [orgRaw] = getJsonLd();
		const org = toPlain(orgRaw);

		expect(org["@type"]).toBe("Organization");
		expect(org["@context"]).toBe("https://schema.org");
		expect(org.name).toBeTruthy();
		expect(org.url).toBeTruthy();
		expect(org.logo).toBeTruthy();

		// contactPoint may be an object or an array per schema.org — narrow
		// to a single record. No phone line is answered, so none may be
		// published (2026-11-24 audit CT2): support@ is the one contact.
		const contactPointRaw = org.contactPoint;
		const contactPoint = Array.isArray(contactPointRaw)
			? asRecord(contactPointRaw[0])
			: asRecord(contactPointRaw);
		expect(contactPoint.telephone).toBeUndefined();
		expect(contactPoint.email).toBe("support@tenantflow.app");
	});

	it("element 1 is a valid SoftwareApplication with AggregateOffer + featureList", () => {
		const [, softwareRaw] = getJsonLd();
		const software = toPlain(softwareRaw);

		expect(software["@type"]).toBe("SoftwareApplication");
		expect(software["@context"]).toBe("https://schema.org");
		expect(software.applicationCategory).toBeTruthy();

		const offers = asRecord(software.offers);
		expect(offers["@type"]).toBe("AggregateOffer");

		expect(Array.isArray(software.featureList)).toBe(true);
		const featureList = software.featureList as unknown[];
		expect(featureList.length).toBeGreaterThan(0);
	});
});

describe("granular JSON-LD getters", () => {
	it("getOrganizationJsonLd returns only the Organization entity", () => {
		const org = toPlain(getOrganizationJsonLd());
		expect(org["@type"]).toBe("Organization");
		expect(org["@context"]).toBe("https://schema.org");
		const contactPointRaw = org.contactPoint;
		const contactPoint = Array.isArray(contactPointRaw)
			? asRecord(contactPointRaw[0])
			: asRecord(contactPointRaw);
		expect(contactPoint.telephone).toBeUndefined();
		expect(contactPoint.email).toBe("support@tenantflow.app");
	});

	it("getSoftwareApplicationJsonLd returns only the SoftwareApplication entity", () => {
		const software = toPlain(getSoftwareApplicationJsonLd());
		expect(software["@type"]).toBe("SoftwareApplication");
		expect(software["@context"]).toBe("https://schema.org");
		const offers = asRecord(software.offers);
		expect(offers["@type"]).toBe("AggregateOffer");
	});

	it("getJsonLd composes the two granular getters in [org, software] order", () => {
		const [org, software] = getJsonLd();
		expect(toPlain(org)["@type"]).toBe("Organization");
		expect(toPlain(software)["@type"]).toBe("SoftwareApplication");
	});
});

describe("one connected entity graph (2026-11-24 SEO audit S5, S6, S8, P3)", () => {
	const ORGANIZATION_ID = "https://tenantflow.app/#organization";

	it("gives the Organization an @id, a square logo and only owned profiles", () => {
		const org = toPlain(getOrganizationJsonLd());
		expect(org["@id"]).toBe(ORGANIZATION_ID);
		expect(org.logo).toEqual({
			"@type": "ImageObject",
			url: "https://tenantflow.app/icon-512x512.png",
			width: 512,
			height: 512,
		});
		// Owner D-04: the Facebook page and the YouTube channel are
		// TenantFlow's; there is no X or LinkedIn account.
		expect(org.sameAs).toEqual([
			"https://www.facebook.com/tenantflowapp",
			"https://www.youtube.com/@tenantflowapp",
		]);
		expect(organizationRef()).toEqual({ "@id": ORGANIZATION_ID });
	});

	it("names no @tenantflow X account in the root metadata", async () => {
		const twitter = asRecord((await generateSiteMetadata()).twitter);
		expect(twitter).not.toHaveProperty("site");
		expect(twitter).not.toHaveProperty("creator");
	});

	it("credits the product to the Organization node", () => {
		const software = toPlain(getSoftwareApplicationJsonLd());
		expect(software.author).toEqual({ "@id": ORGANIZATION_ID });
		expect(software.publisher).toEqual({ "@id": ORGANIZATION_ID });
	});

	it("prices the range from the pricing config", () => {
		const offers = asRecord(toPlain(getSoftwareApplicationJsonLd()).offers);
		expect(offers).toMatchObject({
			lowPrice: String(getPricingPlan("starter")?.price.monthly),
			highPrice: String(getPricingPlan("max")?.price.monthly),
			offerCount: "3",
		});
	});

	it("lists every plan, monthly and annual, on the pricing page", () => {
		const offers = toPlain(
			getSoftwareApplicationJsonLd({ offers: "plans" }),
		).offers;
		if (!Array.isArray(offers)) throw new Error("Expected an Offer list");
		const expected = (["starter", "growth", "max"] as const).flatMap((id) => {
			const plan = getPricingPlan(id);
			if (!plan) throw new Error(`no ${id} plan`);
			return [
				[`${plan.name} (monthly)`, String(plan.price.monthly), "P1M"],
				[`${plan.name} (annual)`, String(plan.price.annual), "P1Y"],
			];
		});
		expect(
			offers.map((raw) => {
				const offer = asRecord(raw);
				const spec = asRecord(offer.priceSpecification);
				return [offer.name, offer.price, spec.billingDuration];
			}),
		).toEqual(expected);
		for (const raw of offers) {
			expect(asRecord(raw)).toMatchObject({
				"@type": "Offer",
				priceCurrency: "USD",
				url: "https://tenantflow.app/pricing",
			});
		}
	});
});
