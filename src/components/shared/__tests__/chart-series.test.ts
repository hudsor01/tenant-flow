/**
 * The shared chart helpers (QA 2026-11-28 L-06, D-01 / D13): `isAllZero` is
 * every chart's empty check for the zero-filled series the RPCs return, and
 * `moneyAxisTick` states a money axis compactly.
 */
import { describe, expect, it } from "vitest";
import { isAllZero, moneyAxisTick } from "#components/shared/chart-series";

describe("isAllZero", () => {
	it("is true for an empty series", () => {
		expect(isAllZero<"value">([], ["value"])).toBe(true);
	});

	it("is true when every key of every point is zero or missing", () => {
		expect(
			isAllZero(
				[
					{ revenue: 0, expenses: 0 },
					{ revenue: 0, expenses: null },
				],
				["revenue", "expenses"],
			),
		).toBe(true);
	});

	it("is false when any key of any point is non-zero", () => {
		expect(
			isAllZero(
				[
					{ revenue: 0, expenses: 0 },
					{ revenue: 0, expenses: 12.34 },
				],
				["revenue", "expenses"],
			),
		).toBe(false);
		expect(isAllZero([{ noi: -5 }], ["noi"])).toBe(false);
	});

	it("reads only the keys it is given", () => {
		const points = [{ revenue: 0, netIncome: 40 }];
		expect(isAllZero(points, ["revenue"])).toBe(true);
	});
});

describe("moneyAxisTick", () => {
	it("states thousands compactly and never as $0k", () => {
		expect(moneyAxisTick(0)).toBe("$0");
		expect(moneyAxisTick(500)).toBe("$500");
		expect(moneyAxisTick(4000)).toBe("$4K");
		expect(moneyAxisTick(12500)).toBe("$12.5K");
		expect(moneyAxisTick(2_500_000)).toBe("$2.5M");
	});

	it("puts a negative's sign before the dollar sign", () => {
		expect(moneyAxisTick(-500)).toBe("-$500");
		expect(moneyAxisTick(-15000)).toBe("-$15K");
	});

	it("keeps a sub-dollar step distinct", () => {
		expect(moneyAxisTick(2.5)).toBe("$2.5");
	});
});
