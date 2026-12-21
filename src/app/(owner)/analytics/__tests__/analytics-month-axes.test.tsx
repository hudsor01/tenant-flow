/**
 * The Analytics month charts draw and label their months as the Dashboard's
 * 6-month chart does (fix list P2-1, P2-2, P2-3, and the P0-3 review's
 * finding 1), through one axis (MonthXAxis, src/components/shared/chart-series.tsx).
 *
 * - P2-1: the areas are monotone. The natural spline overshot the months it
 *   joins (two equal months of $9,600 drew a hump near $10K); a monotone
 *   curve never rises past the higher of two neighbouring months.
 * - P2-2: a month reads "Jul", as on the Dashboard, not the raw "2026-07".
 *   When the months cross a year, the year shows once, on a second line:
 *   under the first label when its year is not the range's first month's
 *   (six from December, labelled from January), else under the first label
 *   whose year differs from the label before it; within one year no label
 *   carries a year. The tooltips name the month in full ("Nov 2026") when
 *   the range crosses a year, the Scheduled Net bars' included.
 * - P2-3: the axis labels every month the plot has room for, evenly spaced
 *   and counted back from the newest: six of six on these charts before the
 *   plot is measured, every other month of twelve, every third or fourth on
 *   a phone's narrowest plots.
 *
 * The Vitest unit project aliases `recharts` to `src/test/mocks/recharts.tsx`,
 * whose Area states its `type`, whose XAxis draws each tick through its
 * `tick` function and states its height, and whose usePlotArea returns the
 * probe's plot area. Each label is read as "MMM", or "MMM/YYYY" when its
 * year line is drawn. ChartContainer mounts the chart a frame late, so each
 * query of the chart waits (findBy). The pixels are measured in a real
 * browser at 320, 390 and 1024px (the fix pass's geometry harness): the mock
 * has no geometry.
 */
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { NetOperatingIncomeChart } from "#app/(owner)/analytics/financial/financial-charts";
import { RevenueExpenseChart } from "#app/(owner)/analytics/financial/revenue-expense-chart";
import { OccupancyTrendChart } from "#components/analytics/property-charts";
import { ChartAreaInteractive } from "#components/dashboard/chart-area-interactive";
import { RevenueAreaChart } from "#components/dashboard/components/revenue-area-chart";
import {
	monthAxisTicks,
	monthAxisYearMarks,
} from "#components/shared/chart-series";
import { resetRechartsProbe, setRechartsProbe } from "#test/mocks/recharts";
import { render } from "#test/utils/test-render";
import type { MonthlyFinancialMetric } from "#types/analytics";

const { chartState } = vi.hoisted(() => ({
	chartState: {
		current: {
			data: [] as unknown[],
			isLoading: false,
			error: null as Error | null,
		},
	},
}));
vi.mock("#hooks/api/use-owner-dashboard-financial", () => ({
	useFinancialChartData: () => chartState.current,
}));

/** 'YYYY-MM' for each of `count` months from `first`. */
function monthsFrom(first: string, count: number): string[] {
	const [year, month] = first.split("-").map(Number);
	return Array.from({ length: count }, (_, index) => {
		const at = new Date(Date.UTC(year ?? 0, (month ?? 1) - 1 + index, 1));
		return at.toISOString().slice(0, 7);
	});
}

/** The Overview chart's rows (useFinancialChartData's shape). */
function overviewRows(months: readonly string[]) {
	return months.map((date, index) => ({
		date,
		revenue: index % 2 === 0 ? 9600 : 9600 + index,
		collected: 0,
		expenses: 100,
		profit: 9500,
	}));
}

/** The Financial chart's rows (mapFinancialOverview's monthlyMetrics). */
function financialRows(months: readonly string[]): MonthlyFinancialMetric[] {
	return months.map((month) => ({
		month,
		revenue: 9600,
		expenses: 100,
		netIncome: 9500,
	}));
}

/** A plot `width` px wide, as recharts' usePlotArea reports it. */
function plotWidth(width: number) {
	setRechartsProbe({ plotArea: { x: 65, y: 5, width, height: 250 } });
}

/** Each label as drawn: "MMM", or "MMM/YYYY" with its year line. */
async function xTickLabels(): Promise<string[]> {
	const axis = await screen.findByTestId("x-axis");
	return within(axis)
		.queryAllByTestId("x-tick")
		.map((tick) => {
			const lines = [...tick.querySelectorAll("tspan")].map(
				(line) => line.textContent ?? "",
			);
			return lines.length > 0 ? lines.join("/") : (tick.textContent ?? "");
		});
}

