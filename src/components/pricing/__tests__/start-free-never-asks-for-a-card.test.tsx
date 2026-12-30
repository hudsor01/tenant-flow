/**
 * "Start free — no card" has to be true on every path from the button. A new
 * visitor gets the sign-up form. Someone who types an existing account into that
 * form is signed in by it, and goes to the app, not to Stripe Checkout, which
 * takes a card. A signed-in visitor, whose plan buttons do open Checkout, is not
 * shown the words at all.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { push, checkout } = vi.hoisted(() => ({
	push: vi.fn(),
	checkout: vi.fn(),
}));

vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("#lib/supabase/client", () => ({
	createClient: () => ({
		auth: { getSession: async () => ({ data: { session: null } }) },
	}),
}));
vi.mock("#lib/stripe/stripe-client", () => ({
	createCheckoutSession: checkout,
}));
vi.mock("#lib/supabase/cookie-name", () => ({
	SUPABASE_AUTH_COOKIE_NAME: "sb-test-project-auth-token",
}));
vi.mock("../owner-subscribe-dialog", () => ({
	OwnerSubscribeDialog: ({
		open,
		onComplete,
	}: {
		open: boolean;
		onComplete: (done: {
			email: string;
			requiresEmailConfirmation: boolean;
		}) => void;
	}) =>
		open
			? [true, false].map((requiresEmailConfirmation) => (
					<button
						key={String(requiresEmailConfirmation)}
						type="button"
						onClick={() =>
							onComplete({
								email: "sam@example.com",
								requiresEmailConfirmation,
							})
						}
					>
						{requiresEmailConfirmation ? "new account" : "existing account"}
					</button>
				))
			: null,
}));

import { QueryClientProvider } from "@tanstack/react-query";
import { StartFreeLabel } from "#components/marketing/start-free-label";
import { createTestQueryClient } from "#test/utils/test-render";
import { PricingCardFeatured } from "../pricing-card-featured";
import { PricingCardStandard } from "../pricing-card-standard";

const plan = {
	id: "growth",
	name: "Growth",
	description: "For more units",
	audienceTagline: "Up to 20 properties",
	price: { monthly: 49, yearly: 39 },
	annualTotal: 468,
	features: ["Rent roll"],
	popular: false,
	stripeMonthlyPriceId: "price_test_monthly",
	stripeAnnualPriceId: "price_test_yearly",
};

beforeEach(() => {
	push.mockReset();
	checkout.mockReset();
});
afterEach(() => {
	document.cookie =
		"sb-test-project-auth-token=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/";
});

describe.each([
	["featured", PricingCardFeatured],
	["standard", PricingCardStandard],
])("Start free on the %s plan card", (_name, Card) => {
	it.each([
		["new account", 0],
		["existing account", 1],
	])("%s: never opens Checkout", async (account, toDashboard) => {
		const user = userEvent.setup();
		render(
			<QueryClientProvider client={createTestQueryClient()}>
				<Card plan={plan} billingCycle="monthly" />
			</QueryClientProvider>,
		);
		await user.click(screen.getByRole("button", { name: "Start free" }));
		await user.click(await screen.findByRole("button", { name: account }));
		expect(checkout).not.toHaveBeenCalled();
		// A new account goes to "check your email", which the form itself opens.
		expect(push.mock.calls).toEqual(toDashboard ? [["/dashboard"]] : []);
	});
});

describe("StartFreeLabel", () => {
	it("says no card to a visitor, and not to someone signed in", () => {
		const { unmount } = render(<StartFreeLabel />);
		expect(screen.getByText("Start free — no card")).toBeInTheDocument();
		unmount();
		document.cookie = "sb-test-project-auth-token=stub-token; path=/";
		render(<StartFreeLabel />);
		expect(screen.getByText("Choose a plan")).toBeInTheDocument();
		expect(screen.queryByText(/no card/)).not.toBeInTheDocument();
	});

	it("is the only place the words are written", () => {
		const written = readdirSync("src", { recursive: true, encoding: "utf8" })
			.filter((file) => /\.tsx?$/.test(file) && !file.includes("__tests__"))
			.filter((file) =>
				/Start free — no card/i.test(readFileSync(join("src", file), "utf8")),
			);
		expect(written).toEqual(["components/marketing/start-free-label.tsx"]);
	});
});
