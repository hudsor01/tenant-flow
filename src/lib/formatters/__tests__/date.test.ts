import { describe, expect, it } from "vitest";

import {
	formatDate,
	formatLocalYmd,
	formatRelativeDate,
	formatRelativeDateTime,
	monthAbbreviation,
	monthLabelFormatter,
	parseLocalYmd,
} from "../date";

describe("parseLocalYmd", () => {
	it("parses a YYYY-MM-DD string to local-zone midnight", () => {
		const d = parseLocalYmd("2026-01-15");
		expect(d).toBeInstanceOf(Date);
		// Local components match the input in EVERY timezone — the whole point
		// of local-component construction (vs `new Date("2026-01-15")` which is
		// UTC midnight and reads as Jan 14 in negative-offset zones).
		expect(d?.getFullYear()).toBe(2026);
		expect(d?.getMonth()).toBe(0);
		expect(d?.getDate()).toBe(15);
	});

	it("does not shift a day in negative-offset zones (regression)", () => {
		// A date-only string keeps its calendar day. This holds regardless of the
		// runner's real timezone because parseLocalYmd builds the Date from local
		// components, so getFullYear/getMonth/getDate are never off-by-one.
		const d = parseLocalYmd("2026-03-01");
		expect(d?.getFullYear()).toBe(2026);
		expect(d?.getMonth()).toBe(2);
		expect(d?.getDate()).toBe(1);
	});

	it("returns undefined for malformed or empty input", () => {
		expect(parseLocalYmd(null)).toBeUndefined();
		expect(parseLocalYmd("")).toBeUndefined();
		expect(parseLocalYmd("not-a-date")).toBeUndefined();
		expect(parseLocalYmd("2026-1-5")).toBeUndefined();
	});

	it("rejects overflow dates instead of wrapping them", () => {
		// `new Date(2026, 12, 99)` silently wraps forward; the round-trip guard
		// rejects it.
		expect(parseLocalYmd("2026-13-99")).toBeUndefined();
		expect(parseLocalYmd("2026-02-30")).toBeUndefined();
	});
});

describe("formatLocalYmd", () => {
	it("formats a Date to zero-padded YYYY-MM-DD from local components", () => {
		expect(formatLocalYmd(new Date(2026, 0, 15))).toBe("2026-01-15");
		expect(formatLocalYmd(new Date(2026, 2, 5))).toBe("2026-03-05");
		expect(formatLocalYmd(new Date(2026, 11, 31))).toBe("2026-12-31");
	});

	it("round-trips with parseLocalYmd", () => {
		for (const iso of ["2026-01-15", "2024-02-29", "2026-12-31"]) {
			const parsed = parseLocalYmd(iso);
			expect(parsed).toBeDefined();
			if (parsed) {
				expect(formatLocalYmd(parsed)).toBe(iso);
			}
		}
	});
});

// COMP-05 (expense table) + COMP-09 (work-order PDF) both render a Postgres
// `date` column via these exact formatDate option shapes. The formatter reads a
// date-only value at local midnight, so the stored calendar day is preserved
// in every zone, the property these fixes rely on. `new Date(ymd).toLocaleDateString()` /
// `format(new Date(ymd), ...)` (the reverted forms) would shift a day west of
// UTC.
describe("formatDate date-only rendering (COMP-05 / COMP-09)", () => {
	it("renders the short style used by the expense table", () => {
		expect(formatDate("2026-07-11", { fallback: "--" })).toBe("Jul 11, 2026");
	});

	it("returns the fallback for an empty date-only value", () => {
		expect(formatDate("", { fallback: "--" })).toBe("--");
	});

	it("renders the long style used by the work-order PDF", () => {
		expect(formatDate("2026-07-11", { style: "long", fallback: "—" })).toBe(
			"July 11, 2026",
		);
	});

	it("preserves the calendar day at a month boundary (no UTC shift)", () => {
		expect(formatDate("2026-03-01", { fallback: "--" })).toBe("Mar 1, 2026");
		expect(formatDate("2026-12-31", { style: "long", fallback: "—" })).toBe(
			"December 31, 2026",
		);
	});
});

