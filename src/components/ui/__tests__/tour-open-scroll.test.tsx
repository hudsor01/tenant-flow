/**
 * A tour that opens after it has mounted (closed at mount, then opened, as the
 * owner tour is) brings the step it opens on into view (66.5 review cycle 5,
 * a divergence from DiceUI, which scrolls only on an uncontrolled step
 * change). A page opened scrolled down, as a reload restores it, left the
 * owner tour's first target above the viewport, and the step, kept touching
 * it, sat 250px above the top edge at 1280x800 and 1280x720 (the owner-axe
 * pointer check in tests/e2e/tests/owner/app-shell-sidebar.spec.ts). A tour
 * open at its first render does not scroll: its steps register in the commit
 * after the effect that would.
 *
 * jsdom has no layout: each test gives the target the rect a browser would
 * and records the window.scrollTo the tour asks for.
 */
import { render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	Tour,
	TourDescription,
	TourHeader,
	TourPortal,
	TourStep,
	TourTitle,
} from "#components/ui/tour";

const scrollTo = vi.fn();

function targetAt(top: number, height = 120): HTMLElement {
	const target = document.createElement("div");
	target.id = "tour-target";
	target.textContent = "target";
	target.getBoundingClientRect = () => ({
		x: 0,
		y: top,
		top,
		bottom: top + height,
		left: 0,
		right: 400,
		width: 400,
		height,
		toJSON: () => ({}),
	});
	document.body.replaceChildren(target);
	return target;
}

function tour(open: boolean, autoScroll = true) {
	return (
		<Tour open={open} value={0} autoScroll={autoScroll} scrollBehavior="auto">
			<TourPortal>
				<TourStep target="#tour-target">
					<TourHeader>
						<TourTitle>First step</TourTitle>
						<TourDescription>Body copy</TourDescription>
					</TourHeader>
				</TourStep>
			</TourPortal>
		</Tour>
	);
}

describe("Tour opened after mount scrolls its step into view (66.5 review cycle 5)", () => {
	beforeEach(() => {
		scrollTo.mockClear();
		vi.spyOn(window, "scrollTo").mockImplementation(scrollTo);
		// The page sits 900px down, as a reload restores it.
		Object.defineProperty(window, "scrollY", {
			value: 900,
			configurable: true,
		});
	});

	afterEach(() => {
		vi.restoreAllMocks();
		Object.defineProperty(window, "scrollY", { value: 0, configurable: true });
		document.getElementById("tour-target")?.remove();
	});

	it("scrolls a target above the viewport to the scroll offset when the tour opens", () => {
		targetAt(-400);
		const { rerender } = render(tour(false));
		expect(scrollTo).not.toHaveBeenCalled();

		rerender(tour(true));

		// The target's page top is 900 - 400 = 500; the default offset is 100.
		expect(scrollTo).toHaveBeenCalledTimes(1);
		expect(scrollTo).toHaveBeenCalledWith({ top: 400, behavior: "auto" });
	});

	it("leaves the page where it is when the target is already in view", () => {
		targetAt(200);
		const { rerender } = render(tour(false));
		rerender(tour(true));
		expect(scrollTo).not.toHaveBeenCalled();
	});

	it("does not scroll on open when autoScroll is off", () => {
		targetAt(-400);
		const { rerender } = render(tour(false, false));
		rerender(tour(true, false));
		expect(scrollTo).not.toHaveBeenCalled();
	});
});
