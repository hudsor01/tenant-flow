/**
 * The timeline date contract both timelines share (FIX-02).
 *
 * A date-only value is its own local calendar day and a timestamp prints in
 * local time. The relative label counted elapsed milliseconds, so an event at
 * 22:00 yesterday, under 24 hours old, read "Today"; it now counts local
 * calendar days. Local dates are built with `new Date(y, m, d, h, min)`, so each
 * case holds in whatever zone the process runs in (vitest sets no TZ).
 */
import { describe, expect, it } from "vitest";
import { formatLocalYmd } from "#lib/formatters/date";
import {
	eventTime,
	formatRelativeDay,
	formatTimelineTime,
} from "#lib/formatters/timeline-time";

const NOW = new Date(2026, 10, 30, 9, 0);

/** The local date `days` calendar days before NOW (after it when negative). */
function daysBefore(days: number): string {
	return formatLocalYmd(new Date(2026, 10, 30 - days));
}

describe("eventTime", () => {
	it("reads a date-only value at its local midnight", () => {
		expect(eventTime("2026-12-03")).toBe(new Date(2026, 11, 3).getTime());
	});

	it("reads a timestamp as Date.parse does", () => {
		expect(eventTime("2026-11-28T12:00:00Z")).toBe(
			Date.parse("2026-11-28T12:00:00Z"),
		);
	});

	it("is NaN for a value that does not parse", () => {
		expect(eventTime("not a date")).toBeNaN();
	});
});

describe("formatTimelineTime", () => {
	it("prints a date-only value as its calendar day, never the evening before", () => {
		expect(formatTimelineTime("2026-12-03")).toBe("Dec 3, 2026");
	});

	it("prints a timestamp as the app writes dates, with the time to the minute", () => {
		const afternoon = new Date(2026, 10, 28, 13, 29, 37).toISOString();
		expect(formatTimelineTime(afternoon)).toMatch(/^Nov 28, 2026, 1:29\sPM$/);
	});

	it("prints a local-evening timestamp on its local day", () => {
		const evening = new Date(2026, 10, 29, 21, 0).toISOString();
		expect(formatTimelineTime(evening)).toMatch(/^Nov 29, 2026, 9:00\sPM$/);
	});
});

describe("formatRelativeDay", () => {
	it("reads an event at 22:00 yesterday as Yesterday, though under 24 hours old", () => {
		expect(
			formatRelativeDay(new Date(2026, 10, 29, 22, 0).toISOString(), NOW),
		).toBe("Yesterday");
	});

	it("reads an event early today as Today, late in the day", () => {
		expect(
			formatRelativeDay(
				new Date(2026, 10, 30, 0, 5).toISOString(),
				new Date(2026, 10, 30, 23, 55),
			),
		).toBe("Today");
	});

	it("reads a date-only value on its own calendar day", () => {
		const lateEvening = new Date(2026, 10, 30, 23, 0);
		expect(formatRelativeDay("2026-11-30", lateEvening)).toBe("Today");
		expect(formatRelativeDay("2026-11-29", lateEvening)).toBe("Yesterday");
	});

	it.each([
		[0, "Today"],
		[1, "Yesterday"],
		[2, "2 days ago"],
		[3, "3 days ago"],
		[6, "6 days ago"],
		[7, "1 week ago"],
		[21, "3 weeks ago"],
		[29, "4 weeks ago"],
		[30, "1 month ago"],
		[45, "1 month ago"],
		[359, "11 months ago"],
		[364, "11 months ago"],
		[365, "1 year ago"],
		[400, "1 year ago"],
		[800, "2 years ago"],
	])("labels %i days back %s", (days, label) => {
		expect(formatRelativeDay(daysBefore(days), NOW)).toBe(label);
	});

	it.each([
		[1, "Tomorrow"],
		[2, "In 2 days"],
		[6, "In 6 days"],
		[7, "In 1 week"],
		[29, "In 4 weeks"],
		[30, "In 1 month"],
		[364, "In 11 months"],
		[365, "In 1 year"],
	])("labels %i days ahead %s", (days, label) => {
		expect(formatRelativeDay(daysBefore(-days), NOW)).toBe(label);
	});

	it("labels future dates by calendar day", () => {
		expect(formatRelativeDay("2026-12-01", NOW)).toBe("Tomorrow");
		expect(formatRelativeDay("2026-12-04", NOW)).toBe("In 4 days");
		expect(formatRelativeDay("2026-12-14", NOW)).toBe("In 2 weeks");
		expect(formatRelativeDay("2027-02-15", NOW)).toBe("In 2 months");
		expect(formatRelativeDay("2028-01-01", NOW)).toBe("In 1 year");
	});

	it("counts the US fall-back night as one calendar day", () => {
		expect(formatRelativeDay("2026-11-02", new Date(2026, 10, 1, 12, 0))).toBe(
			"Tomorrow",
		);
	});

	it("is empty for a value that does not parse", () => {
		expect(formatRelativeDay("not a date", NOW)).toBe("");
		expect(formatRelativeDay("2026-13-45", NOW)).toBe("");
	});
});
