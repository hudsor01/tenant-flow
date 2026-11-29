/**
 * A chart of scheduled rent says so (66.2-39 fix round 1, part P), as the
 * financial analytics page's month charts do since part N.
 *
 * get_revenue_trends_optimized's revenue is each month's lease rent, so the
 * shared chart (analytics overview, units page) titled it "Revenue vs
 * Expenses" with "Total Revenue", "Net Profit" and "Profit Margin" beside it;
 * the analytics overview wrapped it in a second card titled "Revenue &
 * Expenses Trend" and "6-month performance overview" over a range that
 * toggles 3, 6 or 12 months.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ChartAreaInteractive } from "#components/dashboard/chart-area-interactive";
import { resetRechartsProbe, setRechartsProbe } from "#test/mocks/recharts";
import { computeParagraphCascade } from "#test/utils/base-rule-cascade";
import { loadProjectDesignSystem } from "#test/utils/tailwind-engine";
import { render } from "#test/utils/test-render";

const { chartState } = vi.hoisted(() => {
	const ready = {
		data: [
			{
				date: "2026-10",
				revenue: 2000,
				collected: 1500,
				expenses: 500,
				profit: 1500,
			},
		] as unknown[] | undefined,
		isLoading: false,
		error: null as Error | null,
	};
	return { chartState: { ready, current: ready } };
});
vi.mock("#hooks/api/use-owner-dashboard-financial", () => ({
	useFinancialChartData: () => chartState.current,
}));

describe("the scheduled rent and expenses chart", () => {
	afterEach(() => {
		resetRechartsProbe();
		chartState.current = chartState.ready;
	});

	// Each figure is the last child of a grid item and each error line a flex
	// item: the base `p` margin stayed inside them, 16px under the totals and
	// 16px more between the error lines (8px above centre). The G2 sweep.
	it("holds its figures and error lines to the spacing they declare", () => {
		const { unmount } = render(<ChartAreaInteractive />);
		for (const figure of ["$2,000.00", "$500.00", "$1,500.00", "75.0%"]) {
			const { neutralized, baseline } = computeParagraphCascade(
				screen.getByText(figure).closest("p") as Element,
			);
			expect(baseline.marginBottom).toBe("16px");
			expect(neutralized.marginBottom).toBe("0px");
		}
		unmount();
		chartState.current = {
			data: undefined,
			isLoading: false,
			error: new Error("network"),
		};
		render(<ChartAreaInteractive />);
		for (const line of [
			"Failed to load chart data",
			"Unable to fetch financial data. Please try refreshing the page.",
		]) {
			const { neutralized } = computeParagraphCascade(screen.getByText(line));
			expect(neutralized.marginBottom).toBe("0px");
		}
	});

	// fcfbdacbd printed the net with its sign while its color and arrow kept
	// the unrounded sign: a net a hair under zero read "-$0" in the warning
	// color (cycle 3, the I2 sweep). The printed cents decide all three (QA
	// 2026-11-28 D13: totals show cents, an expense of $0.40 is not $0); half a
	// cent rounds away from zero, as formatCurrency rounds.
	it.each([
		[2000.4, "-$0.40", "text-warning-text", "lucide-trending-down"],
		[1999.6, "$0.40", "text-success-text", "lucide-trending-up"],
		[2000.004, "$0.00", "text-success-text", "lucide-trending-up"],
		[2000.006, "-$0.01", "text-warning-text", "lucide-trending-down"],
	])(
		"prints and colors a net of 2000 less %s as %s",
		(expenses, text, color, arrow) => {
			chartState.current = {
				data: [
					{
						date: "2026-10",
						revenue: 2000,
						collected: 1500,
						expenses,
						profit: 2000 - expenses,
					},
				],
				isLoading: false,
				error: null,
			};
			render(<ChartAreaInteractive />);
			const figure = screen.getByText("Scheduled Net")
				.nextElementSibling as HTMLElement;
			expect(figure.textContent).toBe(text);
			expect(figure).toHaveClass(color);
			expect(figure.querySelector("svg")).toHaveClass(arrow);
		},
	);

	// get_revenue_trends_optimized returns a zero row per month: all zero is
	// the empty state, not five "$0k" ticks (QA 2026-11-28 L-06).
	it("shows the empty state for a zero-filled series", () => {
		chartState.current = {
			data: [
				{ date: "2026-09", revenue: 0, collected: 0, expenses: 0, profit: 0 },
				{ date: "2026-10", revenue: 0, collected: 0, expenses: 0, profit: 0 },
			],
			isLoading: false,
			error: null,
		};
		render(<ChartAreaInteractive />);
		expect(screen.getByText("No data available")).toBeInTheDocument();
		expect(screen.queryByTestId("y-axis")).not.toBeInTheDocument();
	});

	it("states its axis in compact dollars", async () => {
		setRechartsProbe({ yTicks: [0, 750, 2000] });
		render(<ChartAreaInteractive />);
		const [axis] = await screen.findAllByTestId("y-axis");
		if (!axis) throw new Error("no axis");
		expect(
			within(axis)
				.queryAllByTestId("y-tick")
				.map((tick) => tick.textContent),
		).toEqual(["$0", "$750", "$2K"]);
	});

	it("names its series and totals scheduled", () => {
		render(<ChartAreaInteractive />);
		expect(screen.getByText("Scheduled Rent & Expenses")).toBeInTheDocument();
		expect(
			screen.getByText(
				"Each month's scheduled rent (not received) and expenses",
			),
		).toBeInTheDocument();
		for (const label of [
			"Scheduled Rent",
			"Scheduled Net",
			"Scheduled Margin",
		]) {
			expect(screen.getByText(label)).toBeInTheDocument();
		}
		expect(document.body.textContent).not.toMatch(
			/Revenue|Net Profit|Profit Margin/,
		);
	});

	// The tooltip's formatter returned recharts' [value, name] pair, which
	// ChartTooltipContent renders in place of the whole row: "$2,900Expenses",
	// no key and no space (cycle 2, F33's sweep). Each row is its key, its
	// label and its value, apart.
	it("names each tooltip row's series apart from its dollars", async () => {
		setRechartsProbe({
			tooltip: {
				active: true,
				label: "2026-10",
				payload: [
					{
						dataKey: "expenses",
						name: "expenses",
						value: 500,
						color: "var(--color-chart-4)",
						payload: { date: "2026-10", revenue: 2000, expenses: 500 },
					},
					{
						dataKey: "revenue",
						name: "revenue",
						value: 2000,
						color: "var(--color-chart-1)",
						payload: { date: "2026-10", revenue: 2000, expenses: 500 },
					},
				],
			},
		});
		render(<ChartAreaInteractive />);
		const tooltip = await screen.findByTestId("tooltip");
		for (const [label, value] of [
			["Expenses", "$500.00"],
			["Scheduled Rent", "$2,000.00"],
		] as const) {
			const name = within(tooltip).getByText(label);
			expect(name.nextElementSibling?.textContent).toBe(value);
		}
	});

	// Its two areas differed by hue alone, with no legend (the F39 class): the
	// expenses area is dashed and the legend keys draw each series' line.
	it("names both series in a legend and dashes the expenses area", async () => {
		setRechartsProbe({
			legend: [
				{ value: "expenses", dataKey: "expenses", type: "line" },
				{ value: "revenue", dataKey: "revenue", type: "line" },
			],
		});
		render(<ChartAreaInteractive />);
		const areas = await screen.findAllByTestId("area");
		expect(
			areas.map((area) => [
				area.getAttribute("data-key"),
				area.getAttribute("data-stroke-dasharray"),
			]),
		).toEqual([
			["expenses", "5 3"],
			["revenue", null],
		]);
		const legend = screen.getByTestId("legend");
		expect(legend.textContent).toBe("ExpensesScheduled Rent");
		expect(
			[...legend.querySelectorAll("svg line")].map((key) =>
				key.getAttribute("stroke-dasharray"),
			),
		).toEqual(["5 3", null]);
	});

	// The v4 Card spaces its children with gap-6; the chart's CardContent
	// added the v3 pt-4 / sm:pt-6 on top, 40 / 48px under the totals (the G4
	// sweep).
	it("adds no top padding of its own under the totals", async () => {
		// Compiled before the render: the chart sets state on its first
		// animation frame, which a slow compile after the render would
		// let land outside act.
		const designSystem = await loadProjectDesignSystem();
		render(<ChartAreaInteractive />);
		const content = document.querySelector("[data-slot=card-content]");
		if (!content) throw new Error("the chart rendered no card content");
		const css = designSystem
			.candidatesToCss([...content.classList])
			.filter((rule): rule is string => rule !== null)
			.join("\n");
		expect(css).toContain("padding-inline");
		expect(css).not.toMatch(/padding(-top|-block)?\s*:/);
	});

	it("sits on the analytics overview under its own title only", () => {
		// Its code, comments (which record what the wrapper said) removed.
		const source = readFileSync(
			join(process.cwd(), "src/app/(owner)/analytics/overview/page.tsx"),
			"utf8",
		)
			.replace(/\{\/\*[\s\S]*?\*\/\}/g, "")
			.replace(/\/\/.*$/gm, "");
		expect(source).toContain("<ChartAreaInteractive />");
		expect(source).not.toMatch(/Revenue & Expenses Trend|6-month performance/);
	});
});
