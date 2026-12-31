import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const hooks = vi.hoisted(() => ({
	useSubscriptionStatus: vi.fn(),
	createCheckoutSession: vi.fn(),
	createCustomerPortalSession: vi.fn(),
	toastError: vi.fn(),
	toastLoading: vi.fn(),
	toastDismiss: vi.fn(),
	assign: vi.fn(),
}));

vi.mock("#hooks/api/use-billing", () => ({
	useSubscriptionStatus: hooks.useSubscriptionStatus,
}));
vi.mock("#lib/stripe/stripe-client", () => ({
	createCheckoutSession: hooks.createCheckoutSession,
	createCustomerPortalSession: hooks.createCustomerPortalSession,
}));
vi.mock("next/navigation", () => ({
	useSearchParams: () => ({ get: () => null }),
}));
vi.mock("sonner", () => ({
	toast: {
		error: hooks.toastError,
		loading: hooks.toastLoading,
		dismiss: hooks.toastDismiss,
	},
}));

import { getPricingPlan, type PlanId } from "#config/pricing";
import { expectConsole } from "#test/utils/expect-console";
import BillingPlansPage from "./page";

const PORTAL_URL = "https://billing.stripe.com/p/session/test_portal_123";
const CHECKOUT_URL = "https://checkout.stripe.com/c/pay/cs_test_checkout_123";

function mockStatus(data: Record<string, unknown> | null, isLoading = false) {
	hooks.useSubscriptionStatus.mockReturnValue({
		data,
		isLoading,
		isError: false,
		refetch: vi.fn(),
	});
}

beforeEach(() => {
	vi.clearAllMocks();
	hooks.createCustomerPortalSession.mockResolvedValue({
		url: PORTAL_URL,
	});
	hooks.createCheckoutSession.mockResolvedValue({
		url: CHECKOUT_URL,
	});
	// jsdom has no navigation; record assign() calls instead of navigating.
	Object.defineProperty(window, "location", {
		configurable: true,
		value: { href: "", origin: "http://localhost", assign: hooks.assign },
	});
});

afterEach(() => cleanup());

