/**
 * The Terms and Privacy Policy state facts about how the product works
 * (2026-11-24 SEO audit, roadmap PR 1d: TM1-TM3, PV1, PV2, PV5, SP1). Each
 * assertion reads the page and the code the sentence describes, so the two
 * fail together when one changes.
 */

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { PRICING_PLANS } from "#config/pricing";
import {
	META_PIXEL_EXCLUDED_PREFIXES,
	PRIVATE_ROUTE_PREFIXES,
} from "#lib/routes/private-routes";
import { LLMS_FULL_TAIL } from "#lib/seo/llms-full-facts";

/** Collapse JSX line wrapping, so a sentence matches as one string. */
const flat = (source: string) => source.replace(/\s+/g, " ");

const TERMS = flat(readFileSync("src/app/terms/page.tsx", "utf8"));
const PRIVACY = flat(readFileSync("src/app/privacy/page.tsx", "utf8"));
const SECURITY_POLICY = flat(
	readFileSync("src/app/security-policy/page.tsx", "utf8"),
);
const CHECKOUT = readFileSync(
	"supabase/functions/stripe-checkout/index.ts",
	"utf8",
);
const TRIAL_REMINDER = readFileSync(
	"supabase/functions/stripe-webhooks/handlers/customer-subscription-trial-will-end.ts",
	"utf8",
);
const ROOT_LAYOUT = readFileSync("src/app/layout.tsx", "utf8");
const GOOGLE_SIGN_IN = readFileSync(
	"src/app/(auth)/login/login-oauth.tsx",
	"utf8",
);
const SECURITY_TXT = readFileSync("public/.well-known/security.txt", "utf8");
const META_PIXEL = readFileSync("src/lib/analytics/meta-pixel.ts", "utf8");
const AD_CONSENT = readFileSync("src/lib/analytics/ad-consent.ts", "utf8");
const META_CAPI_EVENT = readFileSync(
	"supabase/functions/_shared/meta-capi-event.ts",
	"utf8",
);
const META_CAPI = readFileSync("supabase/functions/meta-capi/index.ts", "utf8");
const FOOTER = readFileSync("src/components/layout/footer.tsx", "utf8");
const SIGN_UP_DIALOG = readFileSync(
	"src/components/pricing/owner-subscribe-dialog.tsx",
	"utf8",
);

describe("Terms of Service", () => {
	it("states the trial length the product grants (TM1)", () => {
		const trial = PRICING_PLANS.FREETRIAL?.trial;
		const days = typeof trial === "object" ? trial.trialPeriodDays : null;
		expect(days).toBe(14);
		expect(TERMS).toContain(`start with a ${days}-day free trial`);
		expect(TERMS).toContain('id="free-trial"');
	});

	it("matches the checkout's carry-over rule and reminder (TM1)", () => {
		expect(CHECKOUT).toMatch(/MIN_TRIAL_CARRYOVER_MS = 48 \* 60 \* 60 \* 1000/);
		expect(TERMS).toContain(
			"If fewer than two days of the trial remain when you choose a plan, you are charged when you subscribe",
		);
		expect(TRIAL_REMINDER).toContain("sendEmail");
		expect(TERMS).toContain("Before that first charge, we email you");
	});

	it("discloses tax, which checkout calculates (TM2)", () => {
		expect(CHECKOUT).toContain("automatic_tax: { enabled: true }");
		expect(TERMS).toContain("exclude sales and use taxes");
	});

	it("states the plan-change rule the billing portal applies (TM3)", () => {
		expect(TERMS).toContain("Plan changes take effect immediately");
		expect(TERMS).toContain('id="cancellation"');
	});
});

