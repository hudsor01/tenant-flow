/**
 * PricingCardStandard component tests — Phase 7 CONS-09 / CONS-10 regression
 * pins plus the Phase 46 MKTUI-04 self-serve-checkout pin.
 *
 * Phase 7's CONS fixes shipped in source already; these tests lock the
 * price-row nowrap and the per-card annual-savings render. MKTUI-04 removed
 * the enterprise/contact-sales variant, so every standard card (including Max)
 * is self-serve checkout — the added pin proves Max reaches
 * createCheckoutSession with its configured Stripe price ID.
 *
 * @vitest-environment jsdom
 */

import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ComponentProps } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const {
	createCheckoutSessionMock,
	getSessionMock,
	assignMock,
	toastErrorMock,
} = vi.hoisted(() => ({
	createCheckoutSessionMock: vi.fn(),
	getSessionMock: vi.fn(),
	assignMock: vi.fn(),
	toastErrorMock: vi.fn(),
}));

vi.mock("@tanstack/react-query", () => ({
	useMutation: (opts: {
		mutationFn: (o?: {
			customerEmail?: string;
			tenant_id?: string;
		}) => Promise<unknown>;
		onError?: (error: Error) => void;
		onSettled?: () => void;
	}) => {
		// Like TanStack's: onError sees the failure, mutateAsync rethrows it and
		// mutate swallows it.
		const run = async (o?: { customerEmail?: string; tenant_id?: string }) => {
			try {
				return await opts.mutationFn(o);
			} catch (error) {
				opts.onError?.(error as Error);
				throw error;
			} finally {
				opts.onSettled?.();
			}
		};
		return {
			mutateAsync: run,
			mutate: (o?: { customerEmail?: string; tenant_id?: string }) => {
				run(o).catch(() => undefined);
			},
			isPending: false,
		};
	},
}));
vi.mock("#lib/supabase/client", () => ({
	createClient: () => ({
		auth: { getSession: getSessionMock },
	}),
}));
vi.mock("#lib/stripe/stripe-client", () => ({
	createCheckoutSession: createCheckoutSessionMock,
}));
vi.mock("#lib/security", () => ({
	checkoutRateLimiter: { canMakeRequest: () => true },
}));
vi.mock("#lib/frontend-logger", () => ({
	createLogger: () => ({ error: vi.fn(), info: vi.fn() }),
}));
vi.mock("sonner", () => ({
	toast: { loading: vi.fn(), error: toastErrorMock, dismiss: vi.fn() },
}));
vi.mock("../owner-subscribe-dialog", () => ({
	OwnerSubscribeDialog: ({ open }: { open: boolean }) =>
		open ? <div role="dialog" aria-label="Create your account" /> : null,
}));
// The copy reads the auth cookie the way the marketing navbar does; its test
// mocks the name the same way.
vi.mock("#lib/supabase/cookie-name", () => ({
	SUPABASE_AUTH_COOKIE_NAME: "sb-test-project-auth-token",
}));

function setAuthCookie() {
	document.cookie = "sb-test-project-auth-token=stub-token; path=/";
}

function clearAuthCookie() {
	document.cookie =
		"sb-test-project-auth-token=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/";
}

import { expectConsole } from "#test/utils/expect-console";
import { PricingCardStandard } from "../pricing-card-standard";

const originalLocation = window.location;

beforeEach(() => {
	getSessionMock.mockReset();
	getSessionMock.mockResolvedValue({ data: { session: null } });
	createCheckoutSessionMock.mockReset();
	assignMock.mockReset();
	toastErrorMock.mockReset();
	Object.defineProperty(window, "location", {
		configurable: true,
		writable: true,
		value: { href: "", assign: assignMock },
	});
});

afterEach(() => {
	clearAuthCookie();
	Object.defineProperty(window, "location", {
		configurable: true,
		writable: true,
		value: originalLocation,
	});
});

