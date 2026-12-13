/**
 * How often a recurring expense repeats, as every expense surface words it
 * (the Repeat block's Select, the Recurring tab's Repeats column): one label
 * per value of `expenseRecurrenceFrequencySchema`, the
 * `expense_recurrences_frequency_check` set. The Select's options are
 * derived from the schema's own list, so there is no second list to drift.
 */
import type { ExpenseRecurrenceRow } from "#hooks/api/query-keys/expense-recurrence-keys";
import { expenseRecurrenceFrequencySchema } from "#lib/validation/expenses";

export const EXPENSE_FREQUENCY_LABELS: Record<
	ExpenseRecurrenceRow["frequency"],
	string
> = {
	monthly: "Monthly",
	quarterly: "Quarterly",
	yearly: "Yearly",
};

export const EXPENSE_FREQUENCY_OPTIONS: ReadonlyArray<{
	value: ExpenseRecurrenceRow["frequency"];
	label: string;
}> = expenseRecurrenceFrequencySchema.options.map((value) => ({
	value,
	label: EXPENSE_FREQUENCY_LABELS[value],
}));
