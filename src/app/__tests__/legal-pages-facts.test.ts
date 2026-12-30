/**
 * The Terms and Privacy Policy state facts about how the product works
 * (2026-11-24 SEO audit, roadmap PR 1d: TM1-TM3, PV1, PV2, PV5, SP1). Each
 * assertion reads the page and the code the sentence describes, so the two
 * fail together when one changes.
 */

import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { parseSync } from "rolldown/utils";
import { describe, expect, it } from "vitest";
import { PRICING_PLANS } from "#config/pricing";
import { AD_REGION_COOKIE } from "#lib/analytics/ad-region";
import {
	META_PIXEL_EXCLUDED_PREFIXES,
	PRIVATE_ROUTE_PREFIXES,
} from "#lib/routes/private-routes";
import { LLMS_FULL_TAIL } from "#lib/seo/llms-full-facts";

/** Collapse JSX line wrapping, so a sentence matches as one string. */
const flat = (source: string) => source.replace(/\s+/g, " ");

const TERMS = flat(readFileSync("src/app/terms/page.tsx", "utf8"));
const PRIVACY = flat(readFileSync("src/app/privacy/page.tsx", "utf8"));
const REFUNDS = flat(readFileSync("src/app/refund-policy/page.tsx", "utf8"));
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
const META_CAPI_SIGNED_IN = readFileSync(
	"supabase/functions/meta-capi/signed-in.ts",
	"utf8",
);
const SIGN_UP_CLAIM = readFileSync(
	"src/components/analytics/signup-attribution-claim.tsx",
	"utf8",
);
const FOOTER = readFileSync("src/components/layout/footer.tsx", "utf8");
const SIGN_UP_DIALOG = readFileSync(
	"src/components/pricing/owner-subscribe-dialog.tsx",
	"utf8",
);
const CHOICES_DIALOG = readFileSync(
	"src/components/analytics/privacy-choices-dialog.tsx",
	"utf8",
);

/** How many times `needle` occurs in `text`. */
const occurrences = (text: string, needle: string) =>
	text.split(needle).length - 1;

/**
 * The line of each identifier `name` in the code of a tracked `src` source
 * file, tests aside, by file. Only identifiers the parser finds count, so a
 * comment or a string that mentions the name does not.
 */
