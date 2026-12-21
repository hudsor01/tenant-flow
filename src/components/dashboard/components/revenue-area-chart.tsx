"use client";

/**
 * Phase 4 RevenueAreaChart (CHART-01) — Recharts area with a 30d/6mo segmented
 * window toggle. The shape-matching loading skeleton lives in
 * `./revenue-area-chart-skeleton.tsx` (extracted per 04-UI-SPEC § 7.5 so the
 * dashboard chunk doesn't pull Recharts when only rendering placeholders).
 *
 * Two data series cross this boundary side-by-side:
 *   - `monthlyRevenue`     — 30d daily series, `{ date, value }` shape.
 *   - `monthlyRevenue6mo`  — 6mo monthly series, `{ month, value }` shape.
 *
 * The active window switches the `<AreaChart data>` to the raw series for
 * that window (pass-through — no shape normalization) and the `<XAxis
 * dataKey>` between `"date"` and `"month"`. Recharts only reads the
 * configured `dataKey` per element, so the heterogeneous array shapes
 * (joined by a typed boundary helper, {@link pickActiveSeries}) flow
 * through fine at runtime.
 *
 * The local `useState<'30d' | '6mo'>` is intentional (04-CONTEXT.md D-04 —
 * not nuqs; the toggle is volatile UI state, not a shareable URL surface).
 * Per-chart `revenueConfig` is inline per 04-UI-SPEC § 16 — the shared
 * `chartConfig` from `dashboard-types.ts` is NOT imported (legacy bag).
 *
 * Color flows through `var(--color-chart-1)` (token defined in `globals.css`
 * for both light and dark themes — 04-CONTEXT.md D-09). Entrance animation
 * gates on `useReducedMotion()` (Phase 3 canonical hook). The Y-axis ticks
 * are `moneyAxisTick` (compact currency), so a negative reads "-$15K", never
 * "$-15k" (VD-73), and a tick under $1,000 reads "$500", not "$1k" or "$0k".
 */

import { useState } from "react";
import { Area, AreaChart, CartesianGrid, YAxis } from "recharts";

import {
	DayXAxis,
	dayAxisRightMargin,
	isAllZero,
	MonthXAxis,
	moneyAxisTick,
	moneyTooltipFormatter,
	monthAxisRightMargin,
} from "#components/shared/chart-series";
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "#components/ui/card";
import { type ChartConfig, ChartContainer } from "#components/ui/chart";
import {
	ChartTooltip,
	ChartTooltipContent,
} from "#components/ui/chart-tooltip";
import { ToggleGroup, ToggleGroupItem } from "#components/ui/toggle-group";
import { useReducedMotion } from "#hooks/use-reduced-motion";
import { monthLabelFormatter, parseLocalYmd } from "#lib/formatters/date";
import type {
	MonthlyRevenuePoint,
	TimeSeriesDataPoint,
} from "#types/analytics";

type RevenueWindow = "30d" | "6mo";

interface RevenueAreaChartProps {
	monthlyRevenue: TimeSeriesDataPoint[];
	monthlyRevenue6mo: MonthlyRevenuePoint[];
}

// Union of the two raw series elements. Recharts AreaChart's data prop is
// `ReadonlyArray<DataPointType>` (see node_modules/recharts/types/state/
// chartDataSlice.d.ts) — typing the active series at this union widens
// `DataPointType` so the single `<AreaChart>` consumes either series shape
// without a structural cast at the JSX boundary.
type RevenuePoint = TimeSeriesDataPoint | MonthlyRevenuePoint;

// Per-chart inline config (04-UI-SPEC § 16). `ChartContainer` resolves
// `--color-revenue` from the `revenue` key, but the JSX below references
// `var(--color-chart-1)` directly so the design-token-drift scanner reads
// the explicit token.
const revenueConfig = {
	// get_dashboard_data_v2's series: each day's (or month's) lease rent, which
	// is scheduled rent, not money received.
	revenue: { label: "Scheduled Rent", color: "var(--color-chart-1)" },
} as const satisfies ChartConfig;

// Typed boundary helper — picks the active series at the union type so the
// single `<AreaChart>` below is contextually typed against `RevenuePoint`
// (rather than the narrower `TimeSeriesDataPoint[] | MonthlyRevenuePoint[]`
// which TS can't unify into one `ReadonlyArray<T>`). Returns the source
// array directly (no copy) — `TimeSeriesDataPoint[] | MonthlyRevenuePoint[]`
// is assignable to `RevenuePoint[]` covariantly because both element types
// satisfy `RevenuePoint`.
function pickActiveSeries(
	window: RevenueWindow,
	monthly: TimeSeriesDataPoint[],
	monthly6mo: MonthlyRevenuePoint[],
): RevenuePoint[] {
	return window === "30d" ? monthly : monthly6mo;
}

function format30dTick(iso: string): string {
	const date = parseLocalYmd(iso);
	return date
		? date.toLocaleDateString("en-US", {
				month: "short",
				day: "numeric",
			})
		: iso;
}

// Recharts widens the `tickFormatter` parameter to `unknown` through its
// generic axis types — coerce at the boundary so the pure helper stays
// strictly typed. Declared once: DayXAxis takes a formatter that keeps its
// identity between renders.
function day30AxisTick(value: unknown): string {
	return format30dTick(String(value));
}

