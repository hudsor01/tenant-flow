/**
 * @vitest-environment jsdom
 * Each row of the restored stat tiles is one height (66.2-39, part M).
 *
 * A grid row stretches its items, but the items are BlurFade wrappers and the
 * tiles inside kept their own height, so a tile whose trend line or
 * description wrapped stood taller than its neighbours: measured on the
 * production build, the overview's tiles read 113/90/133/110 px at 1280 and
 * the expenses page's YoY tile 162 px beside a 110 px one at 390. Each wrapper
 * now fills its cell and each tile its wrapper, its rows held to the top.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { FinancialOverviewStats } from "#app/(owner)/analytics/financial/_components/financial-overview-stats";
import { AnalyticsStatCards } from "#app/(owner)/analytics/overview/analytics-stat-cards";
import { PerformanceStatCards } from "#app/(owner)/analytics/property-performance/performance-stat-cards";
import { LeasesStatCards } from "#app/(owner)/leases/leases-stat-cards";
import { ExpenseStats } from "#app/(owner)/reports/expenses/_components/expense-stats";
import { PropertyStatsSection } from "#components/properties/property-stats-section";
import { TenantStats } from "#components/tenants/tenant-stats";
import { TooltipProvider } from "#components/ui/tooltip";
import { render } from "#test/utils/test-render";
import type { MetricTrend } from "#types/analytics";

/**
 * Every label keeps two lines' height (min-h-10), the rows held to the top, so
 * a label that wraps leaves the figures in a row on one line (part Q, measured
 * on the production build). A row whose labels wrap at lg with the rail
 * expanded releases it on its own width: its grid is the `container` named
 * here and the release is that container's 56rem variant, never a viewport
 * one (66.2-39 fix round 4, G38, K1). Without a name, the row releases at lg
 * (measured to fit there: see reservation-release-keys-on-the-row.test.ts).
 */
function expectTwoLineLabels(container?: string) {
	expectRowsOneHeight();
	const labels = [...document.querySelectorAll("[data-slot=stat-label]")];
	expect(labels.length).toBeGreaterThan(0);
	for (const label of labels) {
		const classes = label.className.split(/\s+/);
		expect(classes).toContain("min-h-10");
		if (container === undefined) {
			expect(classes).toContain("lg:min-h-0");
			continue;
		}
		expect(classes).toContain(`@4xl/${container}:min-h-0`);
		expect(classes).not.toContain("lg:min-h-0");
		// The row's grid (the tile is a grid of its own) sits in the named
		// container: a container query styles only its descendants, and the
		// grid's columns step on it too (66.2-39 fix round 4, Part 8c).
		const row = label.closest("[data-slot=stat]")?.parentElement?.parentElement;
		expect(row?.className.split(/\s+/)).toContain("grid");
		expect(row?.parentElement?.className.split(/\s+/)).toContain(
			`@container/${container}`,
		);
	}
}

function expectRowsOneHeight() {
	const tiles = [...document.querySelectorAll("[data-slot=stat]")];
	expect(tiles.length).toBeGreaterThan(0);
	for (const tile of tiles) {
		expect(tile.className).toContain("h-full");
		expect(tile.className).toContain("content-start");
		expect(tile.parentElement?.className ?? "").toContain("h-full");
	}
}

/** A trend whose server states no window: the chip says it is unavailable. */
const UNAVAILABLE_TREND: MetricTrend = {
	current: 0,
	previous: 0,
	change: 0,
	percentChange: null,
	trend: "stable",
	window: null,
};

