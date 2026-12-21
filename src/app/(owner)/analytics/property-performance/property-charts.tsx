"use client";

import { Building2 } from "lucide-react";
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts";
import {
	axisLabelEllipsis,
	ChartHatch,
	chartBarKey,
	moneyAxisTick,
	seriesTooltipFormatter,
	useSvgId,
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
import { formatCurrency } from "#lib/utils/currency";
import type { PropertyPerformanceEntry } from "#types/analytics";

/**
 * Occupancy's bars are solid and rent received's hatched (`ChartHatch`), and
 * the legend and tooltip keys draw each fill, so the two differ by more than
 * hue (WCAG 1.4.1).
 */
const occupancyConfig = {
	occupancy: {
		label: "Occupancy %",
		color: "var(--color-chart-1)",
		icon: chartBarKey("var(--color-occupancy)"),
	},
	rentReceived: {
		label: "Rent received",
		color: "var(--color-success-text)",
		icon: chartBarKey("var(--color-rentReceived)", true),
	},
} satisfies ChartConfig;

/** Rent received is dollars; occupancy keeps its figure under "Occupancy %". */
const occupancyAndRentTooltip = seriesTooltipFormatter(
	occupancyConfig,
	(value, key) =>
		key === "rentReceived" ? formatCurrency(value) : value.toLocaleString(),
);

type PropertyOccupancyChartProps = {
	data: PropertyPerformanceEntry[];
};

export function PropertyOccupancyChart({ data }: PropertyOccupancyChartProps) {
	const hatchId = useSvgId("rent-received-hatch");
	if (!data.length) {
		return (
			<Empty className="py-12">
				<EmptyHeader>
					<EmptyMedia variant="icon">
						<Building2 />
					</EmptyMedia>
					<EmptyTitle>No property data</EmptyTitle>
					<EmptyDescription className="mb-0">
						Property performance data will appear once properties are added
					</EmptyDescription>
				</EmptyHeader>
			</Empty>
		);
	}

	// Rent received is null on every row when the server cannot report it yet:
	// the chart then draws occupancy alone rather than bars of $0.
	const rentReceivedAvailable = data.some((item) => item.rentReceived !== null);
	const chartData = data.map((item) => ({
		property: item.propertyName,
		occupancy: Number(item.occupancyRate?.toFixed?.(1) ?? item.occupancyRate),
		rentReceived: item.rentReceived,
	}));

	return (
		<ChartContainer
			className="aspect-auto h-80 w-full"
			config={occupancyConfig}
		>
			<BarChart data={chartData}>
				<defs>
					<ChartHatch id={hatchId} color="var(--color-rentReceived)" />
				</defs>
				<CartesianGrid strokeDasharray="3 3" vertical={false} />
				{/* A long property name ran out of the axis into the legend under it
				    (fix list P2-7): the tick keeps the name's start and an ellipsis,
				    the tooltip names the property in full (its label is the data's
				    value, not the tick's text), and the legend sits above the plot,
				    clear of the rotated names (recharts hands its content the
				    legend's verticalAlign, which pads it from the plot below). */}
				<XAxis
					dataKey="property"
					tickLine={false}
					axisLine={false}
					interval={0}
					angle={-30}
					textAnchor="end"
					height={80}
					tickFormatter={axisLabelEllipsis}
				/>
				<YAxis yAxisId="occupancy" tickLine={false} axisLine={false} unit="%" />
				{rentReceivedAvailable && (
					<YAxis
						yAxisId="rentReceived"
						orientation="right"
						tickLine={false}
						axisLine={false}
						tickFormatter={moneyAxisTick}
					/>
				)}
				<ChartTooltip
					content={<ChartTooltipContent formatter={occupancyAndRentTooltip} />}
				/>
				<ChartLegend verticalAlign="top" content={<ChartLegendContent />} />
				<Bar
					yAxisId="occupancy"
					dataKey="occupancy"
					fill="var(--color-occupancy)"
					radius={[6, 6, 0, 0]}
				/>
				{rentReceivedAvailable && (
					<Bar
						yAxisId="rentReceived"
						dataKey="rentReceived"
						fill={`url(#${hatchId})`}
						stroke="var(--color-rentReceived)"
						radius={[6, 6, 0, 0]}
					/>
				)}
			</BarChart>
		</ChartContainer>
	);
}
