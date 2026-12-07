/**
 * Recurring expense rules (66.4 EXP-03): the rule list and the create, edit
 * and stop writes. Each due occurrence of a rule is an ordinary `expenses`
 * row with `recurrence_id` set (D-09).
 *
 * CREATE (D-12): only through `create_expense_recurrence`, the one insert
 * path (C-8 revokes INSERT). It adds every occurrence from the first date up
 * to the owner's day, so the call passes `p_today`, the owner's local day
 * (66.3.1 DATE-01; the server bounds it to its UTC day +/- 1), and the server
 * refuses a first date more than 12 months back (22023), which the form shows
 * inline (`isRecurrenceCapError`).
 *
 * EDIT (C-8): authenticated holds a column UPDATE grant on amount,
 * vendor_name, category, description, unit_id, end_date and active only; an
 * edit sends no other column, and applies to entries added from then on.
 * Frequency and the first date are fixed. A last date before the latest
 * entry the rule has added is refused (22023, `isRecurrenceLastDateError`),
 * which the dialog shows on its last date. STOP sets `active = false` and is
 * final (UI-14): the database refuses a restart.
 *
 * LIST (UI-13): every rule, live rules first by their next date, then
 * stopped or ended rules, most recently changed first. The order is the
 * client's (`compareRules`, which reads the property's status), so the list
 * reads every rule in pages before it sorts: a server-side cut would drop
 * rules by an order the list does not show. The key sits under
 * `expenseKeys.all`, so every expense write's fan-out refreshes it.
 */

import { mutationOptions, queryOptions } from "@tanstack/react-query";
import type { z } from "zod";
import { DiagnosticError } from "#lib/diagnostic-error";
import { parseLocalYmd } from "#lib/formatters/date";
import { handlePostgrestError } from "#lib/postgrest-error-handler";
import { asRow, nullableString, requireString } from "#lib/row-shape";
import { createClient } from "#lib/supabase/client";
import { uuidSchema } from "#lib/validation/common";
import {
	dateRefusalCopy,
	RECURRENCE_FIRST_DATE_CAP_MESSAGE,
	recurrenceLastDateBeforeEntryMessage,
} from "#lib/validation/expense-messages";
import {
	type EntryDateRule,
	type ExpenseRecurrenceFormValues,
	type ExpenseRecurrenceUpdateValues,
	expenseRecurrenceFrequencySchema,
	expenseRecurrenceUpdateSchema,
	makeExpenseRecurrenceFormSchema,
	optionalText,
} from "#lib/validation/expenses";
import { parseInput } from "#lib/validation/parse-input";
import type { PropertyStatus } from "#types/core";
import type { Database, Tables } from "#types/supabase";
import type { ExpenseCategory } from "../../../../supabase/functions/_shared/expense-categories";
import {
	compareUuids,
	POSTGREST_MAX_ROWS,
	readAllPages,
} from "../../../../supabase/functions/_shared/read-all-pages";
import { mutationKeys } from "../mutation-keys";
import { expenseKeys } from "./expense-keys";
import { mapExpenseRecurrenceRow } from "./expense-mappers";

/**
 * A rule as the list shows it: a Pick of the generated row (Rule #3) with
 * category and frequency narrowed to their CHECK sets, and the property's
 * name and status and the unit's number from the embeds.
 */
export type ExpenseRecurrenceRow = Pick<
	Tables<"expense_recurrences">,
	| "id"
	| "property_id"
	| "unit_id"
	| "vendor_name"
	| "amount"
	| "description"
	| "start_date"
	| "end_date"
	| "next_due_date"
	| "active"
	| "created_at"
	| "updated_at"
> & {
	category: ExpenseCategory;
	frequency: z.infer<typeof expenseRecurrenceFrequencySchema>;
	property_name: string | null;
	property_status: PropertyStatus | null;
	unit_number: string | null;
};

/** A rule to add: the form's values and the owner's local day. */
export type CreateExpenseRecurrenceInput = ExpenseRecurrenceFormValues & {
	today: string;
};

/** A rule's new editable values (C-8). */
type UpdateExpenseRecurrenceInput = ExpenseRecurrenceUpdateValues & {
	id: string;
};

const updateRecurrenceSchema = expenseRecurrenceUpdateSchema.extend({
	id: uuidSchema,
});

/**
 * The RPC's arguments. The generator types each SQL parameter without a
 * default as non-null, but p_unit_id, p_vendor_name, p_description and
 * p_end_date are nullable uuid, text and date parameters the function reads
 * as "no unit", "no payee", "no description" and "no last date".
 */
type CreateExpenseRecurrenceArgs =
	Database["public"]["Functions"]["create_expense_recurrence"]["Args"];

