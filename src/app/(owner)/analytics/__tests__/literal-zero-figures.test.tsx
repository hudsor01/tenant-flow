/**
 * @vitest-environment jsdom
 * Figures the RPCs returned as hard-coded literals reach the screen only once
 * the server computes them (66.2-39 fix round 1, parts K and M).
 *
 *  - get_dashboard_stats returned `units.occupancyChange` and `revenue.growth`
 *    as the literal 0, and get_dashboard_data_v2 compared today's leases with
 *    only the leases still active today. 20261110123118 computes both over a
 *    window it states; the overview's occupancy and revenue tiles show the
 *    change beside that window, and say it is unavailable without one.
 *    FIX-03: those tiles read the dashboard KPI tiles' `metricTrends` through
 *    the dashboard's own chip (MetricTrendChip over describeTrend), so a
 *    change that is, or rounds to, zero reads "Unchanged", never "0.0 pts".
 *  - get_expense_summary returned `year_over_year_change` as the literal null.
 *    20261110123120 computes it against a prior period it states; the YoY
 *    tile shows the change, or that there is no prior figure, or that it is
 *    unavailable, never "--" beside a green down-trend.
 *  - The financial analytics page's Billing Timeline and Invoice Summary cards
 *    had no source at all and stay deleted: the ledger figures they promised
 *    are the Payment Summary's (get_billing_insights) and no timeline exists.
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { AnalyticsStatCards } from "#app/(owner)/analytics/overview/analytics-stat-cards";
import { ExpenseStats } from "#app/(owner)/reports/expenses/_components/expense-stats";
import { render } from "#test/utils/test-render";
import type { MetricTrend } from "#types/analytics";

const WINDOW = { start_date: "2026-10-03", end_date: "2026-11-02" };

function renderCards({
	occupancyTrend,
	revenueTrend,
	maintenanceTrend,
}: {
	occupancyTrend?: MetricTrend | null | undefined;
	revenueTrend?: MetricTrend | null | undefined;
	maintenanceTrend?: MetricTrend | null | undefined;
} = {}) {
	return render(
		<AnalyticsStatCards
			occupancyRate={75}
			occupiedUnits={14}
			monthlyRevenue={14250}
			scheduledMargin={12.3}
			openMaintenance={2}
			maintenanceTrend={maintenanceTrend}
			occupancyTrend={occupancyTrend}
			revenueTrend={revenueTrend}
		/>,
	);
}

/** An occupancy trend in percentage points (get_dashboard_data_v2). */
function occupancy(
	change: number,
	window: MetricTrend["window"] = WINDOW,
): MetricTrend {
	return {
		current: 75,
		previous: 75 - change,
		change,
		percentChange: change === 0 ? 0 : (change / (75 - change)) * 100,
		trend: change > 0 ? "up" : change < 0 ? "down" : "stable",
		window,
	};
}

/** A scheduled-rent trend in percent (get_dashboard_data_v2). */
function revenue(
	previous: number,
	percentChange: number | null,
	window: MetricTrend["window"] = WINDOW,
): MetricTrend {
	const change =
		percentChange === null ? 14250 : (previous * percentChange) / 100;
	return {
		current: previous + change,
		previous,
		change,
		percentChange,
		trend: change > 0 ? "up" : change < 0 ? "down" : "stable",
		window,
	};
}

function openTrend(change: number, window: MetricTrend["window"]): MetricTrend {
	const previous = 3 - change;
	return {
		current: 3,
		previous,
		change,
		percentChange: previous === 0 ? null : (change / previous) * 100,
		trend: change > 0 ? "up" : change < 0 ? "down" : "stable",
		window,
	};
}

/** The Open Maintenance tile's change line. */
function maintenanceLine(): HTMLElement | null {
	const tile = [...document.querySelectorAll("[data-slot=stat]")].find(
		(t) =>
			t.querySelector("[data-slot=stat-label]")?.textContent ===
			"Open Maintenance",
	);
	return (tile?.querySelector("[data-slot=stat-trend]") ??
		null) as HTMLElement | null;
}

