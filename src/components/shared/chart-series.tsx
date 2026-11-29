/**
 * How a chart names its series by more than their hue, and states a money
 * series' figures as money (66.2-39 fix round 3, cycle 2, F39 and F33, and
 * the analytics pages' money charts the F33 sweep found).
 *
 * NOT A BARREL FILE. Everything below is declared here and nothing is
 * re-exported (CLAUDE.md zero-tolerance rule 2).
 */
import {
	type ComponentProps,
	type ComponentType,
	type CSSProperties,
	useId,
} from "react";
import type { ChartConfig } from "#components/ui/chart";
import type { ChartTooltipContent } from "#components/ui/chart-tooltip";
import {
	type CurrencyFormatOptions,
	formatCompactCurrency,
	formatCurrency,
} from "#lib/utils/currency";

/**
 * A second series' stroke: dashed, so two series differ by their line as
 * well as their hue (WCAG 1.4.1). The legend and tooltip keys draw it too.
 */
export const SECOND_SERIES_DASH = "5 3";

/**
 * A third series' stroke: dotted, so three series differ by their line
 * (solid, dashed, dotted) as well as their hue.
 */
export const THIRD_SERIES_DASH = "2 2";

/**
 * A ChartConfig `icon` for a line or area series: a short stroke in the
 * series' color, solid or dashed as the series draws it. ChartLegendContent
 * and ChartTooltipContent render a config's icon in place of their color
 * square, so the key names the series by its line, not its hue alone.
 */
export function chartLineKey(color: string, dash?: string): ComponentType {
	function ChartLineKey() {
		return (
			<svg viewBox="0 0 12 12" aria-hidden="true" focusable="false">
				<line
					x1="0"
					y1="6"
					x2="12"
					y2="6"
					stroke={color}
					strokeWidth={2}
					strokeDasharray={dash}
				/>
			</svg>
		);
	}
	return ChartLineKey;
}

/**
 * An id for an SVG element a chart references by `url(#id)`: `name` plus
 * React's id for this component, kept to the characters an id reference
 * takes as written.
 */
export function useSvgId(name: string): string {
	return `${name}-${useId().replace(/[^\w-]/g, "")}`;
}

/**
 * Diagonal stripes in `color` over a light tint of it: a second bar series'
 * fill, so two bar series differ by their fill as well as their hue (WCAG
 * 1.4.1), as a dash does for lines. Place it in the chart's `<defs>` and fill
 * the series' bars with `url(#id)`; `chartBarKey(color, true)` draws the same
 * stripes in the legend and tooltip keys.
 */
export function ChartHatch({ id, color }: { id: string; color: string }) {
	return (
		<pattern
			id={id}
			width={4}
			height={4}
			patternUnits="userSpaceOnUse"
			patternTransform="rotate(45)"
		>
			<rect width={4} height={4} fill={color} fillOpacity={0.3} />
			<rect width={2} height={4} fill={color} />
		</pattern>
	);
}

/**
 * A ChartConfig `icon` for a bar series: a square in the series' color,
 * solid, or hatched as `ChartHatch` fills the series' bars. Like
 * `chartLineKey`, it replaces the legend's and tooltip's color square.
 */
export function chartBarKey(color: string, hatched = false): ComponentType {
	function ChartBarKey() {
		const hatchId = useSvgId("key-hatch");
		return (
			<svg viewBox="0 0 12 12" aria-hidden="true" focusable="false">
				{hatched ? (
					<defs>
						<ChartHatch id={hatchId} color={color} />
					</defs>
				) : null}
				<rect
					x={0.5}
					y={0.5}
					width={11}
					height={11}
					rx={2}
					fill={hatched ? `url(#${hatchId})` : color}
					stroke={color}
				/>
			</svg>
		);
	}
	return ChartBarKey;
}

/**
 * A money axis' tick, compact ("$4K", "$12.5K", "-$500", "$2.5"): a whole
 * dollar tick rounded the $0-$4 axis of a few cents' data to repeated "$0" and
 * "$1" labels, and a thousands tick read "$0k" under $1,000 (QA 2026-11-28
 * L-06, decision D13). The tooltip states the exact figure.
 */
export function moneyAxisTick(value: number): string {
	return formatCompactCurrency(value);
}

/**
 * True when no point holds a non-zero value under any of `keys`. The chart
 * RPCs return zero-filled series (a month per bucket whether or not anything
 * happened), so `length === 0` never shows a chart's empty state; an empty
 * series is all zero too (QA 2026-11-28 L-06).
 */
export function isAllZero<K extends PropertyKey>(
	points: readonly Readonly<Record<K, number | null | undefined>>[],
	keys: readonly K[],
): boolean {
	return points.every((point) => keys.every((key) => !point[key]));
}

type TooltipFormatter = NonNullable<
	ComponentProps<typeof ChartTooltipContent>["formatter"]
>;

/**
 * A ChartTooltipContent `formatter` that states each series' value through
 * `formatValue`, given the value and the series' config key. The formatter
 * replaces the tooltip's whole row, so it draws the row as
 * ChartTooltipContent does: the series' key, its config label, its value.
 */
export function seriesTooltipFormatter(
	config: ChartConfig,
	formatValue: (value: number, key: string) => string,
): TooltipFormatter {
	return (value, name, item) => {
		const entry = config[String(name)];
		const Key = entry?.icon;
		return (
			<>
				{Key ? (
					<Key />
				) : (
					<div
						className="size-2.5 shrink-0 rounded-sm bg-(--color-bg)"
						style={{ "--color-bg": item.color } as CSSProperties}
					/>
				)}
				<div className="flex flex-1 items-center justify-between gap-4 leading-none">
					<span className="text-muted-foreground">{entry?.label ?? name}</span>
					<span className="text-foreground font-mono font-medium tabular-nums">
						{formatValue(Number(value), String(name))}
					</span>
				</div>
			</>
		);
	};
}

/**
 * `seriesTooltipFormatter` for money series: every value through
 * `formatCurrency`, "Scheduled Rent  $12,800", not "12800" or, from the
 * `[value, name]` pair recharts' own tooltip takes, "$12,800Scheduled Rent".
 */
export function moneyTooltipFormatter(
	config: ChartConfig,
	options?: CurrencyFormatOptions,
): TooltipFormatter {
	return seriesTooltipFormatter(config, (value) =>
		formatCurrency(value, options),
	);
}
