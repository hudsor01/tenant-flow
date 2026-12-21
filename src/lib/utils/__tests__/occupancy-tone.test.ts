/**
 * Fix list P2-6: one threshold helper wherever an occupancy percentage is
 * colour-coded. 90% or more green, 75% up to 90% amber, under 75% red.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { OCCUPANCY_FILL_CLASS, occupancyTone } from "#lib/utils/occupancy-tone";

describe("occupancyTone (fix list P2-6)", () => {
	it.each([
		[100, "success"],
		[90, "success"],
		// Printed "90.0%", so it is judged as 90.
		[89.96, "success"],
		[89.9, "warning"],
		// The two the owner saw red in a "top" list.
		[83.3, "warning"],
		[75, "warning"],
		[74.96, "warning"],
		[74.9, "danger"],
		[0, "danger"],
	] as const)("%s%% is %s", (rate, tone) => {
		expect(occupancyTone(rate)).toBe(tone);
	});

	it("fills a meter in the AA shade of each tone", () => {
		expect(OCCUPANCY_FILL_CLASS).toEqual({
			success: "bg-success-text",
			warning: "bg-warning-text",
			danger: "bg-destructive-text",
		});
	});

	// Every place that colours an occupancy percentage goes through the
	// helper: neither keeps a threshold of its own.
	it.each([
		"src/app/(owner)/analytics/overview/page.tsx",
		"src/components/properties/property-table-row.tsx",
	])("%s colours occupancy through the helper", (path) => {
		const source = readFileSync(path, "utf8");
		expect(source).toContain("occupancyTone(property.occupancyRate)");
		expect(source).not.toMatch(/occupancyRate\s*(>=|<=|>|<)\s*\d/);
	});
});