const RULE_SELECT =
	"id, property_id, unit_id, category, vendor_name, amount, description, frequency, start_date, end_date, next_due_date, active, created_at, updated_at, properties(name, status), units(unit_number)";

/**
 * True for create_expense_recurrence's refusal of a first date more than 12
 * months before the owner's day (22023 with the cap message): the form
 * shows it on its date field through `createMutationCallbacks`'
 * `inlineError`, not a toast, and the create throws it unreported
 * (`handlePostgrestError`'s `expected`). The RPC's other 22023 (a last date
 * before the first) is false.
 */
export function isRecurrenceCapError(error: unknown): boolean {
	if (typeof error !== "object" || error === null) return false;
	const { code, message } = error as { code?: unknown; message?: unknown };
	return code === "22023" && message === RECURRENCE_FIRST_DATE_CAP_MESSAGE;
}

/**
 * The edit form's copy for the invariants trigger's refusal of a last date
 * before the latest entry the rule has added (20261206174533, 22023 with
 * `recurrenceLastDateBeforeEntryMessage(<that entry's date>)`), or null for
 * any other error (`dateRefusalCopy`).
 */
export function recurrenceLastDateRefusal(error: unknown): string | null {
	return dateRefusalCopy(recurrenceLastDateBeforeEntryMessage, error);
}

/**
 * True for that refusal: the edit dialog shows it inline on its last date
 * through `createMutationCallbacks`' `inlineError`, not a toast, and the
 * update throws it unreported (`handlePostgrestError`'s `expected`).
 */
export function isRecurrenceLastDateError(error: unknown): boolean {
	return recurrenceLastDateRefusal(error) !== null;
}

/**
 * Where a rule stands (UI-SPEC S4):
 *   - `live`: it adds an entry on each due date;
 *   - `stopped`: the owner stopped it, or its property is soft-deleted, which
 *     stops its rules (the `_expense_rule_safety.sql` trigger) and which the
 *     generator skips either way;
 *   - `ended`: it is past its last date and adds nothing more.
 */
export type RecurrenceStatus = "live" | "stopped" | "ended";

export function recurrenceStatus(rule: ExpenseRecurrenceRow): RecurrenceStatus {
	if (!rule.active || rule.property_status === "inactive") return "stopped";
	if (rule.end_date !== null && rule.next_due_date > rule.end_date) {
		return "ended";
	}
	return "live";
}

/**
 * UI-13: live rules by next date, then the rest by most recent change; a tie
 * by id in Postgres's order for uuids (`compareUuids`), as the expense lists
 * break theirs.
 */
function compareRules(a: ExpenseRecurrenceRow, b: ExpenseRecurrenceRow) {
	const aLive = recurrenceStatus(a) === "live";
	const bLive = recurrenceStatus(b) === "live";
	if (aLive !== bLive) return aLive ? -1 : 1;
	const byDate = aLive
		? a.next_due_date.localeCompare(b.next_due_date)
		: Date.parse(b.updated_at) - Date.parse(a.updated_at);
	return byDate === 0 ? compareUuids(a.id, b.id) : byDate;
}

