import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
	getDaysUntilExpiry,
	hasLeaseStarted,
	leasePeriodStatus,
} from "../lease-detail-utils";

describe("getDaysUntilExpiry", () => {
	beforeEach(() => {
		vi.useFakeTimers();
		// Local-component construction so "now" is Jan 15 2026 noon in the
		// runner's own zone — parseLocalYmd is likewise local, so the calendar
		// diff is timezone-independent.
		vi.setSystemTime(new Date(2026, 0, 15, 12, 0, 0));
	});

	afterEach(() => {
		vi.useRealTimers();
	});

	it("returns the calendar days until a future end date", () => {
		expect(getDaysUntilExpiry("2026-01-20")).toBe(5);
	});

	it("returns 0 on the end date itself", () => {
		expect(getDaysUntilExpiry("2026-01-15")).toBe(0);
	});

	it("returns a negative count for a past end date", () => {
		expect(getDaysUntilExpiry("2026-01-10")).toBe(-5);
	});

	it("returns null for a null end date", () => {
		expect(getDaysUntilExpiry(null)).toBeNull();
	});

	it("returns null for a malformed end date", () => {
		expect(getDaysUntilExpiry("not-a-date")).toBeNull();
	});
});

describe("leasePeriodStatus", () => {
	beforeEach(() => {
		vi.useFakeTimers();
		vi.setSystemTime(new Date(2026, 0, 15, 12, 0, 0));
	});

	afterEach(() => {
		vi.useRealTimers();
	});

	// QA 2026-11-29 F31: a lease not yet started read "366 days remaining".
	it.each([
		["2026-01-17", "2027-01-16", "Starts in 2 days"],
		["2026-01-16", "2027-01-15", "Starts in 1 day"],
		["2026-01-15", "2027-01-15", "365 days remaining"],
		["2025-02-01", "2026-01-16", "1 day remaining"],
		["2025-01-15", "2026-01-15", "Expires today"],
		["2025-01-01", "2026-01-10", "Expired"],
		[null, "2026-01-20", "5 days remaining"],
	])("for %s to %s reads %s", (start, end, status) => {
		expect(leasePeriodStatus(start, end)).toBe(status);
	});

	// QA 2026-11-29 F36: a month-to-month lease (no end date) never expires;
	// before its start it still counts down to it.
	it("is null for a started month-to-month lease", () => {
		expect(leasePeriodStatus("2025-06-01", null)).toBeNull();
		expect(leasePeriodStatus("2026-01-15", null)).toBeNull();
		expect(leasePeriodStatus(null, null)).toBeNull();
	});

	it("counts down to a month-to-month lease's start", () => {
		expect(leasePeriodStatus("2026-02-01", null)).toBe("Starts in 17 days");
	});

	// A short lease that has not started is not "expiring" (no warning tone).
	it.each([
		["2026-01-16", false],
		["2026-01-15", true],
		["2025-06-01", true],
		[null, true],
	])("hasLeaseStarted(%s) is %s", (start, started) => {
		expect(hasLeaseStarted(start)).toBe(started);
	});
});
