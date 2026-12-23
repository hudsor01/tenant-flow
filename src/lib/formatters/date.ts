import { differenceInCalendarDays } from "date-fns";
import type { DateWindow } from "#types/analytics";

export type DateInput = string | number | Date | null | undefined;

export interface FormatDateOptions {
	locale?: string;
	style?: "short" | "long";
	relative?: boolean;
	relativeThresholdDays?: number;
	relativeTo?: Date;
	formatOptions?: Intl.DateTimeFormatOptions;
	fallback?: string;
}

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Read in the viewer's own zone (LEFT-07): a date-only value is that calendar
 * day, at local midnight, and a timestamp is its moment, so both print their
 * local day. Never read a date-only value as UTC: in US zones that is the
 * evening before.
 */
const toDate = (value: DateInput): Date | null => {
	if (value === null || value === undefined) return null;
	if (value instanceof Date) {
		return isNaN(value.getTime()) ? null : value;
	}

	if (typeof value === "number") {
		const ms = value < 1_000_000_000_000 ? value * 1000 : value;
		const date = new Date(ms);
		return isNaN(date.getTime()) ? null : date;
	}

	if (DATE_ONLY.test(value)) return parseLocalYmd(value) ?? null;

	const date = new Date(value);
	return isNaN(date.getTime()) ? null : date;
};

const formatWithIntl = (
	date: Date,
	locale: string,
	style: "short" | "long",
	formatOptions?: Intl.DateTimeFormatOptions,
): string => {
	const options =
		formatOptions ??
		(style === "long"
			? { month: "long", day: "numeric", year: "numeric" }
			: { month: "short", day: "numeric", year: "numeric" });

	return new Intl.DateTimeFormat(locale, options).format(date);
};

export const formatDate = (
	value: DateInput,
	{
		locale = "en-US",
		style = "short",
		relative = false,
		relativeThresholdDays = 7,
		relativeTo = new Date(),
		formatOptions,
		fallback,
	}: FormatDateOptions = {},
): string => {
	const date = toDate(value);
	if (!date) return fallback ?? "";

	if (relative) {
		// Calendar days: 9 PM yesterday is "Yesterday", though 11 hours ago.
		const diffDays = differenceInCalendarDays(date, relativeTo);
		const absDays = Math.abs(diffDays);

		if (absDays === 0) return "Today";
		if (absDays === 1) return diffDays > 0 ? "Tomorrow" : "Yesterday";
		if (absDays < relativeThresholdDays) {
			return diffDays > 0 ? `In ${absDays} days` : `${absDays} days ago`;
		}
	}

	return formatWithIntl(date, locale, style, formatOptions);
};

/**
 * The days a stated window covers, short enough for one line of a tile:
 * "Oct 3 to Nov 2, 2026", with the start's year only when it differs.
 */
export function formatDateWindow(days: DateWindow): string {
	const sameYear = days.start_date.slice(0, 4) === days.end_date.slice(0, 4);
	const start = formatDate(
		days.start_date,
		sameYear ? { formatOptions: { month: "short", day: "numeric" } } : {},
	);
	return `${start} to ${formatDate(days.end_date)}`;
}

// Parse a YYYY-MM-DD string into a local-zone Date (midnight local).
// Returns undefined on malformed input. Critically uses local-component
// construction — NOT `new Date('2026-04-30')` which produces UTC midnight
// and silently shifts the value by one day for users east of UTC.
// Round-trips through getFullYear/getMonth/getDate to reject overflow
// inputs like `2026-13-99` (which JS otherwise wraps to April 9, 2027).
export function parseLocalYmd(input: string | null): Date | undefined {
	if (!input) return undefined;
	const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(input);
	if (!m) return undefined;
	const y = Number(m[1]);
	const mo = Number(m[2]);
	const day = Number(m[3]);
	const d = new Date(y, mo - 1, day);
	if (Number.isNaN(d.getTime())) return undefined;
	if (d.getFullYear() !== y || d.getMonth() !== mo - 1 || d.getDate() !== day) {
		return undefined;
	}
	return d;
}

