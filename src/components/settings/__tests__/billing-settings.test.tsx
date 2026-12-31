/**
 * Tests for BillingSettings empty-state branches.
 *
 * The component has 5 mutually-exclusive empty-state branches plus a loading
 * skeleton: active-with-plan, unknown-priceId (Sentry-logged), trialing-
 * without-priceId, resubscribe (7 statuses), and no-subscription. Each
 * branch is exercised below.
 */

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactElement } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const {
	captureMessageMock,
	useSubscriptionStatusMock,
	useUserMock,
	portalMutate,
	routerPush,
} = vi.hoisted(() => ({
	captureMessageMock: vi.fn(),
	useSubscriptionStatusMock: vi.fn(),
	useUserMock: vi.fn(),
	portalMutate: vi.fn(),
	routerPush: vi.fn(),
}));

vi.mock("@sentry/nextjs", () => ({
	captureMessage: captureMessageMock,
}));

vi.mock("next/navigation", () => ({
	useRouter: () => ({ push: routerPush, replace: vi.fn() }),
}));

vi.mock("#hooks/api/use-billing", () => ({
	useSubscriptionStatus: (...args: unknown[]) =>
		useSubscriptionStatusMock(...args),
	useBillingHistory: () => ({ data: [], isLoading: false }),
}));

vi.mock("#hooks/api/use-billing-mutations", () => ({
	useBillingPortalMutation: () => ({ mutate: portalMutate, isPending: false }),
}));

vi.mock("#hooks/api/use-auth", () => ({
	useUser: (...args: unknown[]) => useUserMock(...args),
}));

vi.mock("#components/settings/sections/subscription-cancel-section", () => ({
	SubscriptionCancelSection: () => null,
}));

vi.mock("#components/settings/sections/billing-history-section", () => ({
	BillingHistorySection: () => null,
}));

vi.mock("#components/ui/border-beam", () => ({
	BorderBeam: () => null,
}));

function renderWithProviders(ui: ReactElement) {
	const queryClient = new QueryClient({
		defaultOptions: { queries: { retry: false } },
	});
	return render(
		<QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>,
	);
}

async function getBillingSettings() {
	const mod = await import("../billing-settings");
	return mod.BillingSettings;
}

