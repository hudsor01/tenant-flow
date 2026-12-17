/**
 * 66.5 UI-03 (D-06): the rent roll's Previous / Select / Next month picker.
 * The Select lists the owner's current month back to the earliest ledger
 * month, newest first; Previous stops at the floor and Next at the current
 * month; month steps roll over the year on integers, never through a
 * `new Date("YYYY-MM-DD")`.
 */
import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { UNAVAILABLE_OUTLINE_BUTTON_CLASSES } from "#components/shared/unavailable-outline-button";
import { expectAvailable, expectUnavailable } from "#test/utils/availability";
import { MonthPicker } from "../month-picker";
import { rentRollMonthOptions, shiftRentRollMonth } from "../rent-roll-month";

function renderPicker(props: Partial<Parameters<typeof MonthPicker>[0]> = {}) {
	const onChange = vi.fn();
	render(
		<MonthPicker
			month="2026-12"
			currentMonth="2026-12"
			earliestMonth="2026-10"
			onChange={onChange}
			{...props}
		/>,
	);
	return onChange;
}

function optionLabels(): string[] {
	fireEvent.click(screen.getByRole("combobox"));
	return screen
		.getAllByRole("option")
		.map((option) => option.textContent ?? "");
}

describe("MonthPicker (UI-03)", () => {
	it("is a named group of Previous, the month and Next", () => {
		renderPicker();
		const group = screen.getByRole("group", { name: "Month" });
		expect(group).toContainElement(
			screen.getByRole("button", { name: "Previous month" }),
		);
		expect(group).toContainElement(
			screen.getByRole("button", { name: "Next month" }),
		);
		expect(screen.getByRole("combobox")).toHaveAccessibleName(
			"December 2026 (month)",
		);
	});

	it("lists the current month back to the earliest, newest first", () => {
		renderPicker();
		expect(optionLabels()).toEqual([
			"December 2026",
			"November 2026",
			"October 2026",
		]);
	});

	it("keeps focus on Next when the month it reaches is the last one", () => {
		const onChange = vi.fn();
		const { rerender } = render(
			<MonthPicker
				month="2026-11"
				currentMonth="2026-12"
				earliestMonth="2026-10"
				onChange={onChange}
			/>,
		);
		const next = screen.getByRole("button", { name: "Next month" });
		// The arrow's tooltip opens on focus: a state update, inside act.
		act(() => next.focus());
		fireEvent.click(next);
		expect(onChange).toHaveBeenCalledWith("2026-12");
		rerender(
			<MonthPicker
				month="2026-12"
				currentMonth="2026-12"
				earliestMonth="2026-10"
				onChange={onChange}
			/>,
		);
		// aria-disabled, never disabled: a disabled focused button drops focus
		// to the page.
		expect(next).toHaveFocus();
		expectUnavailable(next, { handler: onChange });
	});

	// button-caller-states does not measure IconButton sites, so the arrows
	// pin the shared classes that keep an off arrow's hover at rest.
	it("gives both arrows the outline variant and the shared unavailable classes", () => {
		renderPicker();
		for (const name of ["Previous month", "Next month"]) {
			const arrow = screen.getByRole("button", { name });
			expect(arrow).toHaveAttribute("data-variant", "outline");
			for (const token of UNAVAILABLE_OUTLINE_BUTTON_CLASSES.split(" ")) {
				expect(arrow).toHaveClass(token);
			}
		}
	});

	it("disables Next at the current month and Previous at the floor", () => {
		renderPicker();
		expectUnavailable(screen.getByRole("button", { name: "Next month" }));
		expectAvailable(screen.getByRole("button", { name: "Previous month" }));
	});

	it("disables Previous at the earliest month", () => {
		renderPicker({ month: "2026-10" });
		expectUnavailable(screen.getByRole("button", { name: "Previous month" }));
		expectAvailable(screen.getByRole("button", { name: "Next month" }));
		expect(screen.getByRole("combobox")).toHaveAccessibleName(
			"October 2026 (month)",
		);
	});

	it("lists only the current month, both arrows off, when nothing is tracked", () => {
		renderPicker({ earliestMonth: null });
		expectUnavailable(screen.getByRole("button", { name: "Previous month" }));
		expectUnavailable(screen.getByRole("button", { name: "Next month" }));
		expect(optionLabels()).toEqual(["December 2026"]);
	});

	it("steps back over the year boundary", () => {
		const onChange = renderPicker({
			month: "2026-01",
			currentMonth: "2026-03",
			earliestMonth: "2025-11",
		});
		fireEvent.click(screen.getByRole("button", { name: "Previous month" }));
		expect(onChange).toHaveBeenCalledWith("2025-12");
	});

	it("steps forward and picks a month from the list", () => {
		const onChange = renderPicker({ month: "2026-11" });
		fireEvent.click(screen.getByRole("button", { name: "Next month" }));
		expect(onChange).toHaveBeenLastCalledWith("2026-12");
		fireEvent.click(screen.getByRole("combobox"));
		fireEvent.click(screen.getByRole("option", { name: "October 2026" }));
		expect(onChange).toHaveBeenLastCalledWith("2026-10");
	});
});

describe("rent roll month arithmetic", () => {
	it("rolls over the year both ways", () => {
		expect(shiftRentRollMonth("2026-01", -1)).toBe("2025-12");
		expect(shiftRentRollMonth("2025-12", 1)).toBe("2026-01");
		expect(shiftRentRollMonth("2026-06", -18)).toBe("2024-12");
	});

	it("offers only the current month when the floor is not before it", () => {
		expect(rentRollMonthOptions("2026-12", "2027-02")).toEqual(["2026-12"]);
		expect(rentRollMonthOptions("2026-02", "2025-12")).toEqual([
			"2026-02",
			"2026-01",
			"2025-12",
		]);
	});
});
