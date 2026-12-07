/**
 * Expense mutation options: add, edit and soft delete (66.4 D-23). The write
 * half of `expense-keys.ts`, split off as `rent-ledger-mutation-options.ts`
 * is; import from the defining file, no barrel re-exports.
 *
 * ONE WRITE PATH: every expense form (/expenses, the property detail and the
 * maintenance detail) writes through these factories, so the maintenance
 * dialog's own direct insert, the factory bypass CLAUDE.md named, is gone.
 * The hooks in `use-expense-mutations.ts` add the invalidation fan-out and
 * the one toast.
 *
 * MONEY BOUNDARY: `expenses.amount` is numeric(10,2) DOLLARS. The form holds
 * the dollars-and-cents string `expenseFormSchema` validates and the insert
 * carries `Number(amount)`: no cents anywhere, so no scaling.
 *
 * OWNERSHIP: `owner_user_id` comes from the cached user (requireOwnerUserId),
 * never from the input. RLS WITH CHECK holds it to the caller, and the
 * BEFORE trigger `expenses_derive_and_check` refuses a property, unit or
 * request of another account; both stay the authority.
 *
 * SOFT DELETE: `status = 'inactive'` is the sentinel every expense reader
 * excludes (CLAUDE.md data access); no hard delete.
 */

import { mutationOptions } from "@tanstack/react-query";
import { z } from "zod";
import { omitUndefined } from "#lib/db-insert";
import { handlePostgrestError } from "#lib/postgrest-error-handler";
import { requireOwnerUserId } from "#lib/require-owner-user-id";
import { createClient } from "#lib/supabase/client";
import { getCachedUser } from "#lib/supabase/get-cached-user";
import { uuidSchema } from "#lib/validation/common";
import {
	dateRefusalCopy,
	EXPENSE_RECURRENCE_DATE_KEY,
	recurrenceEntryAfterLastDateMessage,
	recurrenceEntryDateMessage,
} from "#lib/validation/expense-messages";
import { expenseFormSchema, optionalText } from "#lib/validation/expenses";
import { parseInput } from "#lib/validation/parse-input";
import type { TablesInsert } from "#types/supabase";
import { mutationKeys } from "../mutation-keys";

type ExpenseInsert = TablesInsert<"expenses">;

/**
 * A request's cost as it is inserted: no property or unit, which the
 * derive trigger takes from the request.
 */
type RequestCostInsert = Omit<ExpenseInsert, "property_id" | "unit_id"> & {
	maintenance_request_id: string;
};

/** An expense to add: the form's values, and the request it is a cost of. */
const createExpenseSchema = expenseFormSchema.extend({
	maintenance_request_id: uuidSchema.nullable().optional(),
});

/**
 * An expense's new values: every editable field. `locationLocked` is true
 * when the form showed no Property or Unit control (a maintenance-linked
 * row, an entry of a recurring expense, a row on a soft-deleted property):
 * the update then sends neither column, so a stale cached row cannot write
 * an old location back over the one the database derived or moved
 * (`expenses_derive_and_check` would refuse it, 42501 or 23514, and for an
 * entry of a recurring expense the 20261206174533 invariants trigger
 * refuses any move off its rule's property and unit, 23514 "An entry of a
 * recurring expense stays on its property and unit").
 */
const updateExpenseSchema = expenseFormSchema.extend({
	id: uuidSchema,
	locationLocked: z.boolean().optional(),
});

export type CreateExpenseInput = z.input<typeof createExpenseSchema>;
export type UpdateExpenseInput = z.input<typeof updateExpenseSchema>;

/**
 * The editable columns as the table stores them, the location apart:
 * amount in dollars, and an empty payee or description as NULL, so an edit
 * that empties one clears it (`omitUndefined` keeps null; CLAUDE.md writes
 * rule).
 */
function expenseColumns(values: z.infer<typeof expenseFormSchema>) {
	return {
		category: values.category,
		amount: Number(values.amount),
		expense_date: values.expense_date,
		vendor_name: optionalText(values.vendor_name),
		description: optionalText(values.description),
	};
}

/** Where the expense is: its property, and its unit or NULL for the whole property. */
function locationColumns(values: z.infer<typeof expenseFormSchema>) {
	return { property_id: values.property_id, unit_id: values.unit_id };
}

/**
 * True for the unique violation (23505) of `expenses_recurrence_date_key`:
 * an edit moved an entry of a recurring expense onto a day that already has
 * one (RESEARCH Pitfall 5). A form shows it inline on its date field through
 * `createMutationCallbacks`' `inlineError` instead of the toast, and the
 * update throws it unreported (`handlePostgrestError`'s `expected`).
 */