describe("BillingSettings empty-state branches", () => {
	beforeEach(() => {
		useSubscriptionStatusMock.mockReset();
		useUserMock.mockReset();
		portalMutate.mockReset();
		routerPush.mockReset();
		captureMessageMock.mockReset();
	});

	it("renders the active-with-plan branch (Growth)", async () => {
		useSubscriptionStatusMock.mockReturnValue({
			data: {
				subscriptionStatus: "active",
				stripePriceId: "price_1TVTaIP3WCR53SdoqnUe1Inv",
				currentPeriodEnd: "2026-06-01T00:00:00.000Z",
				stripeCustomerId: "cus_growth",
				cancelAtPeriodEnd: false,
				trialEndsAt: null,
			},
			isLoading: false,
		});
		useUserMock.mockReturnValue({
			data: { stripe_customer_id: "cus_growth" },
		});

		const BillingSettings = await getBillingSettings();
		renderWithProviders(<BillingSettings />);

		expect(screen.getByText("Growth")).toBeInTheDocument();
		expect(screen.getByText("$49")).toBeInTheDocument();
		expect(screen.getByText(/Up to 100 units/)).toBeInTheDocument();
		expect(
			screen.getByRole("button", { name: "Manage Plan" }),
		).toBeInTheDocument();
	});

	// 66.2-39 fix round 4, Part 8n: a trial's period ends with the trial,
	// where Stripe bills the plan only with a payment method on file and
	// cancels it without one, so the date is labelled as the trial's end.
	it.each([
		["active", /^Next billing date: /],
		["trialing", /^Trial ends: /],
	] as const)("labels a %s plan's period end", async (status, label) => {
		useSubscriptionStatusMock.mockReturnValue({
			data: {
				subscriptionStatus: status,
				stripePriceId: "price_1TVTaIP3WCR53SdoqnUe1Inv",
				currentPeriodEnd: "2026-06-01T00:00:00.000Z",
				stripeCustomerId: "cus_growth",
				cancelAtPeriodEnd: false,
				trialEndsAt: null,
			},
			isLoading: false,
		});
		useUserMock.mockReturnValue({
			data: { stripe_customer_id: "cus_growth" },
		});

		const BillingSettings = await getBillingSettings();
		renderWithProviders(<BillingSettings />);

		expect(screen.getByText(label)).toBeInTheDocument();
		if (status === "trialing") {
			expect(screen.queryByText(/Next billing date/)).not.toBeInTheDocument();
		}
	});

	// Someone who paid once keeps a Stripe customer, but the portal has no
	// subscription of theirs to manage.
	it("names the Free plan and its limits, and leads to the plans, not the portal", async () => {
		useSubscriptionStatusMock.mockReturnValue({
			data: {
				subscriptionStatus: "free",
				stripePriceId: null,
				currentPeriodEnd: null,
				stripeCustomerId: "cus_once_paid",
				cancelAtPeriodEnd: false,
				trialEndsAt: "2026-06-01T00:00:00.000Z",
			},
			isLoading: false,
		});
		useUserMock.mockReturnValue({
			data: { stripe_customer_id: "cus_once_paid" },
		});

		const BillingSettings = await getBillingSettings();
		renderWithProviders(<BillingSettings />);

		expect(screen.getAllByText("Free")).toHaveLength(1);
		expect(
			screen.getByText(/Up to 3 properties and 3 units/),
		).toBeInTheDocument();
		expect(screen.queryByText(/Resubscribe|expired/)).not.toBeInTheDocument();
		await userEvent.click(
			screen.getByRole("button", { name: "Choose a Plan" }),
		);
		expect(routerPush).toHaveBeenCalledWith("/billing/plans");
		expect(portalMutate).not.toHaveBeenCalled();
	});

	it("renders the trialing-without-priceId branch with Choose a plan link", async () => {
		useSubscriptionStatusMock.mockReturnValue({
			data: {
				subscriptionStatus: "trialing",
				stripePriceId: null,
				currentPeriodEnd: null,
				stripeCustomerId: null,
				cancelAtPeriodEnd: false,
				trialEndsAt: "2026-06-01T00:00:00.000Z",
			},
			isLoading: false,
		});
		useUserMock.mockReturnValue({ data: { stripe_customer_id: null } });

		const BillingSettings = await getBillingSettings();
		renderWithProviders(<BillingSettings />);

		expect(screen.getByText("Free trial")).toBeInTheDocument();
		expect(screen.getByText("Trial")).toBeInTheDocument();
		// expire_trials() only sets subscription_status to 'expired': the account
		// and its records stay, so the note no longer says choosing a plan keeps
		// the account (66.2-39 fix round 4, Part 8i).
		expect(screen.getByText(/Your trial is active/).textContent).toBe(
			"Your trial is active. When it ends, up to 3 properties and 3 units stay free. Choose a plan for more, or for lease e-sign and email reminders.",
		);
		expect(screen.getByRole("link", { name: /Choose a plan/ })).toHaveAttribute(
			"href",
			"/billing/plans",
		);
		expect(
			screen.getByRole("button", { name: "Choose a Plan" }),
		).toBeInTheDocument();
	});

	it("renders the trialing-with-unknown-priceId branch (no copy gap)", async () => {
		// Cycle-1 P2 regression guard: prior to this fix, a trialing user with
		// an unknown stripePriceId fell through to no helper copy (the trialing
		// branch required `!stripePriceId`, the unified branch required
		// `status === "active"`). Both now widen to cover this state.
		useSubscriptionStatusMock.mockReturnValue({
			data: {
				subscriptionStatus: "trialing",
				stripePriceId: "price_1LegacyTrialingFoo",
				currentPeriodEnd: "2026-06-01T00:00:00.000Z",
				stripeCustomerId: "cus_legacy_trial",
				cancelAtPeriodEnd: false,
				trialEndsAt: "2026-06-01T00:00:00.000Z",
			},
			isLoading: false,
		});
		useUserMock.mockReturnValue({
			data: { stripe_customer_id: "cus_legacy_trial" },
		});

		const BillingSettings = await getBillingSettings();
		renderWithProviders(<BillingSettings />);

		expect(screen.getByText("Free trial")).toBeInTheDocument();
		expect(screen.getByText("Trial")).toBeInTheDocument();
		expect(screen.getByText(/Your trial is active/)).toBeInTheDocument();
	});

	it("renders the unknown-priceId branch and logs the unrecoverable state to Sentry", async () => {
		useSubscriptionStatusMock.mockReturnValue({
			data: {
				subscriptionStatus: "active",
				stripePriceId: "price_1LegacyBeta00",
				currentPeriodEnd: "2026-06-01T00:00:00.000Z",
				stripeCustomerId: "cus_legacy",
				cancelAtPeriodEnd: false,
				trialEndsAt: null,
			},
			isLoading: false,
		});
		useUserMock.mockReturnValue({
			data: { stripe_customer_id: "cus_legacy" },
		});

		const BillingSettings = await getBillingSettings();
		renderWithProviders(<BillingSettings />);

		expect(screen.getByText("Active subscription")).toBeInTheDocument();
		expect(screen.getByText("Active")).toBeInTheDocument();
		expect(
			screen.getByText(/Plan details will sync shortly/),
		).toBeInTheDocument();
		expect(
			screen.getByRole("link", { name: /Contact support/ }),
		).toHaveAttribute("href", "/contact");

		expect(captureMessageMock).toHaveBeenCalledWith(
			"BillingSettings: planIdentifier did not match any PRICING_PLANS entry",
			expect.objectContaining({
				level: "warning",
				tags: { component: "BillingSettings" },
				extra: {
					planIdentifier: "price_1LegacyBeta00",
					subscriptionStatus: "active",
				},
			}),
		);
	});

	const RESUBSCRIBE_CASES = [
		{ status: "unpaid", badge: "Unpaid", copy: /Your subscription is unpaid/ },
		{
			status: "canceled",
			badge: "Canceled",
			copy: /Your subscription is canceled/,
		},
		{
			status: "incomplete",
			badge: "Incomplete",
			copy: /Your subscription is incomplete/,
		},
		{
			status: "incomplete_expired",
			badge: "Expired",
			copy: /Your subscription is expired/,
		},
		{ status: "paused", badge: "Paused", copy: /Your subscription is paused/ },
		{
			status: "expired",
			badge: "Trial Expired",
			copy: /Your trial has expired/,
		},
	] as const;

	it.each(RESUBSCRIBE_CASES)(
		"renders the resubscribe branch for $status subscriptions",
		async ({ status, badge, copy }) => {
			useSubscriptionStatusMock.mockReturnValue({
				data: {
					subscriptionStatus: status,
					stripePriceId: "price_1TVTaIP3WCR53SdoqnUe1Inv",
					currentPeriodEnd: null,
					stripeCustomerId: `cus_${status}`,
					cancelAtPeriodEnd: false,
					trialEndsAt: null,
				},
				isLoading: false,
			});
			useUserMock.mockReturnValue({
				data: { stripe_customer_id: `cus_${status}` },
			});

			const BillingSettings = await getBillingSettings();
			renderWithProviders(<BillingSettings />);

			expect(screen.getByText(badge)).toBeInTheDocument();
			expect(screen.getByText(copy)).toBeInTheDocument();
			expect(screen.getByRole("link", { name: "Resubscribe" })).toHaveAttribute(
				"href",
				"/billing/plans",
			);
		},
	);

	// The proxy admits past_due through Stripe's retries: it read "Resubscribe
	// to restore access" to an owner who had access (66.2-39 fix round 4,
	// Part 8l).
	it("renders the past_due branch: keep access by updating the payment method", async () => {
		useSubscriptionStatusMock.mockReturnValue({
			data: {
				subscriptionStatus: "past_due",
				stripePriceId: "price_1TVTaIP3WCR53SdoqnUe1Inv",
				currentPeriodEnd: null,
				stripeCustomerId: "cus_past_due",
				cancelAtPeriodEnd: false,
				trialEndsAt: null,
			},
			isLoading: false,
		});
		useUserMock.mockReturnValue({
			data: { stripe_customer_id: "cus_past_due" },
		});

		const BillingSettings = await getBillingSettings();
		renderWithProviders(<BillingSettings />);

		expect(screen.getByText("Past Due")).toBeInTheDocument();
		expect(
			screen.getByText(
				"Your payment is past due. Update your payment method to keep access.",
			),
		).toBeInTheDocument();
		expect(screen.queryByText(/restore access/)).toBeNull();
		expect(screen.queryByRole("link", { name: "Resubscribe" })).toBeNull();
		expect(
			screen.getByRole("button", { name: "Manage Plan" }),
		).toBeInTheDocument();
	});

	it("renders the no-subscription branch (other pages need a plan)", async () => {
		useSubscriptionStatusMock.mockReturnValue({
			data: {
				subscriptionStatus: null,
				stripePriceId: null,
				currentPeriodEnd: null,
				stripeCustomerId: null,
				cancelAtPeriodEnd: false,
				trialEndsAt: null,
			},
			isLoading: false,
		});
		useUserMock.mockReturnValue({ data: { stripe_customer_id: null } });

		const BillingSettings = await getBillingSettings();
		renderWithProviders(<BillingSettings />);

		expect(screen.getByText("No plan")).toBeInTheDocument();
		expect(screen.getByText("No Subscription")).toBeInTheDocument();
		expect(
			screen.getByText("Other pages need an active plan."),
		).toBeInTheDocument();
		expect(
			screen.getByRole("button", { name: "Choose a Plan" }),
		).toBeInTheDocument();
	});

	it("shows loading skeleton while subscription status is fetching", async () => {
		useSubscriptionStatusMock.mockReturnValue({
			data: undefined,
			isLoading: true,
		});
		useUserMock.mockReturnValue({ data: null });

		const BillingSettings = await getBillingSettings();
		const { container } = renderWithProviders(<BillingSettings />);

		const skeletons = container.querySelectorAll('[data-slot="skeleton"]');
		expect(skeletons.length).toBeGreaterThanOrEqual(3);
		expect(
			screen.queryByText(/Billing & Subscription/),
		).not.toBeInTheDocument();
		expect(screen.queryByText("Current Plan")).not.toBeInTheDocument();
	});

	it("renders the auth-error branch with a Sign in again link", async () => {
		// Battle-test Session 6 P2: when useSubscriptionStatus throws an
		// auth error, the plan card must NOT silently fall through to
		// "No plan" — it must surface the auth failure with a recovery path.
		useSubscriptionStatusMock.mockReturnValue({
			data: undefined,
			isLoading: false,
			isError: true,
			error: new Error("Not authenticated"),
			refetch: vi.fn(),
		});
		useUserMock.mockReturnValue({ data: undefined });

		const BillingSettings = await getBillingSettings();
		renderWithProviders(<BillingSettings />);

		expect(
			screen.getByText(/Your session appears to have expired/),
		).toBeInTheDocument();
		expect(screen.getByRole("link", { name: /Sign in again/ })).toHaveAttribute(
			"href",
			"/login?redirect=%2Fsettings%3Ftab%3Dbilling",
		);
		// "No plan" empty-state must NOT render alongside the error.
		expect(screen.queryByText("No plan")).not.toBeInTheDocument();
		expect(
			screen.queryByText("Other pages need an active plan."),
		).not.toBeInTheDocument();
	});

	it("renders the generic-error branch with a working Retry button", async () => {
		const refetchMock = vi.fn();
		useSubscriptionStatusMock.mockReturnValue({
			data: undefined,
			isLoading: false,
			isError: true,
			error: new Error("PGRST116: network failure"),
			refetch: refetchMock,
		});
		useUserMock.mockReturnValue({ data: undefined });

		const BillingSettings = await getBillingSettings();
		renderWithProviders(<BillingSettings />);

		expect(
			screen.getByText(/Subscription details unavailable/),
		).toBeInTheDocument();
		const retry = screen.getByRole("button", { name: /Retry/ });
		expect(retry).toBeInTheDocument();
		retry.click();
		expect(refetchMock).toHaveBeenCalledTimes(1);
		expect(
			screen.getByRole("link", { name: /contact support/ }),
		).toHaveAttribute("href", "/contact");
	});

	it("classifies non-Error thrown values via String() coercion", async () => {
		// Defensive: TanStack Query can hold any thrown value, not just
		// Error instances. The regex runs against String(statusError).
		useSubscriptionStatusMock.mockReturnValue({
			data: undefined,
			isLoading: false,
			isError: true,
			error: "JWT expired",
			refetch: vi.fn(),
		});
		useUserMock.mockReturnValue({ data: undefined });

		const BillingSettings = await getBillingSettings();
		renderWithProviders(<BillingSettings />);

		// "JWT expired" matches the auth-error regex even as a raw string.
		expect(
			screen.getByText(/Your session appears to have expired/),
		).toBeInTheDocument();
	});
});