describe("BillingPlansPage — BILL-01 portal-vs-checkout routing", () => {
	it("routes a past_due live subscriber to the billing PORTAL, never a second checkout", async () => {
		mockStatus({
			subscriptionStatus: "past_due",
			stripeCustomerId: "cus_test",
			stripePriceId: "price_test",
			currentPeriodEnd: "2026-06-15T12:00:00Z",
			cancelAtPeriodEnd: false,
		});
		render(<BillingPlansPage />);

		const manage = screen.getByRole("button", { name: /manage subscription/i });
		await userEvent.click(manage);

		expect(hooks.createCustomerPortalSession).toHaveBeenCalledTimes(1);
		expect(hooks.createCheckoutSession).not.toHaveBeenCalled();
		expect(hooks.assign).toHaveBeenCalledWith(PORTAL_URL);
	});

	it("shows the Manage Subscription button for a live subscriber whose plan is unresolved (legacy/comp price id)", () => {
		mockStatus({
			subscriptionStatus: "active",
			stripeCustomerId: "cus_test",
			// price id that matches no PRICING_PLANS entry -> currentPlan === null
			stripePriceId: "price_legacy_comp",
			currentPeriodEnd: "2026-06-15T12:00:00Z",
			cancelAtPeriodEnd: false,
		});
		render(<BillingPlansPage />);

		expect(
			screen.getByRole("button", { name: /manage subscription/i }),
		).toBeInTheDocument();
		// BILL-01 cycle-1 fix: no "undefined plan" text; generic active copy.
		expect(
			screen.getByText(/you have an active subscription/i),
		).toBeInTheDocument();
		expect(screen.queryByText(/undefined plan/i)).not.toBeInTheDocument();
	});

	// 66.2-39 fix round 4, Part 8l: a live but locked subscription is not
	// "active" (the proxy sends unpaid, paused and incomplete to /pricing).
	it.each([
		["unpaid", "Your subscription is unpaid"],
		["past_due", "Your subscription is past due"],
		["paused", "Your subscription is paused"],
	])(
		"names a %s subscription whose plan is unresolved by its status, not as active",
		(status, copy) => {
			mockStatus({
				subscriptionStatus: status,
				stripeCustomerId: "cus_test",
				stripePriceId: "price_legacy_comp",
				currentPeriodEnd: "2026-06-15T12:00:00Z",
				cancelAtPeriodEnd: false,
			});
			render(<BillingPlansPage />);

			expect(screen.getByText(copy)).toBeInTheDocument();
			expect(
				screen.queryByText(/you have an active subscription/i),
			).not.toBeInTheDocument();
		},
	);

	// Main session, Part 8m: a known plan is named with its status beside it.
	// "You are currently on the Growth plan" read the same for an unpaid owner,
	// whom the proxy locks out, as for an active one.
	it.each([
		["active", "You are currently on the Growth plan"],
		["trialing", "You are currently on the Growth plan"],
		["past_due", "Your Growth subscription is past due"],
		["unpaid", "Your Growth subscription is unpaid"],
		["paused", "Your Growth subscription is paused"],
		["incomplete", "Your Growth subscription is incomplete"],
	])(
		"names a %s subscription's known plan with its status: %s",
		(status, copy) => {
			mockStatus({
				subscriptionStatus: status,
				stripeCustomerId: "cus_test",
				stripePriceId: "price_1TVTaIP3WCR53SdoqnUe1Inv",
				currentPeriodEnd: "2026-06-15T12:00:00Z",
				cancelAtPeriodEnd: false,
			});
			render(<BillingPlansPage />);

			expect(screen.getByText(copy)).toBeInTheDocument();
			expect(screen.getByText("Current Plan: Growth")).toBeInTheDocument();
		},
	);

	it("tells a Free owner so, and starts a checkout, not the portal", async () => {
		mockStatus({
			subscriptionStatus: "free",
			stripeCustomerId: "cus_test",
			stripePriceId: null,
			currentPeriodEnd: null,
			cancelAtPeriodEnd: false,
		});
		render(<BillingPlansPage />);
		expect(screen.getByText(/on the Free plan/)).toBeInTheDocument();
		await userEvent.click(
			screen.getAllByRole("button", { name: "Get Started" })[0] as HTMLElement,
		);
		await userEvent.click(
			within(await screen.findByRole("dialog")).getByRole("button", {
				name: /start subscription/i,
			}),
		);
		expect(hooks.createCheckoutSession).toHaveBeenCalledTimes(1);
		expect(hooks.createCustomerPortalSession).not.toHaveBeenCalled();
	});

	it("goes back to billing settings, which an owner whose plan has lapsed still reaches", () => {
		mockStatus({
			subscriptionStatus: "canceled",
			stripeCustomerId: "cus_test",
			stripePriceId: null,
			currentPeriodEnd: null,
			cancelAtPeriodEnd: false,
		});
		render(<BillingPlansPage />);

		expect(
			screen.getByRole("link", { name: /back to billing settings/i }),
		).toHaveAttribute("href", "/settings?tab=billing");
		expect(screen.queryByRole("link", { name: /dashboard/i })).toBeNull();
	});

	it("keeps an abandoned-checkout trial (trialing, customer set, no synced period) on the checkout path", () => {
		// stripe-checkout persists stripe_customer_id BEFORE the session, so a
		// DB-trial owner who abandons checkout returns with a customer id but no
		// live subscription (currentPeriodEnd null). Must NOT be treated as a live
		// subscriber (which would strand them in an empty portal).
		mockStatus({
			subscriptionStatus: "trialing",
			stripeCustomerId: "cus_leftover",
			stripePriceId: null,
			currentPeriodEnd: null,
			cancelAtPeriodEnd: false,
		});
		render(<BillingPlansPage />);

		expect(
			screen.queryByRole("button", { name: /manage subscription/i }),
		).not.toBeInTheDocument();
		expect(
			screen.getByText(/choose a plan that fits your needs/i),
		).toBeInTheDocument();
	});

	it("treats a Stripe-checkout trial (trialing, customer + synced period) as a live subscriber", () => {
		mockStatus({
			subscriptionStatus: "trialing",
			stripeCustomerId: "cus_test",
			stripePriceId: "price_test",
			currentPeriodEnd: "2026-06-15T12:00:00Z",
			cancelAtPeriodEnd: false,
		});
		render(<BillingPlansPage />);

		expect(
			screen.getByRole("button", { name: /manage subscription/i }),
		).toBeInTheDocument();
	});

	it("keeps a DB-managed trial (trialing, no Stripe customer) on the checkout path — no portal button", () => {
		mockStatus({
			subscriptionStatus: "trialing",
			stripeCustomerId: null,
			stripePriceId: null,
			currentPeriodEnd: null,
			cancelAtPeriodEnd: false,
		});
		render(<BillingPlansPage />);

		expect(
			screen.queryByRole("button", { name: /manage subscription/i }),
		).not.toBeInTheDocument();
		expect(
			screen.getByText(/choose a plan that fits your needs/i),
		).toBeInTheDocument();
	});
});

