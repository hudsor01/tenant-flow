/**
 * The expense refusals a form shows on a field instead of a toast, each read
 * once (66.4-22 review cycle 7). The hooks' `inlineError` (no toast), the
 * mutationFns' `expected` (no Sentry report) and the dialogs' field copy all
 * call the same reader, so a refusal the hook stops toasting is always one
 * the dialog shows.
 *
 * A refusal is matched by machine-readable signals, never by its English
 * message: the 23505's index name, or the HINT the database raises with each
 * 22023 date refusal (`_expense_refusal_hints.sql`, M10), a fixed token,
 * then a colon and the refused date as YYYY-MM-DD for those that name one.
 * The copy is the form's own words from `expense-messages.ts`, with that
 * date formatted here.
 */

import { formatDate } from "#lib/formatters/date";
import {
	EXPENSE_RECURRENCE_DATE_KEY,
	RECURRENCE_DATE_TAKEN_MESSAGE,
	RECURRENCE_FIRST_DATE_CAP_MESSAGE,
	recurrenceEntryAfterLastDateMessage,
	recurrenceEntryDateMessage,
	recurrenceLastDateBeforeEntryMessage,
} from "./expense-messages";

/**
 * The HINT token of each 22023 date refusal M10 raises. The ones that name a
 * date carry it after a colon.
 */
export const EXPENSE_REFUSAL_HINTS = {
	/** create_expense_recurrence: a first date over 12 months back. */
	firstDateCap: "expense_recurrence_first_date_cap",
	/** create_expense_recurrence: a last date before the first. */
	lastDateOrder: "expense_recurrence_last_date_order",
	/** The rule check: a last date before the latest entry added (+ date). */
	lastDateBeforeEntry: "expense_recurrence_last_date_before_entry",
	/** The entry check: on or after a running rule's next date (+ date). */
	entryNotBeforeNextEntry: "expense_entry_not_before_next_entry",
	/** The entry check: after the rule's last date (+ date). */
	entryAfterLastDate: "expense_entry_after_last_date",
} as const;

const HINT = /^([a-z_]+)(?::(\d{4}-\d{2}-\d{2}))?$/;

/** A 22023's HINT split into its token and date, or null for any other error. */
function hintOf(error: unknown): { token: string; date: string | null } | null {
	if (typeof error !== "object" || error === null) return null;
	const { code, hint } = error as { code?: unknown; hint?: unknown };
	if (code !== "22023" || typeof hint !== "string") return null;
	const match = HINT.exec(hint);
	if (!match?.[1]) return null;
	return { token: match[1], date: match[2] ?? null };
}

/**
 * The hinted date (YYYY-MM-DD) as the copy prints it, or null for a refusal
 * whose token is not `token`, which names no date, or whose date is not a
 * real day.
 */
function hintedDay(error: unknown, token: string): string | null {
	const hint = hintOf(error);
	if (hint?.token !== token || hint.date === null) return null;
	const day = formatDate(hint.date);
	return day === "" ? null : day;
}

/**
 * True for the unique violation (23505) of `expenses_recurrence_date_key`:
 * an edit moved an entry of a recurring expense onto a day that already has
 * one (RESEARCH Pitfall 5). Postgres names the index in the message.
 */
function isExpenseDateTaken(error: unknown): boolean {
	if (typeof error !== "object" || error === null) return false;
	const { code, message } = error as { code?: unknown; message?: unknown };
	return (
		code === "23505" &&
		typeof message === "string" &&
		message.includes(`unique constraint "${EXPENSE_RECURRENCE_DATE_KEY}"`)
	);
}

/** Why the expense dialog's date field was refused. */
export type ExpenseDateRefusalReason =
	| "date_taken"
	| "entry_date_bound"
	| "first_date_cap";

/**
 * The expense dialog's date-field refusals, with the field's copy, or null
 * for any other error:
 * - `date_taken`: an entry moved onto a day another entry of its recurring
 *   expense holds (`isExpenseDateTaken`).
 * - `entry_date_bound`: an entry moved to its running rule's next date or
 *   later, or past its rule's last date (M8's entry check). The dialog bounds
 *   the date from the rule's limits; this is the fallback when the rule
 *   changed since they were read.
 * - `first_date_cap`: a recurring expense's first date over 12 months back
 *   (create_expense_recurrence).
 */
export function expenseDateRefusal(
	error: unknown,
): { reason: ExpenseDateRefusalReason; copy: string } | null {
	if (isExpenseDateTaken(error)) {
		return { reason: "date_taken", copy: RECURRENCE_DATE_TAKEN_MESSAGE };
	}
	if (hintOf(error)?.token === EXPENSE_REFUSAL_HINTS.firstDateCap) {
		return {
			reason: "first_date_cap",
			copy: RECURRENCE_FIRST_DATE_CAP_MESSAGE,
		};
	}
	const nextEntry = hintedDay(
		error,
		EXPENSE_REFUSAL_HINTS.entryNotBeforeNextEntry,
	);
	if (nextEntry !== null) {
		return {
			reason: "entry_date_bound",
			copy: recurrenceEntryDateMessage(nextEntry),
		};
	}
	const lastDate = hintedDay(error, EXPENSE_REFUSAL_HINTS.entryAfterLastDate);
	if (lastDate !== null) {
		return {
			reason: "entry_date_bound",
			copy: recurrenceEntryAfterLastDateMessage(lastDate),
		};
	}
	return null;
}

/** True for a refusal the expense dialog shows on its date field. */
export function isExpenseDateRefusal(error: unknown): boolean {
	return expenseDateRefusal(error) !== null;
}

/**
 * The edit-recurrence dialog's copy for the rule check's refusal of a last
 * date before the latest entry the rule has added, or null for any other
 * error.
 */
export function recurrenceLastDateRefusal(error: unknown): string | null {
	const lastEntry = hintedDay(error, EXPENSE_REFUSAL_HINTS.lastDateBeforeEntry);
	return lastEntry === null
		? null
		: recurrenceLastDateBeforeEntryMessage(lastEntry);
}

/** True for a refusal the edit-recurrence dialog shows on its last date. */
export function isRecurrenceLastDateRefusal(error: unknown): boolean {
	return recurrenceLastDateRefusal(error) !== null;
}