// Main session, Part 8m: the plan title names the plan whenever the plan is
// known, whatever the status, and the badge beside it states the status. It
// counted only `active` and `trialing` as having a plan, so a past_due owner
// on Growth read "No plan". "No plan" is only for an owner who has none: no
// subscription, or one that has ended.
describe("BillingSettings plan title", () => {
	const GROWTH_PRICE = "price_1TVTaIP3WCR53SdoqnUe1Inv";
	const STATUSES = [
		{ status: "active", badge: "Active", none: "Active subscription" },
		{ status: "trialing", badge: "Trial", none: "Free trial" },
		{ status: "past_due", badge: "Past Due", none: "Your subscription" },
		{ status: "unpaid", badge: "Unpaid", none: "Your subscription" },
		{ status: "paused", badge: "Paused", none: "Your subscription" },
		{ status: "incomplete", badge: "Incomplete", none: "Your subscription" },
		{ status: "canceled", badge: "Canceled", none: "No plan" },
		{ status: "incomplete_expired", badge: "Expired", none: "No plan" },
		{ status: "expired", badge: "Trial Expired", none: "No plan" },
		{ status: null, badge: "No Subscription", none: "No plan" },
	] as const;

	beforeEach(() => {
		useSubscriptionStatusMock.mockReset();
		useUserMock.mockReset();
		captureMessageMock.mockReset();
		useUserMock.mockReturnValue({ data: { stripe_customer_id: "cus_title" } });
	});

	async function titleAndBadge(
		status: (typeof STATUSES)[number]["status"],
		stripePriceId: string | null,
	) {
		useSubscriptionStatusMock.mockReturnValue({
			data: {
				subscriptionStatus: status,
				stripePriceId,
				currentPeriodEnd: "2026-12-01T00:00:00.000Z",
				stripeCustomerId: "cus_title",
				cancelAtPeriodEnd: false,
				trialEndsAt: null,
			},
			isLoading: false,
		});
		const BillingSettings = await getBillingSettings();
		renderWithProviders(<BillingSettings />);
		const card = screen
			.getByRole("heading", { name: "Current Plan" })
			.closest("section") as HTMLElement;
		const title = within(card).getByRole("heading", { level: 4 });
		return {
			title: title.textContent,
			row: title.parentElement as HTMLElement,
		};
	}

	it.each(STATUSES)(
		"$status with a known plan: the plan's name, the status beside it",
		async ({ status, badge }) => {
			const { title, row } = await titleAndBadge(status, GROWTH_PRICE);
			expect(title).toBe("Growth");
			expect(within(row).getByText(badge)).toBeInTheDocument();
		},
	);

	// Measured on the served build (Part 8m): "Your subscription" beside the
	// "Incomplete" badge held the row on one line, and Manage Plan ran to
	// 335.3px at 320 and 328. The badge wraps under the title instead.
	it("lets the badge wrap under a long title, so the row never pushes the buttons out", async () => {
		const { row } = await titleAndBadge("incomplete", null);
		expect(row.className.split(/\s+/)).toEqual(
			expect.arrayContaining(["flex", "flex-wrap", "items-center"]),
		);
	});

	it.each(STATUSES)(
		"$status with no known plan: $none",
		async ({ status, badge, none }) => {
			const { title, row } = await titleAndBadge(status, null);
			expect(title).toBe(none);
			expect(within(row).getByText(badge)).toBeInTheDocument();
		},
	);
});