describe("BillingPlansPage — BILL-08 trial card excluded", () => {
	it("does not render the DB-managed Free Trial as a purchasable card", () => {
		mockStatus(null);
		render(<BillingPlansPage />);

		expect(screen.queryByText("Free Trial")).not.toBeInTheDocument();
		expect(screen.getByText("Starter")).toBeInTheDocument();
		expect(screen.getByText("Growth")).toBeInTheDocument();
		expect(screen.getByText("Max")).toBeInTheDocument();
	});
});

describe("BillingPlansPage — plan-card confirm routing (BILL-01 anti-double-billing)", () => {
	it("routes a live subscriber's plan-card selection to the PORTAL via UpgradeDialog, never createCheckoutSession", async () => {
		// active subscriber whose stored price id matches no PRICING_PLANS entry
		// (legacy/comp) -> currentPlan === null but hasLiveSubscription === true.
		mockStatus({
			subscriptionStatus: "active",
			stripeCustomerId: "cus_test",
			stripePriceId: "price_legacy_comp",
			currentPeriodEnd: "2026-06-15T12:00:00Z",
			cancelAtPeriodEnd: false,
		});
		render(<BillingPlansPage />);

		// currentTier is null for an unresolved plan, so every card CTA reads
		// "Get Started". Click the first to open the dialog.
		const cta = screen.getAllByRole("button", { name: /get started/i })[0];
		await userEvent.click(cta as HTMLElement);

		// isManagedSwitch copy: not a "new subscription".
		expect(
			await screen.findByText(
				/review and manage your subscription in the billing portal/i,
			),
		).toBeInTheDocument();
		const confirm = screen.getByRole("button", {
			name: /continue to billing portal/i,
		});
		await userEvent.click(confirm);

		expect(hooks.createCustomerPortalSession).toHaveBeenCalledTimes(1);
		expect(hooks.createCheckoutSession).not.toHaveBeenCalled();
		expect(hooks.assign).toHaveBeenCalledWith(PORTAL_URL);
	});

	it("routes a DB-managed trial's plan-card selection to createCheckoutSession, not the portal", async () => {
		mockStatus({
			subscriptionStatus: "trialing",
			stripeCustomerId: null,
			stripePriceId: null,
			currentPeriodEnd: null,
			cancelAtPeriodEnd: false,
		});
		render(<BillingPlansPage />);

		const cta = screen.getAllByRole("button", { name: /get started/i })[0];
		await userEvent.click(cta as HTMLElement);

		// isNewSubscription copy for a user with no live subscription.
		const confirm = await screen.findByRole("button", {
			name: /start subscription/i,
		});
		await userEvent.click(confirm);

		expect(hooks.createCheckoutSession).toHaveBeenCalledTimes(1);
		expect(hooks.createCustomerPortalSession).not.toHaveBeenCalled();
		expect(hooks.assign).toHaveBeenCalledWith(CHECKOUT_URL);
	});
});

