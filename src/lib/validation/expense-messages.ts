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
 * The unique index holding one entry of a recurring expense per day. Postgres
 * names it in the 23505 message, which is how a refusal is matched to it.
 */
export const EXPENSE_RECURRENCE_DATE_KEY = "expenses_recurrence_date_key";

/** The copy for a 23505 on `EXPENSE_RECURRENCE_DATE_KEY`. */
export const RECURRENCE_DATE_TAKEN_MESSAGE =
	"Another entry of this recurring expense is already on that date.";
