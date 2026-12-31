/**
 * Which trial email an owner is due, and what it says, as pure functions.
 *
 * A dependency-free leaf, like `trial-end-text.ts`: no import statement and
 * no runtime global, so `__tests__/trial-lifecycle.test.ts` imports and runs
 * it under Vitest. The `trial-lifecycle` Edge Function reads Deno's env and the
 * database and cannot be imported from Node. Do not add an import here.
 *
 * Why these emails exist: an owner on the database-managed 14-day trial heard
 * nothing from TenantFlow after signing up. `expire_trials()` only flips the
 * status, and the one trial email the app had fires for Stripe-managed trials
 * (`customer.subscription.trial_will_end`), which a trial owner never reaches.
 * Most owners signed in once, on the day they signed up, so the in-app trial
 * banner never reached them either.
 *
 * Every statement in the copy below is held by `trial-lifecycle.test.ts` to
 * the code it describes: the trial's length and limits (`PRICING_PLANS`
 * FREETRIAL), the route that adds a property, the one plans page a lapsed
 * owner can reach, and what the proxy closes when a trial ends.
 */

/** The emails, one per owner each, ever (the send log's unique key). */
export const TRIAL_EMAIL_KINDS = [
	"confirm_email",
	"welcome",
	"add_first_property",
	"add_first_lease",
	"trial_ending",
	"trial_ended",
] as const;

export type TrialEmailKind = (typeof TRIAL_EMAIL_KINDS)[number];

/**
 * The kinds this file words. `confirm_email` is not one: it is the sign-up's
 * own confirmation email sent again by Supabase Auth, which alone can make a
 * fresh link (`signupConfirmationEmail`, _shared/auth-email-templates.ts).
 */
export type TrialCopyKind = Exclude<TrialEmailKind, "confirm_email">;

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

/** The trial's length (`set_trial_on_signup`: `trial_ends_at := now() + 14 days`). */
const TRIAL_DAYS = 14;

/** The one reminder to confirm: from this long after the sign-up... */
const CONFIRM_FROM_MS = 20 * HOUR_MS;
/** ...until this long. After three days the visitor has moved on. */
const CONFIRM_UNTIL_MS = 3 * DAY_MS;

/** A welcome goes only to an owner who confirmed their email this recently. */
const WELCOME_WINDOW_MS = 2 * DAY_MS;

/** The two setup nudges (first property, first lease): from this far in... */
const NUDGE_FROM_MS = 2 * DAY_MS;
/** ...until this far, so it never lands next to the trial-ending email. */
const NUDGE_UNTIL_MS = 7 * DAY_MS;

/** The trial-ending email, this close to the end. */
const ENDING_WINDOW_MS = 3 * DAY_MS;

/** The trial-ended email, at most this long after the end. */
export const ENDED_WINDOW_MS = 7 * DAY_MS;

/** No owner gets two of these emails less than this far apart. */
const MIN_GAP_MS = 20 * HOUR_MS;

/** What the decision reads about one owner. Times are epoch milliseconds. */
export interface TrialOwnerState {
	status: string | null;
	/** A Stripe subscription id means a Stripe-managed trial or a paid plan. */
	subscriptionId: string | null;
	createdAtMs: number;
	/** When they confirmed their email; null until they do. */
	confirmedAtMs: number | null;
	/** The email asking them to confirm came back: nothing sent there arrives. */
	emailBounced: boolean;
	trialEndsAtMs: number | null;
	hasProperty: boolean;
	/** A lease not deleted: the owner got as far as the rent roll. */
	hasLease: boolean;
	/** The kinds already sent (or claimed) for this owner. */
	sent: ReadonlySet<TrialEmailKind>;
	/** The newest send to this owner, if any, the reminder to confirm aside. */
	lastSentAtMs: number | null;
}

/**
 * The one email this owner is due at `nowMs`, or null.
 *
 * `launchAtMs` is when these emails started. A welcome goes only to an owner
 * who signed up after it, so turning the job on never welcomes an owner who
 * signed up months ago.
 *
 * An owner who has not confirmed their email cannot sign in, so every other
 * email would link to a page they cannot open: they are due one reminder to
 * confirm, and nothing else until they do.
 *
 * Order after that, most urgent first: ended, ending, welcome, then the setup
 * nudge for where the owner stopped: no property, or a property but no lease.
 * At most one email per run, and none within MIN_GAP_MS of the last one.
 */
