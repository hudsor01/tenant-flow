/**
 * Expense Row Mappers: the typed PostgREST boundary for `expenses` and
 * `expense_recurrences` rows (CLAUDE.md "RPC / PostgREST return typing";
 * mirrors `mapVendorRow`).
 *
 * NOT NULL columns throw when absent, so a dropped `.select(...)` column
 * surfaces here instead of printing "undefined". `category` is checked
 * against the shared slug list (the `expenses_category_check` source), a
 * rule's `frequency` against `expense_recurrences_frequency_check`, and a
 * property's `status` against `properties_status_check`, so a value outside
 * them fails loudly instead of reaching a label lookup. Nullable columns stay
 * nullable: `maintenance_request_id` is null for a property expense, never
 * "" (RESEARCH Pitfall 7).
 *
 * The property and unit come from direct to-one embeds,
 * `properties(name, status)` and `units(unit_number)`, one FK each, so
 * PostgREST resolves them unambiguously (RESEARCH Pitfall 11).
 *
 * Split from expense-keys.ts to keep it under 300 lines (the
 * analytics-mappers precedent).
 */

import { DiagnosticError } from "#lib/diagnostic-error";
import {
	nullableString,
	type PostgrestRow,
	requireBoolean,
	requireNumeric,
	requireString,
	toOneEmbed,
} from "#lib/row-shape";
import {
	jsonArrayOrEmpty,
	jsonObject,
	jsonObjectOrEmpty,
} from "#lib/rpc-shape";
import { expenseRecurrenceFrequencySchema } from "#lib/validation/expenses";
import { propertyStatusSchema } from "#lib/validation/properties";
import type { PropertyStatus } from "#types/core";
import {
	type ExpenseCategory,
	expenseCategoryLabel,
	isExpenseCategory,
} from "../../../../supabase/functions/_shared/expense-categories";
import { propertyReportName } from "../../../../supabase/functions/_shared/tax-year-reports";
import type {
	ExpenseCardRow,
	ExpenseRow,
	ExpenseSplitPartRow,
} from "./expense-keys";
import type { ExpenseRecurrenceRow } from "./expense-recurrence-keys";
import type { ExpenseSummaryData } from "./financial-keys";

/**
 * An expense's or a rule's property as every expense surface prints it (the
 * Expenses tab, the Recurring tab, the Expense Report's table, search and
 * CSV, the edit dialog): through `propertyReportName`, so a soft-deleted
 * property reads "Gamma Flats (deleted)" as it does in every report. Null
 * when the row's property embed came back empty.
 */
export function expensePropertyName(
	row: Pick<ExpenseRow, "property_name" | "property_status">,
): string | null {
	if (row.property_name === null) return null;
	return row.property_status === null
		? row.property_name
		: propertyReportName(row.property_name, row.property_status);
}

/**
 * An expense's or a rule's visible name on every expense surface (the
 * Expenses and Recurring tabs, a property's Expenses card, the Expense
 * Report's table, the delete and stop confirmations): its description, else
 * its category's label. A blank description (a legacy "") reads as none.
 */
export function expenseName(
	row: Pick<ExpenseRow, "description" | "category">,
): string {
	return row.description?.trim() || expenseCategoryLabel(row.category);
}

function requireCategory(mapper: string, value: unknown): ExpenseCategory {
	if (!isExpenseCategory(value)) {
		throw new DiagnosticError(
			`${mapper}: invalid category '${String(value)}' from PostgREST response`,
		);
	}
	return value;
}

/**
 * An embedded property's name and status, null when no property row is
 * visible (`toOneEmbed`: a dropped embed throws). The status is NOT NULL on
 * properties, so a present embed without a valid one throws.
 */
function embeddedProperty(
	mapper: string,
	raw: PostgrestRow,
): { name: string | null; status: PropertyStatus | null } {
	const property = toOneEmbed(mapper, raw, "properties");
	if (property === null) return { name: null, status: null };
	const parsed = propertyStatusSchema.safeParse(property.status);
	if (!parsed.success) {
		throw new DiagnosticError(
			`${mapper}: invalid property status '${String(property.status)}' from PostgREST response`,
		);
	}
	return {
		name: nullableString(mapper, property, "name"),
		status: parsed.data,
	};
}

/** A raw `expenses` row, with its property and unit embeds, as an ExpenseRow. */
export function mapExpenseRow(raw: PostgrestRow): ExpenseRow {
	const mapper = "mapExpenseRow";
	const property = embeddedProperty(mapper, raw);
	const unit = toOneEmbed(mapper, raw, "units");
	return {
		id: requireString(mapper, raw, "id"),
		amount: requireNumeric(mapper, raw, "amount"),
		description: nullableString(mapper, raw, "description"),
		expense_date: requireString(mapper, raw, "expense_date"),
		vendor_name: nullableString(mapper, raw, "vendor_name"),
		category: requireCategory(mapper, raw.category),
		property_id: requireString(mapper, raw, "property_id"),
		unit_id: nullableString(mapper, raw, "unit_id"),
		maintenance_request_id: nullableString(
			mapper,
			raw,
			"maintenance_request_id",
		),
		recurrence_id: nullableString(mapper, raw, "recurrence_id"),
		split_id: nullableString(mapper, raw, "split_id"),
		status: requireString(mapper, raw, "status"),
		created_at: nullableString(mapper, raw, "created_at"),
		property_name: property.name,
		property_status: property.status,
		unit_number:
			unit === null ? null : nullableString(mapper, unit, "unit_number"),
	};
}

