/**
 * The trial lifecycle emails: who gets which one, when, and that what they
 * say is true.
 *
 * `_shared/trial-lifecycle.ts` is a dependency-free leaf, so the rules and the
 * copy run here directly. The Edge Function and the migration are Deno and SQL,
 * read from disk as text (as `billing-email-claims.test.ts` reads the billing
 * handlers) to pin the parts no unit can reach: the kill switch, the
 * suppression layers, the exactly-once key.
 *
 * Every claim in the copy is held to the code it describes: the trial's length
 * and limits to PRICING_PLANS.FREETRIAL, the links to routes that exist, and
 * "only Settings and the plans page stay open" to the proxy's exemptions.
 */

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { PRICING_PLANS } from "#config/pricing";
import { TRIAL_SETUP_POST_SLUG } from "#lib/content-links";
import { DELETED_BLOG_REDIRECTS } from "#lib/seo/blog-redirects";
import { BLOG_BANLIST } from "../_shared/blog-banlist";
import {
	campaignPath,
	dueTrialEmail,
	ENDED_WINDOW_MS,
	isUndeliverableTestAddress,
	TRIAL_EMAIL_KINDS,
	type TrialCopyKind,
	type TrialEmailKind,
	type TrialOwnerState,
	trialEmailCopy,
} from "../_shared/trial-lifecycle";

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const NOW = Date.UTC(2026, 10, 24, 18, 0, 0);
const LAUNCH = NOW - 30 * DAY;

// The rules' values, stated here so a change to one is a change to this test.
const TRIAL_DAYS = 14; // set_trial_on_signup: now() + 14 days
const WELCOME_WINDOW_DAYS = 2;
const NUDGE_FROM_DAY = 2;
const NUDGE_UNTIL_DAY = 7;
const ENDING_WINDOW_DAYS = 3;
const MIN_GAP_MS = 20 * HOUR;
const ADD_PROPERTY_PATH = "/properties/new";
const CHOOSE_PLAN_PATH = "/billing/plans";

function repo(relativePath: string): string {
	// Built first and passed as a variable: Vite rewrites a template literal
	// inside `new URL(…, import.meta.url)` as a static asset import.
	const fromHere = "../../../" + relativePath;
	return fileURLToPath(new URL(fromHere, import.meta.url));
}
function read(relativePath: string): string {
	// The path is this repository's own file, never input.
	// nosemgrep: AIK_ts_generic_path_traversal
	return readFileSync(repo(relativePath), "utf8");
}

/** A migration by its name: production assigns the version when it is applied. */
function migrationNamed(name: string): string {
	const file = readdirSync(repo("supabase/migrations")).find((f) =>
		f.endsWith(`_${name}.sql`),
	);
	if (!file) throw new Error(`no migration named ${name}`);
	return read(`supabase/migrations/${file}`);
}

/** An owner `daysIn` days into a fresh 14-day trial, signed up at its start. */
function owner(daysIn: number, over: Partial<TrialOwnerState> = {}): TrialOwnerState {
	const start = NOW - daysIn * DAY;
	return {
		status: "trialing",
		subscriptionId: null,
		createdAtMs: start,
		confirmedAtMs: over.createdAtMs ?? start,
		emailBounced: false,
		trialEndsAtMs: start + TRIAL_DAYS * DAY,
		hasProperty: false,
		hasLease: false,
		sent: new Set<TrialEmailKind>(),
		lastSentAtMs: null,
		...over,
	};
}

