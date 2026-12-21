/**
 * How a chart names its series by more than their hue, states a money
 * series' figures as money (66.2-39 fix round 3, cycle 2, F39 and F33, and
 * the analytics pages' money charts the F33 sweep found), and labels its
 * months (MonthXAxis).
 *
 * NOT A BARREL FILE. Everything below is declared here and nothing is
 * re-exported (CLAUDE.md zero-tolerance rule 2).
 */
import {
	type ComponentProps,
	type ComponentType,
	type CSSProperties,
	useId,
	useMemo,
} from "react";
import { usePlotArea, XAxis, type XAxisTickContentProps } from "recharts";
import type { ChartConfig } from "#components/ui/chart";
import type { ChartTooltipContent } from "#components/ui/chart-tooltip";
import { monthAbbreviation } from "#lib/formatters/date";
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

/*
 * A month axis (fix list P2-2 and P2-3, and the P0-3 review's finding 1).
 * Every label reads "MMM", and a year shows on a second line under a label
 * in two cases: under the first label, when its year is not the year of the
 * range's first month (six months from December labelled from January read
 * "Jan" over "2027"), and under each later label whose year differs from the
 * label before it. So months that cross a year name it once, and months
 * within one year name none. The axis labels as many months as its plot has
 * room for at its text size, evenly spaced and counted back from the newest,
 * so the newest month is always labelled. A label with its year on the same
 * line ("Dec 2026", about 51px) overlapped its neighbours on a 390px phone
 * and beside the open sidebar at 1024px, and on the Dashboard Recharts' own
 * spacing drew three of its six months (the P0-3 review's measurements). The
 * tooltips read "MMM", and "MMM YYYY" when the months cross a year
 * (monthLabelFormatter).
 */

/** The axis text: ChartContainer's `text-xs`, 0.75rem. */
const AXIS_TEXT_REM = 0.75;
/** The widest "MMM" ("May", 22.6px at 12px Roboto), rounded up, in em. */
const MONTH_LABEL_EM = 1.9;
/** The year line ("2027", 27.0px at 12px Roboto), rounded up, in em. */
const YEAR_LABEL_EM = 2.3;
/** The least space between two neighbouring month labels, in em. */
const MONTH_LABEL_GAP_EM = 0.4;
/** The year line's advance under its month (a 14px text box at 12px). */
const AXIS_LINE_EM = 1.2;
/** Recharts' default X axis height, 30px at 12px text, in em. */
const AXIS_HEIGHT_EM = 2.5;

/**
 * The month axis' text size in px: 0.75rem of the root font size, so the
 * spacing follows a reader's larger default font; 12px where it cannot be
 * read (no document).
 */
function monthAxisFontPx(): number {
	if (typeof window === "undefined") return 12;
	const root = Number.parseFloat(
		window.getComputedStyle(document.documentElement).fontSize,
	);
	return Number.isFinite(root) && root > 0 ? root * AXIS_TEXT_REM : 12;
}

/**
 * The room a chart keeps right of its newest point for that month's label:
 * half the year line, the widest label an axis draws, and 2px. A month axis
 * draws exactly its ticks (`interval={0}`), so nothing moves the newest
 * label inside the chart, whose SVG clips it: without this, "Dec" painted
 * as "De".
 */
export function monthAxisRightMargin(): number {
	return Math.ceil((YEAR_LABEL_EM / 2) * monthAxisFontPx()) + 2;
}

/**
 * The months a month axis labels, oldest first, for `ticks` with
 * `interval={0}` so Recharts draws exactly these: every `step`-th month
 * counted back from the newest, with the smallest step that puts two
 * neighbouring labels a widest month label and a gap apart at `fontPx`.
 * `plotWidth` is the plot's width in px; a point axis (an area chart) spaces
 * its months over n - 1 gaps, a band axis (a bar chart) over n. Until the
 * plot is measured, every month of six or fewer and every other month of
 * more.
 */
export function monthAxisTicks(
	months: readonly string[],
	{
		plotWidth,
		band = false,
		fontPx = 12,
	}: { plotWidth?: number | undefined; band?: boolean; fontPx?: number } = {},
): string[] {
	const count = months.length;
	const pitch =
		plotWidth !== undefined && plotWidth > 0
			? plotWidth / (band ? count : Math.max(count - 1, 1))
			: undefined;
	const needed = (MONTH_LABEL_EM + MONTH_LABEL_GAP_EM) * fontPx;
	let step = count <= 6 ? 1 : 2;
	if (pitch !== undefined) {
		step = 1;
		while (step < count && pitch * step < needed) step += 1;
	}
	return months.filter((_, index) => (count - 1 - index) % step === 0);
}

