/**
 * When a timeline event happened, in the owner's local frame (FIX-02).
 *
 * The lease and maintenance timelines share one date contract: a date-only
 * value (YYYY-MM-DD) is its own local calendar day, read through
 * parseLocalYmd, never `new Date("YYYY-MM-DD")` (UTC midnight, the evening
 * before in US zones); a timestamp prints in local time, never through
 * `formatDate(iso)`'s UTC defaults.
 */
import { differenceInCalendarDays } from "date-fns";
import { formatCount } from "#lib/formatters/count";
import { formatDate, parseLocalYmd } from "#lib/formatters/date";

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

/** When an event happened, in ms: a date-only value at its local midnight. */
export function eventTime(timestamp: string): number {
	if (DATE_ONLY.test(timestamp)) {
		return parseLocalYmd(timestamp)?.getTime() ?? Number.NaN;
	}
	return new Date(timestamp).getTime();
}

/**
 * A timeline event's time as the app writes dates: "Nov 28, 2026, 1:29 PM",
 * and a date-only value (a scheduled date) as its calendar day, "Dec 3, 2026",
 * never shifted to the evening before.
 */
export function formatTimelineTime(timestamp: string): string {
	if (DATE_ONLY.test(timestamp)) return formatDate(timestamp);
	return formatDate(timestamp, {
		formatOptions: {
			month: "short",
			day: "numeric",
			year: "numeric",
			hour: "numeric",
			minute: "2-digit",
		},
	});
}

/** A distance of `days` (>= 2) calendar days in its largest whole unit. */
function dayDistance(days: number): string {
	if (days < 7) return formatCount(days, "day");
	if (days < 30) return formatCount(Math.floor(days / 7), "week");
	// At most 11 months: 360 to 364 days is not "12 months", and 365 is a year.
	if (days < 365)
		return formatCount(Math.min(11, Math.floor(days / 30)), "month");
	return formatCount(Math.floor(days / 365), "year");
}

/**
 * How many local calendar days ago an event happened: "Today", "Yesterday",
 * "3 days ago", "In 2 weeks". It counts calendar days in the owner's frame, so
 * 22:00 yesterday is "Yesterday" though under 24 hours old, and a date-only
 * value sits on its own day. "" for a value that does not parse.
 */
export function formatRelativeDay(
	timestamp: string,
	now: Date = new Date(),
): string {
	const time = eventTime(timestamp);
	if (Number.isNaN(time)) return "";
	const days = differenceInCalendarDays(now, new Date(time));
	if (days === 0) return "Today";
	if (days === 1) return "Yesterday";
	if (days === -1) return "Tomorrow";
	return days > 0
		? `${dayDistance(days)} ago`
		: `In ${dayDistance(Math.abs(days))}`;
}
