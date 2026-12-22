/**
 * The owner tour opens only once the page has loaded (66.5 review cycle 5).
 * A reload restores the page's scroll at load; a restore after the tour had
 * opened moved the first step's target, which the tour scrolls into view as
 * it opens, back off screen, and the step sat 250px above the top edge (the
 * owner-axe pointer check in tests/e2e/tests/owner/app-shell-sidebar.spec.ts).
 */
import { act, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("#components/ui/sidebar", () => ({
	useSidebar: () => ({ isMobile: false, state: "expanded" }),
}));

vi.mock("#hooks/api/use-tour-progress", () => ({
	getTourProgress: vi.fn().mockResolvedValue({ status: "not_started" }),
	updateTourProgress: vi.fn().mockResolvedValue(undefined),
}));

interface StubProps {
	children?: ReactNode;
	open?: boolean;
}

vi.mock("#components/ui/tour", () => {
	const Passthrough = ({ children }: StubProps) => <>{children}</>;
	const Nothing = (_props: StubProps) => null;
	return {
		Tour: ({ children, open }: StubProps) => (
			<div data-testid="tour" data-open={String(open)}>
				{children}
			</div>
		),
		TourPortal: Passthrough,
		TourHeader: Passthrough,
		TourFooter: Passthrough,
		TourStep: Passthrough,
		TourTitle: Passthrough,
		TourDescription: Passthrough,
		TourClose: Nothing,
		TourArrow: Nothing,
		TourSpotlight: Nothing,
		TourSkip: Nothing,
		TourPrev: Nothing,
		TourNext: Nothing,
		TourStepCounter: Nothing,
	};
});

import { OwnerOnboardingTour } from "../owner-onboarding-tour";

const page = { readyState: "complete" as DocumentReadyState };

describe("OwnerOnboardingTour waits for the page's load (66.5 review cycle 5)", () => {
	beforeEach(() => {
		vi.useFakeTimers();
		Object.defineProperty(document, "readyState", {
			configurable: true,
			get: () => page.readyState,
		});
		const trends = document.createElement("div");
		trends.setAttribute("data-tour", "trends-section");
		trends.id = "trends-ready";
		document.body.append(trends);
	});

	afterEach(() => {
		vi.useRealTimers();
		// Drop the own property: the prototype's getter answers again.
		Reflect.deleteProperty(document, "readyState");
		document.getElementById("trends-ready")?.remove();
	});

	it("stays closed while the page is still loading, though its target is there, then opens", async () => {
		page.readyState = "interactive";
		render(<OwnerOnboardingTour />);

		// Ten retries (500 ms apart) with the trends row in place.
		await act(async () => {
			await vi.advanceTimersByTimeAsync(5000);
		});
		expect(screen.getByTestId("tour")).toHaveAttribute("data-open", "false");

		page.readyState = "complete";
		// The next retry (at most 500 ms), then the 1 s start delay.
		await act(async () => {
			await vi.advanceTimersByTimeAsync(1500);
		});
		expect(screen.getByTestId("tour")).toHaveAttribute("data-open", "true");
	});

	it("opens after the start delay when the page has already loaded", async () => {
		page.readyState = "complete";
		render(<OwnerOnboardingTour />);
		await act(async () => {
			await vi.advanceTimersByTimeAsync(1000);
		});
		expect(screen.getByTestId("tour")).toHaveAttribute("data-open", "true");
	});

	it("waits for the setup wizard to close, however long it takes", async () => {
		page.readyState = "complete";
		const dialog = document.createElement("div");
		dialog.setAttribute("data-slot", "dialog-content");
		document.body.append(dialog);
		// A new owner's dashboard is empty until setup saves a property.
		const trends = document.getElementById("trends-ready");
		trends?.remove();
		render(<OwnerOnboardingTour />);

		// Longer than the 30 retries the tour allows a slow dashboard.
		await act(async () => {
			await vi.advanceTimersByTimeAsync(60_000);
		});
		if (trends) document.body.append(trends);
		await act(async () => {
			await vi.advanceTimersByTimeAsync(5000);
		});
		expect(screen.getByTestId("tour")).toHaveAttribute("data-open", "false");

		dialog.remove();
		await act(async () => {
			await vi.advanceTimersByTimeAsync(1500);
		});
		expect(screen.getByTestId("tour")).toHaveAttribute("data-open", "true");
	});

	it("holds back when a dialog opens during its start delay", async () => {
		page.readyState = "complete";
		render(<OwnerOnboardingTour />);
		await act(async () => {
			await vi.advanceTimersByTimeAsync(500);
		});
		const dialog = document.createElement("div");
		dialog.setAttribute("data-slot", "dialog-content");
		document.body.append(dialog);
		await act(async () => {
			await vi.advanceTimersByTimeAsync(3000);
		});
		expect(screen.getByTestId("tour")).toHaveAttribute("data-open", "false");

		dialog.remove();
		await act(async () => {
			await vi.advanceTimersByTimeAsync(1500);
		});
		expect(screen.getByTestId("tour")).toHaveAttribute("data-open", "true");
	});
});