export function isExpenseDateTaken(error: unknown): boolean {
	if (typeof error !== "object" || error === null) return false;
	const { code, message } = error as { code?: unknown; message?: unknown };
	return (
		code === "23505" &&
		typeof message === "string" &&
		message.includes(`unique constraint "${EXPENSE_RECURRENCE_DATE_KEY}"`)
	);
}

/**
 * The expense dialog's copy for the entry-date trigger's refusal of an entry
 * of a recurring expense moved to its running rule's next date or later
 * (`recurrenceEntryDateMessage`), or past its rule's last date
 * (`recurrenceEntryAfterLastDateMessage`), both 22023 from
 * `_expense_entry_date_guard.sql`; null for any other error. The dialog
 * bounds the date itself from the cached rule; this is the fallback when the
 * rule changed since it was read.
 */
export function recurrenceEntryDateRefusal(error: unknown): string | null {
	return (
		dateRefusalCopy(recurrenceEntryDateMessage, error) ??
		dateRefusalCopy(recurrenceEntryAfterLastDateMessage, error)
	);
}

/**
 * The refusals of an expense edit the dialog shows on its date field: a day
 * taken by another entry (`isExpenseDateTaken`) and an entry date past its
 * rule's bound (`recurrenceEntryDateRefusal`). The update throws them
 * unreported (`handlePostgrestError`'s `expected`) and its hook skips the
 * toast (`inlineError`).
 */
export function isExpenseDateRefusal(error: unknown): boolean {
	return (
		isExpenseDateTaken(error) || recurrenceEntryDateRefusal(error) !== null
	);
}

export const expenseMutations = {
	/** Adds an expense and returns its id (the receipts step needs it). */
	create: () =>
		mutationOptions<string, Error, CreateExpenseInput>({
			mutationKey: mutationKeys.expenses.create,
			mutationFn: async (input) => {
				const values = parseInput(createExpenseSchema, input);
				const supabase = createClient();
				const user = await getCachedUser();
				const ownerUserId = requireOwnerUserId(user?.id);

				// A request's cost takes its property and unit from the request:
				// `expenses_derive_and_check` derives both, and refuses (42501)
				// any that differ, so the form's cached copy (the request may have
				// moved since it loaded) is not sent. The generated Insert type
				// marks property_id required, as the column is NOT NULL; the
				// BEFORE trigger fills it before that check runs.
				const requestId = values.maintenance_request_id ?? null;
				const row = {
					...expenseColumns(values),
					owner_user_id: ownerUserId,
					status: "active",
				};
				const insert: ExpenseInsert =
					requestId === null
						? { ...row, ...locationColumns(values) }
						: ({
								...row,
								maintenance_request_id: requestId,
							} satisfies RequestCostInsert as ExpenseInsert);
				const { data, error } = await supabase
					.from("expenses")
					.insert(insert)
					.select("id")
					.single();
				if (error) handlePostgrestError(error, "expenses");
				return data.id;
			},
		}),

	/**
	 * Saves an expense's editable fields, its property and unit only when the
	 * form could change them (`locationLocked`). `.select("id").single()`
	 * makes an edit that matched no row (another account's, or one already
	 * gone) an error instead of a silent success.
	 */
	update: () =>
		mutationOptions<void, Error, UpdateExpenseInput>({
			mutationKey: mutationKeys.expenses.update,
			mutationFn: async (input) => {
				const { id, locationLocked, ...values } = parseInput(
					updateExpenseSchema,
					input,
				);
				const supabase = createClient();

				const { error } = await supabase
					.from("expenses")
					.update(
						omitUndefined({
							...(locationLocked ? {} : locationColumns(values)),
							...expenseColumns(values),
						}),
					)
					.eq("id", id)
					.select("id")
					.single();
				if (error) {
					handlePostgrestError(error, "expenses", {
						expected: isExpenseDateRefusal,
					});
				}
			},
		}),

	/** Soft deletes an expense (`status = 'inactive'`). */
	softDelete: () =>
		mutationOptions<void, Error, string>({
			mutationKey: mutationKeys.expenses.delete,
			mutationFn: async (input) => {
				const id = parseInput(uuidSchema, input);
				const supabase = createClient();

				const { error } = await supabase
					.from("expenses")
					.update({ status: "inactive" })
					.eq("id", id)
					.select("id")
					.single();
				if (error) handlePostgrestError(error, "expenses");
			},
		}),
};