afterEach(() => {
	resetRechartsProbe();
	chartState.current = { data: [], isLoading: false, error: null };
});

function showOverview(months: readonly string[]) {
	chartState.current = {
		data: overviewRows(months),
		isLoading: false,
		error: null,
	};
	render(<ChartAreaInteractive />);
}

describe("the Analytics Overview chart (chart-area-interactive)", () => {
	it("draws both areas monotone (P2-1)", async () => {
		showOverview(monthsFrom("2026-07", 6));
		const areas = await screen.findAllByTestId("area");
		expect(areas).toHaveLength(2);
		for (const area of areas) {
			expect(area).toHaveAttribute("data-type", "monotone");
		}
	});

	it("labels Jul to Dec of one year MMM, November included, with no year (P2-2, P2-3)", async () => {
		showOverview(monthsFrom("2026-07", 6));
		expect(await xTickLabels()).toEqual([
			"Jul",
			"Aug",
			"Sep",
			"Oct",
			"Nov",
			"Dec",
		]);
		const axis = screen.getByTestId("x-axis");
		expect(axis).toHaveAttribute("data-interval", "0");
		expect(axis).not.toHaveAttribute("data-min-tick-gap");
		// One line: Recharts' default height at the 12px axis text.
		expect(axis).toHaveAttribute("data-height", "30");
	});

	it("puts the year once, under January, when six months from August cross it", async () => {
		showOverview(monthsFrom("2026-08", 6));
		expect(await xTickLabels()).toEqual([
			"Aug",
			"Sep",
			"Oct",
			"Nov",
			"Dec",
			"Jan/2027",
		]);
		// A second line under its month (same x, one line down), so the axis
		// is one line taller.
		const january = screen.getAllByTestId("x-tick").at(-1);
		const [month, year] = [...(january?.querySelectorAll("tspan") ?? [])];
		expect(year).toHaveAttribute("dy", "1.2em");
		expect(year?.getAttribute("x")).toBe(month?.getAttribute("x"));
		expect(screen.getByTestId("x-axis")).toHaveAttribute("data-height", "45");
	});

	it("puts the year under January when six months from December cross it", async () => {
		showOverview(monthsFrom("2026-12", 6));
		expect(await xTickLabels()).toEqual([
			"Dec",
			"Jan/2027",
			"Feb",
			"Mar",
			"Apr",
			"May",
		]);
	});

	it("labels every other month of a year that crosses one, the year under January, the newest last", async () => {
		showOverview(monthsFrom("2026-02", 12));
		expect(await xTickLabels()).toEqual([
			"Mar",
			"May",
			"Jul",
			"Sep",
			"Nov",
			"Jan/2027",
		]);
	});

	it("names the tooltip's month MMM within one year", async () => {
		showOverview(monthsFrom("2026-07", 6));
		setRechartsProbe({
			tooltip: {
				active: true,
				label: "2026-11",
				payload: [
					{
						dataKey: "revenue",
						name: "revenue",
						value: 9600,
						color: "var(--color-chart-1)",
						payload: { date: "2026-11", revenue: 9600, expenses: 100 },
					},
				],
			},
		});
		const tooltip = await screen.findByTestId("tooltip");
		expect(within(tooltip).getByText("Nov")).toBeInTheDocument();
		expect(within(tooltip).queryByText("2026-11")).toBeNull();
	});

	it("names the tooltip's month in full across a year, where the axis says MMM", async () => {
		setRechartsProbe({
			tooltip: {
				active: true,
				label: "2026-11",
				payload: [
					{
						dataKey: "revenue",
						name: "revenue",
						value: 9600,
						color: "var(--color-chart-1)",
						payload: { date: "2026-11", revenue: 9600, expenses: 100 },
					},
				],
			},
		});
		showOverview(monthsFrom("2026-08", 6));
		const tooltip = await screen.findByTestId("tooltip");
		expect(within(tooltip).getByText("Nov 2026")).toBeInTheDocument();
		expect(await xTickLabels()).toContain("Nov");
	});
});

