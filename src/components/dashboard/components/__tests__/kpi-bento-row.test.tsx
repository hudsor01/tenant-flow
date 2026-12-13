/**
 * Pin the Phase 3 KpiBentoRow contract (03-UI-SPEC § 13.2).
 *
 * - 3 tiles of its own, in order (the dashboard hands it a fourth); the
 *   Properties, Units and Active leases tiles left with the 2026-12-12 audit
 * - Sparklines on tiles 0 + 1 only, and never a flat one
 * - `metricTrends.<field> === null` → omit the trend chip (D-09 honesty)
 * - Skeleton ↔ tile-grid branch render is mutually exclusive
 * - aria-label matches buildTileAriaLabel template
 * - Reduced-motion bypasses BlurFade wrapping
 * - Down-trend warning override class applied
 * - Sparkline-data-too-thin guard (length < 2 → no sparkline)
 * - NaN occupancy guard (renders 0%, does not crash)
 * - QA 2026-11-29 F43: no change reads "Unchanged", never "0%"; a handed
 *   tile (the collection rate) is the row's last listitem; every row of the
 *   grid is one height and the grid has four columns at most
 */

import { render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Mock KpiSparkline since it's dynamically imported with ssr:false and uses recharts.
vi.mock("#components/dashboard/components/kpi-sparkline", () => ({
	KpiSparkline: ({ ariaLabel }: { ariaLabel: string }) => (
		<div role="img" aria-label={ariaLabel} data-testid="sparkline-mock" />
	),
}));

import {
	buildKpiTileConfigs,
	KPI_TILE_CLASS,
	KpiBentoRow,
} from "#components/dashboard/components/kpi-bento-row";
import type { KpiBentoRowProps } from "#components/dashboard/components/kpi-helpers";
import type { MetricTrend, TimeSeriesDataPoint } from "#types/analytics";
import type { DashboardStats } from "#types/stats";

function makeTrend(overrides: Partial<MetricTrend> = {}): MetricTrend {
	return {
		current: 100,
		previous: 90,
		change: 10,
		percentChange: 12,
		trend: "up",
		window: { start_date: "2026-10-03", end_date: "2026-11-02" },
		...overrides,
	};
}

const sparklineData: TimeSeriesDataPoint[] = Array.from(
	{ length: 30 },
	(_, i) => ({
		date: `2026-04-${String(i + 1).padStart(2, "0")}`,
		value: 1000 + i * 50,
	}),
);

const mockStats: DashboardStats = {
	properties: {
		total: 12,
		occupied: 9,
		vacant: 3,
		occupancyRate: 75,
		totalMonthlyRent: 130500,
		averageRent: 1500,
	},
	tenants: {
		total: 30,
		active: 28,
		inactive: 2,
		newThisMonth: 1,
	},
	units: {
		total: 100,
		occupied: 87,
		vacant: 10,
		maintenance: 3,
		available: 10,
		averageRent: 1500,
		occupancyRate: 87,
		totalPotentialRent: 150000,
		totalActualRent: 130500,
	},
	leases: {
		total: 100,
		active: 87,
		expired: 8,
		expiringSoon: 3,
	},
	maintenance: {
		total: 22,
		open: 4,
		inProgress: 6,
		completed: 12,
		completedToday: 1,
		avgResolutionTime: 2.4,
		byPriority: { low: 4, normal: 12, high: 4, urgent: 2 },
	},
	revenue: { monthly: 14250, yearly: 171000 },
};

const mockTrends: KpiBentoRowProps["metricTrends"] = {
	occupancyRate: makeTrend({ trend: "stable", percentChange: 0 }),
	activeTenants: makeTrend({ trend: "up", percentChange: 6 }),
	monthlyRevenue: makeTrend({ trend: "up", percentChange: 12 }),
	openMaintenance: makeTrend({ trend: "down", percentChange: -8 }),
};

const mockTimeSeries: KpiBentoRowProps["timeSeries"] = {
	occupancyRate: sparklineData,
	monthlyRevenue: sparklineData,
};

function stubMatchMedia(matches: boolean) {
	vi.stubGlobal(
		"matchMedia",
		vi.fn().mockImplementation((media: string) => ({
			matches,
			media,
			addEventListener: vi.fn(),
			removeEventListener: vi.fn(),
			addListener: vi.fn(),
			removeListener: vi.fn(),
			dispatchEvent: vi.fn(),
			onchange: null,
		})),
	);
}

describe("KpiBentoRow", () => {
	beforeEach(() => {
		stubMatchMedia(false);
	});
	afterEach(() => {
		vi.unstubAllGlobals();
	});

	it("declares the kpi-bento container with a utility, not an inline style", () => {
		render(
			<KpiBentoRow
				isLoading={false}
				stats={mockStats}
				metricTrends={mockTrends}
				timeSeries={mockTimeSeries}
			/>,
		);
		const grid = screen.getByRole("list");
		expect(grid.classList.contains("@container/kpi-bento")).toBe(true);
		expect(grid.getAttribute("style")).toBeNull();
	});

	// A container query matches ancestors only, so a `@…/kpi-bento:` variant on
	// the element that declares `@container/kpi-bento` can never apply (66.2-39
	// F6). Checked on the loaded grid and on its skeleton twin.
	it.each([
		["loaded", false],
		["loading", true],
	] as const)(
		"never queries kpi-bento on the %s grid that declares it",
		(_state, isLoading) => {
			const { container } = render(
				<KpiBentoRow
					isLoading={isLoading}
					stats={mockStats}
					metricTrends={mockTrends}
					timeSeries={mockTimeSeries}
				/>,
			);
			const declaring = Array.from(
				container.querySelectorAll<HTMLElement>("[class]"),
			).filter((el) => el.classList.contains("@container/kpi-bento"));
			expect(declaring).toHaveLength(1);
			const selfQueries = Array.from(declaring[0]?.classList ?? []).filter(
				(c) => /^@[^/]+\/kpi-bento:/.test(c),
			);
			expect(selfQueries).toEqual([]);
		},
	);

	it("renders its 3 tiles in order", () => {
		render(
			<KpiBentoRow
				isLoading={false}
				stats={mockStats}
				metricTrends={mockTrends}
				timeSeries={mockTimeSeries}
			/>,
		);
		const items = screen.getAllByRole("listitem");
		expect(items).toHaveLength(3);
		const labels = items.map(
			(item) => item.querySelector("[data-slot=stat-label]")?.textContent,
		);
		// The first tile is the active leases' rent: scheduled (66.2-39 part P).
		expect(labels).toEqual(["Scheduled Rent", "Occupancy", "Open maintenance"]);
	});

	it("renders sparklines on tiles 0+1 only", async () => {
		render(
			<KpiBentoRow
				isLoading={false}
				stats={mockStats}
				metricTrends={mockTrends}
				timeSeries={mockTimeSeries}
			/>,
		);
		// KpiSparkline is loaded via next/dynamic; the mocked module resolves on a
		// microtask after the initial (loading-skeleton) render, so wait for it.
		const sparklineImgs = await screen.findAllByRole("img");
		expect(sparklineImgs).toHaveLength(2);
		const items = screen.getAllByRole("listitem");
		expect(items[0]?.querySelector("[role=img]")).not.toBeNull();
		expect(items[1]?.querySelector("[role=img]")).not.toBeNull();
		expect(items[2]?.querySelector("[role=img]")).toBeNull();
	});

	it("draws no sparkline for a flat series", async () => {
		const flat = sparklineData.map((point) => ({ ...point, value: 5000 }));
		render(
			<KpiBentoRow
				isLoading={false}
				stats={mockStats}
				metricTrends={mockTrends}
				timeSeries={{ occupancyRate: sparklineData, monthlyRevenue: flat }}
			/>,
		);
		const items = screen.getAllByRole("listitem");
		await waitFor(() => {
			expect(items[1]?.querySelector("[role=img]")).not.toBeNull();
		});
		expect(items[0]?.querySelector("[role=img]")).toBeNull();
	});

	it("shows a trend chip on every tile", () => {
		render(
			<KpiBentoRow
				isLoading={false}
				stats={mockStats}
				metricTrends={mockTrends}
				timeSeries={mockTimeSeries}
			/>,
		);
		for (const item of screen.getAllByRole("listitem")) {
			expect(item.querySelector("[data-slot=stat-trend]")).not.toBeNull();
		}
	});

	it("metricTrends.monthlyRevenue === null omits the Revenue trend chip", () => {
		const trends: KpiBentoRowProps["metricTrends"] = {
			...mockTrends,
			monthlyRevenue: null,
		};
		render(
			<KpiBentoRow
				isLoading={false}
				stats={mockStats}
				metricTrends={trends}
				timeSeries={mockTimeSeries}
			/>,
		);
		const items = screen.getAllByRole("listitem");
		expect(items[0]?.querySelector("[data-slot=stat-trend]")).toBeNull();
		expect(items[1]?.querySelector("[data-slot=stat-trend]")).not.toBeNull();
	});

	it("loading state renders skeleton, hides loaded-tiles section", () => {
		const { rerender } = render(
			<KpiBentoRow
				isLoading={true}
				stats={null}
				metricTrends={null}
				timeSeries={null}
			/>,
		);
		expect(screen.queryByTestId("kpi-bento-row")).toBeNull();
		const loadingSection = screen.getByTestId("kpi-bento-row-loading");
		expect(loadingSection.getAttribute("aria-busy")).toBe("true");
		// IN-03 cycle-1 fix: scope the presentation query to the loading
		// grid — `screen.getAllByRole` is unscoped and would catch any
		// stray decorative element elsewhere in the render tree.
		const skeletons = within(loadingSection).getAllByRole("presentation");
		expect(skeletons).toHaveLength(3);

		rerender(
			<KpiBentoRow
				isLoading={false}
				stats={mockStats}
				metricTrends={mockTrends}
				timeSeries={mockTimeSeries}
			/>,
		);
		expect(screen.queryByTestId("kpi-bento-row-loading")).toBeNull();
		expect(screen.queryByTestId("kpi-bento-row")).not.toBeNull();
	});

	it("Scheduled Rent aria-label matches buildTileAriaLabel template", () => {
		render(
			<KpiBentoRow
				isLoading={false}
				stats={mockStats}
				metricTrends={mockTrends}
				timeSeries={mockTimeSeries}
			/>,
		);
		const revenueItem = screen.getAllByRole("listitem")[0];
		const stat = revenueItem?.querySelector("[aria-label]");
		expect(stat?.getAttribute("aria-label")).toBe(
			// WR-04 cycle-1 fix: "this month" now lives in spokenDescription
			// (symmetric with the other tiles), not baked into spokenValue.
			"Scheduled Rent: $14,250. This month. Up 12 percent vs. 30 days ago.",
		);
	});

	// The narrated label sits on the Stat div; a role-less div cannot be
	// named, so the tile is a named group (66.2-39).
	it("exposes each tile's narrated label on a named group", () => {
		render(
			<KpiBentoRow
				isLoading={false}
				stats={mockStats}
				metricTrends={mockTrends}
				timeSeries={mockTimeSeries}
			/>,
		);
		expect(
			screen.getByRole("group", {
				name: "Scheduled Rent: $14,250. This month. Up 12 percent vs. 30 days ago.",
			}),
		).toBeInTheDocument();
	});

	it("reduced-motion renders KPI tiles without BlurFade wrappers", () => {
		stubMatchMedia(true);
		const { container } = render(
			<KpiBentoRow
				isLoading={false}
				stats={mockStats}
				metricTrends={mockTrends}
				timeSeries={mockTimeSeries}
			/>,
		);
		expect(container.querySelectorAll('[data-slot="blur-fade"]')).toHaveLength(
			0,
		);
		expect(screen.getAllByRole("listitem")).toHaveLength(3);
	});

	it("default motion wraps each KPI tile in one BlurFade inside its listitem", () => {
		stubMatchMedia(false);
		const { container } = render(
			<KpiBentoRow
				isLoading={false}
				stats={mockStats}
				metricTrends={mockTrends}
				timeSeries={mockTimeSeries}
			/>,
		);
		const wrappers = container.querySelectorAll('[data-slot="blur-fade"]');
		expect(wrappers).toHaveLength(3);
		for (const wrapper of wrappers) {
			expect(wrapper.parentElement?.getAttribute("role")).toBe("listitem");
		}
		expect(screen.getAllByRole("listitem")).toHaveLength(3);
	});

	// CP-4 follow-up: a narrow tile used to split "$" from "7,500" because the
	// prefix and the ticker were separate inline boxes in the stat's 1fr/auto
	// grid row; the value never breaks. Part 8c (66.2-39 fix round 4): the
	// label and the value shared one wrapping row, so a tile whose value did
	// not fit beside its label put it a line below its neighbours' values. The
	// value now has a line of its own under the label in every tile.
	it("puts each label above its non-wrapping value, both children of the stat", () => {
		stubMatchMedia(true);
		render(
			<KpiBentoRow
				isLoading={false}
				stats={mockStats}
				metricTrends={mockTrends}
				timeSeries={mockTimeSeries}
			/>,
		);
		const items = screen.getAllByRole("listitem");
		expect(items).toHaveLength(3);
		for (const item of items) {
			const stat = item.querySelector('[data-slot="stat"]');
			const slots = Array.from(stat?.children ?? []).map((child) =>
				child.getAttribute("data-slot"),
			);
			expect(slots.slice(0, 2)).toEqual(["stat-label", "stat-value"]);
			expect(stat?.querySelector('[data-slot="kpi-heading"]')).toBeNull();
			const value = stat?.querySelector(':scope > [data-slot="stat-value"]');
			expect(value?.className.split(/\s+/)).toContain("whitespace-nowrap");
		}
		const revenueValue = items[0]?.querySelector('[data-slot="stat-value"]');
		expect(revenueValue?.textContent).toBe("$14,250");
		// The ticker formats the dollars itself (66.2-39): a separate "$" box
		// put a negative value's sign after the symbol ("$-250").
		expect(revenueValue?.children).toHaveLength(1);
		const ticker = revenueValue?.firstElementChild;
		expect(ticker?.textContent).toBe("$14,250");
		// Under reduced motion too, the "$" is its own span outside the digits'
		// tracking-wider, so it keeps the stat's tight tracking (66.2-39 fix
		// round 3, F51; VD-71).
		const parts = [...(ticker?.children ?? [])];
		expect(parts.map((part) => part.textContent)).toEqual(["", "$", "14,250"]);
		const symbol = parts.find((part) => part.textContent === "$");
		const digits = parts.find((part) => part.textContent === "14,250");
		expect(symbol?.className.split(/\s+/) ?? []).not.toContain(
			"tracking-wider",
		);
		expect(digits?.className.split(/\s+/)).toContain("tracking-wider");
		const occupancyValue = items[1]?.querySelector('[data-slot="stat-value"]');
		expect(occupancyValue?.textContent).toBe("87%");
	});

	// A tile's no-prior copy is what its chip says with no earlier figure, and
	// only a percent chip has that branch: a points chip always states its
	// change, a trendless tile shows no chip (66.2-39 fix round 3, F44).
	it("carries no-prior copy exactly where a chip can show it", () => {
		if (!mockTrends || !mockTimeSeries) throw new Error("fixtures unset");
		const tiles = buildKpiTileConfigs(mockStats, mockTrends, mockTimeSeries);
		expect(tiles).toHaveLength(3);
		for (const tile of tiles) {
			const canShow = tile.trend !== null && tile.trendUnit === "percent";
			expect(
				{ id: tile.id, hasCopy: tile.noPriorText !== "" },
				tile.id,
			).toEqual({ id: tile.id, hasCopy: canShow });
		}
	});

	it("states the window each chip computes, never 'last month'", () => {
		const { container } = render(
			<KpiBentoRow
				isLoading={false}
				stats={mockStats}
				metricTrends={mockTrends}
				timeSeries={mockTimeSeries}
			/>,
		);
		const chips = [...container.querySelectorAll("[data-slot=stat-trend]")].map(
			(chip) => chip.textContent,
		);
		expect(chips).toEqual([
			"+12%vs. 30 days ago",
			"+10.0 ptsvs. 30 days ago",
			"\u22128%vs. 30 days ago",
		]);
		expect(container.textContent).not.toContain("last month");
	});

	it("shows occupancy's change in percentage points, as the overview tile does", () => {
		render(
			<KpiBentoRow
				isLoading={false}
				stats={mockStats}
				metricTrends={{
					...mockTrends,
					occupancyRate: makeTrend({
						current: 75,
						previous: 100,
						change: -25,
						percentChange: -25,
						trend: "down",
					}),
				}}
				timeSeries={mockTimeSeries}
			/>,
		);
		const chip = screen
			.getAllByRole("listitem")[1]
			?.querySelector("[data-slot=stat-trend]");
		expect(chip?.textContent).toBe("\u221225.0 ptsvs. 30 days ago");
	});

	it("says there was no prior figure when percentChange is null", () => {
		render(
			<KpiBentoRow
				isLoading={false}
				stats={mockStats}
				metricTrends={{
					...mockTrends,
					monthlyRevenue: makeTrend({ previous: 0, percentChange: null }),
					openMaintenance: makeTrend({ previous: 0, percentChange: null }),
				}}
				timeSeries={mockTimeSeries}
			/>,
		);
		const items = screen.getAllByRole("listitem");
		expect(items[0]?.querySelector("[data-slot=stat-trend]")?.textContent).toBe(
			"No rent scheduled 30 days ago",
		);
		expect(items[2]?.querySelector("[data-slot=stat-trend]")?.textContent).toBe(
			"None open 30 days ago",
		);
		expect(items[0]?.textContent).not.toContain("0%");
	});

	it("says the change is unavailable when the server states no window", () => {
		render(
			<KpiBentoRow
				isLoading={false}
				stats={mockStats}
				metricTrends={{
					occupancyRate: makeTrend({ window: null }),
					activeTenants: makeTrend({ window: null }),
					monthlyRevenue: makeTrend({ window: null }),
					openMaintenance: makeTrend({ window: null }),
				}}
				timeSeries={mockTimeSeries}
			/>,
		);
		const chips = screen
			.getAllByRole("listitem")
			.map((item) => item.querySelector("[data-slot=stat-trend]")?.textContent)
			.filter((text) => text !== undefined);
		expect(chips).toEqual([
			"Change unavailable",
			"Change unavailable",
			"Change unavailable",
		]);
	});

	it("colours open maintenance's fall as good news and its rise as the warning", () => {
		const warning = /(?:^|\s)text-warning-text!(?:\s|$)/;
		const maintenanceChip = () =>
			screen
				.getAllByRole("listitem")[2]
				?.querySelector("[data-slot=stat-trend]");
		const { rerender } = render(
			<KpiBentoRow
				isLoading={false}
				stats={mockStats}
				metricTrends={mockTrends}
				timeSeries={mockTimeSeries}
			/>,
		);
		// Fewer open requests than 30 days ago.
		expect(maintenanceChip()?.className).not.toMatch(warning);
		expect(maintenanceChip()?.className).toContain("text-success-text");

		rerender(
			<KpiBentoRow
				isLoading={false}
				stats={mockStats}
				metricTrends={{
					...mockTrends,
					openMaintenance: makeTrend({ trend: "up", percentChange: 25 }),
					monthlyRevenue: makeTrend({ trend: "down", percentChange: -5 }),
				}}
				timeSeries={mockTimeSeries}
			/>,
		);
		expect(maintenanceChip()?.className).toMatch(warning);
		// The direction stays the arrow's; only the colour reads it as bad news.
		expect(maintenanceChip()?.getAttribute("data-trend")).toBe("up");
		// Scheduled rent keeps the usual reading: its fall is the warning.
		const rentChip = screen
			.getAllByRole("listitem")[0]
			?.querySelector("[data-slot=stat-trend]");
		expect(rentChip?.className).toMatch(warning);
	});

	it("sparkline-data-too-thin guard: data length 1 → no sparkline", async () => {
		const thinTimeSeries: KpiBentoRowProps["timeSeries"] = {
			occupancyRate: sparklineData,
			monthlyRevenue: [{ date: "2026-05-01", value: 1000 }],
		};
		render(
			<KpiBentoRow
				isLoading={false}
				stats={mockStats}
				metricTrends={mockTrends}
				timeSeries={thinTimeSeries}
			/>,
		);
		const items = screen.getAllByRole("listitem");
		// KpiSparkline is loaded via next/dynamic; wait for the mocked module to
		// resolve before asserting the thin-data guard suppressed tile 0's sparkline.
		await waitFor(() => {
			expect(items[1]?.querySelector("[role=img]")).not.toBeNull();
		});
		expect(items[0]?.querySelector("[role=img]")).toBeNull();
	});

	it("NaN occupancy guard renders 0% and does not crash", () => {
		const nanStats: DashboardStats = {
			...mockStats,
			units: { ...mockStats.units, occupancyRate: Number.NaN },
		};
		expect(() =>
			render(
				<KpiBentoRow
					isLoading={false}
					stats={nanStats}
					metricTrends={mockTrends}
					timeSeries={mockTimeSeries}
				/>,
			),
		).not.toThrow();
		const items = screen.getAllByRole("listitem");
		const occupancyValue = items[1]?.querySelector("[data-slot=stat-value]");
		expect(occupancyValue?.textContent).toMatch(/0/);
		expect(occupancyValue?.textContent).toMatch(/%/);
	});

	it("says no change in words, never a 0% or 0.0 pts chip (F43)", () => {
		const { container } = render(
			<KpiBentoRow
				isLoading={false}
				stats={mockStats}
				metricTrends={{
					...mockTrends,
					monthlyRevenue: makeTrend({
						current: 7500,
						previous: 7500,
						change: 0,
						percentChange: 0,
						trend: "stable",
					}),
					occupancyRate: makeTrend({
						current: 50,
						previous: 50,
						change: 0,
						percentChange: 0,
						trend: "stable",
					}),
				}}
				timeSeries={mockTimeSeries}
			/>,
		);
		const chips = [...container.querySelectorAll("[data-slot=stat-trend]")].map(
			(chip) => chip.textContent,
		);
		expect(chips.slice(0, 2)).toEqual([
			"Unchangedvs. 30 days ago",
			"Unchangedvs. 30 days ago",
		]);
		const items = screen.getAllByRole("listitem");
		expect(
			within(items[0] as HTMLElement)
				.getByRole("group")
				.getAttribute("aria-label"),
		).toContain("Unchanged vs. 30 days ago.");
		expect(chips.join(" ")).not.toMatch(/(^|[^\d])0%|0\.0 pts/);
	});

	it("reads an occupancy change that rounds to zero as unchanged (FIX-03)", () => {
		const { container } = render(
			<KpiBentoRow
				isLoading={false}
				stats={mockStats}
				metricTrends={{
					...mockTrends,
					occupancyRate: makeTrend({
						current: 50.04,
						previous: 50,
						change: 0.04,
						percentChange: 0.08,
						trend: "up",
					}),
				}}
				timeSeries={mockTimeSeries}
			/>,
		);
		const chip = container.querySelectorAll("[data-slot=stat-trend]")[1];
		expect(chip?.textContent).toBe("Unchangedvs. 30 days ago");
		expect(chip?.textContent).not.toMatch(/0\.0 pts/);
		const items = screen.getAllByRole("listitem");
		expect(
			within(items[1] as HTMLElement)
				.getByRole("group")
				.getAttribute("aria-label"),
		).toContain("Unchanged vs. 30 days ago.");
	});

	it("shows no percent for a change from zero, whatever percent the body sends (F43)", () => {
		render(
			<KpiBentoRow
				isLoading={false}
				stats={mockStats}
				metricTrends={{
					...mockTrends,
					monthlyRevenue: makeTrend({
						current: 7500,
						previous: 0,
						change: 7500,
						percentChange: 0,
						trend: "up",
					}),
				}}
				timeSeries={mockTimeSeries}
			/>,
		);
		const chip = screen
			.getAllByRole("listitem")[0]
			?.querySelector("[data-slot=stat-trend]");
		expect(chip?.textContent).toBe("No rent scheduled 30 days ago");
	});

	// Four tiles since the 2026-12-12 audit; their wave kept the seven-tile
	// delays (0, 1, 4, 7), so the last two arrived after a gap.
	it("brings the four tiles in one even step apart", () => {
		stubMatchMedia(false);
		const { container } = render(
			<KpiBentoRow
				isLoading={false}
				stats={mockStats}
				metricTrends={mockTrends}
				timeSeries={mockTimeSeries}
				extraTile={<div data-testid="extra-tile" />}
			/>,
		);
		const delays = Array.from(
			container.querySelectorAll<HTMLElement>('[data-slot="blur-fade"]'),
			(wrapper) =>
				wrapper.style.getPropertyValue("--tw-animation-delay") || "0ms",
		);
		expect(delays).toEqual(["0ms", "80ms", "160ms", "240ms"]);
	});

	it("renders a handed tile as the row's last listitem, in both branches (F43)", () => {
		const extra = <div data-testid="extra-tile" className={KPI_TILE_CLASS} />;
		const { rerender } = render(
			<KpiBentoRow
				isLoading={false}
				stats={mockStats}
				metricTrends={mockTrends}
				timeSeries={mockTimeSeries}
				extraTile={extra}
			/>,
		);
		const list = screen.getByRole("list");
		const items = within(list).getAllByRole("listitem");
		expect(items).toHaveLength(4);
		expect(
			within(items[3] as HTMLElement).getByTestId("extra-tile"),
		).toBeInTheDocument();
		// One, two or four columns, never three (2026-12-12 visual QA: the
		// fourth tile sat alone under three at 1280px).
		const classes = list.className.split(/\s+/);
		expect(classes).toEqual(
			expect.arrayContaining([
				"grid-cols-1",
				"@min-[30rem]/kpi-row:grid-cols-2",
				"@min-[30rem]/kpi-row:auto-rows-fr",
				"@4xl/kpi-row:grid-cols-4",
			]),
		);
		expect(classes.filter((c) => /grid-cols-/.test(c))).toHaveLength(3);

		rerender(
			<KpiBentoRow
				isLoading={true}
				stats={null}
				metricTrends={null}
				timeSeries={null}
				extraTile={extra}
			/>,
		);
		expect(screen.getByTestId("kpi-bento-row-loading")).toContainElement(
			screen.getByTestId("extra-tile"),
		);
	});
});
