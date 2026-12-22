/**
 * The onboarding step indicator: one bar per form step, filled up to the
 * current one, on the form steps only. A step not reached is outlined, so
 * the two states never differ by a low-contrast fill alone (66.2-39 F).
 */

import { fireEvent, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { render } from "#test/utils/test-render";
import { OnboardingWizard } from "../onboarding-wizard";

vi.mock("../use-onboarding", () => ({
	useOnboarding: () => ({
		showWizard: true,
		isLoading: false,
		completeOnboarding: vi.fn(),
		skipOnboarding: vi.fn(),
	}),
}));

vi.mock("#hooks/api/use-property-mutations", () => ({
	useCreatePropertyMutation: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));

describe("onboarding step indicator", () => {
	it("shows no indicator on the welcome step", () => {
		render(<OnboardingWizard />);
		expect(screen.queryByRole("group", { name: "Setup progress" })).toBeNull();
	});

	it("fills the property step's bar and outlines the two after it", () => {
		render(<OnboardingWizard />);
		fireEvent.click(screen.getByRole("button", { name: "Get Started" }));
		const bars = [
			...screen.getByRole("group", { name: "Setup progress" }).children,
		];
		expect(bars.map((bar) => bar.getAttribute("title"))).toEqual([
			"Property",
			"Unit",
			"Tenant and lease",
		]);
		expect(bars.map((bar) => bar.classList.contains("bg-primary"))).toEqual([
			true,
			false,
			false,
		]);
		expect(bars[1]).toHaveClass("border", "border-muted-foreground");
	});
});
