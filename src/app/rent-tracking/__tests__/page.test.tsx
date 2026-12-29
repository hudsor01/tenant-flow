/**
 * The ad's landing page: it repeats the ad's headline, takes every price and
 * limit from the plan configuration, opens the sign-up form in place, and
 * stays out of search.
 */
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import RentTrackingPage, { metadata } from "#app/rent-tracking/page";
import { PRICING_PLANS } from "#config/pricing";
import { isMetaPixelPath } from "#lib/analytics/meta-pixel";
import {
	matchesAnyRoutePrefix,
	PRIVATE_ROUTE_PREFIXES,
} from "#lib/routes/private-routes";
import { render } from "#test/utils/test-render";

describe("/rent-tracking", () => {
	// The recording plays once on screen; jsdom has no playback.
	beforeEach(() => {
		vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue();
	});
	afterEach(() => {
		vi.restoreAllMocks();
	});

	it("opens with the ad's headline", () => {
		render(<RentTrackingPage />);
		expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(
			"See who paid and who's late.",
		);
	});

	it("lists each paid plan at its configured prices", () => {
		render(<RentTrackingPage />);
		for (const id of ["STARTER", "GROWTH", "TENANTFLOW_MAX"]) {
			const plan = PRICING_PLANS[id];
			if (!plan) throw new Error(`no ${id} plan`);
			const row = screen
				.getByRole("heading", { level: 3, name: plan.name })
				.closest("li");
			if (!row) throw new Error(`no ${plan.name} row`);
			const text = (row.textContent ?? "").replace(/,/g, "");
			expect(text).toContain(`$${plan.price.monthly}/`);
			expect(text).toContain(`$${plan.price.annual}/`);
		}
	});

	it("opens the sign-up form without leaving the page", async () => {
		const user = userEvent.setup();
		render(<RentTrackingPage />);
		const [hero] = screen.getAllByRole("button", { name: "Start free trial" });
		if (!hero) throw new Error("no trial button");
		expect(hero).toHaveAttribute(
			"data-track-props",
			JSON.stringify({ location: "rent-landing-hero" }),
		);
		await user.click(hero);
		const dialog = await screen.findByRole("dialog");
		expect(within(dialog).getByLabelText(/email/i)).toBeInTheDocument();
	});

	it("is public, measured, and not indexed", () => {
		expect(
			matchesAnyRoutePrefix("/rent-tracking", PRIVATE_ROUTE_PREFIXES),
		).toBe(false);
		expect(matchesAnyRoutePrefix("/rent-roll", PRIVATE_ROUTE_PREFIXES)).toBe(
			true,
		);
		expect(isMetaPixelPath("/rent-tracking")).toBe(true);
		expect(metadata.robots).toBe("noindex, follow");
	});
});
