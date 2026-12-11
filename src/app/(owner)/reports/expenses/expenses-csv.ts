import type { ExpenseRow } from "#hooks/api/query-keys/expense-keys";
import { expensePropertyName } from "#hooks/api/query-keys/expense-mappers";
import { formatUnitLabel } from "#lib/formatters/unit-label";
import { csvNumber, toCsv } from "#lib/reports/csv";
import { expenseCategoryLabel } from "../../../../../supabase/functions/_shared/expense-categories";

const EXPENSES_CSV_HEADER = [
	"Date",
	"Description",
	"Category",
	"Payee",
	"Property",
	"Unit",
	"Amount",
] as const;

// Client-side CSV of the rows the user currently sees. No edge function: the
// export-report function reads query params only and ignores the request body,
// so it can never export filtered expenses (COMP-07). `amount` is dollars
// (numeric(10,2)): written with 2 decimals, never divided by 100.
// `expense_date` is a date-only string, written raw (no `new Date()`
// round-trip, which would reintroduce the UTC day-shift of COMP-05). The
// category prints as its label (66.4 S8); an expense with no unit is on the
// whole property. Text cells go through the shared writer's formula
// neutralization.
export function buildExpensesCsv(rows: ExpenseRow[]): string {
	return toCsv(
		EXPENSES_CSV_HEADER,
		rows.map((expense) => [
			expense.expense_date,
			expense.description ?? "",
			expenseCategoryLabel(expense.category),
			expense.vendor_name ?? "",
			expensePropertyName(expense) ?? "",
			expense.unit_id === null
				? "Whole property"
				: (formatUnitLabel(expense.unit_number) ?? ""),
			csvNumber(expense.amount, 2),
		]),
	);
}
