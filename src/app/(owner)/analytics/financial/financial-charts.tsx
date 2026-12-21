"use client";

import { TrendingUp } from "lucide-react";
import { Bar, BarChart, CartesianGrid, YAxis } from "recharts";
import {
	isAllZero,
	MonthXAxis,
	moneyAxisTick,
	moneyTooltipFormatter,
	monthAxisRightMargin,
} from "#components/shared/chart-series";
import { type ChartConfig, ChartContainer } from "#components/ui/chart";
import {
	ChartTooltip,
	ChartTooltipContent,
} from "#components/ui/chart-tooltip";
import {
	Empty,
	EmptyDescription,
	EmptyHeader,
	EmptyMedia,
	EmptyTitle,
} from "#components/ui/empty";
import { monthLabelFormatter } from "#lib/formatters/date";
import type { NetOperatingIncomeByProperty } from "#types/analytics";

const noiConfig = {
	// Scheduled rent less expenses: not net operating income on money received.
	noi: { label: "Scheduled Net", color: "var(--color-chart-1)" },
} satisfies ChartConfig;

type NetOperatingIncomeChartProps = { data: NetOperatingIncomeByProperty[] };

export function NetOperatingIncomeChart({
	data,
}: NetOperatingIncomeChartProps) {
	// A property with no rent and no expenses reports a zero net: all zero is
	// no data, not a flat bar chart on a $0 axis.
	if (!data || isAllZero(data, ["noi"])) {
		return (
			<Empty className="py-12">
				<EmptyHeader>
					<EmptyMedia variant="icon">
						<TrendingUp />
					</EmptyMedia>
					<EmptyTitle>No financial data</EmptyTitle>
					<EmptyDescription className="mb-0">
						Financial trends will appear once transactions are recorded
					</EmptyDescription>
				</EmptyHeader>
			</Empty>
		);
	}

	const chartData = data.map((item) => ({
		property: item.propertyName,
		noi: item.noi,
	}));
	// The bars are months ('YYYY-MM', the Scheduled Net by month), on the
	// Dashboard's month axis (MonthXAxis, fix list P2-2), as the other month
	// charts are: "Jul" level under its bar, the year once where the months
	// cross one, and every bar the plot has room to label (the labels were
	// slanted under all twelve). A bar the axis leaves unlabelled is named by
	// its tooltip, as on the other month charts: "Jan", or "Jan 2027" when
	// the months cross a year.
	const months = chartData.map((item) => item.property);
	const monthLabel = monthLabelFormatter(months);

	return (
		<ChartContainer className="aspect-auto h-80 w-full" config={noiConfig}>
			<BarChart
				data={chartData}
				margin={{ top: 5, right: monthAxisRightMargin(), bottom: 5, left: 5 }}
			>
				<CartesianGrid vertical={false} />
				<MonthXAxis dataKey="property" months={months} band />
				<YAxis
					tickLine={false}
					axisLine={false}
					tickFormatter={moneyAxisTick}
				/>
				<ChartTooltip
					cursor={false}
					content={
						<ChartTooltipContent
							labelFormatter={(value) => monthLabel(String(value))}
							formatter={moneyTooltipFormatter(noiConfig)}
						/>
					}
				/>
				<Bar dataKey="noi" fill="var(--color-noi)" radius={[6, 6, 0, 0]} />
			</BarChart>
		</ChartContainer>
	);
}
