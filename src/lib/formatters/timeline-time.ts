/**
 * When a timeline event happened, in the owner's local frame (FIX-02).
 *
 * The lease and maintenance timelines share one date contract: a date-only
 * value (YYYY-MM-DD) is its own local calendar day, read through
 * parseLocalYmd, never `new Date("YYYY-MM-DD")` (UTC midnight, the evening
 * before in US zones); a timestamp prints in local time, never through
 * `formatDate(iso)`'s UTC defaults.
 */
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
