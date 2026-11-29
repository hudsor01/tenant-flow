import { formatLocalYmd } from "#lib/formatters/date";

/**
 * The date a balance sheet for `year`-`month` (1-12) is drawn as of, as local
 * YYYY-MM-DD: the month's last day, or `today` while the month is still
 * running. A sheet "as of" a future day stated a balance nobody has had yet,
 * and sent that day to get_billing_insights and get_expense_summary (QA
 * 2026-11-28 L-08).
 */
export function balanceSheetAsOfDate(
	year: number,
	month: number,
	today: Date,
): string {
	const lastDay = new Date(year, month, 0);
	const todayStart = new Date(
		today.getFullYear(),
		today.getMonth(),
		today.getDate(),
	);
	return formatLocalYmd(lastDay > todayStart ? todayStart : lastDay);
}

/**
 * The months (1-12) a balance sheet can be drawn for in `year`: every month of
 * a past year, and none after the current one in the current year.
 */
export function balanceSheetMonths(year: number, today: Date): number[] {
	const last = year < today.getFullYear() ? 12 : today.getMonth() + 1;
	return Array.from({ length: Math.max(last, 0) }, (_, i) => i + 1);
}
