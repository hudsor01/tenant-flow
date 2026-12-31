/**
 * The expense dialog's form: its values and the schema they are checked
 * against, which depends on what is being saved (one expense, a recurring one,
 * or a receipt split across properties).
 */
import { z } from "zod";
import {
	type ExpenseSplitPart,
	expenseSplitSchema,
} from "#lib/validation/expense-split";
import {
	type EntryDateBound,
	type ExpenseRecurrenceFormValues,
	makeExpenseFormSchema,
	makeExpenseRecurrenceFormSchema,
} from "#lib/validation/expenses";

/**
 * One expense, the Repeat block's three fields, and the split's parts, which
 * replace the property and unit while `split` is on.
 */
export type ExpenseDialogValues = ExpenseRecurrenceFormValues & {
	repeat: boolean;
	split: boolean;
	parts: ExpenseSplitPart[];
};

/**
 * An edited entry of a recurring expense: the date it was saved with and the
 * latest date its rule lets it move to (`recurrenceEntryDateBound`).
 */
export interface EntryDateLimit {
	savedDate: string;
	bound: EntryDateBound;
}

/**
 * The form-level onChange schema: the expense schema, the recurring one (with
 * its 12-month first-date bound on the owner's day) while Repeat is on, or the
 * split one; and for an entry of a recurring expense moved to another date, its
 * rule's bound (the entry trigger checks a changed date only). Issues keep
 * their field paths, so each renders under its field.
 */
export function makeDialogSchema(
	today: string,
	savedDate: string | undefined,
	entryLimit: EntryDateLimit | null,
) {
	const recurring = makeExpenseRecurrenceFormSchema(today);
	const single = makeExpenseFormSchema(savedDate);
	return z.custom<ExpenseDialogValues>().superRefine((values, ctx) => {
		const schema = values.split
			? expenseSplitSchema
			: values.repeat
				? recurring
				: single;
		const result = schema.safeParse(values);
		if (!result.success) {
			for (const issue of result.error.issues) {
				ctx.addIssue({
					code: "custom",
					message: issue.message,
					path: issue.path,
				});
			}
			return;
		}
		if (
			entryLimit !== null &&
			values.expense_date !== entryLimit.savedDate &&
			values.expense_date > entryLimit.bound.latest
		) {
			ctx.addIssue({
				code: "custom",
				message: entryLimit.bound.message,
				path: ["expense_date"],
			});
		}
	});
}
