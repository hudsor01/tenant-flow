/**
 * Bank deposits to match to rent (phase 66.7, BANK-02): the review list and
 * its three writes. Under the bank imports' key, so a file saved or removed
 * refreshes it, and nothing of it is kept in the browser. Dollars throughout.
 */

import { mutationOptions, queryOptions } from "@tanstack/react-query";
import { z } from "zod";
import {
	type RememberedPayer,
	rememberPayers,
} from "#lib/bank-import/remembered-payers";
import type { BankReviewRow } from "#lib/bank-import/review-row";
import type {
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

export interface ReviewedDeposit extends BankReviewRow {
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
	review: BankReviewRow[];
	reviewTotal: number;
	reviewed: ReviewedDeposit[];
	choices: MatchChoices;
}

export interface MatchDepositInput extends DepositMatch {
	depositId: string;
}

export interface UndoBankMatchInput {
	transactionId: string;
	/** The leases whose payments it reverses; none for a withdrawal. */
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

/** A deposit or withdrawal as both review lists return it. */
export const toReviewRow = (
	mapper: string,
	row: PostgrestRow,
): BankReviewRow => ({
	id: requireString(mapper, row, "id"),
	postedOn: requireString(mapper, row, "posted_on"),
	amount: requireNumeric(mapper, row, "amount"),
	description: requireString(mapper, row, "description"),
	account: requireString(mapper, row, "account"),
});

function mapBankDeposits(data: unknown): BankDeposits {
	const row = asRow(MAPPER, data);
	return {
		reviewTotal: dollars(row, "review_total"),
		review: rowsOf(row, "review").map((item) => toReviewRow(MAPPER, item)),
		reviewed: rowsOf(row, "reviewed").map((deposit) => ({
			...toReviewRow(MAPPER, deposit),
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
			payers: rememberPayers(
				rowsOf(row, "remembered").map((deposit) => ({
					id: text(deposit, "id"),
					leaseId: text(deposit, "lease_id"),
					description: text(deposit, "description"),
				})),
			),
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

	/**
	 * Sends a deposit or withdrawal back to review, reversing the payments or
	 * deleting the expense its match recorded.
	 */
	undo: () =>
		mutationOptions<void, Error, UndoBankMatchInput>({
			mutationKey: mutationKeys.bankImports.undo,
			mutationFn: async ({ transactionId }) => {
				const { error } = await createClient().rpc("undo_bank_match", {
					p_transaction_id: parseInput(uuidSchema, transactionId),
					p_today: formatLocalYmd(new Date()),
				});
				if (error) handlePostgrestError(error, "bank deposits");
			},
		}),

	/**
	 * Stops suggesting a payer's lease, until a match teaches it again. Another
	 * lease the same deposits paid keeps its payer.
	 */
	forget: () =>
		mutationOptions<
			void,
			Error,
			Pick<RememberedPayer, "depositIds" | "leaseId">
		>({
			mutationKey: mutationKeys.bankImports.forget,
			mutationFn: async ({ depositIds, leaseId }) => {
				const { error } = await createClient().rpc("forget_bank_payer", {
					p_transaction_ids: parseInput(z.array(uuidSchema), depositIds),
					p_lease_id: parseInput(uuidSchema, leaseId),
				});
				if (error) handlePostgrestError(error, "bank deposits");
			},
		}),

	/** Sets a deposit or withdrawal aside: not rent, or not an expense. */
	ignore: () =>
		mutationOptions<void, Error, { transactionId: string }>({
			mutationKey: mutationKeys.bankImports.ignore,
			mutationFn: async ({ transactionId }) => {
				const { error } = await createClient()
					.from("bank_transactions")
					.update({ ignored: true })
					.eq("id", parseInput(uuidSchema, transactionId));
				if (error) handlePostgrestError(error, "bank deposits");
			},
		}),
};
