/**
 * mapMaintenanceStats: get_maintenance_stats' counts, checked key for key.
 * The result was cast to Record<string, number> and read with `?? 0`, so a
 * renamed or missing key read as 0 requests (dashboard audit follow-up,
 * 2026-12-13).
 */
import { describe, expect, it } from "vitest";
import { mapMaintenanceStats } from "../maintenance-mappers";

const ROW = {
	open: 3,
	assigned: 1,
	in_progress: 2,
	needs_reassignment: 0,
	completed: 9,
	completed_this_month: 4,
	cancelled: 1,
	on_hold: 0,
	urgent: 1,
	total: 16,
};

describe("mapMaintenanceStats", () => {
	it("returns every count as sent", () => {
		expect(mapMaintenanceStats(ROW)).toEqual(ROW);
	});

	it("fails on a missing count instead of reading it as 0", () => {
		const { urgent: _urgent, ...missing } = ROW;
		expect(() => mapMaintenanceStats(missing)).toThrow(/at 'urgent'/);
	});

	it.each([
		["a string", "3"],
		["null", null],
		["a fraction", 1.5],
		["a negative", -1],
	])("fails on %s count", (_name, value) => {
		expect(() => mapMaintenanceStats({ ...ROW, open: value })).toThrow(
			/at 'open'/,
		);
	});

	it("fails on a result that is not an object", () => {
		expect(() => mapMaintenanceStats(null)).toThrow(/at '<root>'/);
	});
});