// `ChartTooltipContent.labelFormatter` is typed as
// `(label: ReactNode, payload) => ReactNode` — adapt the per-window pure
// helper to that broader signature.
function toTooltipLabelFormatter(
	formatter: (raw: string) => string,
): (label: unknown) => string {
	return (label) =>
		formatter(typeof label === "string" ? label : String(label));
}

export function RevenueAreaChart({
	monthlyRevenue,
	monthlyRevenue6mo,
}: RevenueAreaChartProps) {
	const [activeWindow, setActiveWindow] = useState<RevenueWindow>("30d");
	const reducedMotion = useReducedMotion();

	const is30d = activeWindow === "30d";
	const description = is30d ? "Last 30 days" : "Last 6 months";
	const dataKey: "date" | "month" = is30d ? "date" : "month";
	// The 6-month axis is the Analytics charts' (MonthXAxis, fix list P2-2):
	// "Jul", the year once under the first label in the later year where the
	// six cross one, and every month the plot has room for; the year goes on
	// a month the axis draws, so it is never the label dropped. The tooltip
	// names the month in full when the six cross a year.
	const sixMonths = monthlyRevenue6mo.map((point) => point.month);
	// The 30-day axis labels every seventh day counted back from today, the
	// series' newest day (DayXAxis, fix list P2-4): Recharts' own spacing left
	// gaps of 3 days, then 2, then 4.
	const thirtyDays = monthlyRevenue.map((point) => point.date);
	const tickFormatter = is30d ? format30dTick : monthLabelFormatter(sixMonths);
	const data = pickActiveSeries(
		activeWindow,
		monthlyRevenue,
		monthlyRevenue6mo,
	);
	// The RPC zero-fills both windows, so an owner with no lease rent gets a
	// row per day or month of $0: all zero is empty (QA 2026-11-28 L-06).
	const isEmpty = isAllZero(data, ["value"]);

	return (
		<Card className="@4xl/dashboard:col-span-2" data-tour="charts-section">
			<CardHeader className="flex flex-row items-center justify-between space-y-0">
				<div>
					<CardTitle>Scheduled Rent</CardTitle>
					<CardDescription>{description}</CardDescription>
				</div>
				{/* Window toggle is a single-select control with shared content (the
				    chart below), so a ToggleGroup is the correct primitive — Tabs
				    would emit aria-controls to non-existent panels. Mirrors the
				    range toggle in chart-area-interactive.tsx. */}
				<ToggleGroup
					type="single"
					value={activeWindow}
					onValueChange={(v) => v && setActiveWindow(v as RevenueWindow)}
					variant="outline"
					size="sm"
					aria-label="Scheduled rent window"
				>
					<ToggleGroupItem value="30d">30d</ToggleGroupItem>
					<ToggleGroupItem value="6mo">6mo</ToggleGroupItem>
				</ToggleGroup>
			</CardHeader>
			<CardContent>
				{isEmpty ? (
					<div className="flex h-75 flex-col items-center justify-center gap-2 text-center">
						<p className="mb-0 text-base font-semibold text-foreground">
							No scheduled rent yet
						</p>
						<p className="mb-0 text-sm text-muted-foreground">
							Add a lease to see its rent scheduled here
						</p>
					</div>
				) : (
					<ChartContainer config={revenueConfig} className="h-75 w-full">
						<AreaChart
							data={data}
							margin={{
								top: 10,
								right: is30d ? dayAxisRightMargin() : monthAxisRightMargin(),
								left: 0,
								bottom: 0,
							}}
						>
							<defs>
								<linearGradient id="fillRevenue" x1="0" y1="0" x2="0" y2="1">
									<stop
										offset="5%"
										stopColor="var(--color-chart-1)"
										stopOpacity={0.8}
									/>
									<stop
										offset="95%"
										stopColor="var(--color-chart-1)"
										stopOpacity={0.1}
									/>
								</linearGradient>
							</defs>
							<CartesianGrid vertical={false} strokeDasharray="3 3" />
							{is30d ? (
								<DayXAxis
									dataKey={dataKey}
									days={thirtyDays}
									tickFormatter={day30AxisTick}
								/>
							) : (
								<MonthXAxis dataKey={dataKey} months={sixMonths} />
							)}
							<YAxis
								tickLine={false}
								axisLine={false}
								tickMargin={8}
								tickFormatter={moneyAxisTick}
							/>
							<ChartTooltip
								cursor={false}
								content={
									<ChartTooltipContent
										labelFormatter={toTooltipLabelFormatter(tickFormatter)}
										formatter={moneyTooltipFormatter(revenueConfig, {
											minimumFractionDigits: 0,
											maximumFractionDigits: 0,
										})}
									/>
								}
							/>
							<Area
								dataKey="value"
								name="revenue"
								type="monotone"
								fill="url(#fillRevenue)"
								stroke="var(--color-chart-1)"
								strokeWidth={2}
								dot={false}
								isAnimationActive={!reducedMotion}
								animationDuration={800}
								animationEasing="ease-out"
							/>
						</AreaChart>
					</ChartContainer>
				)}
			</CardContent>
		</Card>
	);
}