const starterPlan: ComponentProps<typeof PricingCardStandard>["plan"] = {
	id: "starter",
	name: "Starter",
	description: "Ideal for landlords with 1-5 rentals",
	audienceTagline: "Built for landlords with 1-5 rentals",
	price: { monthly: 19, yearly: 19 },
	annualTotal: 190,
	features: ["Document vault", "E-sign"],
	popular: false,
	stripeMonthlyPriceId: "price_test_starter_m",
	stripeAnnualPriceId: "price_test_starter_a",
};
const maxPlan: ComponentProps<typeof PricingCardStandard>["plan"] = {
	id: "max",
	name: "Max",
	description: "For large portfolios",
	audienceTagline: "Built for landlords with 15+ rentals",
	price: { monthly: 149, yearly: 149 },
	annualTotal: 1490,
	features: ["Document vault", "E-sign", "Priority support"],
	popular: false,
	stripeMonthlyPriceId: "price_test_max_m",
	stripeAnnualPriceId: "price_test_max_a",
};

describe("PricingCardStandard", () => {
	it("price-row container carries whitespace-nowrap (CONS-09)", () => {
		render(<PricingCardStandard plan={starterPlan} billingCycle="monthly" />);
		// Anchor on the price text rather than a class-soup selector so the
		// assertion survives layout refactors that add other flex wrappers.
		const priceRow = screen.getByText("$19").closest("div");
		expect(priceRow).toBeTruthy();
		expect(priceRow).toHaveClass("whitespace-nowrap");
	});

	it('renders "Save $38/year" for Starter on annual (CONS-10)', () => {
		render(<PricingCardStandard plan={starterPlan} billingCycle="yearly" />);
		expect(screen.getByText(/Save\s+\$38\/year/)).toBeInTheDocument();
	});

	it('renders "Save $298/year" for Max on annual (CONS-10)', () => {
		render(<PricingCardStandard plan={maxPlan} billingCycle="yearly" />);
		expect(screen.getByText(/Save\s+\$298\/year/)).toBeInTheDocument();
	});

	it("hides the savings line on monthly (CONS-10)", () => {
		render(<PricingCardStandard plan={starterPlan} billingCycle="monthly" />);
		// Match the savings shape specifically so the assertion verifies the
		// savings paragraph is gone, not just any incidental "/year" string.
		expect(screen.queryByText(/Save\s+\$\d/)).toBeNull();
	});

	it("savings line uses the text-success-text token (CONS-10)", () => {
		const { container } = render(
			<PricingCardStandard plan={starterPlan} billingCycle="yearly" />,
		);
		const savings = container.querySelector(".text-success-text.font-semibold");
		expect(savings).toBeTruthy();
		expect(savings?.textContent).toMatch(/Save\s+\$38\/year/);
	});

	it("Max card is self-serve — renders 'Start free', not 'Contact Sales' (MKTUI-04)", () => {
		render(<PricingCardStandard plan={maxPlan} billingCycle="monthly" />);
		expect(
			screen.getByRole("button", { name: /Start free/ }),
		).toBeInTheDocument();
		expect(screen.queryByText(/Contact Sales/)).toBeNull();
	});

	it("Max card CTA starts checkout with the configured price ID (MKTUI-04)", async () => {
		setAuthCookie();
		getSessionMock.mockResolvedValue({
			data: { session: { access_token: "token" } },
		});
		createCheckoutSessionMock.mockResolvedValue({
			url: "https://checkout.stripe.com/c/pay/cs_test_max",
		});
		const user = userEvent.setup();
		render(<PricingCardStandard plan={maxPlan} billingCycle="yearly" />);

		await user.click(screen.getByRole("button", { name: /Choose Max/ }));

		await waitFor(() =>
			expect(createCheckoutSessionMock).toHaveBeenCalledWith(
				expect.objectContaining({
					priceId: "price_test_max_a",
					planName: "Max",
				}),
			),
		);
		await waitFor(() =>
			expect(assignMock).toHaveBeenCalledWith(
				"https://checkout.stripe.com/c/pay/cs_test_max",
			),
		);
	});

	it.each([
		"https://checkout.example.com/session",
		"https://checkout.stripe.com.evil.com/c/pay/cs_test_max",
		"javascript:alert(document.cookie)",
	])(
		"does not navigate to the non-Stripe checkout URL %s, and toasts instead",
		async (url) => {
			const consoleError = expectConsole("error");
			setAuthCookie();
			getSessionMock.mockResolvedValue({
				data: { session: { access_token: "token" } },
			});
			createCheckoutSessionMock.mockResolvedValue({ url });
			const user = userEvent.setup();
			render(<PricingCardStandard plan={maxPlan} billingCycle="monthly" />);

			await user.click(screen.getByRole("button", { name: /Choose Max/ }));

			await waitFor(() => expect(toastErrorMock).toHaveBeenCalledTimes(1));
			expect(createCheckoutSessionMock).toHaveBeenCalledTimes(1);
			expect(assignMock).not.toHaveBeenCalled();
			expect(consoleError).toHaveBeenCalledTimes(1);
			expect(consoleError).toHaveBeenCalledWith(
				"[mutation] Start checkout failed",
				expect.objectContaining({
					action: "start_checkout",
					error:
						"stripeRedirectUrl: refused a redirect URL that is not an https Stripe page",
				}),
			);
		},
	);
});

