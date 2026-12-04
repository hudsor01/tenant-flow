/**
 * The expense categories (66.4 C-3, D-15, D-16): one list of slugs, one
 * owner-facing label each, read by every surface that stores or prints a
 * category:
 *   - the `expenses.category` and `expense_recurrences.category` CHECKs, in
 *     supabase/migrations/*_expenses_any_property_cost.sql and
 *     supabase/migrations/*_expense_recurrences.sql;
 *   - the expense forms (src/lib/validation/expenses.ts, `z.enum` over the
 *     slugs) and the pages and reports that print a label;
 *   - the Edge report builders (export-report, generate-pdf), which cannot
 *     import src/.
 * src/lib/__tests__/expense-categories-parity.test.ts fails when this list and
 * the migrations' CHECKs drift.
 *
 * One slug per Schedule E line, plus HOA (D-15), so Phase 70 only attaches the
 * line numbers. The labels name no tax line and claim nothing about
 * deductibility (DEDUCTIBILITY_NOTE in tax-year-reports.ts stays the one note).
 *
 *   slug                   Schedule E line
 *   advertising            5   Advertising
 *   travel                 6   Auto and travel
 *   cleaning_maintenance   7   Cleaning and maintenance
 *   commissions            8   Commissions
 *   insurance              9   Insurance
 *   legal_professional     10  Legal and other professional fees
 *   management_fees        11  Management fees
 *   mortgage_interest      12  Mortgage interest paid to banks, etc.
 *   other_interest         13  Other interest
 *   repairs                14  Repairs
 *   supplies               15  Supplies
 *   property_tax           16  Taxes
 *   utilities              17  Utilities
 *   hoa                    19  Other (HOA fees)
 *   other                  19  Other
 *
 * The database stores the exact slug, so a label is looked up without
 * trimming or case folding; anything else (NULL, a vendor name, a slug in
 * another case) labels as Other.
 *
 * THIS MODULE HAS NO IMPORT AND REFERENCES NO RUNTIME GLOBAL (no Edge runtime
 * namespace), so supabase/functions/__tests__/expense-categories.test.ts
 * imports it from Vitest and src/ imports it by relative path, as it imports
 * tax-year-reports.ts's expenseVendorLabel. Do not add an import.
 */

/** The category slugs, in Schedule E line order (D-15). */
export const EXPENSE_CATEGORY_SLUGS = [
	"advertising",
	"travel",
	"cleaning_maintenance",
	"commissions",
	"insurance",
	"legal_professional",
	"management_fees",
	"mortgage_interest",
	"other_interest",
	"repairs",
	"supplies",
	"property_tax",
	"utilities",
	"hoa",
	"other",
] as const;

/** One expense category slug. */
export type ExpenseCategory = (typeof EXPENSE_CATEGORY_SLUGS)[number];

/** The label each category prints as; a missing slug is a compile error. */
export const EXPENSE_CATEGORY_LABELS: Readonly<Record<ExpenseCategory, string>> =
	{
		advertising: "Advertising",
		travel: "Travel",
		cleaning_maintenance: "Cleaning and maintenance",
		commissions: "Commissions",
		insurance: "Insurance",
		legal_professional: "Legal and professional fees",
		management_fees: "Management fees",
		mortgage_interest: "Mortgage interest",
		other_interest: "Other interest",
		repairs: "Repairs",
		supplies: "Supplies",
		property_tax: "Property tax",
		utilities: "Utilities",
		hoa: "HOA fees",
		other: "Other",
	};

/** Each slug with its label, in slug order. */
export const EXPENSE_CATEGORIES: ReadonlyArray<
	readonly [ExpenseCategory, string]
> = EXPENSE_CATEGORY_SLUGS.map(
	(slug) => [slug, EXPENSE_CATEGORY_LABELS[slug]] as const,
);

/** Whether a value is exactly one of the category slugs. */
export function isExpenseCategory(value: unknown): value is ExpenseCategory {
	return EXPENSE_CATEGORY_SLUGS.some((slug) => slug === value);
}

/** A category's label, or Other for any value that is not a slug. */
export function expenseCategoryLabel(slug: unknown): string {
	return isExpenseCategory(slug)
		? EXPENSE_CATEGORY_LABELS[slug]
		: EXPENSE_CATEGORY_LABELS.other;
}
