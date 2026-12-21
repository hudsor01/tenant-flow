import { parseLocalYmd } from "#lib/formatters/date";
import { DATE_YEAR_MESSAGE, hasAllowedYear } from "#lib/validation/date-year";

/**
 * Validate a move-out date from the date input (YYYY-MM-DD). Throws on empty,
 * malformed, or past dates, and on a year outside the date input's range.
 *
 * The picker value is a date-only string; parsing it with `new Date(value)`
 * yields UTC midnight, which compares as "yesterday" against a local-midnight
 * `today` for every user west of UTC — rejecting today's date (COMP-08).
 * `parseLocalYmd` builds a local-midnight Date so both sides share one frame.
 */
export function validateMoveOutDate(dateString: string): void {
	if (!dateString) {
		throw new Error("Move out date is required");
	}

	if (!hasAllowedYear(dateString)) {
		throw new Error(DATE_YEAR_MESSAGE);
	}

	const date = parseLocalYmd(dateString);
	if (!date) {
		throw new Error("Invalid date format");
	}

	const today = new Date();
	today.setHours(0, 0, 0, 0);

	if (date < today) {
		throw new Error("Move out date cannot be in the past");
	}
}
