/**
 * Both "Start free" buttons on the features page open the sign-up form in
 * place. They used to lead to the pricing page, where a visitor had to press
 * "Start free" a second time.
 *
 * @vitest-environment jsdom
 */
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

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

import FeaturesClient from "../features-client";

beforeEach(() => {
	// jsdom has no media playback; the hero's recording starts on screen.
	vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue();
});

afterEach(() => {
	document.cookie =
		"sb-test-project-auth-token=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/";
});

const locationOf = (element: HTMLElement) =>
	JSON.parse(element.getAttribute("data-track-props") ?? "{}").location;

describe("Start free on the features page", () => {
	it("opens the sign-up form from the top and the bottom of the page", async () => {
		const user = userEvent.setup();
		render(<FeaturesClient />);
		const buttons = screen.getAllByRole("button", {
			name: "Start free — no card",
		});
		expect(buttons.map(locationOf)).toEqual([
			"features-hero",
			"features-final",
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
		render(<FeaturesClient />);
		const links = screen.getAllByRole("link", { name: "Choose a plan" });
		expect(links.map((link) => link.getAttribute("href"))).toEqual([
			"/pricing",
			"/pricing",
		]);
		expect(screen.queryByRole("button", { name: /Start free/ })).toBeNull();
	});

	it("says in the lease section that e-signing waits for a plan", () => {
		render(<FeaturesClient />);
		expect(
			screen
				.getByRole("heading", { name: "Leases and e-signing" })
				.closest("section"),
		).toHaveTextContent("E-signing starts once you choose a plan.");
	});
});