describe("who is due which email", () => {
	it("welcomes a new signup, once", () => {
		expect(dueTrialEmail(owner(0.01), NOW, LAUNCH)).toBe("welcome");
		expect(
			dueTrialEmail(owner(0.01, { sent: new Set(["welcome"]) }), NOW, LAUNCH),
		).toBeNull();
	});

	it("never welcomes an owner who signed up before launch, or too long ago", () => {
		expect(dueTrialEmail(owner(0.01), NOW, NOW)).toBeNull();
		expect(
			dueTrialEmail(owner(WELCOME_WINDOW_DAYS + 0.1, { hasProperty: true, hasLease: true }), NOW, LAUNCH),
		).toBeNull();
	});

	it("reminds an owner who has not confirmed their email once, from 20 hours to 3 days in", () => {
		const waiting = (hoursIn: number, over: Partial<TrialOwnerState> = {}) =>
			dueTrialEmail(owner(hoursIn / 24, { confirmedAtMs: null, ...over }), NOW, LAUNCH);
		expect(waiting(19.9)).toBeNull();
		expect(waiting(20)).toBe("confirm_email");
		expect(waiting(72)).toBe("confirm_email");
		expect(waiting(72.1)).toBeNull();
		expect(waiting(24, { sent: new Set(["confirm_email"]) })).toBeNull();
		// Nothing arrives at an address that bounced.
		expect(waiting(24, { emailBounced: true })).toBeNull();
		// Not anyone who signed up before these emails started.
		expect(dueTrialEmail(owner(1, { confirmedAtMs: null }), NOW, NOW)).toBeNull();
	});

	it("sends an owner who cannot sign in yet no email that links into the app", () => {
		for (let day = 0; day <= TRIAL_DAYS + 7; day += 0.25) {
			for (const status of ["trialing", "expired", "free"]) {
				const kind = dueTrialEmail(
					owner(day, { status, confirmedAtMs: null }),
					NOW,
					LAUNCH,
				);
				expect(["confirm_email", null]).toContain(kind);
			}
		}
	});

	it("welcomes an owner when they confirm, however long that took within two days", () => {
		const late = (confirmedHoursAgo: number) =>
			dueTrialEmail(
				owner(3, {
					confirmedAtMs: NOW - confirmedHoursAgo * HOUR,
					sent: new Set(["confirm_email"]),
				}),
				NOW,
				LAUNCH,
			);
		expect(late(1)).toBe("welcome");
		expect(late(WELCOME_WINDOW_DAYS * 24 + 1)).toBe("add_first_property");
	});

	it("nudges an owner with no property from day 2 to day 7 of the trial, not after", () => {
		const welcomed = new Set<TrialEmailKind>(["welcome"]);
		expect(dueTrialEmail(owner(1, { sent: welcomed }), NOW, LAUNCH)).toBeNull();
		expect(
			dueTrialEmail(owner(NUDGE_FROM_DAY, { sent: welcomed }), NOW, LAUNCH),
		).toBe("add_first_property");
		expect(
			dueTrialEmail(owner(NUDGE_UNTIL_DAY + 0.5, { sent: welcomed }), NOW, LAUNCH),
		).toBeNull();
	});

	it("nudges an owner with a property but no lease over the same days, once", () => {
		const welcomed = new Set<TrialEmailKind>(["welcome"]);
		const stopped = { sent: welcomed, hasProperty: true };
		expect(dueTrialEmail(owner(1, stopped), NOW, LAUNCH)).toBeNull();
		expect(dueTrialEmail(owner(NUDGE_FROM_DAY, stopped), NOW, LAUNCH)).toBe(
			"add_first_lease",
		);
		expect(
			dueTrialEmail(owner(NUDGE_UNTIL_DAY + 0.5, stopped), NOW, LAUNCH),
		).toBeNull();
		expect(
			dueTrialEmail(owner(3, { ...stopped, hasLease: true }), NOW, LAUNCH),
		).toBeNull();
		expect(
			dueTrialEmail(
				owner(3, { ...stopped, sent: new Set(["welcome", "add_first_lease"]) }),
				NOW,
				LAUNCH,
			),
		).toBeNull();
		// One who added the property after the first nudge still gets this one.
		expect(
			dueTrialEmail(
				owner(5, { ...stopped, sent: new Set(["welcome", "add_first_property"]) }),
				NOW,
				LAUNCH,
			),
		).toBe("add_first_lease");
	});

	it("nudges an extended trial from its new start, not the original signup", () => {
		// The 2026-11-24 extensions: signed up months ago, trial restarted today.
		const extended = owner(3, { createdAtMs: NOW - 120 * DAY });
		expect(dueTrialEmail(extended, NOW, LAUNCH)).toBe("add_first_property");
	});

	it("warns in the last three days, and only once", () => {
		const ending = owner(TRIAL_DAYS - ENDING_WINDOW_DAYS + 0.5, {
			sent: new Set(["welcome", "add_first_property"]),
		});
		expect(dueTrialEmail(ending, NOW, LAUNCH)).toBe("trial_ending");
		expect(
			dueTrialEmail(
				{ ...ending, sent: new Set([...ending.sent, "trial_ending"]) },
				NOW,
				LAUNCH,
			),
		).toBeNull();
	});

	it("says the trial ended, within a week of the end, once the nightly job has moved the account to Free or closed it", () => {
		for (const status of ["expired", "free"]) {
			const ended = owner(TRIAL_DAYS + 1, { status });
			expect(dueTrialEmail(ended, NOW, LAUNCH)).toBe("trial_ended");
			expect(
				dueTrialEmail({ ...ended, sent: new Set(["trial_ended"]) }, NOW, LAUNCH),
			).toBeNull();
		}
		// Until then the email can't say which of the two happened.
		expect(dueTrialEmail(owner(TRIAL_DAYS + 0.1), NOW, LAUNCH)).toBeNull();
		expect(
			dueTrialEmail(
				owner(TRIAL_DAYS + ENDED_WINDOW_MS / DAY + 0.5, { status: "expired" }),
				NOW,
				LAUNCH,
			),
		).toBeNull();
	});

	it("leaves Stripe-managed trials and paying owners alone", () => {
		expect(dueTrialEmail(owner(0.01, { subscriptionId: "sub_123" }), NOW, LAUNCH)).toBeNull();
		for (const status of ["active", "past_due", "canceled", null]) {
			expect(dueTrialEmail(owner(0.01, { status }), NOW, LAUNCH)).toBeNull();
		}
	});

	it("never sends two emails within the minimum gap", () => {
		const ending = owner(TRIAL_DAYS - 1, {
			sent: new Set(["welcome"]),
			lastSentAtMs: NOW - MIN_GAP_MS + HOUR,
		});
		expect(dueTrialEmail(ending, NOW, LAUNCH)).toBeNull();
		expect(dueTrialEmail({ ...ending, lastSentAtMs: NOW - MIN_GAP_MS }, NOW, LAUNCH)).toBe(
			"trial_ending",
		);
	});
});