describe("the Financial chart (revenue-expense-chart)", () => {
	it("draws its three areas monotone (P2-1)", async () => {
		render(
			<RevenueExpenseChart data={financialRows(monthsFrom("2026-01", 12))} />,
		);
		const areas = await screen.findAllByTestId("area");
		expect(areas).toHaveLength(3);
		for (const area of areas) {
			expect(area).toHaveAttribute("data-type", "monotone");
		}
	});

	it("labels every other month of one year, back from December, with no year (P2-2, P2-3)", async () => {
		render(
			<RevenueExpenseChart data={financialRows(monthsFrom("2026-01", 12))} />,
		);
		expect(await xTickLabels()).toEqual([
			"Feb",
			"Apr",
			"Jun",
			"Aug",
			"Oct",
			"Dec",
		]);
	});

	it("puts the year under February when twelve months from March skip January", async () => {
		// Every other month back from February 2027: April to December, then
		// February. The range has a January, but no label is January's, so
		// the year goes on the first labelled month in 2027.
		render(
			<RevenueExpenseChart data={financialRows(monthsFrom("2026-03", 12))} />,
		);
		expect(await xTickLabels()).toEqual([
			"Apr",
			"Jun",
			"Aug",
			"Oct",
			"Dec",
			"Feb/2027",
		]);
	});

	it("labels every one of six months", async () => {
		render(
			<RevenueExpenseChart data={financialRows(monthsFrom("2026-07", 6))} />,
		);
		expect(await xTickLabels()).toEqual([
			"Jul",
			"Aug",
			"Sep",
			"Oct",
			"Nov",
			"Dec",
		]);
		expect(screen.getByTestId("x-axis")).toHaveAttribute("data-interval", "0");
	});

	it("labels every third month of twelve on a phone's 109px plot", async () => {
		plotWidth(109);
		render(
			<RevenueExpenseChart data={financialRows(monthsFrom("2026-02", 12))} />,
		);
		expect(await xTickLabels()).toEqual(["Apr", "Jul", "Oct", "Jan/2027"]);
	});

	it("names the year under the first label when every other month of six from December skips December", async () => {
		// 109px over 5 gaps is 21.8px: every other month back from May 2027.
		// No label is in 2026, where the range begins, so January names 2027.
		plotWidth(109);
		render(
			<RevenueExpenseChart data={financialRows(monthsFrom("2026-12", 6))} />,
		);
		expect(await xTickLabels()).toEqual(["Jan/2027", "Mar", "May"]);
		expect(screen.getByTestId("x-axis")).toHaveAttribute("data-height", "45");
	});

	it("names the year under January when twelve months from December 2025 skip December", async () => {
		render(
			<RevenueExpenseChart data={financialRows(monthsFrom("2025-12", 12))} />,
		);
		expect(await xTickLabels()).toEqual([
			"Jan/2026",
			"Mar",
			"May",
			"Jul",
			"Sep",
			"Nov",
		]);
	});

	it("labels every one of twelve months on a 400px plot", async () => {
		plotWidth(400);
		render(
			<RevenueExpenseChart data={financialRows(monthsFrom("2026-02", 12))} />,
		);
		expect(await xTickLabels()).toEqual([
			"Feb",
			"Mar",
			"Apr",
			"May",
			"Jun",
			"Jul",
			"Aug",
			"Sep",
			"Oct",
			"Nov",
			"Dec",
			"Jan/2027",
		]);
	});
});

