/**
 * Every axis label of every ChartContainer chart paints one color, the
 * muted-foreground token, in the light theme and in the dark (the fix pass's
 * finding 1).
 *
 * A default tick label, a money or percent axis', is recharts' Text, which
 * writes the axis' grey (#666) as an inline style as well as the fill
 * attribute; MonthXAxis' month label writes only the attribute. An inline
 * style beats every rule that is not important, so while ChartContainer's
 * axis rule was a plain class rule, the months took the token and the money
 * beside them stayed grey, 3.37:1 on the dark card. The rule is important
 * now, and wins over both.
 *
 * This renders the app's charts with the REAL recharts: the unit project
 * aliases `recharts` to a mock of divs, and vi.mock puts the installed
 * package back, with a ResponsiveContainer that gives its chart a size (jsdom
 * lays nothing out). It compiles ChartContainer's own recharts classes with
 * the project's stylesheet (compileCandidates: the theme tokens of both
 * themes, the rules as the build ships them) and reads each label's computed
 * fill through jsdom's cascade, which ranks an important rule above an
 * inline style, as a browser does. The contrast of that color on the card is
 * measured in a real browser (the fix pass's color probe).
 *
 * @vitest-environment jsdom
 */
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { NetOperatingIncomeChart } from "#app/(owner)/analytics/financial/financial-charts";
import { RevenueExpenseChart } from "#app/(owner)/analytics/financial/revenue-expense-chart";
import { PropertyOccupancyChart } from "#app/(owner)/analytics/property-performance/property-charts";
import {
	MaintenanceCostChart,
	MaintenanceTrendChart,
} from "#components/analytics/maintenance-charts";
import { OccupancyTrendChart } from "#components/analytics/property-charts";
import { ChartAreaInteractive } from "#components/dashboard/chart-area-interactive";
import { RevenueAreaChart } from "#components/dashboard/components/revenue-area-chart";
import { ChartContainer } from "#components/ui/chart";
import { compileCandidates } from "#test/utils/tailwind-engine";

vi.mock("recharts", async () => {
	const { createRequire } = await import("node:module");
	const { cloneElement, isValidElement } = await import("react");
	const real: typeof import("recharts") = createRequire(import.meta.url)(
		"recharts",
	);
	/** jsdom lays nothing out, so the chart takes its size from here. */
	function ResponsiveContainer({ children }: { children?: ReactNode }) {
		return isValidElement<{ width?: number; height?: number }>(children)
			? cloneElement(children, { width: 640, height: 320 })
			: null;
	}
	return { ...real, ResponsiveContainer };
});

const { overviewRows } = vi.hoisted(() => ({
	overviewRows: { current: [] as unknown[] },
}));
vi.mock("#hooks/api/use-owner-dashboard-financial", () => ({
	useFinancialChartData: () => ({
		data: overviewRows.current,
		isLoading: false,
		error: null,
	}),
}));

const ENGINE_TIMEOUT_MS = 30_000;

/** 'YYYY-MM' for each of `count` months from `first`. */
function monthsFrom(first: string, count: number): string[] {
	const [year, month] = first.split("-").map(Number);
	return Array.from({ length: count }, (_, index) =>
		new Date(Date.UTC(year ?? 0, (month ?? 1) - 1 + index, 1))
			.toISOString()
			.slice(0, 7),
	);
}