export function dueTrialEmail(
	owner: TrialOwnerState,
	nowMs: number,
	launchAtMs: number,
): TrialEmailKind | null {
	// Only the database-managed trial. A Stripe subscription is a Stripe trial
	// (which has its own trial_will_end email) or a paid plan.
	if (owner.subscriptionId !== null) return null;
	if (
		owner.status !== "trialing" &&
		owner.status !== "expired" &&
		owner.status !== "free"
	) {
		return null;
	}
	if (owner.trialEndsAtMs === null) return null;
	if (owner.confirmedAtMs === null) {
		const sinceSignup = nowMs - owner.createdAtMs;
		return owner.status === "trialing" &&
			!owner.emailBounced &&
			owner.createdAtMs >= launchAtMs &&
			sinceSignup >= CONFIRM_FROM_MS &&
			sinceSignup <= CONFIRM_UNTIL_MS &&
			!owner.sent.has("confirm_email")
			? "confirm_email"
			: null;
	}
	if (owner.lastSentAtMs !== null && nowMs - owner.lastSentAtMs < MIN_GAP_MS) {
		return null;
	}

	const untilEnd = owner.trialEndsAtMs - nowMs;
	const trialStartMs = owner.trialEndsAtMs - TRIAL_DAYS * DAY_MS;
	const intoTrial = nowMs - trialStartMs;
	const unsent = (kind: TrialEmailKind) => !owner.sent.has(kind);

	if (untilEnd <= 0) {
		// The nightly job has yet to end this trial, and only its result says
		// whether the account is on Free or needs a plan.
		if (owner.status === "trialing") return null;
		return -untilEnd <= ENDED_WINDOW_MS && unsent("trial_ended")
			? "trial_ended"
			: null;
	}
	if (owner.status !== "trialing") return null;

	if (untilEnd <= ENDING_WINDOW_MS) {
		return unsent("trial_ending") ? "trial_ending" : null;
	}
	if (
		unsent("welcome") &&
		owner.createdAtMs >= launchAtMs &&
		nowMs - owner.confirmedAtMs <= WELCOME_WINDOW_MS
	) {
		return "welcome";
	}
	if (intoTrial < NUDGE_FROM_MS || intoTrial > NUDGE_UNTIL_MS) return null;
	if (!owner.hasProperty) {
		return unsent("add_first_property") ? "add_first_property" : null;
	}
	return !owner.hasLease && unsent("add_first_lease")
		? "add_first_lease"
		: null;
}

/**
 * Addresses no email is sent to: the reserved test domains (RFC 2606, RFC
 * 6761) and the app's own synthetic test owners. Resend rejects the reserved
 * ones with a 422, which files an error in Sentry for every send.
 */
export function isUndeliverableTestAddress(email: string): boolean {
	const domain = email.trim().toLowerCase().split("@").pop() ?? "";
	return (
		domain === "" ||
		/(^|\.)example\.(com|net|org)$/.test(domain) ||
		/\.(test|invalid|localhost|local|example)$/.test(domain) ||
		domain === "tenantflow.app"
	);
}

/** What an email says. Plain text throughout; the caller escapes and lays it out. */
export interface TrialEmailCopy {
	subject: string;
	preheader: string;
	heading: string;
	paragraphs: string[];
	ctaLabel: string;
	/** Path on the app, joined to the app URL by the caller. */
	ctaPath: string;
	note: string | null;
	/** A text link under the button to a post that helps with this step. */
	guide: { lead: string; label: string; path: string } | null;
	/**
	 * A text link to the app's feedback form, in the two emails sent while the
	 * trial is open and the owner has had time to use the app (see
	 * `FEEDBACK_ASK`). Null in the others.
	 */
	feedback: { lead: string; label: string; path: string } | null;
}

/**
 * An email's link path with its campaign tags (2026-11-24 SEO audit T3), so
 * a plan bought from a trial email traces back to that email: the site saves
 * `utm_*` on arrival and attaches them to its funnel events.
 */
export function campaignPath(path: string, kind: TrialCopyKind): string {
	const tags = new URLSearchParams({
		utm_source: "lifecycle",
		utm_medium: "email",
		utm_campaign: kind,
	});
	return `${path}${path.includes("?") ? "&" : "?"}${tags.toString()}`;
}

/** The routes the emails link to. */
const ADD_PROPERTY_PATH = "/properties/new";
/** The dashboard, whose setup checklist marks the next step still to do. */
const CONTINUE_SETUP_PATH = "/dashboard";
/** The plans page, which the proxy keeps open to an owner whose trial ended. */
const CHOOSE_PLAN_PATH = "/billing/plans";
/**
 * The post on what to set up first during the trial (2026-11-24 SEO audit
 * P26-1). Its slug is `TRIAL_SETUP_POST_SLUG` in src/lib/content-links.ts,
 * which the empty dashboard links to too; trial-lifecycle.test.ts holds the
 * two equal.
 */
const TRIAL_SETUP_GUIDE_PATH =
	"/blog/what-to-set-up-first-during-your-tenantflow-14-day-free-trial";
const SETUP_GUIDE = {
	lead: "Not sure what to do first?",
	label: "Read what to set up first during your trial",
	path: TRIAL_SETUP_GUIDE_PATH,
};

/**
 * The feedback form (pre-campaign fix list P0-5), a private page: the proxy
 * sends a signed-out reader to /login?redirect=/feedback, and the password
 * sign-in there goes on to the form.
 * It is asked for in the setup nudges (`add_first_property` or
 * `add_first_lease`, sent from day 2 of the trial, the email nearest day 3) and `trial_ending` (sent from day 11, the email
 * nearest day 10). Not in `welcome`, sent before the owner has used the app,
 * and not in `trial_ended`, whose reader the proxy sends to /pricing instead
 * of the form. The link carries no campaign tags: it leads to no purchase.
 */
