import { describe, expect, it } from "vitest";
import { compareUnitNumbers } from "#lib/units/compare-unit-numbers";

describe("compareUnitNumbers", () => {
	it("orders unit numbers numerically, not by creation or as text", () => {
		expect(["PH-A", "102", "101"].sort(compareUnitNumbers)).toEqual([
			"101",
			"102",
			"PH-A",
		]);
		expect(["10", "9", "1"].sort(compareUnitNumbers)).toEqual(["1", "9", "10"]);
		expect(
			["Unit 10", "Unit 2", "Unit 1B", "Unit 1A"].sort(compareUnitNumbers),
		).toEqual(["Unit 1A", "Unit 1B", "Unit 2", "Unit 10"]);
	});

	it("ignores case", () => {
		expect(compareUnitNumbers("ph-a", "PH-A")).toBe(0);
		expect(["b2", "A10", "a2"].sort(compareUnitNumbers)).toEqual([
			"a2",
			"A10",
			"b2",
		]);
	});

	it("puts a unit with no number first", () => {
		expect(["2", null, "1"].sort(compareUnitNumbers)).toEqual([null, "1", "2"]);
		expect(compareUnitNumbers(undefined, null)).toBe(0);
	});
});