/** A raw part of a split receipt, with its embeds, as an ExpenseSplitPartRow. */
export function mapExpenseSplitPartRow(raw: PostgrestRow): ExpenseSplitPartRow {
	const mapper = "mapExpenseSplitPartRow";
	const property = embeddedProperty(mapper, raw);
	const unit = toOneEmbed(mapper, raw, "units");
	return {
		id: requireString(mapper, raw, "id"),
		amount: requireNumeric(mapper, raw, "amount"),
		status: requireString(mapper, raw, "status"),
		property_name: property.name,
		property_status: property.status,
		unit_number:
			unit === null ? null : nullableString(mapper, unit, "unit_number"),
	};
}

/** A raw row of a maintenance request's Expenses card as an ExpenseCardRow. */
export function mapExpenseCardRow(raw: PostgrestRow): ExpenseCardRow {
	const mapper = "mapExpenseCardRow";
	return {
		id: requireString(mapper, raw, "id"),
		amount: requireNumeric(mapper, raw, "amount"),
		description: nullableString(mapper, raw, "description"),
		expense_date: requireString(mapper, raw, "expense_date"),
		vendor_name: nullableString(mapper, raw, "vendor_name"),
		category: requireCategory(mapper, raw.category),
		maintenance_request_id: nullableString(
			mapper,
			raw,
			"maintenance_request_id",
		),
		status: requireString(mapper, raw, "status"),
		created_at: nullableString(mapper, raw, "created_at"),
	};
}

/** A raw `expense_recurrences` row, with its embeds, as an ExpenseRecurrenceRow. */
export function mapExpenseRecurrenceRow(
	raw: PostgrestRow,
): ExpenseRecurrenceRow {
	const mapper = "mapExpenseRecurrenceRow";
	const property = embeddedProperty(mapper, raw);
	const unit = toOneEmbed(mapper, raw, "units");
	const frequency = expenseRecurrenceFrequencySchema.safeParse(raw.frequency);
	if (!frequency.success) {
		throw new DiagnosticError(
			`${mapper}: invalid frequency '${String(raw.frequency)}' from PostgREST response`,
		);
	}
	return {
		id: requireString(mapper, raw, "id"),
		property_id: requireString(mapper, raw, "property_id"),
		unit_id: nullableString(mapper, raw, "unit_id"),
		category: requireCategory(mapper, raw.category),
		vendor_name: nullableString(mapper, raw, "vendor_name"),
		amount: requireNumeric(mapper, raw, "amount"),
		description: nullableString(mapper, raw, "description"),
		frequency: frequency.data,
		start_date: requireString(mapper, raw, "start_date"),
		end_date: nullableString(mapper, raw, "end_date"),
		next_due_date: requireString(mapper, raw, "next_due_date"),
		active: requireBoolean(mapper, raw, "active"),
		created_at: requireString(mapper, raw, "created_at"),
		updated_at: requireString(mapper, raw, "updated_at"),
		property_name: property.name,
		property_status: property.status,
		unit_number:
			unit === null ? null : nullableString(mapper, unit, "unit_number"),
	};
}

/**
 * get_expense_summary's `Json` return narrowed at the boundary (`#lib/
 * rpc-shape`): an object (null is an empty period), its `categories` an
 * array (absent is none) of objects. Each figure is read as a number, a
 * missing one as 0, and each category is labelled from the shared list. The
 * tax documents, the financial report, the year-end summary and the expense
 * summary read it.
 */
export function mapExpenseSummaryTotals(
	data: unknown,
): Pick<ExpenseSummaryData, "total_amount" | "categories"> {
	const summary = jsonObjectOrEmpty<{
		total_amount?: unknown;
		categories?: unknown;
	}>(data, {});
	return {
		total_amount: Number(summary.total_amount ?? 0),
		categories: jsonArrayOrEmpty<unknown>(summary.categories).map((entry) => {
			const category = jsonObject<{
				category?: unknown;
				amount?: unknown;
				percentage?: unknown;
			}>(entry);
			return {
				category: expenseCategoryLabel(category.category),
				amount: Number(category.amount ?? 0),
				percentage: Number(category.percentage ?? 0),
			};
		}),
	};
}

/**
 * get_expense_summary's `monthly_totals`, narrowed as its categories are: an
 * object (null is an empty period), the series an array (absent is none) of
 * objects, each month read as text and each amount as a number, a missing
 * one as "" and 0. The expense summary and the financial analytics charts
 * read it.
 */
export function mapExpenseMonthlyTotals(
	data: unknown,
): Array<{ month: string; amount: number }> {
	const summary = jsonObjectOrEmpty<{ monthly_totals?: unknown }>(data, {});
	return jsonArrayOrEmpty<unknown>(summary.monthly_totals).map((entry) => {
		const total = jsonObject<{ month?: unknown; amount?: unknown }>(entry);
		return {
			month: String(total.month ?? ""),
			amount: Number(total.amount ?? 0),
		};
	});
}
