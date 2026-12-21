/**
 * Expense form validation (66.4 D-23): the one expense form every entry point
 * opens (/expenses, property detail, maintenance detail), the recurring rule
 * it can create (D-12) and the rule's edit dialog (C-8, UI-15).
 *
 * Values are the form's strings, as TanStack Form holds them: `amount` is
 * dollars with cents for the numeric(10,2) money columns, dates are local
 * YYYY-MM-DD, and payee and description are "" when empty (`optionalText`
 * maps them to NULL for the payload). Each rule is attached to its field's
 * path so the inline FieldError renders (A-04). Messages are the UI-SPEC
 * copy.
 */
import { subMonths } from "date-fns";
import { z } from "zod";
import {
	formatDate,
	formatLocalYmd,
	parseLocalYmd,
} from "#lib/formatters/date";
import type { Tables } from "#types/supabase";
import { EXPENSE_CATEGORY_SLUGS } from "../../../supabase/functions/_shared/expense-categories";
import {
	requiredCentsAmountStringSchema,
	requiredUuidSelectionSchema,
	uuidSchema,
} from "./common";
import { dateYearSchema } from "./date-year";
import {
	RECURRENCE_FIRST_DATE_CAP_MESSAGE,
	RECURRENCE_LAST_DATE_ORDER_MESSAGE,
	recurrenceEntryAfterLastDateMessage,
	recurrenceEntryDateMessage,
	recurrenceLastDateBeforeEntryMessage,
} from "./expense-messages";

/**
 * A real calendar day as YYYY-MM-DD, or fails with `message`. `date` carries
 * the year rule (`dateYearSchema`); a plain string has none, for the update
 * mutations' own check, where a saved date of any year may come back.
 */
function ymdSchema(message: string, date: z.ZodString = z.string()) {
	return date.refine((value) => parseLocalYmd(value) !== undefined, message);
}

/** "" for no date, else a real calendar day. */
function optionalEndDateSchema(date: z.ZodString = z.string()) {
	return date.refine(
		(value) => value === "" || parseLocalYmd(value) !== undefined,
		"Select the last date or leave it empty",
	);
}

/**
 * The category as the form holds it: a string ("" before one is chosen),
 * parsed to one of the shared slugs.
 */
const categorySchema = z
	.string()
	.pipe(z.enum(EXPENSE_CATEGORY_SLUGS, { error: "Choose a category" }));

const vendorNameSchema = z
	.string()
	.trim()
	.max(100, "Keep the payee under 100 characters");

const descriptionSchema = z
	.string()
	.trim()
	.max(500, "Keep the description under 500 characters");

const EXPENSE_DATE_MESSAGE = "Select the date of the expense";

/** One expense: add or edit, from any entry point. */
export const expenseFormSchema = z.object({
	amount: requiredCentsAmountStringSchema("Enter the amount"),
	expense_date: ymdSchema(EXPENSE_DATE_MESSAGE),
	property_id: requiredUuidSelectionSchema("Choose a property"),
	unit_id: uuidSchema.nullable(),
	category: categorySchema,
	vendor_name: vendorNameSchema,
	description: descriptionSchema,
});

/**
 * One expense as a form or an insert checks it: the year rule too. An edit
 * passes the date the row was saved with, which stays allowed.
 */
export function makeExpenseFormSchema(savedDate?: string) {
	return expenseFormSchema.extend({
		expense_date: ymdSchema(EXPENSE_DATE_MESSAGE, dateYearSchema(savedDate)),
	});
}

/** A trimmed optional text value, or NULL when it is empty. */
export function optionalText(value: string): string | null {
	const trimmed = value.trim();
	return trimmed === "" ? null : trimmed;
}

/**
 * How often a rule repeats: the `expense_recurrences_frequency_check` set
 * (D-09), read by the form and by the rule row mapper.
 */
export const expenseRecurrenceFrequencySchema = z.enum(
	["monthly", "quarterly", "yearly"],
	{ error: "Choose how often it repeats" },
);

/** How long back a new rule's first date may reach (create_expense_recurrence's cap). */
const RECURRENCE_BACKFILL_MONTHS = 12;

/**
 * A recurring expense (D-12) as the owner adds it on `today`, the owner's
 * local day (`useLocalToday()`, the same day the RPC's `p_today` carries).
 * The first date (`expense_date`) may be at most 12 months before `today`,
 * the RPC's own cap, and any later day; the last date, when set, is on or
 * after the first. Throws a RangeError when `today` is not a real
 * YYYY-MM-DD day.
 */
export function makeExpenseRecurrenceFormSchema(today: string) {
	const day = parseLocalYmd(today);
	if (day === undefined) {
		throw new RangeError(`Not a YYYY-MM-DD day: ${today}`);
	}
	// date-fns clamps to the target month's last day, as Postgres's
	// `date - interval '12 months'` does: 2028-02-29 gives 2027-02-28.
	const earliest = formatLocalYmd(subMonths(day, RECURRENCE_BACKFILL_MONTHS));
	const firstDateSchema = ymdSchema(
		EXPENSE_DATE_MESSAGE,
		dateYearSchema(),
	).refine((value) => value >= earliest, RECURRENCE_FIRST_DATE_CAP_MESSAGE);
	const lastDateSchema = optionalEndDateSchema(dateYearSchema());
	const datesSchema = z.object({
		expense_date: firstDateSchema,
		end_date: lastDateSchema,
	});
	return expenseFormSchema
		.extend({
			expense_date: firstDateSchema,
			frequency: expenseRecurrenceFrequencySchema,
			end_date: lastDateSchema,
		})
		.refine(
			(values) =>
				values.end_date === "" || values.end_date >= values.expense_date,
			{
				path: ["end_date"],
				message: RECURRENCE_LAST_DATE_ORDER_MESSAGE,
				// Runs once both dates are valid, even while another field is invalid,
				// unless a rule stopped the parse (`abort: true`, as an empty amount does).
				when: (payload) => datesSchema.safeParse(payload.value).success,
			},
		);
}

