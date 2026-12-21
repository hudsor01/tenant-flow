import { DollarSign } from "lucide-react";
import { useState } from "react";
import { Area, AreaChart, CartesianGrid, YAxis } from "recharts";
import {
	chartLineKey,
	isAllZero,
	MonthXAxis,
	moneyAxisTick,
	moneyTooltipFormatter,
	monthAxisRightMargin,
	SECOND_SERIES_DASH,
	THIRD_SERIES_DASH,
} from "#components/shared/chart-series";
import { type ChartConfig, ChartContainer } from "#components/ui/chart";
import {
	ChartLegend,
	ChartLegendContent,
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
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "#components/ui/select";
import { monthLabelFormatter } from "#lib/formatters/date";
import type { MonthlyFinancialMetric } from "#types/analytics";

/**
 * get_revenue_trends_optimized's revenue is the month's lease rent_amount:
 * scheduled rent, not money received, so its net is scheduled too. The three
 * areas' strokes are solid, dashed and dotted, and the legend and tooltip
 * keys draw each as it is drawn, so they differ by more than hue (WCAG 1.4.1).
 * The areas are monotone, as the Dashboard's is: the natural spline overshot
 * the months it joins (fix list P2-1). The month axis is the Dashboard's
 * (MonthXAxis): "Jul", and where the months cross a year, the year once
 * under the first label in the later year (P2-2), and as many months as the
 * plot has room for, every month of a range of six or fewer at 390px and up
 * (P2-3). The tooltip names the month in full ("Nov 2026") when the range
 * crosses a year.
 */
const revenueExpenseConfig = {
	revenue: {
		label: "Scheduled Rent",
		color: "var(--color-success-text)",
		icon: chartLineKey("var(--color-revenue)"),
	},
	expenses: {
		label: "Expenses",
		color: "var(--color-destructive-text)",
		icon: chartLineKey("var(--color-expenses)", SECOND_SERIES_DASH),
	},
	netIncome: {
		label: "Scheduled Net",
		color: "var(--color-chart-1)",
		icon: chartLineKey("var(--color-netIncome)", THIRD_SERIES_DASH),
	},
} satisfies ChartConfig;

type RevenueExpenseChartProps = { data: MonthlyFinancialMetric[] };

export function RevenueExpenseChart({ data }: RevenueExpenseChartProps) {
	const [timeRange, setTimeRange] = useState("all");

	const chartData = (() => {
		if (!data || data.length === 0) return [];
		return data.map((item) => ({
			month: item.month,
			revenue: item.revenue,
			expenses: item.expenses,
			netIncome: item.netIncome,
		}));
	})();

	const filteredData = (() => {
		if (timeRange === "all" || chartData.length <= 3) return chartData;
		const months =
			timeRange === "3m" ? 3 : timeRange === "6m" ? 6 : chartData.length;
		return chartData.slice(-months);
	})();
	const shownMonths = filteredData.map((item) => item.month);
	const monthLabel = monthLabelFormatter(shownMonths);

	// A month with no rent and no expenses comes back as zeros: all zero is
	// no data, not a flat line on a $0-$4 axis.
	if (!data || isAllZero(data, ["revenue", "expenses"])) {
		return (
			<Empty className="py-12">
				<EmptyHeader>
					<EmptyMedia variant="icon">
						<DollarSign />
					</EmptyMedia>
					<EmptyTitle>No scheduled rent or expenses</EmptyTitle>
					<EmptyDescription className="mb-0">
						Each month&apos;s scheduled rent and expenses will appear once
						leases and expenses are recorded
					</EmptyDescription>
				</EmptyHeader>
			</Empty>
		);
	}

	return (
		<div className="space-y-4">
			{chartData.length > 3 && (
				<div className="flex justify-end">
					<Select value={timeRange} onValueChange={setTimeRange}>
						<SelectTrigger className="w-40" aria-label="Select time range">
							<SelectValue placeholder="All time" />
						</SelectTrigger>
						<SelectContent>
							<SelectItem value="all">All time</SelectItem>
							<SelectItem value="6m">Last 6 months</SelectItem>
							<SelectItem value="3m">Last 3 months</SelectItem>
						</SelectContent>
					</Select>
				</div>
			)}
			<ChartContainer
				className="aspect-auto h-80 w-full"
				config={revenueExpenseConfig}
			>
				<AreaChart
					data={filteredData}
					margin={{ top: 5, right: monthAxisRightMargin(), bottom: 5, left: 5 }}
				>
					<defs>
						<linearGradient id="fillRevenue" x1="0" y1="0" x2="0" y2="1">
							<stop
								offset="5%"
								stopColor="var(--color-revenue)"
								stopOpacity={0.8}
							/>
							<stop
								offset="95%"
								stopColor="var(--color-revenue)"
								stopOpacity={0.1}
							/>
						</linearGradient>
						<linearGradient id="fillExpenses" x1="0" y1="0" x2="0" y2="1">
							<stop
								offset="5%"
								stopColor="var(--color-expenses)"
								stopOpacity={0.8}
							/>
							<stop
								offset="95%"
								stopColor="var(--color-expenses)"
								stopOpacity={0.1}
							/>
						</linearGradient>
						<linearGradient id="fillNetIncome" x1="0" y1="0" x2="0" y2="1">
							<stop
								offset="5%"
								stopColor="var(--color-netIncome)"
								stopOpacity={0.8}
							/>
							<stop
								offset="95%"
								stopColor="var(--color-netIncome)"
								stopOpacity={0.1}
							/>
						</linearGradient>
					</defs>
					<CartesianGrid vertical={false} />
					<MonthXAxis dataKey="month" months={shownMonths} />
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
								formatter={moneyTooltipFormatter(revenueExpenseConfig)}
								indicator="dot"
							/>
						}
					/>
					<Area
						type="monotone"
						dataKey="revenue"
						fill="url(#fillRevenue)"
						stroke="var(--color-revenue)"
						strokeWidth={2}
						stackId="a"
					/>
					<Area
						type="monotone"
						dataKey="expenses"
						fill="url(#fillExpenses)"
						stroke="var(--color-expenses)"
						strokeWidth={2}
						strokeDasharray={SECOND_SERIES_DASH}
						stackId="b"
					/>
					<Area
						type="monotone"
						dataKey="netIncome"
						fill="url(#fillNetIncome)"
						stroke="var(--color-netIncome)"
						strokeWidth={2}
						strokeDasharray={THIRD_SERIES_DASH}
					/>
					<ChartLegend content={<ChartLegendContent />} />
				</AreaChart>
			</ChartContainer>
		</div>
	);
}
