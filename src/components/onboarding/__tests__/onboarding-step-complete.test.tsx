/**
 * The wizard's last step hands on to the setup checklist's next step
 * (dashboard audit 2026-12-12).
 */
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { OnboardingStepComplete } from "../onboarding-step-complete";

describe("OnboardingStepComplete", () => {
	it("opens the new property's units when the wizard made one", async () => {
		const onDone = vi.fn();
		render(<OnboardingStepComplete onDone={onDone} propertyId="prop-1" />);

		const next = screen.getByRole("link", { name: "Add its units" });
		expect(next).toHaveAttribute("href", "/units/new?property=prop-1");
		// jsdom cannot load another document; the click's handler still runs.
		document.addEventListener("click", (event) => event.preventDefault(), {
			once: true,
		});
		await userEvent.click(next);
		expect(onDone).toHaveBeenCalledTimes(1);
	});

	it("opens the rent roll once there is a lease", () => {
		render(
			<OnboardingStepComplete
				onDone={vi.fn()}
				propertyId="prop-1"
				unitId="unit-1"
				hasLease
			/>,
		);
		expect(
			screen.getByRole("link", { name: "See your rent roll" }),
		).toHaveAttribute("href", "/rent-roll");
	});

	it("starts with a property when its step was skipped", () => {
		render(<OnboardingStepComplete onDone={vi.fn()} />);

		expect(
			screen.getByRole("link", { name: "Add a property" }),
		).toHaveAttribute("href", "/properties/new");
	});

	it("still lets the owner go to the dashboard", async () => {
		const onDone = vi.fn();
		render(<OnboardingStepComplete onDone={onDone} propertyId="prop-1" />);

		await userEvent.click(
			screen.getByRole("button", { name: "Go to Dashboard" }),
		);
		expect(onDone).toHaveBeenCalledTimes(1);
	});
});
