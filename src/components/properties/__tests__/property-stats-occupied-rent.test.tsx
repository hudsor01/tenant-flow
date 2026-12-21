/**
 * @vitest-environment jsdom
 * The Occupied Rent tile's average (fix list P1-3).
 *
 * The figure sums the occupied units' rent, and its "/unit avg" sub-line
 * divided that by every unit, the vacant ones included: $8,350 over 8 units
 * read $1,044 where the 6 occupied ones average $1,391.67. The average is per
 * occupied unit, to the cent, and absent when no unit is occupied.
 */
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { PropertyStatsSection } from "#components/properties/property-stats-section";
import type { PropertiesSummary } from "#components/properties/types";

function summary(overrides: Partial<PropertiesSummary>): PropertiesSummary {
	return {
		totalProperties: 5,
		totalUnits: 17,
		occupiedUnits: 16,
		availableUnits: 1,
		maintenanceUnits: 0,
		overallOccupancyRate: 94,
		totalMonthlyRevenue: 25475,
		...overrides,
	};
}

/** The Occupied Rent tile's sub-line, or null when it has none. */
function subLine(): string | null {
	const tiles = [...document.querySelectorAll("[data-slot=stat]")].filter(
		(tile) =>
			tile.querySelector("[data-slot=stat-label]")?.textContent ===
			"Occupied Rent",
	);
	expect(tiles).toHaveLength(1);
	return (
		tiles[0]?.querySelector("[data-slot=stat-description]")?.textContent ?? null
	);
}

describe("the Occupied Rent tile's average (fix list P1-3)", () => {
	afterEach(cleanup);

	it("divides by the occupied units: $25,475 over 16 of 17 units", () => {
		render(<PropertyStatsSection summary={summary({})} />);
		// $25,475 / 16 = $1,592.19; over all 17 units it read $1,499.
		expect(subLine()).toBe("$1,592.19/occupied unit avg");
	});

	it("reads $1,391.67 for $8,350 over 6 occupied of 8 units", () => {
		render(
			<PropertyStatsSection
				summary={summary({
					totalUnits: 8,
					occupiedUnits: 6,
					availableUnits: 2,
					totalMonthlyRevenue: 8350,
				})}
			/>,
		);
		expect(subLine()).toBe("$1,391.67/occupied unit avg");
	});

	it("shows no average, and divides by nothing, with no occupied unit", () => {
		render(
			<PropertyStatsSection
				summary={summary({
					occupiedUnits: 0,
					availableUnits: 17,
					overallOccupancyRate: 0,
					totalMonthlyRevenue: 0,
				})}
			/>,
		);
		expect(subLine()).toBeNull();
		expect(document.body.textContent).not.toMatch(/NaN|Infinity|∞/);
	});
});