describe("Privacy Policy", () => {
	it("names every service the site sends data to (PV1)", () => {
		expect(ROOT_LAYOUT).toContain("@vercel/analytics/next");
		expect(GOOGLE_SIGN_IN).toContain('provider: "google"');
		expect(ROOT_LAYOUT).toContain("<MetaPixel />");
		expect(META_PIXEL).toContain("https://connect.facebook.net/");
		for (const name of [
			"Supabase",
			"Stripe",
			"Vercel",
			"Resend",
			"Sentry",
			"Google",
			"Meta",
		])
			expect(PRIVACY).toContain(`<strong>${name}:</strong>`);
		expect(PRIVACY).toContain("We also run n8n");
	});

	it("says what Meta receives, where its pixel does not run, and how to turn it off (P0-1)", () => {
		// Its cookies, named as the pixel sets them, in Section 2.2 and Section 8.
		expect(PRIVACY).toContain(
			"Meta&apos;s advertising cookies (_fbp and _fbc) on our public pages",
		);
		expect(PRIVACY).toContain("<strong>_fbp:</strong>");
		expect(PRIVACY).toContain("<strong>_fbc:</strong>");
		// The pages it never runs on are the code's exclusion list: every
		// private route, sign-in and /auth, the two token pages and search.
		expect(META_PIXEL).toContain("META_PIXEL_EXCLUDED_PREFIXES");
		for (const prefix of [
			...PRIVATE_ROUTE_PREFIXES,
			"/login",
			"/auth",
			"/sign",
			"/apply",
			"/search",
		])
			expect(META_PIXEL_EXCLUDED_PREFIXES).toContain(prefix);
		expect(PRIVACY).toContain(
			"It does not run in the app (your dashboard and every page behind sign-in), on the sign-in pages (including password reset and email confirmation), on lease signing and rental application links, or on search results.",
		);
		// The server's report: the email and account id hashed, as built.
		expect(META_CAPI_EVENT).toContain("em: [emailHash]");
		expect(META_CAPI_EVENT).toContain("external_id: [accountHash]");
		expect(PRIVACY).toContain(
			"Our server&apos;s report also carries your email address and account ID, each hashed",
		);
		// Global Privacy Control, honoured in the browser and by the function.
		expect(AD_CONSENT).toContain("navigator.globalPrivacyControl === true");
		expect(META_CAPI).toContain('isGpcSignal(req.headers.get("sec-gpc"))');
		expect(PRIVACY).toContain("We do honor Global Privacy Control");
		// The opt-out the policy points to exists, in the policy and the footer.
		expect(PRIVACY).toContain("<PrivacyChoicesButton");
		expect(FOOTER).toContain("<PrivacyChoicesButton");
		expect(PRIVACY).toContain(
			"Turning it off also deletes the _fbp and _fbc cookies",
		);
		expect(META_PIXEL).toContain('const META_COOKIES = ["_fbp", "_fbc"]');
	});

	it("does not claim it shares nothing for advertising (P0-1)", () => {
		expect(PRIVACY).not.toContain("We do not sell your personal information.");
		expect(PRIVACY).not.toContain("(we do not sell data)");
		expect(PRIVACY).toContain(
			"California law calls that &quot;sharing&quot; for cross-context behavioral advertising",
		);
		expect(PRIVACY).toContain(
			"Right to opt out of the sale or sharing of personal information",
		);
	});

	it("says the server reports a sign-up only if the creating browser allowed the sharing (P0-1)", () => {
		// The dialog saves the browser's choice with the account; the
		// function reads it back from the admin lookup and refuses without it.
		expect(SIGN_UP_DIALOG).toContain("ad_measurement: adTrackingAllowed(),");
		expect(META_CAPI).toContain(
			"adMeasurement: user.user_metadata?.ad_measurement === true,",
		);
		expect(META_CAPI_EVENT).toContain('reason: "measurement_off"');
		expect(PRIVACY).toContain(
			"Your new account records whether the browser you created it in allowed this sharing at that moment, and our server reports the sign-up only if it did.",
		);
	});

	it("does not claim analytics cookies (PV2)", () => {
		expect(PRIVACY).not.toContain("Analytics Cookies");
		expect(PRIVACY).toContain("do not use cookies");
	});

	it("discloses the first-party funnel events and their retention (PV2, T1)", () => {
		const migration = flat(
			readFileSync(
				"supabase/migrations/20261125172716_analytics_events.sql",
				"utf8",
			),
		);
		expect(migration).toContain("interval '180 days'");
		expect(migration).toContain(
			"update public.analytics_events set user_id = null",
		);
		expect(PRIVACY).toContain("storage until you close the tab");
		expect(PRIVACY).toContain("the campaign tags of the link that brought you");
		expect(PRIVACY).toContain("are deleted after 180 days");
		expect(PRIVACY).toContain("unlinked from your account when it is deleted");
	});

	it("states the retention windows the sweeps use (PV5)", () => {
		expect(PRIVACY).toContain("90 days after you read them");
		expect(PRIVACY).toContain("180 days after they arrive if unread");
		expect(PRIVACY).toContain("anonymized 730 days after");
	});
});

describe("/llms-full.txt's legal summary (P0-1)", () => {
	// Served to AI crawlers and embedded as the blog factory's grounding facts,
	// so it must say what the Privacy Policy says (Sections 4, 4.2 and 14).
	const tail = flat(LLMS_FULL_TAIL);

	it("claims neither no selling at all nor analytics limited to product usage", () => {
		expect(tail).not.toContain("No selling of customer data");
		expect(tail).not.toContain("analytics limited to product usage");
		expect(tail).toContain("TenantFlow does not sell customer data for money.");
		expect(PRIVACY).toContain(
			"We do not sell your personal information for money.",
		);
	});

	it("says what is shared with Meta and how to opt out", () => {
		expect(tail).toContain(
			"Page views and sign-ups on its public pages are shared with Meta to measure TenantFlow's ads; visitors can opt out with Your Privacy Choices or Global Privacy Control.",
		);
	});
});

describe("security.txt", () => {
	it("agrees with the policy that there is no paid bounty (SP1)", () => {
		expect(SECURITY_TXT).toContain("No monetary bug bounty");
		expect(SECURITY_POLICY).toContain(
			"do not currently offer monetary bounties",
		);
	});
	it("expires less than a year out and is renewed before it lapses (SP5)", () => {
		// RFC 9116 section 2.5.5: Expires SHOULD be less than a year in the
		// future, and a reader ignores the file once it has passed. This
		// fails 30 days before the date, so the renewal happens on a PR.
		const value = SECURITY_TXT.match(/^Expires: (\S+)$/m)?.[1];
		const expires = value ? Date.parse(value) : Number.NaN;
		expect(Number.isNaN(expires), "Expires must be an ISO 8601 date").toBe(
			false,
		);
		const daysLeft = (expires - Date.now()) / (24 * 60 * 60 * 1000);
		expect(
			daysLeft,
			`security.txt expires in ${Math.floor(daysLeft)} days; set Expires to just under a year from today`,
		).toBeGreaterThan(30);
		expect(daysLeft, "Expires is more than a year out").toBeLessThan(366);
	});
});
