import { Area, AreaChart, CartesianGrid, YAxis } from "recharts";
import {
	isAllZero,
	MonthXAxis,
	monthAxisRightMargin,
} from "#components/shared/chart-series";
import { Badge } from "#components/ui/badge";
import { type ChartConfig, ChartContainer } from "#components/ui/chart";
import {
	ChartTooltip,
	ChartTooltipContent,
} from "#components/ui/chart-tooltip";
import { Empty, EmptyDescription, EmptyHeader } from "#components/ui/empty";
import { monthLabelFormatter } from "#lib/formatters/date";
import type { OccupancyTrendPoint } from "#types/analytics";

const occupancyConfig = {
	occupancyRate: {
		label: "Occupancy Rate",
		color: "var(--color-chart-1)",
	},
} satisfies ChartConfig;

type OccupancyTrendChartProps = {
	data: OccupancyTrendPoint[];
};

function OccupancyEmpty({ children }: { children: string }) {
	return (
		<Empty className="flex-none h-60 gap-3 rounded-lg border border-dashed p-6">
			<EmptyHeader>
				<Badge variant="outline" className="mb-1">
					No data
				</Badge>
				<EmptyDescription className="mb-0">{children}</EmptyDescription>
			</EmptyHeader>
		</Empty>
	);
}

export function OccupancyTrendChart({ data }: OccupancyTrendChartProps) {
	if (!data.length) {
		return (
			<OccupancyEmpty>
				Occupancy trend data is not available yet.
			</OccupancyEmpty>
		);
	}
	// get_occupancy_trends_optimized returns a row per month (0 when nothing
	// counts), so all zero means no unit was occupied in any of them: an empty
	// state, not a flat line on the 0-4% axis recharts draws for zeros (QA
	// 2026-11-28 L-06).
	if (isAllZero(data, ["occupancyRate"])) {
		return (
			<OccupancyEmpty>
				Occupancy appears here once a unit is occupied.
			</OccupancyEmpty>
		);
	}

	const chartData = data.map((point) => ({
		period: point.period,
		occupancyRate: Number(
			point.occupancyRate.toFixed?.(2) ?? point.occupancyRate,
		),
	}));
	// get_occupancy_trends_optimized's calendar months ('YYYY-MM'), on the
	// Dashboard's month axis (MonthXAxis): "Jul", the year once under the
	// first label in the later year where the months cross one, as many
	// months as the plot has room for; the tooltip names the month in full
	// when the twelve cross a year.
	const periods = chartData.map((point) => point.period);
	const periodLabel = monthLabelFormatter(periods);

	return (
		<ChartContainer
			className="aspect-auto h-75 w-full"
			config={occupancyConfig}
		>
			<AreaChart
				data={chartData}
				margin={{ top: 5, right: monthAxisRightMargin(), bottom: 5, left: 5 }}
			>
				<CartesianGrid strokeDasharray="3 3" />
				<MonthXAxis dataKey="period" months={periods} />
				<YAxis
					tickLine={false}
					axisLine={false}
					unit="%"
					domain={[0, 100]}
					allowDecimals={false}
				/>
				<ChartTooltip
					content={
						<ChartTooltipContent
							labelFormatter={(value) => periodLabel(String(value))}
						/>
					}
				/>
				<Area
					type="monotone"
					dataKey="occupancyRate"
					stroke="var(--color-occupancyRate)"
					fill="var(--color-occupancyRate)"
					fillOpacity={0.25}
				/>
			</AreaChart>
		</ChartContainer>
	);
}
