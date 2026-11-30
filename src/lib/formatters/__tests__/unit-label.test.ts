import { describe, expect, it } from "vitest";
import { formatUnitLabel } from "../unit-label";

describe("formatUnitLabel", () => {
	it.each([
		["4", "Unit 4"],
		["101", "Unit 101"],
		["2B", "Unit 2B"],
		["#12", "Unit #12"],
		["B2", "Unit B2"],
		["A", "Unit A"],
		["PH-A", "Unit PH-A"],
		["  3C  ", "Unit 3C"],
	])("prefixes a unit number: %s -> %s", (unit, label) => {
		expect(formatUnitLabel(unit)).toBe(label);
	});

	it.each([
		["Main House", "Main House"],
		["Loft", "Loft"],
		["Garden Suite", "Garden Suite"],
		["Apt 2B", "Apt 2B"],
		["Carriage-House", "Carriage-House"],
	])("leaves a named unit bare: %s -> %s", (unit, label) => {
		expect(formatUnitLabel(unit)).toBe(label);
	});

	it.each([[null], [undefined], [""], ["   "]])(
		"is null for a unit with no number (%s)",
		(unit) => {
			expect(formatUnitLabel(unit)).toBeNull();
		},
	);
});
