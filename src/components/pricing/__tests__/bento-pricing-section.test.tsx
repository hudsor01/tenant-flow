/**
 * BentoPricingSection tests — Phase 7 CONS-10 regression pin, and the rent
 * lines on the plan cards.
 *
 * CONS-10 deleted the global "Save $X" badge from the billing-toggle bar
 * (it showed only Growth's $98 as if it were an all-plans figure). The
 * per-card savings line replaced it. This test locks the global badge's
 * removal so it cannot be re-added by accident.
 *
 * The cards render `src/config/pricing.ts` as /pricing does: Starter lists
 * rent tracking with the monthly rent roll and the in-app late-rent alert,
 * which every plan has, and Growth lists the renewal and late-rent emails
 * and the emailed late notice,
 * which Growth and Max have (Max is "Everything in Growth, plus:"). Each
 * card's lines that name email or an inbox are pinned as a closed set, which
 * needs no reminder words, and the email matcher picks out Growth's reminder
 * line among them. Each feature line sets `text-pretty`, so the browser can
 * move a word down rather than leave a very short last line: without it the
 * merged Growth email line ended in "email" alone at 768px.
 *
 * @vitest-environment jsdom
 */

import { render, screen, within } from "@testing-library/react";
import type { ComponentProps } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

vi.mock("@tanstack/react-query", () => ({
	useMutation: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));
vi.mock("#lib/supabase/client", () => ({
	createClient: () => ({
		auth: { getSession: async () => ({ data: { session: null } }) },
	}),
}));
vi.mock("#lib/stripe/stripe-client", () => ({
	createCheckoutSession: vi.fn(),
}));
vi.mock("#lib/security", () => ({
	checkoutRateLimiter: { canMakeRequest: () => true },
}));
vi.mock("#lib/frontend-logger", () => ({
	createLogger: () => ({ error: vi.fn(), info: vi.fn() }),
}));
vi.mock("sonner", () => ({
	toast: { loading: vi.fn(), error: vi.fn(), dismiss: vi.fn() },
}));
vi.mock("../owner-subscribe-dialog", () => ({
	OwnerSubscribeDialog: () => null,
}));
vi.mock("#lib/supabase/cookie-name", () => ({
	SUPABASE_AUTH_COOKIE_NAME: "sb-test-project-auth-token",
}));

import { PRICING_PLANS } from "#config/pricing";
import {
	namesEmail,
	namesReminderEmail,
} from "#test/utils/reminder-email-matcher";
import { BentoPricingSection as Section } from "../bento-pricing-section";
import { TrialSignupProvider } from "../trial-signup";

/** The section inside the page's sign-up provider, as /pricing mounts it. */
function BentoPricingSection(props: ComponentProps<typeof Section>) {
	return (
		<TrialSignupProvider>
			<Section {...props} />
		</TrialSignupProvider>
	);
}

/** A plan's card: the nearest box around its heading that holds its button. */
function planCard(name: string): HTMLElement {
	let box: HTMLElement | null = screen.getByRole("heading", {
		level: 3,
		name,
	});
	while (box && !box.querySelector("button")) box = box.parentElement;
	if (!box) throw new Error(`no ${name} card`);
	return box;
}

describe("BentoPricingSection", () => {
	it("renders exactly 3 per-card savings lines on yearly, none in the toggle bar (CONS-10)", () => {
		const { container } = render(
			<BentoPricingSection defaultBillingCycle="yearly" />,
		);
		// CONS-10 removed the misleading global "Save $X" badge from the
		// billing-toggle row in favor of one per-card savings paragraph.
		// Positive structural target: exactly 3 savings paragraphs render
		// (Starter $36, Growth $98, Max $298). This fails if any per-card
		// line goes missing (count drops below 3).
		const savingsLines = Array.from(
			container.querySelectorAll("p.text-success-text.font-semibold"),
		).filter((el) => /Save\s+\$[\d,]+\/year/.test(el.textContent ?? ""));
		expect(savingsLines).toHaveLength(3);
		expect(savingsLines.map((el) => el.textContent)).toEqual(
			expect.arrayContaining([
				expect.stringMatching(/Save\s+\$36\/year/),
				expect.stringMatching(/Save\s+\$98\/year/),
				expect.stringMatching(/Save\s+\$298\/year/),
			]),
		);
		// Negative target: the toggle-bar row must contain no savings text —
		// fails if a global badge is re-added there.
		const toggleRow = container
			.querySelector("#billing-toggle")
			?.closest("[data-slot=field]")?.parentElement;
		expect(toggleRow?.textContent).toContain("2 months free");
		expect(toggleRow?.textContent ?? "").not.toMatch(/Save\s+\$/);
	});

	it("renders the Monthly and Annual toggle labels", () => {
		render(<BentoPricingSection defaultBillingCycle="monthly" />);
		expect(screen.getByText("Monthly")).toBeInTheDocument();
		expect(screen.getByText("Annual")).toBeInTheDocument();
	});

	it("lists rent tracking with the monthly rent roll and in-app late-rent alerts on Starter, which Growth and Max build on", () => {
		render(<BentoPricingSection />);
		const starter = planCard("Starter");
		expect(
			within(starter).getByText("Rent tracking with a monthly rent roll"),
		).toBeInTheDocument();
		expect(
			within(starter).getByText("In-app late-rent alerts"),
		).toBeInTheDocument();
		expect(
			within(planCard("Growth")).getByText("Everything in Starter, plus:"),
		).toBeInTheDocument();
		expect(
			within(planCard("Max")).getByText("Everything in Growth, plus:"),
		).toBeInTheDocument();
	});

	it("lists the renewal and late-rent emails on Growth, which Max carries, and on no Starter line", () => {
		render(<BentoPricingSection />);
		const growth = planCard("Growth");
		expect(
			within(growth)
				.getAllByText(namesEmail)
				.map((line) => line.textContent),
		).toEqual([
			"Renewal, key date and late-rent reminders by email",
			"Late rent notices emailed to your tenants",
			"Priority email support",
		]);
		expect(
			within(growth)
				.getAllByText(namesReminderEmail)
				.map((line) => line.textContent),
		).toEqual([
			"Renewal, key date and late-rent reminders by email",
			"Late rent notices emailed to your tenants",
		]);
		const max = planCard("Max");
		expect(
			within(max).getByText("Everything in Growth, plus:"),
		).toBeInTheDocument();
		expect(within(max).queryAllByText(namesEmail)).toEqual([]);
		const starter = planCard("Starter");
		expect(
			within(starter).getByText("In-app late-rent alerts"),
		).toBeInTheDocument();
		expect(
			within(starter)
				.queryAllByText(namesEmail)
				.map((line) => line.textContent),
		).toEqual(["Email support"]);
	});

	it("sets text-pretty on every feature line of the three cards", () => {
		render(<BentoPricingSection />);
		for (const [name, key] of [
			["Starter", "STARTER"],
			["Growth", "GROWTH"],
			["Max", "TENANTFLOW_MAX"],
		] as const) {
			const lines = [...planCard(name).querySelectorAll("svg + span")];
			expect(lines.map((line) => line.textContent)).toEqual(
				PRICING_PLANS[key]?.features.map((feature) => feature.name),
			);
			for (const line of lines) {
				expect(line, `${name}: ${line.textContent}`).toHaveClass("text-pretty");
			}
		}
	});
});

// Signed in, every plan button opens Stripe Checkout, which takes a card:
// no line of the section may promise a free or card-less start.
describe("BentoPricingSection — copy by auth cookie", () => {
	afterEach(() => {
		document.cookie =
			"sb-test-project-auth-token=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/";
	});

	it("signed out: the no-card trial line, the Free plan, and four Start free buttons", () => {
		const { container } = render(<BentoPricingSection />);
		expect(container.textContent).toContain(
			"14-day free trial, no credit card",
		);
		expect(container.textContent).toContain(
			"Up to 3 properties and 3 units, for as long as you want",
		);
		expect(container.textContent).toContain(
			"When it ends, an account this size stays free, with no card.",
		);
		expect(screen.getAllByRole("button", { name: "Start free" })).toHaveLength(
			4,
		);
		expect(screen.queryByText(/takes a card/)).toBeNull();
	});

	it("signed in: Choose buttons, the card line, and no no-card or trial claim anywhere", () => {
		document.cookie = "sb-test-project-auth-token=stub-token; path=/";
		const { container } = render(<BentoPricingSection />);
		for (const name of ["Choose Starter", "Choose Growth", "Choose Max"]) {
			expect(screen.getByRole("button", { name })).toBeInTheDocument();
		}
		// The Free band has nothing to choose: only the plans have a button.
		expect(
			[
				...screen.queryAllByRole("button"),
				...screen.queryAllByRole("link"),
			].filter((el) => /start|choose|plans/i.test(el.textContent ?? "")),
		).toHaveLength(3);
		expect(container.textContent).toContain("Checkout takes a card");
		expect(container.textContent).toContain(
			"An account this size moves here by itself when its trial or plan ends.",
		);
		expect(container.textContent).not.toMatch(
			/no credit card|no card|free trial|start free/i,
		);
	});
});
