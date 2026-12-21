import {
	Bar,
	BarChart,
	CartesianGrid,
	Line,
	LineChart,
	XAxis,
	YAxis,
} from "recharts";
import {
	chartLineKey,
	isAllZero,
	MonthXAxis,
	moneyAxisTick,
	moneyTooltipFormatter,
	monthAxisRightMargin,
	SECOND_SERIES_DASH,
} from "#components/shared/chart-series";
import { Badge } from "#components/ui/badge";

import { type ChartConfig, ChartContainer } from "#components/ui/chart";
import {
	ChartLegend,
	ChartLegendContent,
	ChartTooltip,
	ChartTooltipContent,
} from "#components/ui/chart-tooltip";
import { Empty, EmptyDescription, EmptyHeader } from "#components/ui/empty";
import { monthLabelFormatter } from "#lib/formatters/date";
import type {
	MaintenanceCostBreakdownEntry,
	MaintenanceTrendPoint,
} from "#types/analytics";

/**
 * The two lines are close in lightness (success-text and warning-text), so
 * hue alone told them apart: the open series is dashed, and the legend and
 * tooltip keys draw each line as it is drawn (WCAG 1.4.1).
 */
const trendConfig = {
	completed: {
		label: "Completed",
		color: "var(--color-success-text)",
		icon: chartLineKey("var(--color-completed)"),
	},
	pending: {
		label: "Pending",
		color: "var(--color-warning-text)",
		icon: chartLineKey("var(--color-pending)", SECOND_SERIES_DASH),
	},
} satisfies ChartConfig;

const costConfig = {
	amount: {
		label: "Cost",
		color: "var(--color-chart-1)",
	},
} satisfies ChartConfig;

type MaintenanceTrendChartProps = {
	/** null: the server cannot report the trends yet (no series, not zeros). */
	points: MaintenanceTrendPoint[] | null;
};

type MaintenanceCostChartProps = {
	entries: MaintenanceCostBreakdownEntry[];
	/** false: the server cannot report the costs yet (no figure, not $0). */
	available: boolean;
};

function ChartEmpty({ badge, children }: { badge: string; children: string }) {
	return (
		<Empty className="flex-none h-60 gap-3 rounded-lg border border-dashed p-6">
			<EmptyHeader>
				<Badge variant="outline" className="mb-1">
					{badge}
				</Badge>
				<EmptyDescription className="mb-0">{children}</EmptyDescription>
			</EmptyHeader>
		</Empty>
	);
}

export function MaintenanceTrendChart({ points }: MaintenanceTrendChartProps) {
	if (points === null) {
		return (
			<ChartEmpty badge="Unavailable">
				Request trends aren&apos;t available yet.
			</ChartEmpty>
		);
	}
	// Both series leave out cancelled requests, and a completed request with
	// no completion date (20261110123122), so all zeros means none completed
	// or open, not none at all: the status table can still list a cancelled one.
	if (isAllZero(points, ["completed", "pending"])) {
		return (
			<ChartEmpty badge="No data">
				No requests completed or open in the last 12 months.
			</ChartEmpty>
		);
	}

	const chartData = points.map((point) => ({
		period: point.period,
		completed: point.completed,
		pending: point.pending,
	}));

	// The months ('YYYY-MM') go on the Dashboard's month axis (MonthXAxis,
	// fix list P2-2 and P2-3), as every other month chart's do: "Oct", the
	// year once under the first label in the later year where the months
	// cross one, and as many months as the plot has room for at an even step
	// counted back from the newest. Recharts' default interval dropped
	// whichever label collided, so 12 months read "... Sep, Nov" with October
	// missing (QA 2026-11-28 L-07). The tooltip names the month in full when
	// the months cross a year.
	const periods = chartData.map((point) => point.period);
	const periodLabel = monthLabelFormatter(periods);

	return (
		<ChartContainer className="aspect-auto h-75 w-full" config={trendConfig}>
			<LineChart
				data={chartData}
				margin={{ top: 5, right: monthAxisRightMargin(), bottom: 5, left: 5 }}
			>
				<CartesianGrid strokeDasharray="3 3" />
				<MonthXAxis dataKey="period" months={periods} />
				<YAxis tickLine={false} axisLine={false} allowDecimals={false} />
				<ChartTooltip
					content={
						<ChartTooltipContent
							indicator="line"
							labelFormatter={(value) => periodLabel(String(value))}
						/>
					}
				/>
				<Line
					type="monotone"
					dataKey="completed"
					stroke="var(--color-completed)"
					strokeWidth={2}
					dot={false}
				/>
				<Line
					type="monotone"
					dataKey="pending"
					stroke="var(--color-pending)"
					strokeWidth={2}
					strokeDasharray={SECOND_SERIES_DASH}
					dot={false}
				/>
				<ChartLegend content={<ChartLegendContent />} />
			</LineChart>
		</ChartContainer>
	);
}

export function MaintenanceCostChart({
	entries,
	available,
}: MaintenanceCostChartProps) {
	if (!available) {
		return (
			<ChartEmpty badge="Unavailable">
				Maintenance costs aren&apos;t available yet.
			</ChartEmpty>
		);
	}
	if (!entries.length) {
		return (
			<ChartEmpty badge="No data">
				No maintenance expenses recorded yet.
			</ChartEmpty>
		);
	}

	const chartData = entries.map((entry) => ({
		category: entry.category,
		amount: entry.amount,
	}));

	return (
		<ChartContainer className="aspect-auto h-75 w-full" config={costConfig}>
			<BarChart data={chartData}>
				<CartesianGrid strokeDasharray="3 3" vertical={false} />
				<XAxis
					dataKey="category"
					tickLine={false}
					axisLine={false}
					interval={0}
					angle={-20}
					textAnchor="end"
					height={80}
				/>
				<YAxis
					tickLine={false}
					axisLine={false}
					tickFormatter={moneyAxisTick}
				/>
				<ChartTooltip
					content={
						<ChartTooltipContent
							formatter={moneyTooltipFormatter(costConfig)}
						/>
					}
				/>
				<Bar
					dataKey="amount"
					fill="var(--color-amount)"
					radius={[6, 6, 0, 0]}
				/>
			</BarChart>
		</ChartContainer>
	);
}
