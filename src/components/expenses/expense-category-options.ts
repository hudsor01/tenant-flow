/**
 * The expense category Select's options (66.4 UI-11): every category from
 * the shared leaf (C-3), alphabetical by label so a 15-item menu scans, with
 * Other last. Derived once from `EXPENSE_CATEGORIES`; there is no second
 * list to drift from the database CHECK.
 */
import {
	EXPENSE_CATEGORIES,
	type ExpenseCategory,
} from "../../../supabase/functions/_shared/expense-categories";

export const EXPENSE_CATEGORY_OPTIONS: ReadonlyArray<{
	value: ExpenseCategory;
	label: string;
}> = EXPENSE_CATEGORIES.map(([value, label]) => ({ value, label })).sort(
	(a, b) => {
		if (a.value === "other") return 1;
		if (b.value === "other") return -1;
		return a.label.localeCompare(b.label, "en");
	},
);