describe("addresses that are never emailed", () => {
	it("skips the reserved test domains and the app's own synthetic owners", () => {
		for (const email of [
			"happy@example.com",
			"a@sub.example.org",
			"x@foo.test",
			"x@test.tenantflow.local",
			"x@host.invalid",
			"e2e-owner-a@tenantflow.app",
		]) {
			expect(isUndeliverableTestAddress(email)).toBe(true);
		}
	});
	it("emails real domains, Resend's test inbox included", () => {
		for (const email of ["owner@gmail.com", "delivered+x@resend.dev", "a@examples.com"]) {
			expect(isUndeliverableTestAddress(email)).toBe(false);
		}
	});
});

describe("what the emails say is true", () => {
	// `confirm_email` is Supabase Auth's own email, worded in auth-email-templates.
	const all = TRIAL_EMAIL_KINDS.filter(
		(kind): kind is TrialCopyKind => kind !== "confirm_email",
	).map((kind) => ({
		kind,
		copy: trialEmailCopy(kind, "Sam", "December 8, 2026, at 7:52 PM UTC"),
	}));
	const text = (c: (typeof all)[number]["copy"]) =>
		[
			c.subject,
			c.preheader,
			c.heading,
			...c.paragraphs,
			c.note ?? "",
			c.guide ? `${c.guide.lead} ${c.guide.label}` : "",
			c.feedback ? `${c.feedback.lead} ${c.feedback.label}` : "",
		].join(" ");

	it("states the trial length and limits PRICING_PLANS.FREETRIAL holds", () => {
		const trial = PRICING_PLANS["FREETRIAL"];
		expect(trial?.limits.properties).toBe(10);
		expect(trial?.limits.units).toBe(25);
		expect(trial?.description).toContain(`${TRIAL_DAYS} days`);
		const welcome = all.find((a) => a.kind === "welcome")?.copy;
		expect(welcome && text(welcome)).toContain(`${TRIAL_DAYS}-day free trial`);
		for (const { kind, copy } of all) {
			if (kind === "welcome" || kind === "add_first_property") {
				expect(copy.note).toContain("up to 10 properties and 25 units");
			}
		}
	});

	it("links to a route that exists, and the plans link stays open to a lapsed owner", () => {
		expect(existsSync(repo(`src/app/(owner)${ADD_PROPERTY_PATH}/page.tsx`))).toBe(true);
		expect(existsSync(repo(`src/app/(owner)${CHOOSE_PLAN_PATH}/page.tsx`))).toBe(true);
		const lease = all.find((a) => a.kind === "add_first_lease")?.copy;
		expect(lease?.ctaPath).toBe("/dashboard");
		// The checklist it sends them to, and that says what is still to do.
		expect(read("src/app/(owner)/dashboard/page.tsx")).toContain("<SetupChecklist");
		const proxy = read("src/proxy.ts");
		expect(proxy).toMatch(/SUBSCRIPTION_ALLOWLIST_PREFIXES = \[[^\]]*"\/billing\/plans"/);
	});

	it("points the welcome and setup emails at the trial setup post the empty dashboard links to", () => {
		const guidePath = `/blog/${TRIAL_SETUP_POST_SLUG}`;
		expect(DELETED_BLOG_REDIRECTS.map((r) => r.source)).not.toContain(guidePath);
		for (const { kind, copy } of all) {
			if (["welcome", "add_first_property", "add_first_lease"].includes(kind)) {
				expect(copy.guide?.path).toBe(guidePath);
			} else {
				expect(copy.guide).toBeNull();
			}
		}
		expect(read("supabase/functions/trial-lifecycle/index.ts")).toContain(
			"${appUrl}${campaignPath(copy.guide.path, kind)}",
		);
	});

	// Pre-campaign fix list P0-5: the feedback form is asked for in the email
	// nearest day 3 of the trial and the one nearest day 10, and in no other.
	it("asks for feedback in the setup and trial-ending emails only, linking to /feedback", () => {
		const asks = all.map(({ kind, copy }) => [kind, copy.feedback?.path ?? null]);
		expect(asks).toEqual([
			["welcome", null],
			["add_first_property", "/feedback"],
			["add_first_lease", "/feedback"],
			["trial_ending", "/feedback"],
			["trial_ended", null],
		]);
		for (const { copy } of all) {
			if (!copy.feedback) continue;
			expect(`${copy.feedback.lead} ${copy.feedback.label}`).toBe(
				"Tell us what you think: three short questions",
			);
		}
		// The form exists, and is private: a signed-out reader signs in first.
		expect(existsSync(repo("src/app/(owner)/feedback/page.tsx"))).toBe(true);
		expect(read("src/lib/routes/private-routes.ts")).toMatch(/^\t"\/feedback",$/m);
	});

	it("sends those two emails nearest day 3 and day 10 of the trial, while the form is still open to the owner", () => {
		const welcomed = new Set<TrialEmailKind>(["welcome"]);
		// Day 3, no property yet: the first-property email.
		expect(dueTrialEmail(owner(3, { sent: welcomed }), NOW, LAUNCH)).toBe(
			"add_first_property",
		);
		// Day 10 is before the ending window; the email nearest it goes out
		// from day 11 (three days before the end).
		const nudged = new Set<TrialEmailKind>(["welcome", "add_first_property"]);
		expect(dueTrialEmail(owner(10, { sent: nudged }), NOW, LAUNCH)).toBeNull();
		expect(
			dueTrialEmail(
				owner(TRIAL_DAYS - ENDING_WINDOW_DAYS + 0.01, { sent: nudged }),
				NOW,
				LAUNCH,
			),
		).toBe("trial_ending");
		// Both go only to a trialing owner, whom the proxy admits to /feedback;
		// the trial-ended email's reader is sent to /pricing instead.
		expect(read("src/lib/routes/private-routes.ts")).toMatch(
			/PROXY_ADMITTED_SUBSCRIPTION_STATUSES: ReadonlySet<string> =\s*new Set\(\["active", "trialing", "past_due", "free"\]\)/,
		);
	});

	it("renders the feedback link under the guide link, to the app's own /feedback, escaped", () => {
		const fn = read("supabase/functions/trial-lifecycle/index.ts");
		expect(fn).toContain(
			'`${escapeHtml(copy.feedback.lead)} <a href="${escapeHtml(`${appUrl}${copy.feedback.path}`)}" style="color:inherit;text-decoration:underline;">${escapeHtml(copy.feedback.label)}</a>.`',
		);
		expect(fn.match(/copy\.feedback\b/g)).toHaveLength(4);
		expect(fn.indexOf("copy.feedback")).toBeGreaterThan(fn.indexOf("copy.guide.label"));
		expect(fn.indexOf("copy.feedback")).toBeLessThan(fn.indexOf("emailLinkFallback(ctaUrl),"));
	});

	it("says only Settings and the plans page stay open after the trial, as the proxy does", () => {
		const proxy = read("src/proxy.ts");
		expect(proxy).toContain('const SUBSCRIPTION_EXEMPT_PREFIXES = ["/settings"] as const;');
		for (const kind of ["trial_ending", "trial_ended"] as const) {
			const copy = all.find((a) => a.kind === kind)?.copy;
			expect(copy && text(copy)).toMatch(/only Settings and the plans page/);
			expect(copy?.ctaPath).toBe(CHOOSE_PLAN_PATH);
		}
	});

	it("states the Free plan's limits as PRICING_PLANS.FREE holds them, and gives a Free owner no plan to choose first", () => {
		const free = PRICING_PLANS["FREE"];
		const limits = `up to ${free?.limits.properties} properties and ${free?.limits.units} units`;
		const end = "December 8, 2026, at 7:52 PM UTC";
		const onFree = trialEmailCopy("trial_ended", "Sam", end, true);
		for (const copy of [
			trialEmailCopy("trial_ending", "Sam", end),
			trialEmailCopy("trial_ended", "Sam", end),
			onFree,
		]) {
			expect(text(copy)).toContain(limits);
			expect(text(copy)).not.toContain("\u2014");
		}
		expect(text(onFree)).toContain("your account moved to the Free plan. No card is needed.");
		expect(text(onFree)).not.toMatch(/only Settings/);
		expect(onFree.ctaPath).toBe("/dashboard");
		// The function reads Free owners, and says which one this is.
		const fn = read("supabase/functions/trial-lifecycle/index.ts");
		expect(fn).toContain('.in("subscription_status", ["trialing", "expired", "free"])');
		expect(fn).toContain('owner.subscription_status === "free",');
	});

	it("never says a lease is built from a state template (leases are a guided form; llms-full-facts.ts)", () => {
		for (const { copy } of all) expect(text(copy)).not.toMatch(/state template/i);
	});

	it("uses no phrase the blog's banlist bans, and no em dash", () => {
		for (const { copy } of all) {
			const lower = text(copy).toLowerCase();
			for (const phrase of BLOG_BANLIST) expect(lower).not.toContain(phrase);
			expect(text(copy)).not.toContain("—");
		}
	});

	it("greets by first name, or 'there' without one", () => {
		expect(trialEmailCopy("welcome", "Sam", "x").paragraphs[0]).toBe("Hi Sam,");
		expect(trialEmailCopy("welcome", null, "x").paragraphs[0]).toBe("Hi there,");
		expect(trialEmailCopy("welcome", "  ", "x").paragraphs[0]).toBe("Hi there,");
	});
});

