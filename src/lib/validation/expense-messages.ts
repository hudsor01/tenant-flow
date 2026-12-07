/**
 * The recurring expense refusals' copy (66.4 UI-SPEC S2), each written once.
 * The form's zod rules, the server-refusal matchers, the inline field errors
 * and the sanitized toast all read these, and
 * `expense-messages-parity.test.ts` holds the RPC's RAISE text and the
 * unique index name in the applied `_expense_recurrences.sql` migration to
 * them.
 *
 * zod-free on purpose: `mutation-error-handler.ts` imports it, and that
 * module is reachable from marketing pages, which ship no zod (SEO audit S1).
 */

/**
 * create_expense_recurrence's 22023 refusal of a first date more than 12
 * months before the owner's day; the form's own rule uses the same words.
 */
export const RECURRENCE_FIRST_DATE_CAP_MESSAGE =
	"The first date can be at most 12 months ago.";

/**
 * create_expense_recurrence's 22023 refusal of a last date before the first;
 * the add and edit forms' rule uses the same words.
 */
export const RECURRENCE_LAST_DATE_ORDER_MESSAGE =
	"The last date must be on or after the first date.";

/**
 * The edit dialog's refusal of a last date before the latest entry the rule
 * has already added (66.4-22 review cycle 3): that entry would stay counted
 * after the rule's own last date. `lastEntry` is the formatted date.
 */
export function recurrenceLastDateBeforeEntryMessage(
	lastEntry: string,
): string {
	return `The last date must be on or after ${lastEntry}, the date of the last entry already added.`;
}

/**
 * The refusal of a date on or after the next date a live recurring expense
 * adds an entry on (66.4-22 review cycle 5): an entry moved there would hold
 * that slot and the generator would skip it. The entry trigger
 * (`_expense_entry_date_guard.sql`) raises it under 22023, and the expense
 * dialog shows it on its date field. `nextEntry` is the formatted date.
 */
export function recurrenceEntryDateMessage(nextEntry: string): string {
	return `The date must be before ${nextEntry}, the date of the next entry this recurring expense adds.`;
}

/**
 * The refusal of a date after the last date of an entry's recurring expense,
 * whatever the rule's state (66.4-22 review cycle 5): no entry is dated after
 * its rule's last date. The entry trigger (`_expense_entry_date_guard.sql`)
 * raises it under 22023, and the expense dialog shows it on its date field.
 * `lastDate` is the formatted date.
 */
export function recurrenceEntryAfterLastDateMessage(lastDate: string): string {
	return `The date must be on or before ${lastDate}, the last date of this recurring expense.`;
}

/** Postgres's `to_char(day, 'Mon FMDD, YYYY')`, as a refusal prints its date. */
const REFUSAL_DATE = /^[A-Z][a-z]{2} [1-9]\d?, \d{4}$/;

/**
 * The form's copy for a 22023 refusal whose message is `template(<a date>)`
 * (a trigger's RAISE of one of the templates above, the date formatted by
 * Postgres), or null for any other error. The copy is rebuilt from the
 * template with the refused date, so only the form's own words reach the
 * screen, never the raw message.
 */
export function dateRefusalCopy(
	template: (date: string) => string,
	error: unknown,
): string | null {
	if (typeof error !== "object" || error === null) return null;
	const code = "code" in error ? error.code : undefined;
	const message = "message" in error ? error.message : undefined;
	if (code !== "22023" || typeof message !== "string") return null;
	const [prefix = "", suffix = ""] = template("\u0000").split("\u0000");
	if (
		!message.startsWith(prefix) ||
		!message.endsWith(suffix) ||
		message.length <= prefix.length + suffix.length
	) {
		return null;
	}
	const date = message.slice(prefix.length, message.length - suffix.length);
	return REFUSAL_DATE.test(date) ? template(date) : null;
}

/**
 * The unique index holding one entry of a recurring expense per day. Postgres
 * names it in the 23505 message, which is how a refusal is matched to it.
 */
export const EXPENSE_RECURRENCE_DATE_KEY = "expenses_recurrence_date_key";

/**
 * The copy for a 23505 on `EXPENSE_RECURRENCE_DATE_KEY`. The index covers
 * every entry, a deleted one included (`status = 'inactive'` keeps its row),
 * so that the generator never re-creates an entry the owner deleted: the day
 * may be held by an entry the owner can no longer see, and the copy says so.
 */
export const RECURRENCE_DATE_TAKEN_MESSAGE =
	"This recurring expense already has an entry on that date, or had one you deleted. Pick another date.";
