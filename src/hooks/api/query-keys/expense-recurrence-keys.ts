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
 * Frequency and the first date are fixed. STOP sets `active = false` and is
 * final (UI-14): the database refuses a restart.
 *
 * LIST (UI-13): bounded at 200 (an owner's rules are a handful per property),
 * active rules first by their next date, then stopped or ended rules, most
 * recently changed first. The key sits under `expenseKeys.all`, so every
 * expense write's fan-out refreshes it.
 */

import { mutationOptions, queryOptions } from "@tanstack/react-query";
import type { z } from "zod";
import { DiagnosticError } from "#lib/diagnostic-error";
import { parseLocalYmd } from "#lib/formatters/date";
import { handlePostgrestError } from "#lib/postgrest-error-handler";
import { createClient } from "#lib/supabase/client";
import { uuidSchema } from "#lib/validation/common";
import {
	type ExpenseRecurrenceFormValues,
	type ExpenseRecurrenceUpdateValues,
	expenseRecurrenceFrequencySchema,
	expenseRecurrenceUpdateSchema,
	makeExpenseRecurrenceFormSchema,
	optionalText,
} from "#lib/validation/expenses";
import type { PropertyStatus } from "#types/core";
import type { Database, Tables } from "#types/supabase";
import type { ExpenseCategory } from "../../../../supabase/functions/_shared/expense-categories";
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

/** The server's 12-month cap on a new rule's first date (D-12). */
const CAP_MESSAGE = "The first date can be at most 12 months ago.";

/**
 * True for create_expense_recurrence's refusal of a first date more than 12
 * months before the owner's day (22023 with the cap message): the form
 * shows it on its date field through `createMutationCallbacks`'
 * `inlineError`, not a toast. The RPC's other 22023 (a last date before the
 * first) is false.
 */
export function isRecurrenceCapError(error: unknown): boolean {
	if (typeof error !== "object" || error === null) return false;
	const { code, message } = error as { code?: unknown; message?: unknown };
	return code === "22023" && message === CAP_MESSAGE;
}

/** Whether a rule will still add entries: active and not past its last date. */
function isLive(rule: ExpenseRecurrenceRow): boolean {
	return (
		rule.active &&
		(rule.end_date === null || rule.next_due_date <= rule.end_date)
	);
}

/** UI-13: live rules by next date, then the rest by most recent change. */
function compareRules(a: ExpenseRecurrenceRow, b: ExpenseRecurrenceRow) {
	const aLive = isLive(a);
	const bLive = isLive(b);
	if (aLive !== bLive) return aLive ? -1 : 1;
	const byDate = aLive
		? a.next_due_date.localeCompare(b.next_due_date)
		: Date.parse(b.updated_at) - Date.parse(a.updated_at);
	return byDate === 0 ? a.id.localeCompare(b.id) : byDate;
}

function parseRuleInput<S extends z.ZodType>(
	schema: S,
	input: unknown,
): z.infer<S> {
	const parsed = schema.safeParse(input);
	if (!parsed.success) {
		throw new Error(
			parsed.error.issues.map((issue) => issue.message).join(" "),
		);
	}
	return parsed.data;
}

export const expenseRecurrenceQueries = {
	list: () =>
		queryOptions({
			queryKey: expenseKeys.recurrences(),
			queryFn: async (): Promise<ExpenseRecurrenceRow[]> => {
				const supabase = createClient();
				const { data, error } = await supabase
					.from("expense_recurrences")
					.select(RULE_SELECT)
					.order("active", { ascending: false })
					.order("next_due_date", { ascending: true })
					// UI-13: an owner's rules are a handful per property.
					.limit(200);
				if (error) handlePostgrestError(error, "recurring expenses");
				const rows: unknown[] = data ?? [];
				return rows
					.map((row) => mapExpenseRecurrenceRow(row as Record<string, unknown>))
					.sort(compareRules);
			},
			staleTime: 2 * 60 * 1000,
			gcTime: 10 * 60 * 1000,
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
				const values = parseRuleInput(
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
				if (error) handlePostgrestError(error, "recurring expenses");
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
				const { id, ...values } = parseRuleInput(updateRecurrenceSchema, input);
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
				if (error) handlePostgrestError(error, "recurring expenses");
			},
		}),

	/** Stops a rule for good (`active = false`); its entries stay. */
	stop: () =>
		mutationOptions<void, Error, string>({
			mutationKey: mutationKeys.expenseRecurrences.stop,
			mutationFn: async (input) => {
				const id = parseRuleInput(uuidSchema, input);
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
