import { describe, expect, it } from "vitest";

import { formatCents, formatCurrency, formatNumber } from "#lib/utils/currency";
import {
	formatDate,
	formatRelativeDate,
	formatRelativeDateTime,
} from "../date";
import { formatFixed } from "../signed";
import { joinPresent } from "../text";

describe("date formatters", () => {
	it("formats dates with short and long styles", () => {
		expect(formatDate("2025-02-01")).toBe("Feb 1, 2025");
		expect(formatDate("2025-02-01", { style: "long" })).toBe(
			"February 1, 2025",
		);
	});

	it("handles numeric timestamps in seconds and milliseconds", () => {
		// Midnight UTC is 6 PM the evening before in the suite's zone.
		expect(formatDate(1735689600)).toBe("Dec 31, 2024");
		expect(formatDate(1735689600000)).toBe("Dec 31, 2024");
	});

	it("returns relative labels when requested", () => {
		const base = new Date(2025, 0, 10);
		expect(formatDate("2025-01-10", { relative: true, relativeTo: base })).toBe(
			"Today",
		);
		expect(formatDate("2025-01-09", { relative: true, relativeTo: base })).toBe(
			"Yesterday",
		);
		expect(formatDate("2025-01-07", { relative: true, relativeTo: base })).toBe(
			"3 days ago",
		);
		expect(formatDate("2025-01-13", { relative: true, relativeTo: base })).toBe(
			"In 3 days",
		);
	});

	it("formats relative distance with suffix", () => {
		const base = new Date(2025, 2, 1);
		// Calendar-day distance verbatim: yesterday is "1 day ago" (the
		// historical +1 pinned here previously overstated ages by one day).
		expect(formatRelativeDate("2025-02-28", { baseDate: base })).toBe(
			"1 day ago",
		);
		expect(formatRelativeDate("2025-02-26", { baseDate: base })).toBe(
			"3 days ago",
		);
		expect(formatRelativeDate("2025-03-01", { baseDate: base })).toBe("Today");
		expect(formatRelativeDate("2025-03-03", { baseDate: base })).toBe(
			"In 2 days",
		);
	});

	it("states a same-day time, and the day distance otherwise", () => {
		const base = new Date(2025, 2, 1, 18, 0);
		expect(
			formatRelativeDateTime(new Date(2025, 2, 1, 9, 5), { baseDate: base }),
		).toBe("Today, 9:05 AM");
		expect(
			formatRelativeDateTime(new Date(2025, 1, 28, 23, 59), { baseDate: base }),
		).toBe("1 day ago");
		expect(formatRelativeDateTime(null, { baseDate: base })).toBe("");
	});
});

describe("numeric formatters", () => {
	it("formats currency and cents consistently", () => {
		expect(formatCurrency(1234.5)).toBe("$1,234.50");
		expect(formatCents(1299)).toBe("$12.99");
	});

	it("formats numbers with compact notation", () => {
		expect(
			formatNumber(15300, { compact: true, maximumFractionDigits: 1 }),
		).toBe("15.3K");
	});
});

describe("formatFixed", () => {
	it("writes toFixed's digits, a negative that rounds to zero unsigned", () => {
		expect(formatFixed(62.456, 1)).toBe("62.5");
		expect(formatFixed(-25, 1)).toBe("-25.0");
		expect(formatFixed(-0.025, 1)).toBe("0.0");
		expect(formatFixed(-0.004, 2)).toBe("0.00");
		expect(formatFixed(-0, 1)).toBe("0.0");
		expect(formatFixed(-0.06, 1)).toBe("-0.1");
	});
});

// 66.4-22 review cycle 35: one helper for the expense dialog's location and
// the expense row's second line, which each kept their own copy.
describe("joinPresent", () => {
	it("joins the parts that are present with the separator", () => {
		expect(joinPresent(["Maple Court", "Unit 4B"], ", ")).toBe(
			"Maple Court, Unit 4B",
		);
		expect(joinPresent(["Nov 15", null, "ABC Plumbing"], " · ")).toBe(
			"Nov 15 · ABC Plumbing",
		);
		expect(joinPresent([undefined, "", null], ", ")).toBe("");
	});
});
