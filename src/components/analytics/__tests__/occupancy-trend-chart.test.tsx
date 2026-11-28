/**
 * @vitest-environment jsdom
 * The properties insights' occupancy trend (QA 2026-11-28 L-06):
 * get_occupancy_trends_optimized returns a row per month, 0 when nothing is
 * occupied, so a chart of zeros drew a flat line on recharts' 0-4% axis. All
 * zero is an empty state, and a drawn trend spans 0-100% in whole percents.
 */
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { OccupancyTrendChart } from "#components/analytics/property-charts";

describe("OccupancyTrendChart", () => {
	it("says no data when the trend has no rows", () => {
		render(<OccupancyTrendChart data={[]} />);
		expect(
			screen.getByText("Occupancy trend data is not available yet."),
		).toBeInTheDocument();
	});

	it("shows an empty state, not a 0-4% axis, when every month is zero", () => {
		render(
			<OccupancyTrendChart
				data={["2026-09", "2026-10", "2026-11"].map((period) => ({
					period,
					occupancyRate: 0,
				}))}
			/>,
		);
		expect(
			screen.getByText("Occupancy appears here once a unit is occupied."),
		).toBeInTheDocument();
		expect(screen.queryByTestId("y-axis")).not.toBeInTheDocument();
	});

	it("draws a 0-100% axis in whole percents", async () => {
		render(
			<OccupancyTrendChart
				data={[
					{ period: "2026-10", occupancyRate: 0 },
					{ period: "2026-11", occupancyRate: 50 },
				]}
			/>,
		);
		const axis = await screen.findByTestId("y-axis");
		expect(axis).toHaveAttribute("data-domain", "[0,100]");
		expect(axis).toHaveAttribute("data-allow-decimals", "false");
	});
});