// A signed-in click opens Stripe Checkout, which takes a card, so the card
// offers a free start only to signed-out visitors.
describe("PricingCardStandard — copy by auth cookie", () => {
	const NO_CARD_OR_TRIAL = /no credit card|no card|free trial|start free/i;

	it('signed out: "Start free"', () => {
		render(<PricingCardStandard plan={starterPlan} billingCycle="monthly" />);

		expect(
			screen.getByRole("button", { name: "Start free" }),
		).toBeInTheDocument();
		expect(screen.queryByRole("button", { name: /Choose/ })).toBeNull();
	});

	it.each([
		["Starter", starterPlan],
		["Max", maxPlan],
	] as const)(
		'signed in: "Choose %s", and no no-card or trial claim on the card',
		(planName, plan) => {
			setAuthCookie();
			const { container } = render(
				<PricingCardStandard plan={plan} billingCycle="monthly" />,
			);

			expect(
				screen.getByRole("button", { name: `Choose ${planName}` }),
			).toBeInTheDocument();
			expect(container.textContent).not.toMatch(NO_CARD_OR_TRIAL);
		},
	);

	it("the click runs the same handler in both states: the session, not the cookie, decides", async () => {
		const user = userEvent.setup();

		// Signed out: no cookie, no session, so the signup dialog opens.
		const signedOut = render(
			<PricingCardStandard plan={starterPlan} billingCycle="monthly" />,
		);
		await user.click(screen.getByRole("button", { name: "Start free" }));
		await screen.findByRole("dialog", { name: "Create your account" });
		expect(getSessionMock).toHaveBeenCalledTimes(1);
		expect(createCheckoutSessionMock).not.toHaveBeenCalled();
		signedOut.unmount();

		// A stale cookie with no session: still the dialog, never checkout.
		setAuthCookie();
		const stale = render(
			<PricingCardStandard plan={starterPlan} billingCycle="monthly" />,
		);
		await user.click(screen.getByRole("button", { name: "Choose Starter" }));
		await screen.findByRole("dialog", { name: "Create your account" });
		expect(getSessionMock).toHaveBeenCalledTimes(2);
		expect(createCheckoutSessionMock).not.toHaveBeenCalled();
		stale.unmount();

		// Signed in: cookie and session, so checkout starts.
		getSessionMock.mockResolvedValue({
			data: { session: { access_token: "token" } },
		});
		createCheckoutSessionMock.mockResolvedValue({
			url: "https://checkout.stripe.com/c/pay/cs_test_starter",
		});
		render(<PricingCardStandard plan={starterPlan} billingCycle="monthly" />);
		await user.click(screen.getByRole("button", { name: "Choose Starter" }));
		await waitFor(() =>
			expect(createCheckoutSessionMock).toHaveBeenCalledWith(
				expect.objectContaining({
					priceId: "price_test_starter_m",
					planName: "Starter",
				}),
			),
		);
		expect(getSessionMock).toHaveBeenCalledTimes(3);
		expect(screen.queryByRole("dialog")).toBeNull();
	});
});
