/**
 * 66.5 UI-03 (D-06): the rent roll's Previous / Select / Next month picker.
 * The Select lists the owner's current month back to the earliest ledger
 * month, newest first; Previous stops at the floor and Next at the current
 * month; month steps roll over the year on integers, never through a
 * `new Date("YYYY-MM-DD")`.
 */
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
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

	it("disables Next at the current month and Previous at the floor", () => {
		renderPicker();
		expect(screen.getByRole("button", { name: "Next month" })).toBeDisabled();
		expect(
			screen.getByRole("button", { name: "Previous month" }),
		).toBeEnabled();
	});

	it("disables Previous at the earliest month", () => {
		renderPicker({ month: "2026-10" });
		expect(
			screen.getByRole("button", { name: "Previous month" }),
		).toBeDisabled();
		expect(screen.getByRole("button", { name: "Next month" })).toBeEnabled();
		expect(screen.getByRole("combobox")).toHaveAccessibleName(
			"October 2026 (month)",
		);
	});

	it("lists only the current month, both arrows off, when nothing is tracked", () => {
		renderPicker({ earliestMonth: null });
		expect(
			screen.getByRole("button", { name: "Previous month" }),
		).toBeDisabled();
		expect(screen.getByRole("button", { name: "Next month" })).toBeDisabled();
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