/**
 * A 'YYYY-MM' month as a chart label: "Nov", or "Nov 2026" with `withYear`
 * (fix list P2-2: the Analytics charts printed the raw "2026-07" beside the
 * Dashboard's "Jul"). Built from its parts with the local-time constructor,
 * so the label names the month in every time zone: `new Date("2026-11-01")`
 * is UTC midnight, which in America/Chicago is the evening of Oct 31, and
 * would print "Oct". Anything that is not a 'YYYY-MM' month is returned as
 * it came.
 */
function formatYearMonth(
	yyyymm: string,
	{ withYear = false }: { withYear?: boolean } = {},
): string {
	const match = /^(\d{4})-(\d{2})$/.exec(yyyymm);
	const year = Number(match?.[1]);
	const month = Number(match?.[2]);
	if (!match || month < 1 || month > 12) return yyyymm;
	return new Date(year, month - 1).toLocaleDateString(
		"en-US",
		withYear ? { month: "short", year: "numeric" } : { month: "short" },
	);
}

/**
 * The tooltip label function for a chart's 'YYYY-MM' months, the Dashboard's
 * and the Analytics charts' one rule: "MMM", and the full "MMM YYYY" on every
 * month when the months span more than one calendar year, so a tooltip never
 * reads "Jan" without saying which. The month axes label "MMM" alone, with
 * the year once on a second line (MonthXAxis, chart-series.tsx).
 */
export function monthLabelFormatter(
	months: readonly string[],
): (yyyymm: string) => string {
	const withYear = new Set(months.map((month) => month.slice(0, 4))).size > 1;
	return (yyyymm) => formatYearMonth(yyyymm, { withYear });
}

/**
 * A 'YYYY-MM' month as a month axis' label, "Nov", in every time zone
 * (formatYearMonth); anything that is not a 'YYYY-MM' month as it came.
 */
export function monthAbbreviation(yyyymm: string): string {
	return formatYearMonth(yyyymm);
}

// Format a Date as local-zone YYYY-MM-DD. Pairs with parseLocalYmd for
// round-trip stability across timezones.
export function formatLocalYmd(d: Date): string {
	const pad = (n: number) => String(n).padStart(2, "0");
	return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
}

export const formatRelativeDate = (
	value: DateInput,
	{
		baseDate = new Date(),
		addSuffix = true,
	}: { baseDate?: Date; addSuffix?: boolean } = {},
): string => {
	const date = toDate(value);
	if (!date) return "";
	const dayDiff = differenceInCalendarDays(baseDate, date);
	const absDays = Math.abs(dayDiff);

	if (absDays === 0) return "Today";

	// Calendar-day distance verbatim: yesterday is "1 day ago", never "2 days
	// ago" (the historical +1 overstated every past event's age by one day).
	const unit = absDays === 1 ? "day" : "days";

	if (!addSuffix) return `${absDays} ${unit}`;
	return dayDiff > 0 ? `${absDays} ${unit} ago` : `In ${absDays} ${unit}`;
};

/**
 * A feed timestamp: "Today, 3:42 PM" for an event earlier today, so a feed
 * of same-day rows still orders by something the reader can see, and
 * formatRelativeDate's "1 day ago" / "In 3 days" otherwise. Local time, the
 * owner's own clock.
 */
export const formatRelativeDateTime = (
	value: DateInput,
	{ baseDate = new Date() }: { baseDate?: Date } = {},
): string => {
	const date = toDate(value);
	if (!date) return "";
	if (differenceInCalendarDays(baseDate, date) !== 0) {
		return formatRelativeDate(date, { baseDate });
	}
	const time = date.toLocaleTimeString("en-US", {
		hour: "numeric",
		minute: "2-digit",
	});
	return `Today, ${time}`;
};

export const getOrdinalSuffix = (day: number): string => {
	if (day >= 11 && day <= 13) return "th";
	switch (day % 10) {
		case 1:
			return "st";
		case 2:
			return "nd";
		case 3:
			return "rd";
		default:
			return "th";
	}
};
