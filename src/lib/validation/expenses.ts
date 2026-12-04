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
import { z } from "zod";
import { parseLocalYmd } from "#lib/formatters/date";
import { EXPENSE_CATEGORY_SLUGS } from "../../../supabase/functions/_shared/expense-categories";
import {
	requiredCentsAmountStringSchema,
	requiredUuidSelectionSchema,
	uuidSchema,
} from "./common";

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

export type ExpenseFormValues = z.input<typeof expenseFormSchema>;

/** A trimmed optional text value, or NULL when it is empty. */
export function optionalText(value: string): string | null {
	const trimmed = value.trim();
	return trimmed === "" ? null : trimmed;
}

const pad = (value: number, width: number) =>
	String(value).padStart(width, "0");

/** The number of days in a month (1-12) of a year. */
function daysInMonth(year: number, month: number): number {
	if (month === 2) {
		const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
		return leap ? 29 : 28;
	}
	return month === 4 || month === 6 || month === 9 || month === 11 ? 30 : 31;
}

/**
 * A YYYY-MM-DD day minus whole months, with the day clamped to the target
 * month's last day: Postgres's `date - interval 'N months'`, so 2028-02-29
 * minus 12 months is 2027-02-28. Computed on the year, month and day numbers,
 * never through a UTC Date. Throws a RangeError for a malformed day or a
 * fractional month count.
 */
export function subtractMonthsClampedYmd(ymd: string, months: number): string {
	const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd);
	if (!match || parseLocalYmd(ymd) === undefined) {
		throw new RangeError(`Not a YYYY-MM-DD day: ${ymd}`);
	}
	if (!Number.isInteger(months)) {
		throw new RangeError(`Not a whole number of months: ${months}`);
	}
	const total = Number(match[1]) * 12 + (Number(match[2]) - 1) - months;
	const year = Math.floor(total / 12);
	const month = total - year * 12 + 1;
	const day = Math.min(Number(match[3]), daysInMonth(year, month));
	return `${pad(year, 4)}-${pad(month, 2)}-${pad(day, 2)}`;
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
 * after the first.
 */
export function makeExpenseRecurrenceFormSchema(today: string) {
	const earliest = subtractMonthsClampedYmd(today, RECURRENCE_BACKFILL_MONTHS);
	const firstDateSchema = ymdSchema("Select the date of the expense").refine(
		(value) => value >= earliest,
		"The first date can be at most 12 months ago.",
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
				message: "The last date must be on or after the first date.",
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

/**
 * The edit dialog's form (UI-15): the editable columns, with the last date,
 * when set, on or after the rule's fixed first date (`startDate`), the
 * check the add form makes against its own first date.
 */
export function makeExpenseRecurrenceUpdateFormSchema(startDate: string) {
	const endDateOnly = z.object({ end_date: optionalEndDateSchema });
	return expenseRecurrenceUpdateSchema.refine(
		(values) => values.end_date === "" || values.end_date >= startDate,
		{
			path: ["end_date"],
			message: "The last date must be on or after the first date.",
			// Runs once the last date is valid, even while another field is
			// invalid, unless a rule stopped the parse (`abort: true`).
			when: (payload) => endDateOnly.safeParse(payload.value).success,
		},
	);
}
