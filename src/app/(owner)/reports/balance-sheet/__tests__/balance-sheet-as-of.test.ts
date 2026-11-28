/**
 * The balance sheet's as-of date and month list (QA 2026-11-28 L-08): never a
 * day after today.
 */
import { describe, expect, it } from "vitest";
import {
	balanceSheetAsOfDate,
	balanceSheetMonths,
} from "../balance-sheet-as-of";

const TODAY = new Date(2026, 10, 28, 15, 30); // November 28, 2026, afternoon

describe("balanceSheetAsOfDate", () => {
	it("is today while the selected month is running", () => {
		expect(balanceSheetAsOfDate(2026, 11, TODAY)).toBe("2026-11-28");
	});

	it("is a past month's last day", () => {
		expect(balanceSheetAsOfDate(2026, 10, TODAY)).toBe("2026-10-31");
		expect(balanceSheetAsOfDate(2024, 2, TODAY)).toBe("2024-02-29");
		expect(balanceSheetAsOfDate(2025, 12, TODAY)).toBe("2025-12-31");
	});

	it("is the month's last day when today is that day", () => {
		expect(balanceSheetAsOfDate(2026, 11, new Date(2026, 10, 30, 23, 59))).toBe(
			"2026-11-30",
		);
	});

	it("never passes today for a later month", () => {
		expect(balanceSheetAsOfDate(2026, 12, TODAY)).toBe("2026-11-28");
	});
});

describe("balanceSheetMonths", () => {
	it("lists every month of a past year", () => {
		expect(balanceSheetMonths(2025, TODAY)).toEqual([
			1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12,
		]);
	});

	it("stops at the current month in the current year", () => {
		expect(balanceSheetMonths(2026, TODAY)).toEqual([
			1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11,
		]);
	});
});
