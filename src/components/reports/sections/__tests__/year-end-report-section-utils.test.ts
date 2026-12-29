import { describe, expect, it } from "vitest";

import type { YearEndSummary } from "#types/reports";
import {
	type ExpenseCategoryTotal,
	sortExpenseCategoriesDesc,
	yearEndUnavailableReason,
} from "../year-end-report-section-utils";

describe("sortExpenseCategoriesDesc", () => {
	it("returns categories sorted by amount descending", () => {
		const input: ExpenseCategoryTotal[] = [
			{ category: "utilities", amount: 200 },
			{ category: "maintenance", amount: 900 },
			{ category: "insurance", amount: 500 },
		];
		expect(sortExpenseCategoriesDesc(input).map((c) => c.category)).toEqual([
			"maintenance",
			"insurance",
			"utilities",
		]);
	});

	// COMP-13 regression: the source array is a TanStack Query cache entry; an
	// in-place `.sort()` during render mutated shared cache state. The helper
	// must copy first and leave the input untouched.
	it("does not mutate the input array", () => {
		const input: ExpenseCategoryTotal[] = [
			{ category: "utilities", amount: 200 },
			{ category: "maintenance", amount: 900 },
		];
		const snapshot = input.map((c) => c.category);
		const result = sortExpenseCategoriesDesc(input);

		expect(input.map((c) => c.category)).toEqual(snapshot);
		expect(result).not.toBe(input);
	});
});

describe("yearEndUnavailableReason", () => {
	const EMPTY: YearEndSummary = {
		year: 2025,
		rentReceived: 0,
		depositsKept: 0,
		operatingExpenses: 0,
		netIncome: 0,
		byProperty: [],
		expenseByCategory: [],
	};
	const base = {
		year: 2025,
		ledgerUnavailable: false,
		isLoadingYearEnd: false,
	};

	it("is null while the year loads", () => {
		expect(
			yearEndUnavailableReason({
				...base,
				yearEndData: undefined,
				isLoadingYearEnd: true,
			}),
		).toBeNull();
	});

	// The page shares this one reason between Download CSV and Download PDF
	// (QA 2026-11-28 L-09).
	it("names a year with nothing recorded", () => {
		expect(yearEndUnavailableReason({ ...base, yearEndData: EMPTY })).toBe(
			"No income or expenses recorded for 2025.",
		);
	});

	it("is null for a year with rent, deposit money kept, expenses or a property row", () => {
		for (const yearEndData of [
			{ ...EMPTY, rentReceived: 12.34 },
			{ ...EMPTY, depositsKept: 12.34 },
			{ ...EMPTY, operatingExpenses: 12.34 },
			{
				...EMPTY,
				byProperty: [
					{
						propertyId: "p1",
						propertyName: "Maple Court",
						rentReceived: 0,
						expenses: 0,
						netIncome: 0,
					},
				],
			},
		]) {
			expect(yearEndUnavailableReason({ ...base, yearEndData })).toBeNull();
		}
	});
});