describe("the Scheduled Net bars (financial-charts)", () => {
	it("labels each month's bar MMM, as the Dashboard does (P2-2)", async () => {
		render(
			<NetOperatingIncomeChart
				data={[
					{ propertyName: "2026-11", noi: 9500 },
					{ propertyName: "2026-12", noi: 9400 },
				]}
			/>,
		);
		expect(await xTickLabels()).toEqual(["Nov", "Dec"]);
	});

	it("spaces twelve bars over twelve bands: every other one on a 331px plot", async () => {
		// 331px over 11 point gaps would be 30.1px, room for all twelve.
		plotWidth(331);
		render(
			<NetOperatingIncomeChart
				data={monthsFrom("2026-01", 12).map((month, index) => ({
					propertyName: month,
					noi: 9000 + index,
				}))}
			/>,
		);
		expect(await xTickLabels()).toEqual([
			"Feb",
			"Apr",
			"Jun",
			"Aug",
			"Oct",
			"Dec",
		]);
	});

	it("names an unlabelled bar's month in its tooltip, in full across a year (the fix pass's finding 2)", async () => {
		// Every other bar is labelled (Mar ... Jan/2027): February 2026's bar
		// has no label, so its tooltip names it.
		setRechartsProbe({
			tooltip: {
				active: true,
				label: "2026-02",
				payload: [
					{
						dataKey: "noi",
						name: "noi",
						value: 9000,
						color: "var(--color-noi)",
						payload: { property: "2026-02", noi: 9000 },
					},
				],
			},
		});
		render(
			<NetOperatingIncomeChart
				data={monthsFrom("2026-02", 12).map((month, index) => ({
					propertyName: month,
					noi: 9000 + index,
				}))}
			/>,
		);
		const tooltip = await screen.findByTestId("tooltip");
		expect(within(tooltip).getByText("Feb 2026")).toBeInTheDocument();
		expect(within(tooltip).getByText("$9,000.00")).toBeInTheDocument();
		expect(await xTickLabels()).not.toContain("Feb");
	});

	it("names the bar's month MMM in its tooltip within one year", async () => {
		setRechartsProbe({
			tooltip: {
				active: true,
				label: "2026-01",
				payload: [
					{
						dataKey: "noi",
						name: "noi",
						value: 9000,
						color: "var(--color-noi)",
						payload: { property: "2026-01", noi: 9000 },
					},
				],
			},
		});
		render(
			<NetOperatingIncomeChart
				data={monthsFrom("2026-01", 12).map((month, index) => ({
					propertyName: month,
					noi: 9000 + index,
				}))}
			/>,
		);
		const tooltip = await screen.findByTestId("tooltip");
		expect(within(tooltip).getByText("Jan")).toBeInTheDocument();
		expect(within(tooltip).queryByText("2026-01")).toBeNull();
	});

	it("labels twelve bars across a year on the month axis, the year once", async () => {
		render(
			<NetOperatingIncomeChart
				data={monthsFrom("2026-02", 12).map((month, index) => ({
					propertyName: month,
					noi: 9000 + index,
				}))}
			/>,
		);
		expect(await xTickLabels()).toEqual([
			"Mar",
			"May",
			"Jul",
			"Sep",
			"Nov",
			"Jan/2027",
		]);
	});
});

describe("the occupancy chart (property-charts) is on the same axis", () => {
	it("labels its twelve months MMM, the year once", async () => {
		render(
			<OccupancyTrendChart
				data={monthsFrom("2026-01", 12).map((period, index) => ({
					period,
					occupancyRate: 50 + index,
				}))}
			/>,
		);
		expect(await xTickLabels()).toEqual([
			"Feb",
			"Apr",
			"Jun",
			"Aug",
			"Oct",
			"Dec",
		]);
	});

	it("names the tooltip's month in full across a year", async () => {
		setRechartsProbe({
			tooltip: {
				active: true,
				label: "2026-11",
				payload: [
					{
						dataKey: "occupancyRate",
						name: "occupancyRate",
						value: 60,
						color: "var(--color-chart-1)",
						payload: { period: "2026-11", occupancyRate: 60 },
					},
				],
			},
		});
		render(
			<OccupancyTrendChart
				data={monthsFrom("2026-02", 12).map((period) => ({
					period,
					occupancyRate: 60,
				}))}
			/>,
		);
		const tooltip = await screen.findByTestId("tooltip");
		expect(within(tooltip).getByText("Nov 2026")).toBeInTheDocument();
	});
});

describe("the Dashboard's 6-month chart is on the same axis", () => {
	it("puts the year once, under January, when its six months cross one", async () => {
		const user = userEvent.setup();
		render(
			<RevenueAreaChart
				monthlyRevenue={[{ date: "2026-05-26", value: 1 }]}
				monthlyRevenue6mo={monthsFrom("2026-08", 6).map((month) => ({
					month,
					value: 1000,
				}))}
			/>,
		);
		await user.click(screen.getByRole("radio", { name: "6mo" }));
		expect(await xTickLabels()).toEqual([
			"Aug",
			"Sep",
			"Oct",
			"Nov",
			"Dec",
			"Jan/2027",
		]);
	});

	it("labels six months of one year MMM", async () => {
		const user = userEvent.setup();
		render(
			<RevenueAreaChart
				monthlyRevenue={[{ date: "2026-05-26", value: 1 }]}
				monthlyRevenue6mo={monthsFrom("2026-07", 6).map((month) => ({
					month,
					value: 1000,
				}))}
			/>,
		);
		await user.click(screen.getByRole("radio", { name: "6mo" }));
		expect(await xTickLabels()).toEqual([
			"Jul",
			"Aug",
			"Sep",
			"Oct",
			"Nov",
			"Dec",
		]);
	});

	it("keeps the year's month when a 114px plot labels every other month", async () => {
		const user = userEvent.setup();
		plotWidth(114);
		render(
			<RevenueAreaChart
				monthlyRevenue={[{ date: "2026-05-26", value: 1 }]}
				monthlyRevenue6mo={monthsFrom("2026-08", 6).map((month) => ({
					month,
					value: 1000,
				}))}
			/>,
		);
		await user.click(screen.getByRole("radio", { name: "6mo" }));
		expect(await xTickLabels()).toEqual(["Sep", "Nov", "Jan/2027"]);
	});

	it("names the year under its first label when a 114px plot skips December", async () => {
		const user = userEvent.setup();
		plotWidth(114);
		render(
			<RevenueAreaChart
				monthlyRevenue={[{ date: "2026-05-26", value: 1 }]}
				monthlyRevenue6mo={monthsFrom("2026-12", 6).map((month) => ({
					month,
					value: 1000,
				}))}
			/>,
		);
		await user.click(screen.getByRole("radio", { name: "6mo" }));
		expect(await xTickLabels()).toEqual(["Jan/2027", "Mar", "May"]);
	});
});