describe("stat rows", () => {
	// "Total Tenants" and "Pending Signature" wrap at 390 (measured on the
	// production build: 40 high beside 20-high "Active" and "Ended"), and with
	// the rail expanded from 1024 to 1152px (fix round 4, G38). Held to the
	// top, their figures sat 20 px below their neighbours' (part Q).
	it("keep the tenants tiles' figures on one line when a label wraps", () => {
		render(
			<TenantStats
				totalTenants={3}
				activeTenants={1}
				pendingTenants={1}
				endedTenants={1}
			/>,
		);
		expect(document.querySelectorAll("[data-slot=stat]")).toHaveLength(4);
		expectTwoLineLabels("tenant-stats");
	});

	// "Pending Signature" (66.2-39 part P, one label per lease status) wraps to
	// two lines at 390, measured on the production build: 113 x 40 beside a
	// 20-high "Expiring Soon". Since QA 2026-11-28 S-03 the tiles are the Stat
	// primitive, held as the tenants row is: each label keeps two lines' height
	// until the row is 56rem wide, so the figures in a row stay on one line.
	it("keep the leases tiles' figures on one line when a label wraps", () => {
		render(
			<LeasesStatCards
				totalLeases={2}
				activeLeases={1}
				expiringLeases={1}
				pendingLeases={1}
			/>,
		);
		expect(document.querySelectorAll("[data-slot=stat]")).toHaveLength(4);
		expectTwoLineLabels("lease-stats");
	});

	// "Open Maintenance" wraps beside one-line labels (measured: its figure 20
	// px lower, part Q), with the rail expanded from 1088 to 1176px too (fix
	// round 4, K1).
	it("keep the overview's figures on one line when a label wraps", () => {
		render(
			<AnalyticsStatCards
				occupancyRate={75}
				occupiedUnits={3}
				monthlyRevenue={2470}
				scheduledMargin={12}
				openMaintenance={2}
				maintenanceTrend={undefined}
				occupancyTrend={UNAVAILABLE_TREND}
				revenueTrend={UNAVAILABLE_TREND}
			/>,
		);
		expectTwoLineLabels("analytics-stats");
	});

	it("hold the expenses page's tiles to one height", () => {
		render(
			<ExpenseStats
				totalExpenses={1}
				monthlyAvg={1}
				yearOverYear={{ status: "unavailable" }}
			/>,
		);
		expectRowsOneHeight();
	});

	// "Scheduled Margin" wraps at 390 beside "Scheduled Net" (measured: its
	// figure 20 px lower, part Q).
	it("keep the financial overview's figures on one line when a label wraps", () => {
		render(
			<TooltipProvider>
				<FinancialOverviewStats
					metrics={{
						totalRevenue: 1,
						totalCollected: 1,
						netIncome: 1,
						profitMargin: 100,
					}}
				/>
			</TooltipProvider>,
		);
		expectTwoLineLabels();
	});

	// "Best performer" (now "Highest occupancy", fix list P1-7) wraps beside
	// one-line labels (measured: its figure 20 px lower, part Q), with the
	// rail expanded from 1056 to 1200px too (fix round 4, K1).
	it("keep the property performance figures on one line when a label wraps", () => {
		render(
			<PerformanceStatCards
				metrics={{
					totalProperties: 2,
					totalUnits: 3,
					occupiedUnits: 2,
					averageOccupancy: 66.7,
					rentReceived: 1200,
					rentReceivedWindow: null,
					bestPerformer: "Oak House",
				}}
			/>,
		);
		expect(document.querySelectorAll("[data-slot=stat]")).toHaveLength(4);
		expectTwoLineLabels("performance-stats");
	});

	// Part Q reserved two lines for every label: "Occupied Rent" wrapped at 390
	// beside "Available" and dropped its figure 20px. Since fix round 4, Part
	// 8c, each icon sits beside its label and the columns step on the row's
	// width, where no label wraps (Occupied Rent, 90.44px, beside a 36px icon
	// in a tile of 192px or more), so no label reserves a second line; every
	// icon keeps its size and every figure stays on one line.
	it("keep the properties page's labels on one line beside icons that never shrink", () => {
		render(
			<PropertyStatsSection
				summary={{
					totalProperties: 2,
					totalUnits: 3,
					occupiedUnits: 2,
					availableUnits: 1,
					maintenanceUnits: 0,
					overallOccupancyRate: 67,
					totalMonthlyRevenue: 1800,
				}}
			/>,
		);
		// The tiles are the Stat primitive (QA 2026-11-28 S-03): its indicator
		// shares the label's row and never shrinks, and its value spans the tile
		// on one line (stat-rows-hold-their-figures.test.tsx pins the primitive).
		const tiles = [...document.querySelectorAll("[data-slot=stat]")];
		expect(tiles).toHaveLength(4);
		const grid = tiles[0]?.parentElement;
		expect(grid?.className.split(/\s+/)).toContain("grid");
		expect(grid?.parentElement?.className.split(/\s+/)).toContain(
			"@container/property-stats",
		);
		for (const tile of tiles) {
			const label = tile.querySelector("[data-slot=stat-label]");
			expect(label?.className ?? "").not.toContain("min-h-10");
			const chip = tile.querySelector("[data-slot=stat-indicator]");
			expect(chip?.className.split(/\s+/) ?? []).toContain("shrink-0");
			const figure = tile.querySelector("[data-slot=stat-value]");
			expect(figure?.className.split(/\s+/) ?? []).toEqual(
				expect.arrayContaining(["typography-stat", "whitespace-nowrap"]),
			);
		}
	});

	it("hold the maintenance insights' two chart cards to one height", () => {
		const source = readFileSync(
			join(
				process.cwd(),
				"src/components/analytics/maintenance-insights-section.tsx",
			),
			"utf8",
		);
		for (const delay of ["0.1", "0.2"]) {
			expect(source).toContain(
				`<BlurFade delay={${delay}} className="h-full">\n\t\t\t\t\t<div className="h-full bg-card`,
			);
		}
	});
});
