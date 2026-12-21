/**
 * Fix list P2-5: a cost that shows as zero is neutral; red is for an amount
 * really owed or spent.
 */
import { describe, expect, it } from "vitest";
import { costIndicatorColor, costTextClass } from "#lib/utils/money-tone";

describe("cost tone (fix list P2-5)", () => {
	it.each([
		["zero", 0],
		["negative zero", -0],
		["a fraction that prints as $0.00", 0.004],
		["a credit", -25],
	])("is neutral for %s", (_what, amount) => {
		expect(costTextClass(amount)).toBe("");
		expect(costIndicatorColor(amount)).toBe("default");
	});

	it.each([
		["a cent", 0.01],
		["half a cent, which prints as $0.01", 0.005],
		["a real cost", 1250],
	])("is red for %s", (_what, amount) => {
		expect(costTextClass(amount)).toBe("text-destructive-text");
		expect(costIndicatorColor(amount)).toBe("destructive");
	});
});
