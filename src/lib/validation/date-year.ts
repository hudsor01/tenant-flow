/**
 * The years a date field takes (fix list P3 UX-12). A native date control
 * reports a half-typed or mistyped year as a real date ("0202-07-01"), and
 * its `min`/`max` don't stop a form that checks its own values, so every form
 * with a date checks the year with this one rule and message.
 */
import { z } from "zod";

export const MIN_DATE = "1900-01-01";
export const MAX_DATE = "2100-12-31";
export const DATE_YEAR_MESSAGE = "Enter a year from 1900 to 2100.";

/** False for a date outside the range. "" and other text are not its business. */
export function hasAllowedYear(value: string): boolean {
	const year = /^(\d+)-/.exec(value)?.[1];
	if (year === undefined) return true;
	return (
		Number(year) >= Number(MIN_DATE.slice(0, 4)) &&
		Number(year) <= Number(MAX_DATE.slice(0, 4))
	);
}

/**
 * A form's date string, before the form's own rules, which don't run on a
 * year this refuses. `saved` is the date an edited record already has: it
 * passes unchanged, so an old out-of-range date never blocks another edit.
 */
export function dateYearSchema(saved?: string | null) {
	return z
		.string()
		.refine((value) => value === saved || hasAllowedYear(value), {
			error: DATE_YEAR_MESSAGE,
			abort: true,
		});
}
