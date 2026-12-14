/**
 * resolveOwnerToday (66.3.1, DATE-01): export-report and generate-pdf take
 * the browser's local day when it is a valid date within one day of the UTC
 * day, and otherwise fall back to the UTC day rather than failing the export.
 * The specifier carries no `.ts` extension (TS5097, see report-csv.test.ts).
 */

import { describe, expect, it } from "vitest";
import { resolveOwnerToday } from "../_shared/owner-today";

// 00:47 UTC on Dec 2 is 18:47 CST on Dec 1: the local day is one behind UTC.
const NOW = new Date(Date.UTC(2026, 11, 2, 0, 47));

describe("resolveOwnerToday", () => {
	it("takes the owner's day one behind UTC (an evening in CST)", () => {
		expect(resolveOwnerToday("2026-12-01", NOW)).toBe("2026-12-01");
	});

	it("takes the UTC day itself and the day after it", () => {
		expect(resolveOwnerToday("2026-12-02", NOW)).toBe("2026-12-02");
		expect(resolveOwnerToday("2026-12-03", NOW)).toBe("2026-12-03");
	});

	it("falls back to the UTC day for a day more than one away", () => {
		expect(resolveOwnerToday("2026-11-30", NOW)).toBe("2026-12-02");
		expect(resolveOwnerToday("2026-12-04", NOW)).toBe("2026-12-02");
		expect(resolveOwnerToday("1999-01-01", NOW)).toBe("2026-12-02");
	});

	it.each<[string, unknown]>([
		["an impossible date", "2026-02-30"],
		["an unpadded date", "2026-1-1"],
		["an empty string", ""],
		["null", null],
		["undefined", undefined],
		["a number", 20261201],
		["a timestamp", "2026-12-01T00:00"],
		["markup", "<b>2026-12-01</b>"],
	])("falls back to the UTC day for %s", (_label, raw) => {
		expect(resolveOwnerToday(raw, NOW)).toBe("2026-12-02");
	});

	it("crosses a month and a year boundary within the one-day bound", () => {
		const newYear = new Date(Date.UTC(2027, 0, 1, 3, 0));
		expect(resolveOwnerToday("2026-12-31", newYear)).toBe("2026-12-31");
		expect(resolveOwnerToday("2026-12-30", newYear)).toBe("2027-01-01");
	});
});