/** A live subscription on one of the plans, at its monthly price. */
const subscriberOn = (plan: PlanId) => ({
	subscriptionStatus: "active",
	stripeCustomerId: "cus_test",
	stripePriceId: getPricingPlan(plan)?.stripePriceIds.monthly ?? null,
	currentPeriodEnd: "2026-06-15T12:00:00Z",
	cancelAtPeriodEnd: false,
});

/**
 * A live subscription in a Stripe trial: a Stripe customer, a synced period
 * end and, as the webhooks write it, the plan's tier slug.
 */
const stripeTrialOn = (plan: PlanId) => ({
	...subscriberOn(plan),
	subscriptionStatus: "trialing",
	stripePriceId: plan,
});

/** Opens the dialog from a card's button, as the owner the status mocks. */
async function openFromCard(
	status: Record<string, unknown>,
	card: "Starter" | "Growth" | "Max",
	button: "Upgrade" | "Downgrade" | "Get Started",
) {
	mockStatus(status);
	render(<BillingPlansPage />);
	const cardBox = screen
		.getByRole("heading", { level: 3, name: card })
		.closest<HTMLElement>("[data-slot=card]");
	if (!cardBox) throw new Error(`no ${card} card`);
	await userEvent.click(within(cardBox).getByRole("button", { name: button }));
	return screen.findByRole("dialog");
}

