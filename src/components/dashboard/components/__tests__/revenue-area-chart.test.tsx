/**
 * Pin the Phase 4 RevenueAreaChart contract (04-UI-SPEC § 2, § 4, § 5, § 6,
 * § 7; 04-CONTEXT.md D-04 / D-07 / D-08 / D-09). The Vitest unit project
 * aliases `recharts` to `src/test/mocks/recharts.tsx`, so each
 * `<Area>`/`<AreaChart>` prop is observable as a `data-*` attribute on the
 * mock — that's how this file asserts `isAnimationActive`, `data-stroke`,
 * and the per-window `data-data` payload without rendering a real SVG.
 *
 * Mock policy: `useReducedMotion` is hoisted (see {@link useReducedMotionMock}
 * below) because the mock variable is referenced inside the `vi.mock()`
 * factory (CLAUDE.md Testing rule — Vitest hoists `vi.mock` to the top of
 * the file, so any captured variable must be hoisted too).
 *
 * Async note: `ChartContainer` defers the inner `<ResponsiveContainer>`
 * mount until the next animation frame (see `src/components/ui/chart.tsx`
 * — the `mounted` state guards the conditional render so Recharts never
 * measures a zero-sized parent). So queries that target the mock subtree
 * (`<area-chart>`, `<area>`) wait via `findBy*` or `waitFor`.
 */

import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetRechartsProbe, setRechartsProbe } from "#test/mocks/recharts";
import type {
	MonthlyRevenuePoint,
	TimeSeriesDataPoint,
} from "#types/analytics";
import { RevenueAreaChart } from "../revenue-area-chart";
import { RevenueAreaChartSkeleton } from "../revenue-area-chart-skeleton";

const { useReducedMotionMock } = vi.hoisted(() => ({
	useReducedMotionMock: vi.fn(() => false),
}));
vi.mock("#hooks/use-reduced-motion", () => ({
	useReducedMotion: useReducedMotionMock,
}));

const daily30d: TimeSeriesDataPoint[] = [
	{ date: "2026-05-22T00:00:00.000Z", value: 12345.67 },
	{ date: "2026-05-23T00:00:00.000Z", value: 13000.0 },
	{ date: "2026-05-24T00:00:00.000Z", value: 14250.5 },
	{ date: "2026-05-25T00:00:00.000Z", value: 15100.25 },
	{ date: "2026-05-26T00:00:00.000Z", value: 16500.0 },
];

const monthly6mo: MonthlyRevenuePoint[] = [
	{ month: "2025-12", value: 100000 },
	{ month: "2026-01", value: 105000 },
	{ month: "2026-02", value: 110000 },
	{ month: "2026-03", value: 115000 },
	{ month: "2026-04", value: 120000 },
	{ month: "2026-05", value: 130000 },
];

const emptyDaily: TimeSeriesDataPoint[] = [];
const empty6mo: MonthlyRevenuePoint[] = [];

async function findAreaChartData(): Promise<unknown> {
	const node = await screen.findByTestId("area-chart");
	const raw = node.getAttribute("data-data");
	return raw ? JSON.parse(raw) : null;
}

beforeEach(() => {
	useReducedMotionMock.mockReturnValue(false);
});

afterEach(() => {
	resetRechartsProbe();
});

