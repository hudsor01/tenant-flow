/**
 * Bank deposits to match to rent (phase 66.7, BANK-02): the review list and
 * its three writes. Under the bank imports' key, so a file saved or removed
 * refreshes it, and nothing of it is kept in the browser. Dollars throughout.
 */

import { mutationOptions, queryOptions } from "@tanstack/react-query";
import { z } from "zod";
import type {
	BankDeposit,
	DepositMatch,
	MatchChoices,
} from "#lib/bank-import/suggest-deposit";
import { ExpectedRefusalError } from "#lib/expected-refusal-error";
import { formatLocalYmd } from "#lib/formatters/date";
import { handlePostgrestError } from "#lib/postgrest-error-handler";
import {
	asRow,
	nullableString,
	type PostgrestRow,
	requireBoolean,
	requireNumeric,
	requireString,
} from "#lib/row-shape";
import { jsonArray } from "#lib/rpc-shape";
import { createClient } from "#lib/supabase/client";
import { uuidSchema } from "#lib/validation/common";
import { parseInput } from "#lib/validation/parse-input";
import { mutationKeys } from "../mutation-keys";
import { bankImportKeys } from "./bank-import-keys";

export interface ReviewedDeposit extends BankDeposit {
	/** What it was matched to; empty when the owner said it isn't rent. */
	payments: Array<{
		leaseId: string;
		amount: number;
		/** The match recorded this payment, so undoing it reverses it. */
		recorded: boolean;
	}>;
}

export interface BankDeposits {
	/** The newest to review, of `reviewTotal`. */
	review: BankDeposit[];
	reviewTotal: number;
	reviewed: ReviewedDeposit[];
	choices: MatchChoices;
}

export interface MatchDepositInput extends DepositMatch {
	depositId: string;
}

export interface UndoDepositInput {
	depositId: string;
	leaseIds: readonly string[];
}

const matchSchema = z.object({
	depositId: uuidSchema,
	paymentIds: z.array(uuidSchema),
	charges: z.array(z.object({ chargeId: uuidSchema, amount: z.number() })),
});

const MAPPER = "get_bank_deposits";
const rowsOf = (row: PostgrestRow, field: string) =>
	jsonArray<unknown>(row[field]).map((item) => asRow(MAPPER, item));
const text = (row: PostgrestRow, field: string) =>
	requireString(MAPPER, row, field);
const dollars = (row: PostgrestRow, field: string) =>
	requireNumeric(MAPPER, row, field);

const toDeposit = (row: PostgrestRow): BankDeposit => ({
	id: text(row, "id"),
	postedOn: text(row, "posted_on"),
	amount: dollars(row, "amount"),
	description: text(row, "description"),
	account: text(row, "account"),
});

function mapBankDeposits(data: unknown): BankDeposits {
	const row = asRow(MAPPER, data);
	return {
		reviewTotal: dollars(row, "review_total"),
		review: rowsOf(row, "review").map(toDeposit),
		reviewed: rowsOf(row, "reviewed").map((deposit) => ({
			...toDeposit(deposit),
			payments: rowsOf(deposit, "payments").map((payment) => ({
				leaseId: text(payment, "lease_id"),
				amount: dollars(payment, "amount"),
				recorded: requireBoolean(MAPPER, payment, "recorded"),
			})),
		})),
		choices: {
			leases: rowsOf(row, "leases").map((lease) => ({
				id: text(lease, "id"),
				property: text(lease, "property"),
				unit: nullableString(MAPPER, lease, "unit"),
				tenants: jsonArray<unknown>(lease.tenants).map(String),
			})),
			charges: rowsOf(row, "charges").map((charge) => ({
				id: text(charge, "id"),
				leaseId: text(charge, "lease_id"),
				type: text(charge, "type"),
				description: nullableString(MAPPER, charge, "description"),
				dueDate: text(charge, "due_date"),
				owed: dollars(charge, "owed"),
			})),
			payments: rowsOf(row, "receipts").map((payment) => ({
				id: text(payment, "id"),
				leaseId: text(payment, "lease_id"),
				amount: dollars(payment, "amount"),
				receivedDate: text(payment, "received_date"),
			})),
		},
	};
}

export const bankDepositQueries = {
	/** A payment recorded or reversed on a lease changes it: always read again. */
	list: () =>
		queryOptions({
			queryKey: [...bankImportKeys.all, "deposits"] as const,
			queryFn: async (): Promise<BankDeposits> => {
				const { data, error } = await createClient().rpc("get_bank_deposits");
				if (error) handlePostgrestError(error, "bank deposits");
				return mapBankDeposits(data);
			},
			staleTime: 0,
		}),
};

export const bankDepositMutations = {
	match: () =>
		mutationOptions<void, Error, MatchDepositInput>({
			mutationKey: mutationKeys.bankImports.match,
			mutationFn: async (input) => {
				const { depositId, paymentIds, charges } = parseInput(
					matchSchema,
					input,
				);
				const { error } = await createClient().rpc("match_bank_deposit", {
					p_transaction_id: depositId,
					p_receipt_ids: paymentIds,
					p_charges: charges.map(({ chargeId, amount }) => ({
						charge_id: chargeId,
						amount,
					})),
				});
				// What changed since the list was read, in the function's own words.
				if (error?.code === "22023")
					throw new ExpectedRefusalError(error.message);
				if (error) handlePostgrestError(error, "bank deposits");
			},
		}),

	/** Sends a deposit back to review, reversing the payments it recorded. */
	undo: () =>
		mutationOptions<void, Error, UndoDepositInput>({
			mutationKey: mutationKeys.bankImports.undo,
			mutationFn: async ({ depositId }) => {
				const { error } = await createClient().rpc("undo_bank_match", {
					p_transaction_id: parseInput(uuidSchema, depositId),
					p_today: formatLocalYmd(new Date()),
				});
				if (error) handlePostgrestError(error, "bank deposits");
			},
		}),

	/** Marks a deposit as not rent. */
	ignore: () =>
		mutationOptions<void, Error, { depositId: string }>({
			mutationKey: mutationKeys.bankImports.ignore,
			mutationFn: async ({ depositId }) => {
				const { error } = await createClient()
					.from("bank_transactions")
					.update({ ignored: true })
					.eq("id", parseInput(uuidSchema, depositId));
				if (error) handlePostgrestError(error, "bank deposits");
			},
		}),
};