// The suite runs in America/Chicago: 03:00Z on Dec 19 is 9 PM on Dec 18.
describe("a timestamp shows the owner's local day (LEFT-07)", () => {
	const EVENING = "2026-12-19T03:00:00+00:00";
	/** 10 AM on Dec 19 in Chicago, 13 hours after EVENING. */
	const NEXT_MORNING = new Date("2026-12-19T16:00:00Z");

	it.each([
		["short", "Dec 18, 2026"],
		["long", "December 18, 2026"],
	] as const)("prints the evening before in the %s style", (style, day) => {
		expect(formatDate(EVENING, { style })).toBe(day);
		expect(formatDate(new Date(EVENING), { style })).toBe(day);
		expect(formatDate(Date.parse(EVENING), { style })).toBe(day);
		// What it printed before, so the case is not true in every zone.
		expect(new Date(EVENING).getUTCDate()).toBe(19);
	});

	it("counts relative days on the calendar, not in 24-hour blocks", () => {
		const at = (value: string, relativeTo: Date) =>
			formatDate(value, { relative: true, relativeTo });
		expect(at(EVENING, NEXT_MORNING)).toBe("Yesterday");
		// 12:30 AM, seen at 11 PM the same day.
		expect(at("2026-12-18T06:30:00Z", new Date("2026-12-19T05:00:00Z"))).toBe(
			"Today",
		);
		expect(at("2026-12-20", NEXT_MORNING)).toBe("Tomorrow");
		expect(at("2026-12-16", NEXT_MORNING)).toBe("3 days ago");
	});

	it("reads a date-only value as its own day in the relative helpers", () => {
		expect(formatRelativeDate("2026-12-19", { baseDate: NEXT_MORNING })).toBe(
			"Today",
		);
		expect(
			formatRelativeDateTime("2026-12-18", { baseDate: NEXT_MORNING }),
		).toBe("1 day ago");
	});
});

describe("monthAbbreviation (the month axes' label)", () => {
	it("names the month the string names, in a zone west of UTC, with no year", () => {
		expect(new Date("2026-11-01").getMonth()).toBe(9);
		expect(monthAbbreviation("2026-11")).toBe("Nov");
		expect(monthAbbreviation("2027-01")).toBe("Jan");
		expect(monthAbbreviation("2026-12")).toBe("Dec");
	});

	it("returns anything that is not a YYYY-MM month as it came", () => {
		for (const raw of ["", "2026-13", "2026-00", "July", "2026-11-01"]) {
			expect(monthAbbreviation(raw), raw).toBe(raw);
		}
	});
});

describe("monthLabelFormatter (fix list P2-2)", () => {
	/** The label of `month` within a range of that month alone: no year. */
	const alone = (month: string) => monthLabelFormatter([month])(month);

	it("runs where a UTC parse of the month's 1st is the evening before", () => {
		// The unit suite pins America/Chicago (vitest.config.ts): there
		// `new Date("2026-11-01")` is Oct 31, 19:00, the trap the formatter
		// must not fall into. Without this the next test could pass in UTC.
		expect(new Date("2026-11-01").getMonth()).toBe(9);
	});

	it("names the month the string names, in a zone west of UTC", () => {
		expect(alone("2026-11")).toBe("Nov");
		expect(alone("2026-01")).toBe("Jan");
		expect(alone("2026-12")).toBe("Dec");
	});

	it("labels months of one year MMM", () => {
		const label = monthLabelFormatter([
			"2026-07",
			"2026-08",
			"2026-09",
			"2026-10",
			"2026-11",
			"2026-12",
		]);
		expect(label("2026-07")).toBe("Jul");
		expect(label("2026-11")).toBe("Nov");
	});

	it("adds the year to every label when the months cross a year (the tooltips)", () => {
		const label = monthLabelFormatter(["2026-11", "2026-12", "2027-01"]);
		expect(label("2026-11")).toBe("Nov 2026");
		expect(label("2026-12")).toBe("Dec 2026");
		expect(label("2027-01")).toBe("Jan 2027");
	});

	it("labels an empty series' months MMM", () => {
		expect(monthLabelFormatter([])("2026-05")).toBe("May");
	});

	it("returns anything that is not a YYYY-MM month as it came", () => {
		const label = monthLabelFormatter(["2026-11"]);
		for (const raw of [
			"",
			"2026-13",
			"2026-00",
			"2026-7",
			"July",
			"2026-11-01",
		]) {
			expect(label(raw), raw).toBe(raw);
		}
	});
});