describe("BillingPlansPage — the upgrade dialog lists each plan's full feature set", () => {
	// Growth and Max read "Everything in <lower tier>, plus:" and list only
	// their own lines. The dialog lists a plan's full set: the lower tiers'
	// lines, less each one a higher tier's line replaces (a limit or level of
	// the same thing), then the plan's own. So a higher limit is a gain and
	// not a loss of the lower one, and a lower limit is a loss and not a gain.
	const STARTER_OWN = [
		"Up to 10 properties",
		"Up to 25 units",
		"5 lease e-signs per month",
		"Unlimited tenant records",
		"Rent tracking with a monthly rent roll",
		"In-app late-rent alerts",
		"Bank statement import",
		"Security deposit records",
		"Expenses and financial reports",
		"Rental applications by link",
		"Document vault with global search",
		"Maintenance tracking",
		"Lease template builder with PDF download",
		"10GB document storage",
		"Email support",
	];
	/** Starter's lines that no higher tier replaces. */
	const KEPT_FROM_STARTER = [
		"Unlimited tenant records",
		"Rent tracking with a monthly rent roll",
		"In-app late-rent alerts",
		"Bank statement import",
		"Security deposit records",
		"Expenses and financial reports",
		"Rental applications by link",
		"Document vault with global search",
		"Maintenance tracking",
		"Lease template builder with PDF download",
	];
	const GROWTH_OWN = [
		"20 properties and 100 units",
		"25 lease e-signs per month",
		"Renewal, key date and late-rent reminders by email",
		"Late rent notices emailed to your tenants",
		"Year-end and tax-document PDF exports",
		"50GB document storage",
		"Priority email support",
	];
	/**
	 * Growth's lines that no Max line replaces, which Max keeps: its support
	 * is Growth's, so "Priority email support" is among them.
	 */
	const KEPT_FROM_GROWTH = [
		"Renewal, key date and late-rent reminders by email",
		"Late rent notices emailed to your tenants",
		"Year-end and tax-document PDF exports",
		"Priority email support",
	];
	/** One line per limit: properties, units and e-signs; storage. */
	const MAX_OWN = [
		"Unlimited properties, units, and lease e-signs",
		"Unlimited document storage",
	];
	const FULL_SET = {
		Starter: STARTER_OWN,
		Growth: [...KEPT_FROM_STARTER, ...GROWTH_OWN],
		Max: [...KEPT_FROM_STARTER, ...KEPT_FROM_GROWTH, ...MAX_OWN],
	};

	/** Each list in the dialog, keyed by its heading, as the lines it names. */
	function featureLists(dialog: HTMLElement): Record<string, string[]> {
		return Object.fromEntries(
			[...dialog.querySelectorAll("ul")].map((list) => [
				list.previousElementSibling?.textContent ?? "",
				[...list.querySelectorAll("li")].map((item) => item.textContent ?? ""),
			]),
		);
	}

	it("lists Growth's own lines as gained and nothing as lost from Starter to Growth", async () => {
		const dialog = await openFromCard(
			subscriberOn("starter"),
			"Growth",
			"Upgrade",
		);
		expect(featureLists(dialog)).toEqual({ "Features you gain": GROWTH_OWN });
	});

	it("gains the Growth lines Max keeps and Max's own lines, and loses nothing, from Starter to Max", async () => {
		const dialog = await openFromCard(
			subscriberOn("starter"),
			"Max",
			"Upgrade",
		);
		expect(featureLists(dialog)).toEqual({
			"Features you gain": [...KEPT_FROM_GROWTH, ...MAX_OWN],
		});
	});

	it("lists Max's own lines as gained and nothing as lost from Growth to Max", async () => {
		const dialog = await openFromCard(subscriberOn("growth"), "Max", "Upgrade");
		expect(featureLists(dialog)).toEqual({ "Features you gain": MAX_OWN });
	});

	it("lists Growth's own lines as lost and nothing as gained from Growth to Starter", async () => {
		const dialog = await openFromCard(
			subscriberOn("growth"),
			"Starter",
			"Downgrade",
		);
		expect(featureLists(dialog)).toEqual({ "Features you lose": GROWTH_OWN });
	});

	it("loses the Growth lines Max keeps and Max's own lines, and gains nothing, from Max to Starter", async () => {
		const dialog = await openFromCard(
			subscriberOn("max"),
			"Starter",
			"Downgrade",
		);
		expect(featureLists(dialog)).toEqual({
			"Features you lose": [...KEPT_FROM_GROWTH, ...MAX_OWN],
		});
	});

	it("lists Max's own lines as lost and nothing as gained from Max to Growth", async () => {
		const dialog = await openFromCard(
			subscriberOn("max"),
			"Growth",
			"Downgrade",
		);
		expect(featureLists(dialog)).toEqual({ "Features you lose": MAX_OWN });
	});

	it.each(["Starter", "Growth", "Max"] as const)(
		"lists %s's full set as What you get for a trialing owner with no subscription",
		async (card) => {
			const dialog = await openFromCard(
				{
					subscriptionStatus: "trialing",
					stripeCustomerId: null,
					stripePriceId: null,
					currentPeriodEnd: null,
					cancelAtPeriodEnd: false,
				},
				card,
				"Get Started",
			);
			expect(
				within(dialog).getByRole("heading", { name: `Subscribe to ${card}` }),
			).toBeInTheDocument();
			expect(featureLists(dialog)).toEqual({ "What you get": FULL_SET[card] });
		},
	);

	it("lists Max's full set as What you get for a live subscription on a plan it can't match", async () => {
		const dialog = await openFromCard(
			{ ...subscriberOn("max"), stripePriceId: "price_legacy_comp" },
			"Max",
			"Get Started",
		);
		expect(
			within(dialog).getByRole("heading", { name: "Switch to Max" }),
		).toBeInTheDocument();
		expect(featureLists(dialog)).toEqual({ "What you get": FULL_SET.Max });
	});
});

