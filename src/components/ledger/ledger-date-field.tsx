"use client";

/**
 * The ledger dialogs' date field: the shared `DateField`, mounted inside
 * `form.AppField`, with the ledger's date rules beside it (fix list P3 UX-12;
 * it was a calendar button that took no typing).
 *
 * Ledger dates are plain calendar days (`date` columns), never timestamps, so
 * the field's value is the `YYYY-MM-DD` string the mutation schemas validate,
 * and "today" is the owner's LOCAL calendar day.
 */

import { format } from "date-fns";
import type { ComponentProps } from "react";
import { DateField } from "#lib/forms/fields/date-field";
import { dateYearSchema } from "#lib/validation/date-year";

/** The `YYYY-MM-DD` shape every ledger `date` column and zod schema expects. */
export const LEDGER_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/** A ledger form's required date; `message` is for one that isn't filled in. */
export function ledgerDateSchema(message: string) {
	return dateYearSchema().regex(LEDGER_DATE_PATTERN, message);
}

/** Serialise a day to the stored ledger date (local calendar day). */
export function toLedgerDateString(date: Date): string {
	return format(date, "yyyy-MM-dd");
}

/**
 * The day a payment was received: never a future one. A receipt marks its
 * charge paid the moment it is recorded, whatever its date, so a post-dated
 * check would clear rent that has not arrived and silence its late alert.
 */
export function receivedDateSchema(message: string) {
	return ledgerDateSchema(message).refine(
		(value) => value <= toLedgerDateString(new Date()),
		"Choose today or an earlier date.",
	);
}

export function LedgerDateField(props: ComponentProps<typeof DateField>) {
	return <DateField {...props} />;
}