/** A 'YYYY-MM' month's year, or null for anything else. */
function monthYear(month: string): string | null {
	return /^(\d{4})-(0[1-9]|1[0-2])$/.exec(month)?.[1] ?? null;
}

/**
 * The ticks that show their year, by value, from exactly the ticks drawn:
 * the first tick when its year is not the year of `firstMonth`, the range's
 * first month, and each later tick whose year differs from the tick before
 * it. Twelve months cross at most one year, so a crossing shows its year
 * once, also when no tick is in the range's first year: six months from
 * December, every other one labelled, are January, March and May, and
 * January shows the year. Months within one year show none.
 */
export function monthAxisYearMarks(
	ticks: readonly string[],
	firstMonth: string | undefined,
): ReadonlyMap<string, string> {
	const marks = new Map<string, string>();
	let before = firstMonth === undefined ? null : monthYear(firstMonth);
	for (const tick of ticks) {
		const year = monthYear(tick);
		if (year !== null && before !== null && year !== before) {
			marks.set(tick, year);
		}
		before = year;
	}
	return marks;
}

/** Recharts widens a tickFormatter's value to `unknown`. */
function monthTickLabel(value: unknown): string {
	return monthAbbreviation(String(value));
}

/**
 * One month-axis label: "MMM" where Recharts' own tick text sits (its
 * 0.71em cap-height offset), and the year on a second line under it when
 * the month carries the year mark. The class is Recharts' tick class, which
 * ChartContainer colors.
 */
function MonthAxisTick({
	x,
	y,
	value,
	year,
	className,
	fill,
}: {
	x: number | string;
	y: number | string;
	value: string;
	year: string | undefined;
	className: string | undefined;
	fill: string | undefined;
}) {
	return (
		<text x={x} y={y} textAnchor="middle" className={className} fill={fill}>
			<tspan x={x} dy="0.71em">
				{monthAbbreviation(value)}
			</tspan>
			{year === undefined ? null : (
				<tspan x={x} dy={`${AXIS_LINE_EM}em`}>
					{year}
				</tspan>
			)}
		</text>
	);
}

/**
 * A chart's month axis: `months` ('YYYY-MM', oldest first) under
 * `dataKey`, labelled as above (`monthAxisTicks`, `monthAxisYearMarks`),
 * one line taller when a month carries the year. A child of the chart, so
 * it reads the plot's width (usePlotArea); `band` for a bar chart. The
 * chart keeps `monthAxisRightMargin()` on its right. The ticks and the
 * tick renderer are memoised on plain values: a new array or function each
 * render would re-send the axis to Recharts' store, re-measure the plot and
 * render again.
 */
export function MonthXAxis({
	dataKey,
	months,
	band = false,
}: {
	dataKey: string;
	months: readonly string[];
	band?: boolean;
}) {
	const plotWidth = usePlotArea()?.width;
	const fontPx = monthAxisFontPx();
	const monthList = months.join(",");
	const ticks = useMemo(
		() =>
			monthAxisTicks(monthList === "" ? [] : monthList.split(","), {
				plotWidth,
				band,
				fontPx,
			}),
		[monthList, plotWidth, band, fontPx],
	);
	const firstMonth = months[0];
	const yearMarks = useMemo(
		() => monthAxisYearMarks(ticks, firstMonth),
		[ticks, firstMonth],
	);
	const tick = useMemo(
		() =>
			function renderMonthTick(props: XAxisTickContentProps) {
				const value = String(props.payload.value);
				return (
					<MonthAxisTick
						x={props.x}
						y={props.y}
						value={value}
						year={yearMarks.get(value)}
						className={props.className}
						fill={props.fill}
					/>
				);
			},
		[yearMarks],
	);
	return (
		<XAxis
			dataKey={dataKey}
			tickLine={false}
			axisLine={false}
			tickMargin={8}
			interval={0}
			ticks={ticks}
			height={
				Math.ceil(AXIS_HEIGHT_EM * fontPx) +
				(yearMarks.size > 0 ? Math.ceil(AXIS_LINE_EM * fontPx) : 0)
			}
			tickFormatter={monthTickLabel}
			tick={tick}
		/>
	);
}