describe("BillingPlansPage — the upgrade dialog's feature lines", () => {
	// As on the plan cards: a line that wraps keeps its icon at full size
	// beside its first line, and its text starts where the other lines' text
	// starts. The text sets text-pretty, so the browser can move a word down
	// rather than leave a very short last line: without it the merged email
	// line ended in "email" alone at 390px.
	it.each([
		{ kind: "gained", from: "starter", card: "Max", button: "Upgrade" },
		{ kind: "lost", from: "max", card: "Starter", button: "Downgrade" },
	] as const)(
		"keeps each $kind line's icon at full size beside its text's first line, and sets text-pretty on the text",
		async ({ from, card, button }) => {
			const dialog = await openFromCard(subscriberOn(from), card, button);
			const items = within(dialog).getAllByRole("listitem");
			expect(items.length).toBeGreaterThan(0);
			for (const item of items) {
				expect(item).toHaveClass("flex", "items-start");
				expect(item).not.toHaveClass("items-center");
				expect(item.children).toHaveLength(2);
				const [icon, text] = item.children;
				expect(icon?.tagName).toBe("svg");
				expect(icon).toHaveClass("size-4", "shrink-0", "mt-0.5");
				expect(text).toHaveClass("text-pretty");
			}
		},
	);
});

describe("BillingPlansPage — the upgrade and downgrade dialogs leave the billing to Stripe's billing portal", () => {
	// Confirm Upgrade and Confirm Downgrade open the portal, where the owner
	// makes the change. The portal's subscription_update settings decide what
	// is charged or credited and when (read 2026-12-20: an active
	// subscription's change is invoiced at once; in a Stripe trial the trial
	// continues and nothing is charged until it ends), and the portal shows
	// it before the owner confirms. So the dialogs say where the change is
	// made and what the portal shows, and leave what is charged or credited,
	// and when, to the portal. Their prose is pinned whole: the paragraphs,
	// and every text outside the feature lists. The lists depend only on the
	// two plans, not on the status, and the tests above pin them. Both
	// paragraphs set text-pretty, as the feature lines do: without it the
	// description ended in "portal." alone at 416-459px, the upgrade note in
	// "charged." at 429-477px and the downgrade note in "credit." at
	// 482-518px.
	const DESCRIPTION =
		"Review the change here, then make it in Stripe's billing portal.";
	const UPGRADE_NOTE =
		"Before you confirm, the portal shows the new price and when it is charged.";
	const DOWNGRADE_NOTE =
		"Before you confirm, the portal shows when the change takes effect and any credit.";

	/** The text of each paragraph in the dialog. */
	function paragraphs(dialog: HTMLElement): string[] {
		return [...dialog.querySelectorAll("p")].map((p) => p.textContent ?? "");
	}

	/** Every text in the dialog outside its feature lists, in order. */
	function textOutsideLists(dialog: HTMLElement): string[] {
		const walker = document.createTreeWalker(dialog, NodeFilter.SHOW_TEXT);
		const texts: string[] = [];
		for (let node = walker.nextNode(); node; node = walker.nextNode()) {
			const text = node.textContent?.trim() ?? "";
			if (text && !node.parentElement?.closest("ul")) texts.push(text);
		}
		return texts;
	}

	it.each([
		{
			who: "an active",
			from: "Starter",
			status: subscriberOn("starter"),
			card: "Growth",
			price: "$49/mo",
			difference: "+$34/mo",
		},
		{
			who: "an active",
			from: "Starter",
			status: subscriberOn("starter"),
			card: "Max",
			price: "$149/mo",
			difference: "+$134/mo",
		},
		{
			who: "an active",
			from: "Growth",
			status: subscriberOn("growth"),
			card: "Max",
			price: "$149/mo",
			difference: "+$100/mo",
		},
		{
			who: "a Stripe-trial",
			from: "Starter",
			status: stripeTrialOn("starter"),
			card: "Growth",
			price: "$49/mo",
			difference: "+$34/mo",
		},
		{
			who: "a Stripe-trial",
			from: "Growth",
			status: stripeTrialOn("growth"),
			card: "Max",
			price: "$149/mo",
			difference: "+$100/mo",
		},
	] as const)(
		"for $who $from subscriber, the $card upgrade dialog says only that the change is made in Stripe's billing portal, which shows the new price and when it is charged",
		async ({ status, card, price, difference }) => {
			const dialog = await openFromCard(status, card, "Upgrade");
			expect(paragraphs(dialog)).toEqual([DESCRIPTION, UPGRADE_NOTE]);
			expect(textOutsideLists(dialog)).toEqual([
				`Upgrade to ${card}`,
				DESCRIPTION,
				"New price",
				price,
				"Price difference",
				difference,
				"Features you gain",
				UPGRADE_NOTE,
				"Cancel",
				"Confirm Upgrade",
				"Close",
			]);
		},
	);

	it.each([
		{
			who: "an active",
			from: "Max",
			status: subscriberOn("max"),
			card: "Growth",
			price: "$49/mo",
			difference: "-$100/mo",
		},
		{
			who: "an active",
			from: "Max",
			status: subscriberOn("max"),
			card: "Starter",
			price: "$15/mo",
			difference: "-$134/mo",
		},
		{
			who: "an active",
			from: "Growth",
			status: subscriberOn("growth"),
			card: "Starter",
			price: "$15/mo",
			difference: "-$34/mo",
		},
		{
			who: "a Stripe-trial",
			from: "Growth",
			status: stripeTrialOn("growth"),
			card: "Starter",
			price: "$15/mo",
			difference: "-$34/mo",
		},
		{
			who: "a Stripe-trial",
			from: "Max",
			status: stripeTrialOn("max"),
			card: "Growth",
			price: "$49/mo",
			difference: "-$100/mo",
		},
	] as const)(
		"for $who $from subscriber, the $card downgrade dialog says only that the change is made in Stripe's billing portal, which shows when the change takes effect and any credit",
		async ({ status, card, price, difference }) => {
			const dialog = await openFromCard(status, card, "Downgrade");
			expect(paragraphs(dialog)).toEqual([DESCRIPTION, DOWNGRADE_NOTE]);
			expect(textOutsideLists(dialog)).toEqual([
				`Downgrade to ${card}`,
				DESCRIPTION,
				"New price",
				price,
				"Price difference",
				difference,
				"Features you lose",
				DOWNGRADE_NOTE,
				"Cancel",
				"Confirm Downgrade",
				"Close",
			]);
		},
	);

	it.each([
		{ kind: "upgrade", from: "starter", card: "Max", button: "Upgrade" },
		{ kind: "downgrade", from: "max", card: "Starter", button: "Downgrade" },
	] as const)(
		"sets text-pretty on the $kind dialog's description and note",
		async ({ from, card, button }) => {
			const dialog = await openFromCard(subscriberOn(from), card, button);
			const shown = dialog.querySelectorAll("p");
			expect(shown).toHaveLength(2);
			for (const paragraph of shown) {
				expect(paragraph).toHaveClass("text-pretty");
			}
		},
	);
});

