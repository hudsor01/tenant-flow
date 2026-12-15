/**
 * Month arithmetic for the rent roll (66.5 D-06, UI-02, UI-03). A month is
 * `YYYY-MM` text. Every step works on the year and month integers, never on a
 * `new Date("YYYY-MM-DD")` (UTC midnight, a day early west of UTC); a label
 * goes through `parseLocalYmd`, which builds the day from local components.
 */
import { format } from "date-fns";
import { formatLocalYmd, parseLocalYmd } from "#lib/formatters/date";

const MONTH = /^(\d{4})-(\d{2})$/;

/** The month's index counted from year 0 (`year * 12 + month - 1`), or null. */
function monthIndex(month: string): number | null {
	const match = MONTH.exec(month);
	if (!match) return null;
	const monthOfYear = Number(match[2]);
	if (monthOfYear < 1 || monthOfYear > 12) return null;
	return Number(match[1]) * 12 + monthOfYear - 1;
}

/** "December 2026" for `2026-12`; text that is no month stays as it is. */
export function rentRollMonthLabel(month: string): string {
	const first = parseLocalYmd(`${month}-01`);
	return first ? format(first, "MMMM yyyy") : month;
}

/** The month's last day, `YYYY-MM-DD` (day 0 of the next month, local). */
export function rentRollMonthEnd(month: string): string {
	const index = monthIndex(month);
	if (index === null) return `${month}-01`;
	return formatLocalYmd(new Date(Math.floor(index / 12), (index % 12) + 1, 0));
}