/** The text of each tile's trend line, by label. */
function trendLines(): Record<string, string> {
	return Object.fromEntries(
		[...document.querySelectorAll("[data-slot=stat]")].map((tile) => [
			tile.querySelector("[data-slot=stat-label]")?.textContent ?? "",
			tile.querySelector("[data-slot=stat-trend]")?.textContent ?? "",
		]),
	);
}

describe("analytics overview stat cards", () => {
	it("show each change beside the days it compares, as the dashboard does", () => {
		renderCards({
			occupancyTrend: occupancy(-25),
			revenueTrend: revenue(1000, -10.2),
		});
		expect(trendLines()).toMatchObject({
			"Occupancy Rate": "\u221225.0 ptsvs. 30 days ago",
			"Scheduled Rent": "\u221210%vs. 30 days ago",
		});
		expect(screen.getByText("12.3% scheduled margin")).toBeInTheDocument();
	});

	it("color a rise and a fall by direction, a fall in the warning text", () => {
		renderCards({
			occupancyTrend: occupancy(2.5),
			revenueTrend: revenue(1000, -10.2),
		});
		const trends = [...document.querySelectorAll("[data-slot=stat-trend]")];
		expect(trends.map((t) => t.getAttribute("data-trend"))).toEqual([
			"up",
			"down",
		]);
		expect(trends[0]?.textContent).toBe("+2.5 ptsvs. 30 days ago");
		expect(trends[1]?.textContent).toBe("\u221210%vs. 30 days ago");
		expect(trends[1]?.className.split(/\s+/)).toContain("text-warning-text!");
	});

	// FIX-03: the overview printed "0.0 pts" for an unchanged occupancy.
	it("say an unchanged figure in words, never 0.0 pts or 0%", () => {
		renderCards({
			occupancyTrend: occupancy(0),
			revenueTrend: revenue(1000, 0),
		});
		expect(trendLines()).toMatchObject({
			"Occupancy Rate": "Unchangedvs. 30 days ago",
			"Scheduled Rent": "Unchangedvs. 30 days ago",
		});
		const text = Object.values(trendLines()).join(" ");
		expect(text).not.toMatch(/0\.0 pts|\+0\.0|0\.0%|(^|[^\d])0%/);
	});

	it("say a change that rounds to zero in words too", () => {
		renderCards({
			occupancyTrend: occupancy(0.04),
			revenueTrend: revenue(1000, 0.4),
		});
		expect(trendLines()).toMatchObject({
			"Occupancy Rate": "Unchangedvs. 30 days ago",
			"Scheduled Rent": "Unchangedvs. 30 days ago",
		});
	});

	it("say there is no prior figure when nothing was scheduled then", () => {
		renderCards({
			occupancyTrend: occupancy(75),
			revenueTrend: revenue(0, null),
		});
		expect(trendLines()["Scheduled Rent"]).toBe(
			"No rent scheduled 30 days ago",
		);
		// No 0%, Infinity or NaN in its place.
		expect(trendLines()["Scheduled Rent"]).not.toMatch(/%|Infinity|NaN/);
	});

	it("say the change is unavailable when the server states no window", () => {
		renderCards({
			occupancyTrend: occupancy(0, null),
			revenueTrend: revenue(1000, 0, null),
		});
		expect(trendLines()).toMatchObject({
			"Occupancy Rate": "Change unavailable",
			"Scheduled Rent": "Change unavailable",
		});
		expect(screen.queryByText(/vs\.? 30 days ago/)).not.toBeInTheDocument();
	});

	it("show no trend line while the dashboard payload loads", () => {
		renderCards();
		expect(document.querySelectorAll("[data-slot=stat-trend]")).toHaveLength(0);
	});

	it("name the occupied-units figure for what it counts", () => {
		renderCards();
		const labels = [...document.querySelectorAll("[data-slot=stat-label]")].map(
			(label) => label.textContent,
		);
		// It counts stats.units.occupied, not tenants (FIX-04).
		expect(labels).toEqual([
			"Occupancy Rate",
			"Occupied Units",
			"Scheduled Rent",
			"Open Maintenance",
		]);
	});

	// The open-maintenance line goes through the dashboard's chip too (FIX-03),
	// so both surfaces word its change alike; a rise is the warning there.
	it.each([
		[1, "+50%vs. 30 days ago", "text-warning-text!"],
		[-1, "\u221225%vs. 30 days ago", "text-success-text"],
		[0, "Unchangedvs. 30 days ago", "text-muted-foreground"],
		[3, "None open 30 days ago", "text-muted-foreground"],
	])(
		"state open maintenance's change of %s as the dashboard does",
		(change, text, tone) => {
			renderCards({ maintenanceTrend: openTrend(change, WINDOW) });
			const line = maintenanceLine();
			expect(line?.textContent).toBe(text);
			expect(line?.className).toContain(tone);
			expect(document.body.textContent).not.toMatch(/last week/);
		},
	);

	it("say open maintenance's change is unavailable with no window, and show none without a trend", () => {
		renderCards({ maintenanceTrend: openTrend(-1, null) });
		expect(maintenanceLine()?.textContent).toBe("Change unavailable");
		renderCards({ maintenanceTrend: null });
		renderCards({ maintenanceTrend: undefined });
		expect(screen.getAllByText("Change unavailable")).toHaveLength(1);
	});
});

