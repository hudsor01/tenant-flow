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
import { addMonths, subDays, subMonths } from "date-fns";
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
import {
	RECURRENCE_FIRST_DATE_CAP_MESSAGE,
	RECURRENCE_LAST_DATE_ORDER_MESSAGE,
	recurrenceEntryAfterLastDateMessage,
	recurrenceEntryDateMessage,
	recurrenceLastDateBeforeEntryMessage,
} from "./expense-messages";

/** A real calendar day as YYYY-MM-DD, or fails with `message`. */
function ymdSchema(message: string) {
	return z
		.string()
		.refine((value) => parseLocalYmd(value) !== undefined, message);
}

/** "" for no date, else a real calendar day. */
const optionalEndDateSchema = z
	.string()
	.refine(
		(value) => value === "" || parseLocalYmd(value) !== undefined,
		"Select the last date or leave it empty",
	);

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

/** One expense: add or edit, from any entry point. */
export const expenseFormSchema = z.object({
	amount: requiredCentsAmountStringSchema("Enter the amount"),
	expense_date: ymdSchema("Select the date of the expense"),
	property_id: requiredUuidSelectionSchema("Choose a property"),
	unit_id: uuidSchema.nullable(),
	category: categorySchema,
	vendor_name: vendorNameSchema,
	description: descriptionSchema,
});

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
	const firstDateSchema = ymdSchema("Select the date of the expense").refine(
		(value) => value >= earliest,
		RECURRENCE_FIRST_DATE_CAP_MESSAGE,
	);
	const datesSchema = z.object({
		expense_date: firstDateSchema,
		end_date: optionalEndDateSchema,
	});
	return expenseFormSchema
		.extend({
			expense_date: firstDateSchema,
			frequency: expenseRecurrenceFrequencySchema,
			end_date: optionalEndDateSchema,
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
	.extend({ end_date: optionalEndDateSchema });

export type ExpenseRecurrenceUpdateValues = z.input<
	typeof expenseRecurrenceUpdateSchema
>;

/** The schedule columns of a rule that fix its occurrence dates. */
type RecurrenceSchedule = Pick<
	Tables<"expense_recurrences">,
	"start_date" | "next_due_date"
> & { frequency: z.infer<typeof expenseRecurrenceFrequencySchema> };

const FREQUENCY_STEP_MONTHS: Record<RecurrenceSchedule["frequency"], number> = {
	monthly: 1,
	quarterly: 3,
	yearly: 12,
};

/**
 * The date of the latest entry a rule has added, or null when it has added
 * none (its next date is still its first). Every occurrence before
 * `next_due_date` has been added, so this is the occurrence before it,
 * computed as `expense_occurrence_date` does: the first date's day, capped
 * at the month's last day, from the first date every time (date-fns'
 * `addMonths` clamps the same way: 2026-01-31 + 1 month is 2026-02-28). The
 * occurrence index is the generator's: whole months from the first date's
 * month, divided by the step.
 */
function lastAddedOccurrenceDate(rule: RecurrenceSchedule): string | null {
	const start = parseLocalYmd(rule.start_date);
	const next = parseLocalYmd(rule.next_due_date);
	if (start === undefined || next === undefined) return null;
	const step = FREQUENCY_STEP_MONTHS[rule.frequency];
	const months =
		(next.getFullYear() - start.getFullYear()) * 12 +
		next.getMonth() -
		start.getMonth();
	const index = Math.floor(months / step);
	if (index < 1) return null;
	return formatLocalYmd(addMonths(start, (index - 1) * step));
}

/**
 * The edit dialog's form (UI-15): the editable columns, with the last date,
 * when set, on or after the rule's fixed first date and on or after its
 * latest entry: the later of the last occurrence it has added
 * (`lastAddedOccurrenceDate`) and `latestEntryDate`, the latest date of any
 * of its entries, a deleted or moved one included
 * (`expenseRecurrenceQueries.latestEntryDate`; null for none or not yet
 * read). An earlier last date would leave that entry counted past the rule's
 * own last date, which the invariants trigger refuses (22023,
 * `_expense_entry_date_guard.sql`). A last date of today, or any day from
 * that entry on, stays allowed; the rule then ends once its next date
 * passes it.
 */
export function makeExpenseRecurrenceUpdateFormSchema(
	rule: RecurrenceSchedule,
	latestEntryDate: string | null = null,
) {
	const lastAdded = lastAddedOccurrenceDate(rule);
	const lastEntry =
		lastAdded === null ||
		(latestEntryDate !== null && latestEntryDate > lastAdded)
			? latestEntryDate
			: lastAdded;
	const earliest =
		lastEntry !== null && lastEntry > rule.start_date
			? lastEntry
			: rule.start_date;
	const message =
		lastEntry === null
			? RECURRENCE_LAST_DATE_ORDER_MESSAGE
			: recurrenceLastDateBeforeEntryMessage(formatDate(lastEntry));
	const endDateOnly = z.object({ end_date: optionalEndDateSchema });
	return expenseRecurrenceUpdateSchema.refine(
		(values) => values.end_date === "" || values.end_date >= earliest,
		{
			path: ["end_date"],
			message,
			// Runs once the last date is valid, even while another field is
			// invalid, unless a rule stopped the parse (`abort: true`).
			when: (payload) => endDateOnly.safeParse(payload.value).success,
		},
	);
}

/** The rule columns that bound the date of one of its entries. */
export type EntryDateRule = Pick<
	Tables<"expense_recurrences">,
	"active" | "end_date" | "next_due_date"
>;

/** The latest date an entry may move to, and the copy refusing a later one. */
export interface EntryDateBound {
	latest: string;
	message: string;
}

/**
 * The latest date an entry of a recurring expense may move to, with the copy
 * of its refusal, as the entry trigger refuses a later one
 * (`_expense_entry_date_guard.sql`, 22023, on a date change only):
 *   - a running rule (active, with no last date or its next date on or
 *     before it) adds an entry on its next date, so the entry stays before
 *     it (`recurrenceEntryDateMessage`);
 *   - any other rule with a last date keeps its entries on or before it
 *     (`recurrenceEntryAfterLastDateMessage`);
 *   - a stopped or ended rule with no last date bounds nothing (null).
 * Dates in the copy read as Postgres prints them (`formatDate`), so the
 * form's message and the server's are the same words.
 */
export function recurrenceEntryDateBound(
	rule: EntryDateRule,
): EntryDateBound | null {
	const running =
		rule.active &&
		(rule.end_date === null || rule.next_due_date <= rule.end_date);
	const next = running ? parseLocalYmd(rule.next_due_date) : undefined;
	if (next !== undefined) {
		return {
			latest: formatLocalYmd(subDays(next, 1)),
			message: recurrenceEntryDateMessage(formatDate(rule.next_due_date)),
		};
	}
	if (rule.end_date !== null) {
		return {
			latest: rule.end_date,
			message: recurrenceEntryAfterLastDateMessage(formatDate(rule.end_date)),
		};
	}
	return null;
}
