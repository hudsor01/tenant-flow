/**
 * The timeline date contract both timelines share (FIX-02).
 *
 * A date-only value is its own local calendar day and a timestamp prints in
 * local time. Local dates are built with `new Date(y, m, d, h, min)`, so each
 * case holds in whatever zone the process runs in (vitest sets no TZ).
 */
import { describe, expect, it } from "vitest";
import { eventTime, formatTimelineTime } from "#lib/formatters/timeline-time";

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
		expect(formatTimelineTime("2026-11-28T12:00:00Z")).toMatch(
			/^Nov 28, 2026, \d{1,2}:\d{2}\s[AP]M$/,
		);
	});

	it("prints a local-evening timestamp on its local day", () => {
		const evening = new Date(2026, 10, 29, 21, 0).toISOString();
		expect(formatTimelineTime(evening)).toMatch(/^Nov 29, 2026, 9:00\sPM$/);
	});
});