describe("expenses stats", () => {
	function renderStats(
		yearOverYear: Parameters<typeof ExpenseStats>[0]["yearOverYear"],
	) {
		return render(
			<ExpenseStats
				totalExpenses={1200}
				monthlyAvg={100}
				yearOverYear={yearOverYear}
			/>,
		);
	}
	const PRIOR = { start_date: "2025-01-01", end_date: "2025-11-02" };

	// monthly_average is the trailing 12 months, zero-filled (get_expense_summary),
	// beside a year-to-date total: the tile said only "avg per month" (part P).
	it("state the monthly average's window", () => {
		renderStats({ status: "ready", change: 12.5, priorPeriod: PRIOR });
		expect(screen.getByText("per month, last 12 months")).toBeInTheDocument();
		expect(screen.getByText("year to date")).toBeInTheDocument();
		expect(screen.queryByText("avg per month")).not.toBeInTheDocument();
	});

	it("show no Maintenance tile, which could only restate Total Expenses", () => {
		// Every expense is on a maintenance request and the categories are
		// vendor names: the tile looked for a "maintenance" category and read $0.
		renderStats({ status: "ready", change: 12.5, priorPeriod: PRIOR });
		const labels = [...document.querySelectorAll("[data-slot=stat-label]")].map(
			(label) => label.textContent,
		);
		expect(labels).toEqual(["Total Expenses", "Monthly Average", "YoY Change"]);
		expect(screen.queryByText(/% of total/)).not.toBeInTheDocument();
	});

	it("show the year over year against the prior period", () => {
		renderStats({ status: "ready", change: 12.5, priorPeriod: PRIOR });
		expect(screen.getByText("YoY Change")).toBeInTheDocument();
		const tile = screen.getByText("YoY Change").closest("[data-slot=stat]");
		expect(tile?.querySelector("[data-slot=stat-value]")?.textContent).toBe(
			"+12.5%",
		);
		expect(tile?.querySelector("[data-slot=stat-value]")?.className).toContain(
			"text-destructive-text",
		);
		expect(screen.getByText("vs Jan 1 to Nov 2, 2025")).toBeInTheDocument();
	});

	it("show a fall in spending as a fall", () => {
		renderStats({ status: "ready", change: -4.04, priorPeriod: PRIOR });
		const value = screen
			.getByText("YoY Change")
			.closest("[data-slot=stat]")
			?.querySelector("[data-slot=stat-value]");
		expect(value?.textContent).toBe("−4.0%");
		expect(value?.className).toContain("text-success-text");
	});

	/** The YoY tile, its value and its indicator. */
	function yoyTile() {
		const tile = screen.getByText("YoY Change").closest("[data-slot=stat]");
		return {
			tile,
			value: tile?.querySelector("[data-slot=stat-value]"),
			indicator: tile?.querySelector("[data-slot=stat-indicator]"),
		};
	}

	// FIX-03: a change that rounds to 0.0 is a word, never "0.0%".
	it.each([
		["no change", 0],
		["a rise that rounds to 0.0", 0.04],
		["a fall that rounds to 0.0", -0.04],
	])("read %s as Unchanged", (_what, change) => {
		renderStats({ status: "ready", change, priorPeriod: PRIOR });
		const { tile, value, indicator } = yoyTile();
		expect(value?.textContent).toBe("Unchanged");
		expect(value?.className).not.toContain("text-muted-foreground");
		expect(value?.className).not.toContain("text-destructive-text");
		expect(value?.className).not.toContain("text-success-text");
		expect(tile?.textContent).not.toMatch(/0\.0%/);
		expect(indicator?.getAttribute("data-color")).toBe("primary");
		expect(indicator?.querySelector("svg.lucide-minus")).not.toBeNull();
		expect(screen.getByText("vs Jan 1 to Nov 2, 2025")).toBeInTheDocument();
	});

	it("print a change that rounds to 0.1 as a figure", () => {
		renderStats({ status: "ready", change: 0.05, priorPeriod: PRIOR });
		const { value, indicator } = yoyTile();
		expect(value?.textContent).toBe("+0.1%");
		expect(value?.className).toContain("text-destructive-text");
		expect(indicator?.getAttribute("data-color")).toBe("destructive");
	});

	it("print a fall that rounds to 0.1 as a figure, like the rise", () => {
		renderStats({ status: "ready", change: -0.05, priorPeriod: PRIOR });
		const { value, indicator } = yoyTile();
		expect(value?.textContent).toBe("−0.1%");
		expect(value?.className).toContain("text-success-text");
		expect(indicator?.getAttribute("data-color")).toBe("success");
	});

	it("print a fall to one decimal with the typographic minus", () => {
		renderStats({ status: "ready", change: -12.34, priorPeriod: PRIOR });
		const { value, indicator } = yoyTile();
		expect(value?.textContent).toBe("\u221212.3%");
		expect(value?.className).toContain("text-success-text");
		expect(indicator?.getAttribute("data-color")).toBe("success");
	});

	it("say there is no prior figure when nothing was spent then", () => {
		renderStats({ status: "ready", change: null, priorPeriod: PRIOR });
		expect(screen.getByText("No prior figure")).toBeInTheDocument();
		expect(
			screen.getByText("Nothing spent Jan 1 to Nov 2, 2025"),
		).toBeInTheDocument();
		expect(screen.queryByText("--")).not.toBeInTheDocument();
	});

	it("say the change is unavailable when the server states no prior period", () => {
		renderStats({ status: "unavailable" });
		expect(screen.getByText("Unavailable")).toBeInTheDocument();
		expect(screen.getByText("Year-over-year pending")).toBeInTheDocument();
		expect(screen.queryByText("--")).not.toBeInTheDocument();
	});
});

describe("financial analytics page", () => {
	const source = readFileSync(
		join(process.cwd(), "src/app/(owner)/analytics/financial/page.tsx"),
		"utf8",
	);

	it("renders no Billing Timeline or Invoice Summary card", () => {
		expect(source).not.toContain("Billing Timeline");
		expect(source).not.toContain("Invoice Summary");
		expect(source).not.toContain("BillingTimelineChart");
		expect(source).not.toContain("InvoiceSummaryList");
	});
});
