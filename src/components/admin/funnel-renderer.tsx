"use client";

import { Funnel, FunnelChart, LabelList, Trapezoid } from "recharts";
import { type ChartConfig, ChartContainer } from "#components/ui/chart";
import {
	ChartTooltip,
	ChartTooltipContent,
} from "#components/ui/chart-tooltip";

/**
 * Row shape consumed by the funnel chart. Kept local (not exported from
 * the funnel-chart.tsx wrapper) so the recharts import graph stays
 * isolated and the parent bundle can tree-shake it cleanly under
 * next/dynamic + ssr:false.
 */
export interface FunnelRendererDatum {
	name: string;
	value: number;
	isLowConversion: boolean;
}

/** A step's fill: destructive when its conversion is below the threshold. */
function stepFill(isLowConversion: boolean): string {
	return isLowConversion ? "var(--color-destructive)" : "var(--color-primary)";
}

/** The tooltip names each step by its own label (the row's `name`). */
const FUNNEL_CONFIG = {
	value: { label: "Owners" },
} satisfies ChartConfig;

/**
 * Stepped funnel visualization. A step's trapezoid flips to destructive when
 * its conversion from the prior step is below the threshold the parent set in
 * isLowConversion.
 *
 * The fill is set through the Funnel's `shape` prop, which renders recharts'
 * own default `Trapezoid` with every prop it would have had, the fill
 * replaced: recharts 3 deprecates `Cell` for exactly this (66.2-39).
 *
 * isAnimationActive={false} matches the project chart convention and
 * avoids the recharts re-render jank on incremental data updates.
 *
 * Drawn in the shadcn ChartContainer with its ChartTooltipContent, like every
 * other chart (recharts' bare ResponsiveContainer and default Tooltip drew an
 * unthemed white box). Each row carries its step's fill, so the tooltip's dot
 * matches the trapezoid.
 */
export function FunnelRenderer({ data }: { data: FunnelRendererDatum[] }) {
	const rows = data.map((entry) => ({
		...entry,
		fill: stepFill(entry.isLowConversion),
	}));
	const lowConversionByStep = new Map(
		data.map((entry) => [entry.name, entry.isLowConversion]),
	);
	return (
		<ChartContainer config={FUNNEL_CONFIG} className="aspect-auto h-80 w-full">
			<FunnelChart>
				<ChartTooltip content={<ChartTooltipContent hideLabel />} />
				<Funnel
					dataKey="value"
					data={rows}
					isAnimationActive={false}
					shape={(props) => (
						<Trapezoid
							{...props}
							fill={stepFill(lowConversionByStep.get(props.name) ?? false)}
						/>
					)}
				>
					<LabelList
						position="right"
						dataKey="name"
						fill="var(--color-foreground)"
					/>
				</Funnel>
			</FunnelChart>
		</ChartContainer>
	);
}
