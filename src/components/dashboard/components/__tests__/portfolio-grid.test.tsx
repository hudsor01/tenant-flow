/**
 * The portfolio grid's card says what the table's row says, the same way: an
 * open-request count in the warning tone the table's Maintenance cell uses,
 * and a property with no units named once, by its badge (dashboard audit
 * 2026-12-12 review).
 */
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { PortfolioRow } from "../../dashboard-types";
import { PortfolioGrid } from "../portfolio-grid";

function makeRow(overrides: Partial<PortfolioRow> = {}): PortfolioRow {
	return {
		id: "prop-1",
		property: "Maple Court",
		address: "123 Elm Street",
		units: { occupied: 3, total: 4 },
		occupancy: "partly-vacant",
		rent: 1850,
		maintenanceOpen: 0,
		...overrides,
	};
}

describe("PortfolioGrid", () => {
	it("states open requests in the warning tone, not the error tone", () => {
		render(<PortfolioGrid data={[makeRow({ maintenanceOpen: 2 })]} />);

		const count = screen.getByText("2 open");
		expect(count).toHaveClass("text-warning-text");
		expect(count).not.toHaveClass("text-destructive-text");
	});

	it("names a property with no units once, by its badge", () => {
		render(
			<PortfolioGrid
				data={[
					makeRow({ units: { occupied: 0, total: 0 }, occupancy: "no-units" }),
				]}
			/>,
		);

		expect(screen.getAllByText("No units")).toHaveLength(1);
		expect(screen.queryByText("0/0")).toBeNull();
		for (const dash of screen.getAllByText("—")) {
			expect(dash.closest('[aria-hidden="true"]')).not.toBeNull();
		}
	});
});
