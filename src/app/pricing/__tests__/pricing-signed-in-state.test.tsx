/**
 * /pricing's server-rendered sections around the plan cards: the trust row
 * under the cards and the bottom CTA. Signed in, a plan button opens Stripe
 * Checkout, which takes a card, so neither may promise a free or card-less
 * start; signed out they keep the no-card trial copy. The auth cookie decides,
 * as in the marketing navbar.
 *
 * @vitest-environment jsdom
 */
import { render, screen, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("#lib/supabase/cookie-name", () => ({
	SUPABASE_AUTH_COOKIE_NAME: "sb-test-project-auth-token",
}));
vi.mock("#components/layout/page-layout", () => ({
	PageLayout: ({ children }: { children: ReactNode }) => <>{children}</>,
}));
vi.mock("#components/seo/json-ld-script", () => ({
	JsonLdScript: () => null,
}));
vi.mock("#components/marketing/sticky-conversion-cta", () => ({
	StickyConversionCta: () => null,
}));
vi.mock("#components/marketing/lead-capture-modal", () => ({
	LeadCaptureModal: () => null,
}));
vi.mock("../_components/pricing-section", () => ({
	PricingSection: () => null,
}));
vi.mock("../pricing-content", async () => {
	const actual =
		await vi.importActual<typeof import("../pricing-content")>(
			"../pricing-content",
		);
	return {
		...actual,
		PricingFaqSection: () => null,
		PricingStatsGrid: () => null,
	};
});

import PricingPage from "../page";

const NO_CARD_OR_TRIAL = /no credit card|no card|free trial|start free/i;

/** The row of checks under the plan cards, found by its "Cancel anytime". */
function trustRow(): HTMLElement {
	const row = screen.getByText("Cancel anytime").parentElement;
	if (!row) throw new Error("no trust row");
	return row;
}

const CTA = /Start free|Choose a plan/;

/** The bottom CTA, the last of the page's two under these mocks. */
function bottomCta(): HTMLElement {
	const cta = [
		...screen.queryAllByRole("button", { name: CTA }),
		...screen.queryAllByRole("link", { name: CTA }),
	].at(-1);
	if (!cta) throw new Error("no bottom CTA");
	return cta;
}

/** The CTA under the page's H1, as whichever element it is. */
function heroCta(): HTMLElement {
	const heading = screen.getByRole("heading", { level: 1 });
	const hero = heading.parentElement;
	if (!hero) throw new Error("no hero");
	return within(hero).getByText(CTA);
}

afterEach(() => {
	document.cookie =
		"sb-test-project-auth-token=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/";
});

describe("/pricing copy around the plan cards", () => {
	it("signed out: the trust row and the bottom CTA keep the no-card trial", async () => {
		render(await PricingPage());
		expect(trustRow().textContent).toBe(
			"No credit card required14-day free trialCancel anytime",
		);
		expect(heroCta().tagName).toBe("BUTTON");
		expect(heroCta()).toHaveTextContent("Start free");
		expect(bottomCta()).toHaveTextContent("Start free — no card");
		// Opens the form; it used to scroll back up to the plans.
		expect(bottomCta().tagName).toBe("BUTTON");
	});

	it("signed in: the card line, Choose a plan, and no no-card or trial claim in either", async () => {
		document.cookie = "sb-test-project-auth-token=stub-token; path=/";
		render(await PricingPage());
		expect(trustRow().textContent).toBe("Checkout takes a cardCancel anytime");
		expect(trustRow().textContent).not.toMatch(NO_CARD_OR_TRIAL);
		expect(heroCta()).toHaveAttribute("href", "#plans");
		expect(heroCta().textContent).not.toMatch(NO_CARD_OR_TRIAL);
		expect(bottomCta()).toHaveTextContent("Choose a plan");
		expect(bottomCta().textContent).not.toMatch(NO_CARD_OR_TRIAL);
		expect(bottomCta()).toHaveAttribute("href", "#plans");
	});
});