/** Each chart with cartesian axes that ChartContainer draws in the app. */
const CHARTS: ReadonlyArray<{
	name: string;
	months: boolean;
	draw: () => ReactNode;
	open?: () => Promise<void>;
}> = [
	{
		name: "the Financial chart (revenue-expense-chart)",
		months: true,
		draw: () => (
			<RevenueExpenseChart
				data={monthsFrom("2026-08", 6).map((month) => ({
					month,
					revenue: 9600,
					expenses: 100,
					netIncome: 9500,
				}))}
			/>
		),
	},
	{
		name: "the Scheduled Net bars (financial-charts)",
		months: true,
		draw: () => (
			<NetOperatingIncomeChart
				data={monthsFrom("2026-02", 12).map((propertyName, index) => ({
					propertyName,
					noi: 9000 + index,
				}))}
			/>
		),
	},
	{
		name: "the occupancy chart (property-charts)",
		months: true,
		draw: () => (
			<OccupancyTrendChart
				data={monthsFrom("2026-01", 12).map((period, index) => ({
					period,
					occupancyRate: 50 + index,
				}))}
			/>
		),
	},
	{
		name: "the Overview chart (chart-area-interactive)",
		months: true,
		draw: () => {
			overviewRows.current = monthsFrom("2026-07", 6).map((date) => ({
				date,
				revenue: 9600,
				collected: 0,
				expenses: 100,
				profit: 9500,
			}));
			return <ChartAreaInteractive />;
		},
	},
	{
		name: "the Dashboard's 6-month chart (revenue-area-chart)",
		months: true,
		draw: () => (
			<RevenueAreaChart
				monthlyRevenue={[{ date: "2026-12-01", value: 1 }]}
				monthlyRevenue6mo={monthsFrom("2026-08", 6).map((month) => ({
					month,
					value: 1000,
				}))}
			/>
		),
		open: async () => {
			await userEvent.setup().click(screen.getByRole("radio", { name: "6mo" }));
		},
	},
	{
		name: "the Dashboard's 30-day chart (revenue-area-chart)",
		months: false,
		draw: () => (
			<RevenueAreaChart
				monthlyRevenue={[
					{ date: "2026-12-01", value: 1000 },
					{ date: "2026-12-20", value: 2000 },
				]}
				monthlyRevenue6mo={[]}
			/>
		),
	},
	{
		name: "the property performance bars (property-performance)",
		months: false,
		draw: () => (
			<PropertyOccupancyChart
				data={[
					{
						property_id: "p1",
						propertyName: "North Court",
						occupancyRate: 75,
						rentReceived: 4200,
						totalUnits: 4,
						occupiedUnits: 3,
					},
				]}
			/>
		),
	},
	{
		name: "the maintenance trend (maintenance-charts)",
		months: false,
		draw: () => (
			<MaintenanceTrendChart
				points={monthsFrom("2026-07", 6).map((period, index) => ({
					period,
					completed: index,
					pending: 1,
				}))}
			/>
		),
	},
	{
		name: "the maintenance costs (maintenance-charts)",
		months: false,
		draw: () => (
			<MaintenanceCostChart
				entries={[
					{ category: "plumbing", amount: 350 },
					{ category: "electrical", amount: 120 },
				]}
				available
			/>
		),
	},
];

/**
 * The computed fill of every axis label in the document, by axis: each
 * `text` in an axis' label group (recharts draws the labels in a z-index
 * layer apart from their axis, in a group named for it), found by where it
 * is drawn, not by the class the rule matches. `own`: the app's own label
 * (MonthXAxis' tick), not recharts' Text, which always carries
 * `recharts-text`.
 */
function labelFills(): { axis: string; own: boolean; fill: string }[] {
	return [
		...document.querySelectorAll<SVGTextElement>(
			".recharts-xAxis-tick-labels text, .recharts-yAxis-tick-labels text",
		),
	].map((label) => ({
		axis: label.closest(".recharts-xAxis-tick-labels") ? "x" : "y",
		own: !label.classList.contains("recharts-text"),
		fill: getComputedStyle(label).fill,
	}));
}

/**
 * The muted-foreground token as a fill, in the theme on the document now,
 * computed the way each label's is.
 */
function mutedForeground(): string {
	const probe = document.createElementNS("http://www.w3.org/2000/svg", "text");
	probe.style.setProperty("fill", "var(--muted-foreground)");
	document.body.append(probe);
	const fill = getComputedStyle(probe).fill;
	probe.remove();
	return fill;
}

beforeAll(async () => {
	// ChartContainer's own recharts classes, compiled as the build ships them.
	const { container, unmount } = render(
		<ChartContainer config={{}}>
			<svg aria-hidden="true" />
		</ChartContainer>,
	);
	const candidates = [
		...(container.querySelector('[data-slot="chart"]')?.classList ?? []),
	].filter((candidate) => candidate.startsWith("[&_.recharts"));
	unmount();
	const style = document.createElement("style");
	style.textContent = await compileCandidates(candidates);
	document.head.append(style);
}, ENGINE_TIMEOUT_MS);

afterEach(() => {
	document.documentElement.classList.remove("dark");
	overviewRows.current = [];
});

describe("every ChartContainer axis label paints the muted-foreground token", () => {
	it("reads the token from the compiled theme, and it differs by theme", () => {
		const light = mutedForeground();
		document.documentElement.classList.add("dark");
		const dark = mutedForeground();
		expect(light).toMatch(/^oklch\(/);
		expect(dark).toMatch(/^oklch\(/);
		expect(dark).not.toBe(light);
	});

	it.each(CHARTS)(
		"$name: its X and Y labels, in light and in dark",
		async ({ draw, open, months }) => {
			render(<>{draw()}</>);
			await open?.();
			await waitFor(() => {
				const axes = new Set(labelFills().map((label) => label.axis));
				expect([...axes].sort()).toEqual(["x", "y"]);
			});
			// A month axis draws its own labels; every other label is recharts'
			// Text, with its inline grey.
			const drawn = labelFills();
			expect(drawn.some((label) => label.axis === "x" && label.own)).toBe(
				months,
			);
			expect(drawn.filter((label) => label.own && label.axis === "y")).toEqual(
				[],
			);
			for (const theme of ["light", "dark"] as const) {
				document.documentElement.classList.toggle("dark", theme === "dark");
				const token = mutedForeground();
				expect(
					labelFills().filter((label) => label.fill !== token),
					theme,
				).toEqual([]);
			}
		},
		ENGINE_TIMEOUT_MS,
	);
});