describe("monthAxisTicks and monthAxisYearMarks", () => {
	it.each([
		// [first month, count, plot width, band, labelled months]
		[
			"2026-07",
			6,
			undefined,
			false,
			["2026-07", "2026-08", "2026-09", "2026-10", "2026-11", "2026-12"],
		],
		[
			"2026-01",
			12,
			undefined,
			false,
			["2026-02", "2026-04", "2026-06", "2026-08", "2026-10", "2026-12"],
		],
		// 141px over 5 gaps is 28.2px, room for six at 27.6px each.
		[
			"2026-07",
			6,
			141,
			false,
			["2026-07", "2026-08", "2026-09", "2026-10", "2026-11", "2026-12"],
		],
		// 109px over 5 gaps is 21.8px: every other, from December.
		["2026-07", 6, 109, false, ["2026-08", "2026-10", "2026-12"]],
		// 149px over 11 gaps: 13.5px, 27.1px every other, 40.6px every third.
		["2026-01", 12, 149, false, ["2026-03", "2026-06", "2026-09", "2026-12"]],
		// A band axis spaces twelve bars over twelve bands.
		[
			"2026-01",
			12,
			331,
			true,
			["2026-02", "2026-04", "2026-06", "2026-08", "2026-10", "2026-12"],
		],
		["2026-01", 12, 332, false, monthsFrom("2026-01", 12)],
		["2026-12", 1, 20, false, ["2026-12"]],
		["2026-12", 0, 200, false, []],
	] as const)(
		"labels %s plus %i months on a %spx plot (band: %s)",
		(first, count, width, band, labelled) => {
			expect(
				monthAxisTicks(monthsFrom(first, count), { plotWidth: width, band }),
			).toEqual(labelled);
		},
	);

	it("scales the spacing with the axis text", () => {
		// At 15px text a label needs 34.5px: 141px over 5 gaps is 28.2px.
		expect(
			monthAxisTicks(monthsFrom("2026-07", 6), { plotWidth: 141, fontPx: 15 }),
		).toEqual(["2026-08", "2026-10", "2026-12"]);
	});

	it.each([
		// [ticks drawn, the range's first month, the marks]
		[["2026-07", "2026-08", "2026-09"], "2026-07", []],
		[
			["2026-08", "2026-10", "2026-12", "2027-02"],
			"2026-07",
			[["2027-02", "2027"]],
		],
		[["2026-12", "2027-01"], "2026-12", [["2027-01", "2027"]]],
		// December 2026 to May 2027, every other month: no label is in 2026,
		// so the first one names 2027.
		[["2027-01", "2027-03", "2027-05"], "2026-12", [["2027-01", "2027"]]],
		// Twelve from December 2025, every other month: January names 2026.
		[["2026-01", "2026-03", "2026-05"], "2025-12", [["2026-01", "2026"]]],
		// The same labels from a January range name no year.
		[["2026-01", "2026-03", "2026-05"], "2026-01", []],
		// Two crossings mark two years, the first label's included.
		[
			["2025-12", "2026-06", "2027-01"],
			"2025-12",
			[
				["2026-06", "2026"],
				["2027-01", "2027"],
			],
		],
		[
			["2026-06", "2027-01"],
			"2025-12",
			[
				["2026-06", "2026"],
				["2027-01", "2027"],
			],
		],
		// Anything not a month marks none, and nothing follows from it.
		[["Alpha", "2026-01"], "Alpha", []],
		[["2026-01"], "Alpha", []],
		[["2026-01"], undefined, []],
		[[], "2026-12", []],
	] as const)("marks the year on %j from %j as %j", (ticks, first, marks) => {
		expect([...monthAxisYearMarks(ticks, first)]).toEqual(marks);
	});
});
