import { ArrowDown, ArrowUp, Minus } from "lucide-react";
import { StatTrend } from "#components/ui/stat";
import { cn } from "#lib/utils";
import type { MetricTrend } from "#types/analytics";
import { describeTrend, type TrendUnit } from "./kpi-helpers";

function TrendArrow({ direction }: { direction: MetricTrend["trend"] }) {
	if (direction === "up") {
		return <ArrowUp aria-hidden="true" className="inline-block size-3" />;
	}
	if (direction === "down") {
		return <ArrowDown aria-hidden="true" className="inline-block size-3" />;
	}
	return <Minus aria-hidden="true" className="inline-block size-3" />;
}

/**
 * The one trend chip for the dashboard KPI tiles and the analytics overview
 * (FIX-03): what it says is `describeTrend`'s, so both surfaces word a change
 * alike. Renders nothing while the trend is missing (`null`: the metric has
 * no trend; `undefined`: the payload is still loading). Named for the metric
 * so it never shadows the `TrendChip` type in `kpi-helpers`.
 */
export function MetricTrendChip({
	trend,
	unit,
	noPriorText,
	higherIsWorse = false,
}: {
	trend: MetricTrend | null | undefined;
	unit: TrendUnit;
	noPriorText: string;
	/**
	 * A metric where a rise is the bad news (open maintenance): a rise takes
	 * the warning colour and a fall the success colour. Otherwise a fall is
	 * the warning.
	 */
	higherIsWorse?: boolean;
}) {
	if (!trend) return null;
	const chip = describeTrend(trend, unit, noPriorText);
	if (chip.kind === "unchanged") {
		// QA 2026-11-29 F43: no change is a word, not a "0%" figure.
		return (
			<StatTrend trend="neutral">
				<TrendArrow direction="stable" />
				<span>Unchanged</span>
				<span className="text-muted-foreground">{chip.windowLabel}</span>
			</StatTrend>
		);
	}
	if (chip.kind === "change") {
		// data-trend keeps the direction the arrow shows; the colour says
		// whether that direction is good news.
		const worse = trend.trend === (higherIsWorse ? "up" : "down");
		const better = trend.trend === (higherIsWorse ? "down" : "up");
		return (
			<StatTrend
				trend={trend.trend === "stable" ? "neutral" : trend.trend}
				className={cn(
					worse && "text-warning-text!",
					better && higherIsWorse && "text-success-text!",
				)}
			>
				<TrendArrow direction={trend.trend} />
				<span>{chip.figure}</span>
				<span className="text-muted-foreground">{chip.windowLabel}</span>
			</StatTrend>
		);
	}
	// No figure to show: say why, in the muted body color.
	return (
		<StatTrend trend="neutral">
			<span className="text-muted-foreground">{chip.text}</span>
		</StatTrend>
	);
}