describe("RevenueAreaChart", () => {
	// Its series is each day's lease rent: scheduled rent, as the financial
	// analytics page's month charts name it (66.2-39 part P).
	it("renders the Scheduled Rent title + 'Last 30 days' description on initial mount", () => {
		render(
			<RevenueAreaChart
				monthlyRevenue={daily30d}
				monthlyRevenue6mo={monthly6mo}
			/>,
		);
		expect(screen.getByText("Scheduled Rent")).toBeInTheDocument();
		expect(screen.queryByText("Revenue")).not.toBeInTheDocument();
		expect(screen.getByText("Last 30 days")).toBeInTheDocument();
	});

	it("renders the window toggle with both 30d and 6mo options", () => {
		render(
			<RevenueAreaChart
				monthlyRevenue={daily30d}
				monthlyRevenue6mo={monthly6mo}
			/>,
		);
		expect(screen.getByRole("radio", { name: "30d" })).toBeInTheDocument();
		expect(screen.getByRole("radio", { name: "6mo" })).toBeInTheDocument();
	});

	it("renders 30d series data by default", async () => {
		render(
			<RevenueAreaChart
				monthlyRevenue={daily30d}
				monthlyRevenue6mo={monthly6mo}
			/>,
		);
		const payload = await findAreaChartData();
		expect(Array.isArray(payload)).toBe(true);
		const first = (payload as Array<Record<string, unknown>>)[0];
		expect(first).toBeDefined();
		expect(first?.date).toBe("2026-05-22T00:00:00.000Z");
		expect(first?.value).toBe(12345.67);
	});

	it("switches to 6mo series + 'Last 6 months' description on 6mo trigger click", async () => {
		const user = userEvent.setup();
		render(
			<RevenueAreaChart
				monthlyRevenue={daily30d}
				monthlyRevenue6mo={monthly6mo}
			/>,
		);
		await user.click(screen.getByRole("radio", { name: "6mo" }));
		expect(screen.getByText("Last 6 months")).toBeInTheDocument();
		const payload = await findAreaChartData();
		const first = (payload as Array<Record<string, unknown>>)[0];
		expect(first?.month).toBe("2025-12");
		expect(first?.value).toBe(100000);
		// Confirm raw pass-through: the 6mo payload does NOT carry a `date` key.
		expect(first).not.toHaveProperty("date");
	});

	it("switches back to 30d on subsequent toggle", async () => {
		const user = userEvent.setup();
		render(
			<RevenueAreaChart
				monthlyRevenue={daily30d}
				monthlyRevenue6mo={monthly6mo}
			/>,
		);
		await user.click(screen.getByRole("radio", { name: "6mo" }));
		expect(screen.getByText("Last 6 months")).toBeInTheDocument();
		await user.click(screen.getByRole("radio", { name: "30d" }));
		expect(screen.getByText("Last 30 days")).toBeInTheDocument();
		const payload = await findAreaChartData();
		const first = (payload as Array<Record<string, unknown>>)[0];
		expect(first?.date).toBe("2026-05-22T00:00:00.000Z");
	});

	it("renders empty-state when both windows are empty", async () => {
		const user = userEvent.setup();
		render(
			<RevenueAreaChart
				monthlyRevenue={emptyDaily}
				monthlyRevenue6mo={empty6mo}
			/>,
		);
		expect(screen.getByText("No scheduled rent yet")).toBeInTheDocument();
		expect(
			screen.getByText("Add a lease to see its rent scheduled here"),
		).toBeInTheDocument();
		// Toggle still mounted and clickable; flips to 6mo and stays empty.
		await user.click(screen.getByRole("radio", { name: "6mo" }));
		expect(screen.getByText("No scheduled rent yet")).toBeInTheDocument();
	});

	// The RPC zero-fills both windows: a $0 row per day or month is no
	// scheduled rent, not a flat line over five "$0k" ticks (QA 2026-11-28 L-06).
	it("renders empty-state when both windows are zero-filled", async () => {
		const user = userEvent.setup();
		render(
			<RevenueAreaChart
				monthlyRevenue={daily30d.map((p) => ({ ...p, value: 0 }))}
				monthlyRevenue6mo={monthly6mo.map((p) => ({ ...p, value: 0 }))}
			/>,
		);
		expect(screen.getByText("No scheduled rent yet")).toBeInTheDocument();
		expect(screen.queryByTestId("area-chart")).toBeNull();
		await user.click(screen.getByRole("radio", { name: "6mo" }));
		expect(screen.getByText("No scheduled rent yet")).toBeInTheDocument();
	});

	it("states its axis in compact dollars, never $0k", async () => {
		setRechartsProbe({ yTicks: [0, 500, 15000] });
		render(
			<RevenueAreaChart
				monthlyRevenue={daily30d}
				monthlyRevenue6mo={monthly6mo}
			/>,
		);
		const [axis] = await screen.findAllByTestId("y-axis");
		if (!axis) throw new Error("no axis");
		expect(
			within(axis)
				.queryAllByTestId("y-tick")
				.map((tick) => tick.textContent),
		).toEqual(["$0", "$500", "$15K"]);
	});

	// Fix list P2-4: Recharts' own spacing labelled whichever days fit, with
	// gaps of 3 days, then 2, then 4 at the end. The 30-day axis draws exactly
	// its own ticks: every seventh day counted back from today, the series'
	// newest day (get_dashboard_data_v2 returns v_today - 29 to v_today).
	describe("the 30-day axis (P2-4)", () => {
		/** Nov 22 to Dec 21, 2026: the RPC's 30 days ending "today". */
		const thirtyDays: TimeSeriesDataPoint[] = Array.from(
			{ length: 30 },
			(_, index) => {
				const day = new Date(2026, 10, 22 + index);
				const pad = (n: number) => String(n).padStart(2, "0");
				return {
					date: `${day.getFullYear()}-${pad(day.getMonth() + 1)}-${pad(day.getDate())}`,
					value: 9600,
				};
			},
		);

		async function axisTicks() {
			const axis = await screen.findByTestId("x-axis");
			return {
				axis,
				labels: within(axis)
					.queryAllByTestId("x-tick")
					.map((tick) => tick.textContent),
			};
		}

		it("labels every seventh day, ending today, and no other", async () => {
			render(
				<RevenueAreaChart
					monthlyRevenue={thirtyDays}
					monthlyRevenue6mo={monthly6mo}
				/>,
			);
			const { axis, labels } = await axisTicks();
			expect(labels).toEqual(["Nov 23", "Nov 30", "Dec 7", "Dec 14", "Dec 21"]);
			const ticks: string[] = JSON.parse(
				axis.getAttribute("data-ticks") ?? "[]",
			);
			expect(ticks.at(-1)).toBe(thirtyDays.at(-1)?.date);
			const gaps = ticks
				.map((tick) => thirtyDays.findIndex((point) => point.date === tick))
				.map((at, index, all) => at - (all[index - 1] ?? at))
				.slice(1);
			expect(gaps).toEqual([7, 7, 7, 7]);
			// Recharts draws exactly these: it neither drops nor adds a label.
			expect(axis).toHaveAttribute("data-interval", "0");
		});

		it("keeps the same five on the Dashboard's wide plot", async () => {
			setRechartsProbe({ plotArea: { x: 60, y: 10, width: 700, height: 250 } });
			render(
				<RevenueAreaChart
					monthlyRevenue={thirtyDays}
					monthlyRevenue6mo={monthly6mo}
				/>,
			);
			expect((await axisTicks()).labels).toEqual([
				"Nov 23",
				"Nov 30",
				"Dec 7",
				"Dec 14",
				"Dec 21",
			]);
		});

		// A week is 41px of a 170px plot, under a label (39.6px) and its gap
		// (4.8px): every fourteenth day, still even, still ending today.
		it("labels every fourteenth day where a label a week would collide", async () => {
			setRechartsProbe({ plotArea: { x: 60, y: 10, width: 170, height: 250 } });
			render(
				<RevenueAreaChart
					monthlyRevenue={thirtyDays}
					monthlyRevenue6mo={monthly6mo}
				/>,
			);
			expect((await axisTicks()).labels).toEqual(["Nov 23", "Dec 7", "Dec 21"]);
		});
	});

	it("renders empty-state in 6mo window when 30d has data but 6mo is empty (D-08 edge)", async () => {
		const user = userEvent.setup();
		render(
			<RevenueAreaChart
				monthlyRevenue={daily30d}
				monthlyRevenue6mo={empty6mo}
			/>,
		);
		// 30d default: chart present (wait for rAF mount).
		expect(await screen.findByTestId("area-chart")).toBeInTheDocument();
		// Flip to 6mo: empty-state shown, chart gone.
		await user.click(screen.getByRole("radio", { name: "6mo" }));
		expect(screen.getByText("No scheduled rent yet")).toBeInTheDocument();
		expect(screen.queryByTestId("area-chart")).toBeNull();
		// Flip back to 30d: chart re-mounts, empty-state gone.
		await user.click(screen.getByRole("radio", { name: "30d" }));
		expect(screen.queryByText("No scheduled rent yet")).toBeNull();
		expect(await screen.findByTestId("area-chart")).toBeInTheDocument();
	});

	it("disables Area animation when prefers-reduced-motion is set", async () => {
		useReducedMotionMock.mockReturnValue(true);
		render(
			<RevenueAreaChart
				monthlyRevenue={daily30d}
				monthlyRevenue6mo={monthly6mo}
			/>,
		);
		const area = await screen.findByTestId("area");
		expect(area.getAttribute("data-is-animation-active")).toBe("false");
	});

	it("enables Area animation when prefers-reduced-motion is unset", async () => {
		render(
			<RevenueAreaChart
				monthlyRevenue={daily30d}
				monthlyRevenue6mo={monthly6mo}
			/>,
		);
		const area = await screen.findByTestId("area");
		expect(area.getAttribute("data-is-animation-active")).toBe("true");
	});

	it("uses --color-chart-1 token for Area stroke (CHART-03)", async () => {
		render(
			<RevenueAreaChart
				monthlyRevenue={daily30d}
				monthlyRevenue6mo={monthly6mo}
			/>,
		);
		const area = await screen.findByTestId("area");
		expect(area.getAttribute("data-stroke")).toBe("var(--color-chart-1)");
	});

	// The tooltip's formatter returned recharts' [value, name] pair, which
	// ChartTooltipContent renders in place of the whole row: "$12,346Scheduled
	// Rent", no key and no space (66.2-39 fix round 3, F33's sweep).
	it("names the tooltip's series apart from its whole dollars", async () => {
		setRechartsProbe({
			tooltip: {
				active: true,
				label: "2026-05-22T00:00:00.000Z",
				payload: [
					{
						dataKey: "value",
						name: "revenue",
						value: 12345.67,
						color: "var(--color-chart-1)",
						payload: daily30d[0],
					},
				],
			},
		});
		render(
			<RevenueAreaChart
				monthlyRevenue={daily30d}
				monthlyRevenue6mo={monthly6mo}
			/>,
		);
		const tooltip = await screen.findByTestId("tooltip");
		const name = within(tooltip).getByText("Scheduled Rent");
		expect(name.nextElementSibling?.textContent).toBe("$12,346");
		expect((await screen.findByTestId("area")).getAttribute("data-name")).toBe(
			"revenue",
		);
	});
});

describe("RevenueAreaChartSkeleton", () => {
	it("renders a Card spanning two dashboard-container columns + h-75 skeleton body", async () => {
		const { container } = render(<RevenueAreaChartSkeleton />);
		const card = container.firstElementChild as HTMLElement | null;
		expect(card).not.toBeNull();
		// The span keys on the `dashboard` container like the trends grid, not on
		// the viewport (CP-4 follow-up): a viewport span on a one-column grid
		// would add an implicit second column.
		expect(card?.className.split(/\s+/)).toContain("@4xl/dashboard:col-span-2");
		expect(card?.className).not.toContain("lg:col-span");
		// Skeleton body placeholder uses the scale class h-75 (300px at a 16px root).
		await waitFor(() => {
			expect(container.querySelector(".h-75")).not.toBeNull();
		});
	});

	it("renders a static disabled segmented control (aria-hidden) and no real Tabs", () => {
		const { container } = render(<RevenueAreaChartSkeleton />);
		// Static placeholder pill is aria-hidden so screen readers skip it.
		expect(container.querySelector('[aria-hidden="true"]')).not.toBeNull();
		// No real Tabs subtree → no role="tab" descendants.
		expect(screen.queryAllByRole("tab").length).toBe(0);
	});
});