export type ExpenseRecurrenceFormValues = z.input<
	ReturnType<typeof makeExpenseRecurrenceFormSchema>
>;

/**
 * A recurring expense's edit dialog (UI-15): the editable columns that have
 * a control (C-8). Frequency and the first date are fixed; to change them the
 * owner stops the rule and adds a new one.
 */
export const expenseRecurrenceUpdateSchema = expenseFormSchema
	.pick({
		amount: true,
		category: true,
		unit_id: true,
		vendor_name: true,
		description: true,
	})
	.extend({ end_date: optionalEndDateSchema() });

export type ExpenseRecurrenceUpdateValues = z.input<
	typeof expenseRecurrenceUpdateSchema
>;

/**
 * The edit dialog's form (UI-15): the editable columns, with the last date,
 * when set, on or after the rule's fixed first date and on or after
 * `latestEntryDate`, the date the database computes for the rule's latest
 * entry (`ExpenseRecurrenceBounds.latestEntryDate`: the later of the last
 * occurrence it has added and the latest date of any of its entries, a
 * deleted or moved one included; null for none or not yet read). An earlier
 * last date would leave that entry counted past the rule's own last date,
 * which the invariants trigger refuses (22023) from the same helper
 * (`expense_recurrence_latest_entry_date`, `_expense_recurrence_bounds.sql`).
 * A last date of today, or any day from that entry on, stays allowed; the
 * rule then ends once its next date passes it.
 */
export function makeExpenseRecurrenceUpdateFormSchema(
	rule: Pick<Tables<"expense_recurrences">, "start_date"> &
		Partial<Pick<Tables<"expense_recurrences">, "end_date">>,
	latestEntryDate: string | null = null,
) {
	const lastEntry = latestEntryDate;
	const earliest =
		lastEntry !== null && lastEntry > rule.start_date
			? lastEntry
			: rule.start_date;
	const message =
		lastEntry === null
			? RECURRENCE_LAST_DATE_ORDER_MESSAGE
			: recurrenceLastDateBeforeEntryMessage(formatDate(lastEntry));
	const endDateOnly = z.object({
		end_date: optionalEndDateSchema(dateYearSchema(rule.end_date)),
	});
	return expenseRecurrenceUpdateSchema
		.extend(endDateOnly.shape)
		.refine((values) => values.end_date === "" || values.end_date >= earliest, {
			path: ["end_date"],
			message,
			// Runs once the last date is valid, even while another field is
			// invalid, unless a rule stopped the parse (`abort: true`).
			when: (payload) => endDateOnly.safeParse(payload.value).success,
		});
}

/**
 * A rule's date limits as the database computes them for its owner
 * (`get_expense_recurrence_bounds`, from the helpers its triggers refuse by,
 * `_expense_recurrence_bounds.sql`):
 *   - `entryLatestDate`: the latest date an entry may move to (the day
 *     before the next date while the rule still adds entries, else its last
 *     date; null for none);
 *   - `entryBound`: the refusal a later date meets (`next_entry`,
 *     `last_date`, or null);
 *   - `entryBoundDate`: the date that refusal names;
 *   - `latestEntryDate`: the date a new last date may not precede.
 */
export interface ExpenseRecurrenceBounds {
	entryLatestDate: string | null;
	entryBound: "next_entry" | "last_date" | null;
	entryBoundDate: string | null;
	latestEntryDate: string | null;
}

/** The latest date an entry may move to, and the copy refusing a later one. */
export interface EntryDateBound {
	latest: string;
	message: string;
}

/**
 * The expense dialog's limit for an entry's date, from the database's bounds:
 * the latest date, with the words the trigger refuses a later one in
 * (`recurrenceEntryDateMessage` before a running rule's next date,
 * `recurrenceEntryAfterLastDateMessage` after a rule's last date), dates as
 * Postgres prints them (`formatDate`). Null when the rule bounds nothing.
 */
export function recurrenceEntryDateBound(
	bounds: Pick<
		ExpenseRecurrenceBounds,
		"entryLatestDate" | "entryBound" | "entryBoundDate"
	>,
): EntryDateBound | null {
	const { entryLatestDate, entryBound, entryBoundDate } = bounds;
	if (
		entryLatestDate === null ||
		entryBound === null ||
		entryBoundDate === null
	) {
		return null;
	}
	return {
		latest: entryLatestDate,
		message:
			entryBound === "next_entry"
				? recurrenceEntryDateMessage(formatDate(entryBoundDate))
				: recurrenceEntryAfterLastDateMessage(formatDate(entryBoundDate)),
	};
}