describe("the links carry campaign tags (SEO audit T3)", () => {
	it("tags an email's path with the lifecycle source and its kind", () => {
		expect(campaignPath("/billing/plans", "trial_ending")).toBe(
			"/billing/plans?utm_source=lifecycle&utm_medium=email&utm_campaign=trial_ending",
		);
		expect(campaignPath("/x?tab=1", "welcome")).toBe(
			"/x?tab=1&utm_source=lifecycle&utm_medium=email&utm_campaign=welcome",
		);
	});

	it("is how the function builds each email's button link", () => {
		expect(read("supabase/functions/trial-lifecycle/index.ts")).toContain("const ctaUrl = `${appUrl}${campaignPath(copy.ctaPath, kind)}`;");
	});
});

describe("the function and the migration around it", () => {
	const fn = read("supabase/functions/trial-lifecycle/index.ts");
	const migration = read("supabase/migrations/20261124195901_trial_lifecycle_emails.sql");

	it("ships switched off, and the invoker does nothing until the switch is on", () => {
		expect(migration).toMatch(/\('trial_lifecycle\.enabled', 'false'\)/);
		expect(migration).toMatch(/if v_enabled is distinct from 'true' then\s+return;/);
		expect(fn).toMatch(/readConfig\(supabase, "trial_lifecycle\.enabled"\)\) !== "true"/);
	});

	// Issue #1158: the secret was an app_config row, read with a service-role
	// client for every request. It is the function's own secret now, checked
	// (after a shape check) before any client exists or any row is read.
	it("checks the Bearer against its own secret before any client or read, and admits nobody when it is unset", () => {
		const shape = fn.indexOf("if (!/^Bearer \\S/.test(authHeader)) {");
		const env = fn.indexOf("validateEnv(");
		const compare = fn.indexOf("if (!timingSafeEqualStr(authHeader, expected)) {");
		expect(shape).toBeGreaterThan(-1);
		expect(env).toBeGreaterThan(shape);
		expect(compare).toBeGreaterThan(env);
		expect(fn).toContain(
			'const expected = `Bearer ${env["TRIAL_LIFECYCLE_INVOKE_SECRET"]}`;',
		);
		expect(fn).toMatch(/"TRIAL_LIFECYCLE_INVOKE_SECRET",\s*\],/);
		expect(compare).toBeLessThan(fn.indexOf("createAdminClient)("));
		expect(compare).toBeLessThan(
			fn.indexOf('readConfig(supabase, "trial_lifecycle.enabled")'),
		);
		expect(fn).not.toContain('readConfig(supabase, "trial_lifecycle.secret")');
		expect(fn).not.toMatch(/authHeader\s*===|===\s*`Bearer/);
		// The cron caller still sends the database's copy.
		expect(migration).toContain("encode(extensions.gen_random_bytes(32), 'hex')");
	});

	it("reads every owner's leases, deleted ones aside, and logs every kind", () => {
		expect(fn).toMatch(
			/\.from\("leases"\)\s*\.select\("owner_user_id"\)\s*\.in\("owner_user_id", ids\)\s*\.neq\("lease_status", "inactive"\)/,
		);
		expect(fn).toContain("hasLease: withLease.has(owner.id),");
		// The send log refuses a kind its CHECK does not list, so no email of it
		// could ever be claimed.
		const kinds = migrationNamed("confirm_email_recovery").match(
			/check \(kind in \(([^)]*)\)/,
		)?.[1];
		expect(kinds?.match(/'(\w+)'/g)?.map((k) => k.slice(1, -1))).toEqual([
			...TRIAL_EMAIL_KINDS,
		]);
	});

	it("reads who has confirmed, and sends the reminder as the sign-up's own confirmation email", () => {
		expect(fn).toContain('supabase.rpc("owner_email_confirmations", { p_owner_ids: ids })');
		expect(fn).toContain("if (confirmError) {");
		// The template knows a reminder by the account's age (auth-email-routing).
		expect(fn).toMatch(/supabase\.auth\.resend\(\{\s*type: "signup",\s*email: owner\.email,/);
		expect(fn).toContain('if (r.kind !== "confirm_email") {');
	});

	it("fails closed on every suppression layer", () => {
		for (const layer of [
			'"is_notification_suppressed"',
			'.from("email_suppressions")',
			'.from("notification_settings")',
			"isUndeliverableTestAddress(owner.email)",
		]) {
			expect(fn).toContain(layer);
		}
		expect(fn).toContain("ns.email === false || ns.general === false");
	});

	it("claims each owner-and-kind once, and sends with the claim as the idempotency key", () => {
		expect(migration).toContain("unique (owner_user_id, kind)");
		expect(fn).toContain("idempotencyKey: `trial-lifecycle-${claimId}`");
		expect(migration).toMatch(/revoke all on table public\.trial_lifecycle_emails from anon, authenticated;/);
		expect(migration).toMatch(/for all to service_role using \(true\) with check \(true\)/);
		expect(migration).toMatch(
			/revoke all on function public\.invoke_trial_lifecycle\(\) from public, anon, authenticated;/,
		);
	});

	it("sends replies to the support inbox, not the noreply sender", () => {
		expect(fn).toContain("replyTo: SUPPORT_EMAIL,");
		expect(read("supabase/functions/_shared/email-layout.ts")).toContain(
			'export const SUPPORT_EMAIL = "support@tenantflow.app";',
		);
		const resend = read("supabase/functions/_shared/resend.ts");
		expect(resend).toContain("body.reply_to = params.replyTo;");
		expect(resend).toContain('const FROM_ADDRESS = "TenantFlow <noreply@tenantflow.app>";');
	});

	it("tells the reader how to stop the emails, with a link to the toggle", () => {
		expect(fn).toContain("/settings?tab=notifications");
		expect(fn).toContain("turn off General notifications");
	});
});