describe("BillingPlansPage — the plan cards' feature lines", () => {
	// As on /pricing and in the dialog: each line's text sets text-pretty, so
	// the browser can move a word down rather than leave a very short last
	// line. Without it, in the owner shell's geometry, "Renewal reminders and
	// late-rent alerts by / email" ended in one word at 390px and "Rent
	// tracking with a monthly rent / roll" at 320px.
	it("sets text-pretty on every feature line of the three cards, which are each plan's config lines", () => {
		mockStatus(null);
		render(<BillingPlansPage />);
		for (const [card, plan] of [
			["Starter", "starter"],
			["Growth", "growth"],
			["Max", "max"],
		] as const) {
			const box = screen
				.getByRole("heading", { level: 3, name: card })
				.closest<HTMLElement>("[data-slot=card]");
			if (!box) throw new Error(`no ${card} card`);
			const lines = [...box.querySelectorAll("li > svg + span")];
			expect(lines.map((line) => line.textContent)).toEqual(
				getPricingPlan(plan)?.features.map((feature) => feature.name),
			);
			for (const line of lines) {
				expect(line, `${card}: ${line.textContent}`).toHaveClass("text-pretty");
			}
		}
	});
});

describe("BillingPlansPage — redirects only to Stripe", () => {
	const liveSubscriber = {
		subscriptionStatus: "active",
		stripeCustomerId: "cus_test",
		stripePriceId: "price_legacy_comp",
		currentPeriodEnd: "2026-06-15T12:00:00Z",
		cancelAtPeriodEnd: false,
	};
	const dbTrial = {
		subscriptionStatus: "trialing",
		stripeCustomerId: null,
		stripePriceId: null,
		currentPeriodEnd: null,
		cancelAtPeriodEnd: false,
	};

	it.each([
		"https://evil.com/portal",
		"https://billing.stripe.com.evil.com/p/session/x",
		"javascript:alert(document.cookie)",
	])(
		"does not navigate to a portal URL of %s, and toasts instead",
		async (url) => {
			const consoleError = expectConsole("error");
			hooks.createCustomerPortalSession.mockResolvedValue({ url });
			mockStatus(liveSubscriber);
			render(<BillingPlansPage />);

			await userEvent.click(
				screen.getByRole("button", { name: /manage subscription/i }),
			);

			expect(hooks.createCustomerPortalSession).toHaveBeenCalledTimes(1);
			expect(hooks.assign).not.toHaveBeenCalled();
			expect(hooks.toastError).toHaveBeenCalledTimes(1);
			// The DiagnosticError's text names code, so the toast shows generic copy.
			expect(hooks.toastError).not.toHaveBeenCalledWith(
				expect.stringContaining("stripeRedirectUrl"),
			);
			// The refusal is logged for the developer, with the reason.
			expect(consoleError).toHaveBeenCalledWith(
				"[mutation] Open billing portal failed",
				expect.objectContaining({
					error:
						"stripeRedirectUrl: refused a redirect URL that is not an https Stripe page",
				}),
			);
		},
	);

	it("does not navigate to a non-Stripe checkout URL, and toasts instead", async () => {
		const consoleError = expectConsole("error");
		hooks.createCheckoutSession.mockResolvedValue({
			url: "https://checkout.example.com/session",
		});
		mockStatus(dbTrial);
		render(<BillingPlansPage />);

		await userEvent.click(
			screen.getAllByRole("button", { name: /get started/i })[0] as HTMLElement,
		);
		await userEvent.click(
			await screen.findByRole("button", { name: /start subscription/i }),
		);

		expect(hooks.createCheckoutSession).toHaveBeenCalledTimes(1);
		expect(hooks.assign).not.toHaveBeenCalled();
		expect(hooks.toastError).toHaveBeenCalledTimes(1);
		expect(consoleError).toHaveBeenCalledWith(
			"[mutation] Start checkout failed",
			expect.objectContaining({
				error:
					"stripeRedirectUrl: refused a redirect URL that is not an https Stripe page",
			}),
		);
	});

	it("does not navigate when checkout returns no URL, and toasts instead", async () => {
		const consoleError = expectConsole("error");
		hooks.createCheckoutSession.mockResolvedValue({ url: "" });
		mockStatus(dbTrial);
		render(<BillingPlansPage />);

		await userEvent.click(
			screen.getAllByRole("button", { name: /get started/i })[0] as HTMLElement,
		);
		await userEvent.click(
			await screen.findByRole("button", { name: /start subscription/i }),
		);

		expect(hooks.assign).not.toHaveBeenCalled();
		expect(hooks.toastError).toHaveBeenCalledTimes(1);
		expect(consoleError).toHaveBeenCalledWith(
			"[mutation] Start checkout failed",
			expect.objectContaining({
				error: "stripeRedirectUrl: no redirect URL returned",
			}),
		);
	});
});