function codeLinesNaming(name: string): Record<string, string[]> {
	const files = execFileSync("git", ["ls-files", "src"], { encoding: "utf8" })
		.split("\n")
		.filter(
			(file) =>
				/\.tsx?$/.test(file) &&
				!/\.d\.ts$/.test(file) &&
				!/\.(test|spec)\.tsx?$/.test(file) &&
				!file.includes("/__tests__/") &&
				!file.startsWith("src/test/"),
		);
	const found: Record<string, string[]> = {};
	for (const file of files) {
		const source = readFileSync(file, "utf8");
		if (!source.includes(name)) continue;
		const { program, errors } = parseSync(file, source, {
			lang: file.endsWith(".tsx") ? "tsx" : "ts",
		});
		if (errors.length > 0) throw new Error(`${file}: ${errors[0]?.message}`);
		// An import specifier holds the name twice (imported and local) at one
		// position, so positions are collected once each.
		const starts = new Set<number>();
		const visit = (value: unknown): void => {
			if (Array.isArray(value)) {
				for (const item of value) visit(item);
				return;
			}
			if (typeof value !== "object" || value === null) return;
			if (
				"type" in value &&
				value.type === "Identifier" &&
				"name" in value &&
				value.name === name &&
				"start" in value &&
				typeof value.start === "number"
			) {
				starts.add(value.start);
			}
			for (const child of Object.values(value)) visit(child);
		};
		visit(program);
		if (starts.size === 0) continue;
		found[file] = [...starts]
			.sort((a, b) => a - b)
			.map((start) => {
				const from = source.lastIndexOf("\n", start) + 1;
				const to = source.indexOf("\n", start);
				return source.slice(from, to === -1 ? undefined : to).trim();
			});
	}
	return found;
}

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
		// In the policy it reads as the prose links do: their weight, color,
		// underline and offset, which the base link styles and the prose styles
		// give no button.
		expect(PRIVACY).toContain(
			'<PrivacyChoicesButton className="font-medium text-primary-text underline underline-offset-[0.125em]" />',
		);
		expect(FOOTER).toContain("<PrivacyChoicesButton");
		expect(PRIVACY).toContain(
			"Turning it off there also deletes the _fbp and _fbc cookies",
		);
		expect(META_PIXEL).toContain('const META_COOKIES = ["_fbp", "_fbc"]');
	});

	it("names our own cookies, and asks visitors in Europe first (LEGAL-02, LEGAL-03)", () => {
		expect(readFileSync("src/lib/theme-utils.ts", "utf8")).toContain(
			'"tenantflow_theme_mode"',
		);
		expect(PRIVACY).toContain("<strong>Theme Cookie (tenantflow_theme_mode)");
		expect(PRIVACY).toContain(`<strong>Region Cookie (${AD_REGION_COOKIE})`);
		expect(PRIVACY).toContain(
			"If you visit from the European Economic Area, the United Kingdom or Switzerland, we ask first",
		);
	});

	it("tells applicants and signers what is kept, and their pages link to it (LEGAL-03)", () => {
		expect(PRIVACY).toContain('id="applicants-and-signers"');
		for (const page of ["apply", "sign"]) {
			expect(
				readFileSync(`src/app/${page}/[token]/page.tsx`, "utf8"),
			).toContain('href="/privacy#applicants-and-signers"');
		}
	});

	it("names the company and its address on each legal page (LEGAL-05)", () => {
		expect(TERMS).toContain("{LEGAL_ENTITY_NAME}, which operates TenantFlow");
		for (const page of [TERMS, PRIVACY, REFUNDS]) {
			expect(page).toContain("<CompanyAddress />");
		}
		expect(TERMS).toContain('href="/refund-policy"');
	});

	it("says Global Privacy Control deletes no cookie Meta set before it, as only the switch deletes them (P0-1)", () => {
		// Meta's cookies are deleted in one place, setAdTrackingAllowed(false)
		// (a copy for the registrable domain and a host-only one), which only
		// the ad notice's answer and the dialog's switch call. The notice is not
		// shown, and the switch is disabled, under Global
		// Privacy Control. A second deletion site in meta-pixel.ts, or any
		// mention of the function in src's code outside the tests but its
		// definition and the dialog's import and one call (a call under the
		// signal, for example), fails here, with the sentence that says there
		// is none.
		const setAllowed = META_PIXEL.slice(
			META_PIXEL.indexOf("export function setAdTrackingAllowed("),
			META_PIXEL.indexOf("function cookieValue("),
		);
		expect(occurrences(META_PIXEL, "Max-Age=0")).toBe(2);
		expect(occurrences(setAllowed, "Max-Age=0")).toBe(2);
		expect(codeLinesNaming("setAdTrackingAllowed")).toEqual({
			"src/components/analytics/ad-notice.tsx": [
				'import { setAdTrackingAllowed } from "#lib/analytics/meta-pixel";',
				"setAdTrackingAllowed(allowed);",
			],
			"src/components/analytics/privacy-choices-dialog.tsx": [
				'import { setAdTrackingAllowed } from "#lib/analytics/meta-pixel";',
				"const stored = setAdTrackingAllowed(checked);",
			],
			"src/lib/analytics/meta-pixel.ts": [
				"export function setAdTrackingAllowed(allowed: boolean): boolean {",
			],
		});
		expect(CHOICES_DIALOG).toContain("disabled={gpc}");
		expect(PRIVACY).toContain(
			"A Global Privacy Control signal turns it off for you (Section 7.5), but does not delete Meta&apos;s cookies set before then; you can delete them in your browser settings.",
		);
	});

	it("says what leaves this browser's storage: the choice an account records when it is created (P0-1), and the campaign record (P0-4)", () => {
		expect(SIGN_UP_DIALOG).toContain("ad_measurement: adTrackingAllowed(),");
		expect(SIGN_UP_DIALOG).toContain(
			"...(attribution ? { attribution } : {}),",
		);
		// An account made with Google sign-in saved no choice, so its first
		// page load in the app states this browser's, and only as a "yes".
		expect(SIGN_UP_CLAIM).toContain("await reportSignedInRegistration({");
		expect(flat(META_PIXEL)).toContain(
			"if (!adTrackingAllowed()) return; if (!isFirstHourAccount(account.createdAt, Date.now())) return; const accessToken = await account.accessToken(); if (!accessToken) return; if (!claimRegistrationReport(account.userId)) return;",
		);
		expect(flat(META_PIXEL)).toContain(
			'body: JSON.stringify({ ad_measurement: true, fbp: cookieValue("_fbp"), fbc: cookieValue("_fbc"), }),',
		);
		// The account's id is kept for both: the report's key and the claim's.
		expect(META_PIXEL).toContain(
			'const REGISTRATION_REPORTED_KEY = "tf-meta-registration";',
		);
		expect(SIGN_UP_CLAIM).toContain(
			'const RECORD_CLAIMED_KEY = "tf-attribution-claimed";',
		);
		expect(PRIVACY).toContain(
			"once you create an account, that account&apos;s ID, so its sign-up is reported to Meta, and its campaign record saved, only once.",
		);
		expect(PRIVACY).toContain(
			"It stays on your device, except that an account created from our pricing page records whether this browser allowed the sharing with Meta at that moment, an account created with Google has its sign-up reported only when this browser tells our server that it allows that sharing (Section 4.2), and the campaign record described next.",
		);
		// The dialog is the only sign-up "from our pricing page", so nothing
		// says a record or a report comes from there alone.
		expect(PRIVACY).not.toContain(
			"once you create an account from our pricing page, that account",
		);
		expect(PRIVACY).not.toContain(
			"unless you create an account from our pricing page",
		);
	});

	it("says a Google sign-up is reported to Meta by the server alone, in its first hour, when the browser allows it (P0-4)", () => {
		// No browser event: the pixel does not run in the app, and the
		// signed-in report never touches fbq.
		expect(META_PIXEL_EXCLUDED_PREFIXES).toContain("/dashboard");
		const signedIn = META_PIXEL.slice(
			META_PIXEL.indexOf("export async function reportSignedInRegistration("),
		);
		expect(signedIn).toContain("/functions/v1/meta-capi");
		expect(signedIn).not.toContain("fbq");
		// The hour is the function's and the browser's, from one constant.
		expect(flat(META_CAPI_EVENT)).toContain(
			"const FIRST_SIGN_IN_MAX_AGE_MS = 60 * 60 * 1000;",
		);
		expect(flat(META_CAPI_EVENT)).toContain(
			"if (!facts.adMeasurement || account.signUpAdMeasurement === false) {",
		);
		expect(META_CAPI_SIGNED_IN).toContain(
			"const decision = decideSignedInRegistration({",
		);
		// The same hashed email and account id, IP address, browser type and
		// cookies as the dialog's report: one builder for both.
		expect(META_CAPI_SIGNED_IN).toContain(
			"const event = await buildRegistrationEvent({",
		);
		expect(PRIVACY).toContain(
			"When you create an account by signing in with Google, your browser reports nothing: our server alone reports the new account to Meta, the first time you open the app during the first hour after you create it, and only if the browser you open it in allows this sharing then.",
		);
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

	it("says when a trial and a first payment are reported to Meta, and what they carry (CAMP-04)", () => {
		const webhook = (file: string) =>
			flat(
				readFileSync(
					`supabase/functions/stripe-webhooks/handlers/${file}`,
					"utf8",
				),
			);
		expect(webhook("report-to-meta.ts")).toContain(
			'if (sub.status !== "trialing") return;',
		);
		expect(webhook("invoice-paid.ts")).toContain(
			"value: Math.round((payment.amount - payment.tax_amount) * 100) / 100,",
		);
		expect(flat(META_CAPI_EVENT)).toContain("user_data: { em: [emailHash] },");
		expect(flat(META_CAPI_EVENT)).toContain(
			"if (account?.user_metadata?.ad_measurement !== true) return null;",
		);
		expect(PRIVACY).toContain(
			"Our server also tells Meta when you choose a plan that starts with a trial, and when you make your first payment, with the amount before tax. It does this only for an account created from our pricing page in a browser that allowed this sharing, and stops once you open the app in a browser that does not allow it. These two reports carry your hashed email address and the time, and nothing about your card, your properties or your tenants.",
		);
		expect(PRIVACY).toContain(
			"The next time you open the app there, the choice is also saved to your account, so our server stops reporting your trial and payment.",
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
		expect(PRIVACY).toContain(
			"the email address you sign up with, until you close the tab, so the next page can send your confirmation email again",
		);
		// The tags come from the 90-day campaign record, not from this visit's
		// URL: a direct return visit still sends the last tagged link's five.
		const tracker = flat(readFileSync("src/lib/analytics/track.ts", "utf8"));
		expect(tracker).toContain("const last = readAttribution()?.last;");
		expect(tracker).toContain(
			'const EVENT_UTM_KEYS = [ "utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content", ] as const;',
		);
		expect(tracker).toContain("props: { ...event.props, ...campaignTags() },");
		expect(PRIVACY).toContain(
			"the five campaign tags (utm_source, utm_medium, utm_campaign, utm_term and utm_content) of the most recent tagged link that brought you in the last 90 days (see Campaign Record below)",
		);
		expect(PRIVACY).toContain(
			"While the record is kept, the recorded actions described above carry the five tags of the most recent link, but not its click ID, on later visits too, even ones that did not come from a tagged link.",
		);
		// The visit itself is recorded, and only one that a tagged link brought.
		expect(
			flat(readFileSync("src/components/analytics/utm-capture.tsx", "utf8")),
		).toContain(
			'if (recorded || !captureAttribution(visit)) return; recorded = true; track({ name: "campaign_visit", props: {} });',
		);
		expect(PRIVACY).toContain(
			"each visit that arrives by a link with campaign tags or Meta&apos;s click ID",
		);
		// What `landing_left` records (CAMP-06): seconds, scrolled, next.
		expect(PRIVACY).toContain(
			"how many seconds you stayed, how far down you scrolled and which page you opened next",
		);
		// The sign-up form's steps (CAMP-05) name what is missing, not what is typed.
		expect(PRIVACY).toContain(
			"which part or password rule was still missing, and the code of any error, but never what you type",
		);
		// Payments are kept through account deletion, and read with campaigns.
		expect(PRIVACY).toContain(
			"The amount, sales tax and date of each TenantFlow payment you make are kept with your account, and for 7 years after account deletion",
		);
		expect(PRIVACY).toContain(
			"which campaigns bring visits, recorded actions, sign-ups and paid subscriptions.",
		);
		// The record is not kept in the browser alone, nor used for sign-ups alone.
		expect(PRIVACY).not.toContain("The record stays in your browser unless");
		expect(PRIVACY).not.toContain("We use it only to see which");
		expect(PRIVACY).toContain("are deleted after 180 days");
		expect(PRIVACY).toContain("unlinked from your account when it is deleted");
	});

	it("says that in Europe the campaign record and visit ID wait for a yes", () => {
		for (const [file, gate] of [
			["src/lib/analytics/attribution.ts", 2],
			["src/lib/analytics/track.ts", 1],
		] as const) {
			expect(
				readFileSync(file, "utf8").match(/if \(!campaignStorageAllowed\(\)\)/g),
			).toHaveLength(gate);
		}
		expect(PRIVACY).toContain(
			"In the European Economic Area, the United Kingdom and Switzerland, the campaign tags and the visit ID are left out, and nothing is recorded about the visit a tagged link opened, unless you accept ad measurement.",
		);
		expect(PRIVACY).toContain(
			"In Europe they also delete this record and the visit ID; elsewhere they do not change them.",
		);
	});

	it("discloses the campaign record: what, where, how long, and its deletion (P0-4)", () => {
		const capture = flat(
			readFileSync("src/lib/analytics/attribution.ts", "utf8"),
		);
		// The page's 90 days, five tags, click id and token-page exclusion are
		// the capture's own.
		expect(capture).toContain("const ATTRIBUTION_MAX_AGE_DAYS = 90;");
		for (const tag of [
			"utm_source",
			"utm_medium",
			"utm_campaign",
			"utm_term",
			"utm_content",
		]) {
			expect(capture).toContain(`"${tag}",`);
		}
		expect(capture).toContain('get("fbclid")');
		expect(capture).toContain("/^\\/(?:sign|apply)(?:\\/|$)/");
		expect(PRIVACY).toContain(
			"your browser keeps a record of it in its local storage for 90 days (in the European Economic Area, the United Kingdom and Switzerland, only if you accept ad measurement): the link&apos;s campaign tags (utm_source, utm_medium, utm_campaign, utm_term and utm_content), the click ID Meta adds to links from Facebook and Instagram (fbclid), the page you landed on, the site that linked to you, and the date and time.",
		);
		expect(PRIVACY).toContain(
			"It keeps the first such link and the most recent one, and records nothing on lease signing and rental application links.",
		);
		// Saved by the sign-up's own metadata, or by the claim an account made
		// with Google makes from its first page load in the app, within the
		// hour the database allows.
		expect(SIGN_UP_CLAIM).toContain(
			"if (record && takeRecordClaim(user.id)) {",
		);
		expect(SIGN_UP_CLAIM).toContain("/rest/v1/rpc/claim_signup_attribution");
		expect(
			flat(
				readFileSync(
					`supabase/migrations/${readdirSync("supabase/migrations").find((file) => /^\d{14}_claim_signup_attribution\.sql$/.test(file))}`,
					"utf8",
				),
			),
		).toContain(
			"if v_created_at is null or v_created_at < now() - interval '1 hour' then return false; end if;",
		);
		expect(PRIVACY).toContain(
			"The rest of the record stays in your browser unless you create an account: the full record is then saved with your new account, by the sign-up itself on our pricing page, or, when you create the account by signing in with Google, the first time you open the app during the first hour after you create it.",
		);
		// The row goes with the account; the sign-in account's copy does not.
		const migration = flat(
			// Found by suffix: the file takes production's timestamp on apply.
			readFileSync(
				`supabase/migrations/${readdirSync("supabase/migrations").find((file) => /^\d{14}_signup_attribution\.sql$/.test(file))}`,
				"utf8",
			),
		);
		expect(migration).toContain(
			"delete from public.signup_attribution where user_id = p_user_id;",
		);
		expect(PRIVACY).toContain(
			"Account deletion deletes the record saved with your account (Section 6). Clearing this site&apos;s data",
		);
		// The tags no longer live in session storage; only the visit id does.
		expect(PRIVACY).not.toContain("with those tags, in session storage");
	});

	it("discloses the feedback form: what is saved, where it goes, and its deletion (P0-5)", () => {
		const form = flat(
			readFileSync("src/components/feedback/feedback-form.tsx", "utf8"),
		);
		const fn = flat(
			readFileSync("supabase/functions/send-feedback/index.ts", "utf8"),
		);
		// Three questions and a rating, as the form asks them.
		for (const question of [
			'label="What do you like?"',
			'label="What don\'t you like?"',
			'label="What would you change or add?"',
			"How likely are you to keep using TenantFlow?",
		]) {
			expect(form).toContain(question);
		}
		// Saved against the account, then emailed to the support inbox with
		// the name, address, plan and sign-up date the page lists.
		expect(fn).toContain("owner_user_id: user.id,");
		expect(fn).toContain("to: [FEEDBACK_INBOX],");
		expect(fn).toContain(
			'.select("email, full_name, subscription_plan, subscription_status, created_at")',
		);
		expect(PRIVACY).toContain(
			"<strong>Feedback Form:</strong> When you send the feedback form in the app, your answers to its three questions and the rating you give, if any, saved with your account and emailed to our support inbox with your name, email address, plan and sign-up date",
		);
		// The row goes with the account; the emailed copy does not.
		const migration = flat(
			// Found by suffix: the file takes production's timestamp on apply.
			readFileSync(
				`supabase/migrations/${readdirSync("supabase/migrations").find((file) => /^\d{14}_owner_feedback\.sql$/.test(file))}`,
				"utf8",
			),
		);
		expect(migration).toContain(
			"delete from public.owner_feedback where owner_user_id = p_user_id;",
		);
		expect(migration).toContain(
			"owner_user_id uuid not null references public.users (id) on delete cascade,",
		);
		expect(PRIVACY).toContain(
			"<strong>Feedback Form Answers:</strong> The answers and rating you send from the feedback form in the app are kept while your account exists, and account deletion deletes them. The copy emailed to our support inbox when you sent them is not deleted with your account",
		);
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
			"Page views and sign-ups on its public pages are shared with Meta to measure TenantFlow's ads, as are the start of a plan's trial and the first payment of accounts that allowed it; visitors can opt out with Your Privacy Choices or Global Privacy Control.",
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