const FEEDBACK_PATH = "/feedback";
const FEEDBACK_ASK = {
	lead: "Tell us what you think:",
	label: "three short questions",
	path: FEEDBACK_PATH,
};

/**
 * The copy for one kind. `onFree`: the ended trial left the account on the
 * Free plan (`move_ended_plan_to_free`). `endText` names the trial's end as
 * `formatTrialEnd` writes it ("December 8, 2026, at 7:52 PM UTC").
 */
export function trialEmailCopy(
	kind: TrialCopyKind,
	firstName: string | null,
	endText: string,
	onFree = false,
): TrialEmailCopy {
	const hi = `Hi ${firstName?.trim() || "there"},`;
	switch (kind) {
		case "welcome":
			return {
				subject: "Welcome to TenantFlow: start with your first property",
				preheader: "Your 14-day free trial has started. No card is needed.",
				heading: "Welcome to TenantFlow",
				paragraphs: [
					hi,
					"Your 14-day free trial has started. No card is needed.",
					"The quickest way to see how TenantFlow works is to add a property and its units. From there you can add tenants, create a lease for a unit and track rent on the lease's ledger.",
				],
				ctaLabel: "Add your first property",
				ctaPath: ADD_PROPERTY_PATH,
				note: `During the trial you can add up to 10 properties and 25 units. Your trial ends on ${endText}.`,
				guide: SETUP_GUIDE,
				feedback: null,
			};
		case "add_first_property":
			return {
				subject: "Add your first property to TenantFlow",
				preheader: "A property and its units are the first step.",
				heading: "Your first property is the first step",
				paragraphs: [
					hi,
					"You haven't added a property yet. Units belong to a property, a lease is for one of its units, and each lease keeps its own rent ledger, so the property comes first.",
					"Add the property and its units, then a tenant and their lease.",
				],
				ctaLabel: "Add your first property",
				ctaPath: ADD_PROPERTY_PATH,
				note: `During the trial you can add up to 10 properties and 25 units. Your trial ends on ${endText}.`,
				guide: SETUP_GUIDE,
				feedback: FEEDBACK_ASK,
			};
		case "add_first_lease":
			return {
				subject: "Finish setting up your rent roll",
				preheader: "Your property is in. A tenant and a lease come next.",
				heading: "Your property is in. Next, who rents it",
				paragraphs: [
					hi,
					"You added a property, but it has no lease yet. Once a tenant has a lease on a unit and you start tracking its rent, your rent roll shows what is due, what you have received and who is late.",
					"Your dashboard marks the next step. You will need the unit's rent, the tenant's name and email, and the date the lease started.",
				],
				ctaLabel: "Continue setup",
				ctaPath: CONTINUE_SETUP_PATH,
				note: `Your trial ends on ${endText}.`,
				guide: SETUP_GUIDE,
				feedback: FEEDBACK_ASK,
			};
		case "trial_ending":
			return {
				subject: `Your TenantFlow trial ends on ${endText}`,
				preheader: "Up to 3 properties and 3 units stay free.",
				heading: "Your trial is ending",
				paragraphs: [
					hi,
					`Your TenantFlow trial ends on ${endText}.`,
					"If your account has up to 3 properties and 3 units, it moves to the Free plan then and stays open. There is nothing to do, and no card is needed.",
					"A larger account needs a plan: without one, only Settings and the plans page stay open when the trial ends. The paid plans also add lease e-sign.",
				],
				ctaLabel: "See the plans",
				ctaPath: CHOOSE_PLAN_PATH,
				note: null,
				guide: null,
				feedback: FEEDBACK_ASK,
			};
		case "trial_ended":
			if (onFree) {
				return {
					subject: "Your TenantFlow account is now on the Free plan",
					preheader: "Your trial ended, and your account stays open.",
					heading: "Your trial ended. Your account stays open",
					paragraphs: [
						hi,
						`Your TenantFlow trial ended on ${endText}, and your account moved to the Free plan. No card is needed.`,
						"You can keep using it with up to 3 properties and 3 units. Everything you added is still there.",
					],
					ctaLabel: "Open your dashboard",
					ctaPath: CONTINUE_SETUP_PATH,
					note: "For more units or lease e-sign, choose a plan in Settings, Billing.",
					guide: null,
					feedback: null,
				};
			}
			return {
				subject: "Your TenantFlow trial has ended",
				preheader: "Choose a plan to open your account again.",
				heading: "Your trial has ended",
				paragraphs: [
					hi,
					`Your TenantFlow trial ended on ${endText}.`,
					"Your properties, tenants and leases are still saved. The Free plan covers up to 3 properties and 3 units, and your account has more, so only Settings and the plans page are open until you choose a plan.",
				],
				ctaLabel: "Choose a plan",
				ctaPath: CHOOSE_PLAN_PATH,
				note: null,
				guide: null,
				feedback: null,
			};
	}
}
