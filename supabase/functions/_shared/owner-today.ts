/**
 * The owner's calendar day for an owner-called report (66.3.1, DATE-01).
 *
 * The browser sends its local day (`formatLocalYmd(new Date())`), because only
 * the browser knows the owner's day; the server's clock is UTC, which after
 * 18:00 CST is already tomorrow. The value is attacker-controllable, so it is
 * used only when it is a `YYYY-MM-DD` string, a real calendar date, and within
 * one day of the UTC day: every real timezone is within a day of UTC, the same
 * bound `public.owner_local_day` applies in SQL. Anything else -- absent,
 * malformed, impossible or far -- falls back to the server's UTC day rather
 * than failing the export.
 *
 * A leaf: no imports and no `Deno`, so the Vitest suite type-checks and runs it.
 */

const DAY_MS = 24 * 60 * 60 * 1000;

/** `value` (already `YYYY-MM-DD`) names a real date: no Feb 30, no month 13. */
function isCalendarDate(value: string): boolean {
	const [yearPart, monthPart, dayPart] = value.split("-");
	const year = Number(yearPart);
	const month = Number(monthPart);
	const day = Number(dayPart);
	// Date.UTC maps years 0-99 onto 1900-1999, so the round-trip rejects them.
	const utc = new Date(Date.UTC(year, month - 1, day));
	return (
		utc.getUTCFullYear() === year &&
		utc.getUTCMonth() === month - 1 &&
		utc.getUTCDate() === day
	);
}

/** The browser-sent day when it is valid and within a day of `now`'s UTC day, else the UTC day. */
export function resolveOwnerToday(raw: unknown, now: Date): string {
	const utcDay = now.toISOString().slice(0, 10);
	if (typeof raw !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
		return utcDay;
	}
	if (!isCalendarDate(raw)) return utcDay;
	const distance = Math.abs(
		Date.parse(`${raw}T00:00:00Z`) - Date.parse(`${utcDay}T00:00:00Z`),
	);
	return distance <= DAY_MS ? raw : utcDay;
}