export const expenseRecurrenceQueries = {
	list: () =>
		queryOptions({
			queryKey: expenseKeys.recurrences(),
			queryFn: async (): Promise<ExpenseRecurrenceRow[]> => {
				const supabase = createClient();
				// Keyset pages on id (`readAllPages`), so none is cut at max_rows
				// and none repeats or skips a rule written meanwhile. An owner's
				// rules are a handful per property: one page in practice.
				const rules = await readAllPages(async (afterId) => {
					let q = supabase.from("expense_recurrences").select(RULE_SELECT);
					if (afterId !== null) q = q.gt("id", afterId);
					const { data, error } = await q
						.order("id", { ascending: true })
						.limit(POSTGREST_MAX_ROWS);
					if (error) handlePostgrestError(error, "recurring expenses");
					const rows: unknown[] = data ?? [];
					return rows.map((row) =>
						mapExpenseRecurrenceRow(row as Record<string, unknown>),
					);
				});

				return rules.sort(compareRules);
			},
			staleTime: 2 * 60 * 1000,
			gcTime: 10 * 60 * 1000,
		}),

	/**
	 * The latest date of any entry of a rule, a deleted or moved one included
	 * (no status filter), or null for none: the edit dialog's last date may
	 * not fall before it, which the invariants trigger refuses
	 * (`_expense_entry_date_guard.sql`, 22023). One row, the latest by date.
	 * Under `expenseKeys.recurrences()`, so every expense write's
	 * `expenseKeys.all` refreshes it.
	 */
	latestEntryDate: (recurrenceId: string) =>
		queryOptions({
			queryKey: [
				...expenseKeys.recurrences(),
				recurrenceId,
				"latest-entry-date",
			] as const,
			queryFn: async (): Promise<string | null> => {
				const supabase = createClient();
				const { data, error } = await supabase
					.from("expenses")
					.select("expense_date")
					.eq("recurrence_id", recurrenceId)
					.order("expense_date", { ascending: false })
					.limit(1);
				if (error) handlePostgrestError(error, "recurring expenses");
				const latest = data?.[0]?.expense_date;
				return typeof latest === "string" ? latest : null;
			},
			enabled: !!recurrenceId,
		}),

	/**
	 * The three columns of one rule that bound the date of its entries
	 * (`recurrenceEntryDateBound`), or null when RLS hides the rule: the
	 * expense dialog's edit of a recurring entry reads this instead of the
	 * whole rules list. Under `expenseKeys.recurrences()`, so every expense
	 * write refreshes it, as the generator moves next_due_date.
	 */
	entryDateRule: (recurrenceId: string) =>
		queryOptions({
			queryKey: [
				...expenseKeys.recurrences(),
				recurrenceId,
				"entry-date-rule",
			] as const,
			queryFn: async (): Promise<EntryDateRule | null> => {
				const supabase = createClient();
				const { data, error } = await supabase
					.from("expense_recurrences")
					.select("active, end_date, next_due_date")
					.eq("id", recurrenceId)
					.maybeSingle();
				if (error) handlePostgrestError(error, "recurring expenses");
				if (data === null) return null;
				const row = asRow("entryDateRule", data);
				if (typeof row.active !== "boolean") {
					throw new DiagnosticError(
						"entryDateRule: NOT NULL field 'active' missing or non-boolean from PostgREST response",
					);
				}
				return {
					active: row.active,
					end_date: nullableString("entryDateRule", row, "end_date"),
					next_due_date: requireString("entryDateRule", row, "next_due_date"),
				};
			},
			enabled: !!recurrenceId,
		}),
};

export const expenseRecurrenceMutations = {
	/** Adds a rule and its entries up to the owner's day; returns the rule id. */
	create: () =>
		mutationOptions<string, Error, CreateExpenseRecurrenceInput>({
			mutationKey: mutationKeys.expenseRecurrences.create,
			mutationFn: async ({ today, ...input }) => {
				if (parseLocalYmd(today) === undefined) {
					throw new DiagnosticError(
						"expense recurrence create: today is not a YYYY-MM-DD day",
					);
				}
				const values = parseInput(
					makeExpenseRecurrenceFormSchema(today),
					input,
				);
				const supabase = createClient();
				const { data, error } = await supabase.rpc(
					"create_expense_recurrence",
					{
						p_property_id: values.property_id,
						p_unit_id: values.unit_id,
						p_category: values.category,
						p_vendor_name: optionalText(values.vendor_name),
						p_amount: Number(values.amount),
						p_description: optionalText(values.description),
						p_frequency: values.frequency,
						p_start_date: values.expense_date,
						p_end_date: values.end_date === "" ? null : values.end_date,
						p_today: today,
					} as CreateExpenseRecurrenceArgs,
				);
				if (error) {
					handlePostgrestError(error, "recurring expenses", {
						expected: isRecurrenceCapError,
					});
				}
				if (typeof data !== "string") {
					throw new DiagnosticError(
						"create_expense_recurrence returned no rule id in the PostgREST response",
					);
				}
				return data;
			},
		}),

	/**
	 * Saves a rule's editable columns (C-8) and nothing else. `.single()`
	 * makes an edit that matched no row an error, not a silent success.
	 */
	update: () =>
		mutationOptions<void, Error, UpdateExpenseRecurrenceInput>({
			mutationKey: mutationKeys.expenseRecurrences.update,
			mutationFn: async (input) => {
				const { id, ...values } = parseInput(updateRecurrenceSchema, input);
				const supabase = createClient();
				const { error } = await supabase
					.from("expense_recurrences")
					.update({
						amount: Number(values.amount),
						vendor_name: optionalText(values.vendor_name),
						category: values.category,
						description: optionalText(values.description),
						unit_id: values.unit_id,
						end_date: values.end_date === "" ? null : values.end_date,
					})
					.eq("id", id)
					.select("id")
					.single();
				if (error) {
					handlePostgrestError(error, "recurring expenses", {
						expected: isRecurrenceLastDateError,
					});
				}
			},
		}),

	/** Stops a rule for good (`active = false`); its entries stay. */
	stop: () =>
		mutationOptions<void, Error, string>({
			mutationKey: mutationKeys.expenseRecurrences.stop,
			mutationFn: async (input) => {
				const id = parseInput(uuidSchema, input);
				const supabase = createClient();
				const { error } = await supabase
					.from("expense_recurrences")
					.update({ active: false })
					.eq("id", id)
					.select("id")
					.single();
				if (error) handlePostgrestError(error, "recurring expenses");
			},
		}),
};
