/**
 * Every "Start free" on the homepage, the site menu's included, opens the
 * sign-up form in place. They used to lead to the pricing page, where a visitor
 * had to press "Start free" a second time.
 *
 * @vitest-environment jsdom
 */
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("#lib/supabase/cookie-name", () => ({
	SUPABASE_AUTH_COOKIE_NAME: "sb-test-project-auth-token",
}));
vi.mock("#components/pricing/owner-subscribe-dialog", () => ({
	OwnerSubscribeDialog: ({
		open,
		onOpenChange,
	}: {
		open: boolean;
		onOpenChange: (open: boolean) => void;
	}) =>
		open ? (
			<div role="dialog" aria-label="Sign up">
				<button type="button" onClick={() => onOpenChange(false)}>
					Close form
				</button>
			</div>
		) : null,
}));

import MarketingHomePage from "#app/marketing-home";
import { NavbarMobileMenu } from "#components/layout/navbar/navbar-mobile-menu";
import { TrialSignupProvider } from "#components/pricing/trial-signup";

afterEach(() => {
	document.cookie =
		"sb-test-project-auth-token=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/";
});

const locationOf = (element: HTMLElement) =>
	JSON.parse(element.getAttribute("data-track-props") ?? "{}").location;

describe("Start free on the homepage", () => {
	it("opens the sign-up form from the menu, the hero and the last section", async () => {
		const user = userEvent.setup();
		render(<MarketingHomePage />);
		const buttons = screen.getAllByRole("button", { name: /^Start free/ });
		expect(buttons.map(locationOf)).toEqual([
			"navbar",
			"home-hero",
			"home-premium",
		]);
		for (const button of buttons) {
			await user.click(button);
			expect(
				await screen.findByRole("dialog", { name: "Sign up" }),
			).toBeInTheDocument();
			await user.click(screen.getByRole("button", { name: "Close form" }));
			expect(screen.queryByRole("dialog", { name: "Sign up" })).toBeNull();
		}
		expect(screen.queryByRole("link", { name: /Start free/ })).toBeNull();
	});

	it("leads a signed-in visitor to the plans", () => {
		document.cookie = "sb-test-project-auth-token=stub-token; path=/";
		render(<MarketingHomePage />);
		const links = screen.getAllByRole("link", { name: "Choose a plan" });
		expect(links.map((link) => link.getAttribute("href"))).toEqual([
			"/pricing",
			"/pricing",
		]);
		expect(screen.queryByRole("button", { name: /Start free/ })).toBeNull();
	});

	it("says e-signing waits for a plan, since the trial has none", () => {
		render(<MarketingHomePage />);
		expect(
			screen.getByText(/e-signature, included once you choose a plan/),
		).toBeInTheDocument();
		expect(screen.queryByText(/e-sign\w* on (any|every) plan/i)).toBeNull();
	});
});

describe("Start free in the phone menu", () => {
	const menu = (onClose: () => void) => (
		<NavbarMobileMenu
			isOpen
			onOpenChange={vi.fn()}
			onClose={onClose}
			navItems={[]}
			pathname="/"
			ctaText="Start free"
			ctaHref="/pricing"
			isAuthenticated={false}
		/>
	);

	it("closes the menu and opens the form where the page has one", async () => {
		const onClose = vi.fn();
		render(<TrialSignupProvider>{menu(onClose)}</TrialSignupProvider>);
		await userEvent.click(screen.getByRole("button", { name: "Start free" }));
		expect(onClose).toHaveBeenCalledOnce();
		expect(
			await screen.findByRole("dialog", { name: "Sign up", hidden: true }),
		).toBeInTheDocument();
	});

	it("links to the plans where it does not", () => {
		render(menu(vi.fn()));
		expect(screen.getByRole("link", { name: "Start free" })).toHaveAttribute(
			"href",
			"/pricing",
		);
	});
});
