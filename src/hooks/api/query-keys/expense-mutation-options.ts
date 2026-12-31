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
import { DiagnosticError } from "#lib/diagnostic-error";
import { handlePostgrestError } from "#lib/postgrest-error-handler";
import { requireOwnerUserId } from "#lib/require-owner-user-id";
import { asRow } from "#lib/row-shape";
import { createClient } from "#lib/supabase/client";
import { getCachedUser } from "#lib/supabase/get-cached-user";
import { uuidSchema } from "#lib/validation/common";
import { isExpenseDateRefusal } from "#lib/validation/expense-refusals";
import { expenseSplitSchema } from "#lib/validation/expense-split";
import {
	expenseFormSchema,
	makeExpenseFormSchema,
	optionalText,
} from "#lib/validation/expenses";
import { parseInput } from "#lib/validation/parse-input";
import type { TablesInsert } from "#types/supabase";
import { mutationKeys } from "../mutation-keys";
import { EXPENSE_SELECT, type ExpenseRow } from "./expense-keys";
import { mapExpenseRow } from "./expense-mappers";

type ExpenseInsert = TablesInsert<"expenses">;

/**
 * A request's cost as it is inserted: no property or unit, which the
 * derive trigger takes from the request.
 */
type RequestCostInsert = Omit<ExpenseInsert, "property_id" | "unit_id"> & {
	maintenance_request_id: string;
};

/** An expense to add: the form's values, and the request it is a cost of. */
const createExpenseSchema = makeExpenseFormSchema().extend({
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
export type CreateExpenseSplitInput = z.input<typeof expenseSplitSchema>;
export type UpdateExpenseInput = z.input<typeof updateExpenseSchema>;

/** An expense's values, its location apart: a split receipt's parts share these. */
type ExpenseDetails = Omit<
	z.infer<typeof expenseFormSchema>,
	"property_id" | "unit_id"
>;

/**
 * The editable columns as the table stores them, the location apart:
 * amount in dollars, and an empty payee or description as NULL, so an edit
 * that empties one clears it (`omitUndefined` keeps null; CLAUDE.md writes
 * rule). An insert leaves the empty ones out instead (`insertedColumns`).
 */
function expenseColumns(values: ExpenseDetails) {
	return {
		category: values.category,
		amount: Number(values.amount),
		expense_date: values.expense_date,
		vendor_name: optionalText(values.vendor_name),
		description: optionalText(values.description),
	};
}

/**
 * The editable columns of a new expense: as `expenseColumns`, but an empty
 * payee or description is left out, not sent as NULL, so a column default
 * applies (CLAUDE.md writes rule: on INSERT omit empties).
 */
function insertedColumns(values: ExpenseDetails) {
	const { vendor_name, description, ...columns } = expenseColumns(values);
	return {
		...columns,
		...(vendor_name === null ? {} : { vendor_name }),
		...(description === null ? {} : { description }),
	};
}

/** Where the expense is: its property, and its unit or NULL for the whole property. */
function locationColumns(values: z.infer<typeof expenseFormSchema>) {
	return { property_id: values.property_id, unit_id: values.unit_id };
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
					...insertedColumns(values),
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
				// No date refusal reaches an insert without a recurrence_id (the
				// entry check and the date key apply to entries only).
				if (error) handlePostgrestError(error, "expenses");
				return data.id;
			},
		}),

	/**
	 * Adds a receipt split across properties: one expense per part, tied by a
	 * `split_id`. One INSERT of every row, so all of them are saved or none.
	 * Returns the expense the receipt is stored under; the others show it too.
	 */
	createSplit: () =>
		mutationOptions<string, Error, CreateExpenseSplitInput>({
			mutationKey: mutationKeys.expenses.createSplit,
			mutationFn: async (input) => {
				const { parts, ...values } = parseInput(expenseSplitSchema, input);
				const supabase = createClient();
				const user = await getCachedUser();
				const shared = {
					...insertedColumns(values),
					owner_user_id: requireOwnerUserId(user?.id),
					status: "active",
					split_id: crypto.randomUUID(),
				};
				const { data, error } = await supabase
					.from("expenses")
					.insert(
						parts.map(
							(part): ExpenseInsert => ({
								...shared,
								property_id: part.property_id,
								unit_id: part.unit_id,
								amount: Number(part.amount),
							}),
						),
					)
					.select("id");
				if (error) handlePostgrestError(error, "expenses");
				const first = data?.[0];
				if (first === undefined) {
					throw new DiagnosticError("createSplit: the insert returned no row");
				}
				return first.id;
			},
		}),

	/**
	 * Saves an expense's editable fields, its property and unit only when the
	 * form could change them (`locationLocked`), and returns the saved row as
	 * the lists read it (an edit dialog left open shows it even once a filter
	 * hides the row). `.single()` makes an edit that matched no row (another
	 * account's, or one already gone) an error instead of a silent success.
	 */
	update: () =>
		mutationOptions<ExpenseRow, Error, UpdateExpenseInput>({
			mutationKey: mutationKeys.expenses.update,
			mutationFn: async (input) => {
				const { id, locationLocked, ...values } = parseInput(
					updateExpenseSchema,
					input,
				);
				const supabase = createClient();

				const { data, error } = await supabase
					.from("expenses")
					.update(
						omitUndefined({
							...(locationLocked ? {} : locationColumns(values)),
							...expenseColumns(values),
						}),
					)
					.eq("id", id)
					// A row deleted meanwhile (another tab) is no edit: no row
					// matches, and .single() fails the save.
					.neq("status", "inactive")
					.select(EXPENSE_SELECT)
					.single();
				if (error) {
					handlePostgrestError(error, "expenses", {
						expected: isExpenseDateRefusal,
					});
				}
				return mapExpenseRow(asRow("expenseMutations.update", data));
			},
		}),

	/**
	 * Soft deletes an expense (`status = 'inactive'`). One already deleted
	 * (another tab) is left as it is, and the delete is done: the hook's
	 * refresh drops it from the list.
	 */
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
					// Already deleted: no row matches, and nothing is written.
					.neq("status", "inactive")
					.select("id")
					.maybeSingle();
				if (error) handlePostgrestError(error, "expenses");
			},
		}),
};