/*
 * A day axis (fix list P2-4): the Dashboard's 30-day chart. Recharts' own
 * spacing ("preserveEnd") labelled whichever days fit, 3 days apart, then 2,
 * then 4 at the end. The axis labels every seventh day counted back from the
 * newest, so the gaps are equal and the newest day, today, is always
 * labelled; where a plot is too narrow for a label a week, every
 * fourteenth, and so on in whole weeks.
 */

/** The days between two labels of a day axis, and the unit its step grows by. */
const DAY_AXIS_STEP = 7;
/**
 * The widest "MMM D" label, "May 30", in em: the widest month (22.6px at
 * 12px Roboto, MONTH_LABEL_EM's measurement), a space (0.25em) and two
 * digits (half the year line's four, 13.5px), 39.1px, rounded up.
 */
const DAY_LABEL_EM = 3.3;

/**
 * The room a chart keeps right of its newest point for that day's label:
 * half the widest label and 2px, as `monthAxisRightMargin` keeps for a
 * month's. A day axis draws exactly its ticks (`interval={0}`), so nothing
 * moves the newest label inside the chart, whose SVG clips it.
 */
export function dayAxisRightMargin(): number {
	return Math.ceil((DAY_LABEL_EM / 2) * monthAxisFontPx()) + 2;
}

/**
 * The days a day axis labels, oldest first, for `ticks` with `interval={0}`:
 * every seventh day counted back from the newest, or every fourteenth,
 * twenty-first... where `plotWidth` (the plot's width in px) puts two
 * labels a week apart closer than a widest label and a gap at `fontPx`.
 * Until the plot is measured, every seventh.
 */
function dayAxisTicks(
	days: readonly string[],
	{
		plotWidth,
		fontPx = 12,
	}: { plotWidth?: number | undefined; fontPx?: number } = {},
): string[] {
	const count = days.length;
	let step = DAY_AXIS_STEP;
	if (plotWidth !== undefined && plotWidth > 0) {
		const pitch = plotWidth / Math.max(count - 1, 1);
		const needed = (DAY_LABEL_EM + MONTH_LABEL_GAP_EM) * fontPx;
		while (step < count && pitch * step < needed) step += DAY_AXIS_STEP;
	}
	return days.filter((_, index) => (count - 1 - index) % step === 0);
}

/**
 * A chart's day axis: `days` (oldest first) under `dataKey`, labelled as
 * above (`dayAxisTicks`) through `tickFormatter`. A child of the chart, so
 * it reads the plot's width (usePlotArea). The chart keeps
 * `dayAxisRightMargin()` on its right. Pass a `tickFormatter` that keeps its
 * identity between renders, and the ticks are memoised on plain values, for
 * MonthXAxis' reason.
 */
export function DayXAxis({
	dataKey,
	days,
	tickFormatter,
}: {
	dataKey: string;
	days: readonly string[];
	tickFormatter: (value: unknown) => string;
}) {
	const plotWidth = usePlotArea()?.width;
	const fontPx = monthAxisFontPx();
	const dayList = days.join(",");
	const ticks = useMemo(
		() =>
			dayAxisTicks(dayList === "" ? [] : dayList.split(","), {
				plotWidth,
				fontPx,
			}),
		[dayList, plotWidth, fontPx],
	);
	return (
		<XAxis
			dataKey={dataKey}
			tickLine={false}
			axisLine={false}
			tickMargin={8}
			interval={0}
			ticks={ticks}
			tickFormatter={tickFormatter}
		/>
	);
}

/** The characters a category axis' label keeps before its ellipsis. */
const AXIS_LABEL_MAX_CHARS = 14;

/**
 * A category axis' label, cut to its first 14 characters and an ellipsis
 * when it is longer (fix list P2-7): a long property name, rotated under its
 * bars, ran out of the axis into the legend. The tooltip names the category
 * in full: Recharts hands it the data's value, not the tick's text.
 */
export function axisLabelEllipsis(value: unknown): string {
	const label = String(value);
	return label.length > AXIS_LABEL_MAX_CHARS + 1
		? `${label.slice(0, AXIS_LABEL_MAX_CHARS).trimEnd()}…`
		: label;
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
