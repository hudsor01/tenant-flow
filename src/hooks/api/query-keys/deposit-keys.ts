/**
 * Security deposits received on a lease (66.6 DEP-01): the reads and the two
 * writes over `deposit_entries`.
 *
 * Kept apart from the rent ledger (66.6-CONTEXT D-01): a deposit is not rent,
 * so no write here refreshes a rent figure, and no rent figure reads this
 * table. The table is append-only and has no client write path; both writes are
 * RPCs, and a correction posts the exact negation server-side.
 *
 * MONEY: `amount` is `numeric(10,2)` DOLLARS end to end, never scaled.
 */

import { mutationOptions, queryOptions } from "@tanstack/react-query";
import { z } from "zod";
import { QUERY_CACHE_TIMES } from "#lib/constants/query-config";
import { formatLocalYmd } from "#lib/formatters/date";
import { handlePostgrestError } from "#lib/postgrest-error-handler";
import {
	asRow,
	nullableString,
	requireNumeric,
	requireString,
} from "#lib/row-shape";
import { createClient } from "#lib/supabase/client";
import { uuidSchema } from "#lib/validation/common";
import { parseInput } from "#lib/validation/parse-input";
import { mutationKeys } from "../mutation-keys";

export interface DepositEntry {
	id: string;
	/** Signed dollars: a reversal is the negation of the entry it names. */
	amount: number;
	/** The day received (`YYYY-MM-DD`); on a reversal, the day it was posted. */
	entryDate: string;
	heldWhere: string | null;
	reversesId: string | null;
}

const DEPOSIT_ENTRY_SELECT =
	"id, amount, entry_date, held_where, reverses_id" as const;

/** PostgREST's `max_rows`; a lease has a handful of entries. */
const MAX_ENTRIES = 1000;

function mapDepositEntryRow(raw: unknown): DepositEntry {
	const mapper = "mapDepositEntryRow";
	const row = asRow(mapper, raw);
	return {
		id: requireString(mapper, row, "id"),
		amount: requireNumeric(mapper, row, "amount"),
		entryDate: requireString(mapper, row, "entry_date"),
		heldWhere: nullableString(mapper, row, "held_where"),
		reversesId: nullableString(mapper, row, "reverses_id"),
	};
}

const recordDepositSchema = z.object({
	leaseId: uuidSchema,
	amount: z
		.number({ error: "Enter an amount greater than $0." })
		.positive("Enter an amount greater than $0.")
		.max(99_999_999.99, "That amount is too large to record."),
	receivedDate: z
		.string({ error: "Choose a date." })
		.regex(/^\d{4}-\d{2}-\d{2}$/, "Choose a valid date."),
	heldWhere: z.string().trim().max(80, "Use a shorter label."),
});

const reverseDepositSchema = z.object({ entryId: uuidSchema });

type RecordDepositInput = z.infer<typeof recordDepositSchema>;
type ReverseDepositInput = z.infer<typeof reverseDepositSchema>;

const depositKeys = {
	all: ["deposits"] as const,
	forLease: (leaseId: string) => [...depositKeys.all, leaseId] as const,
};

export const depositQueries = {
	/** One lease's entries, newest first. */
	entries: (leaseId: string) =>
		queryOptions({
			queryKey: depositKeys.forLease(leaseId),
			queryFn: async (): Promise<DepositEntry[]> => {
				const { data, error } = await createClient()
					.from("deposit_entries")
					.select(DEPOSIT_ENTRY_SELECT)
					.eq("lease_id", leaseId)
					.order("entry_date", { ascending: false })
					.order("created_at", { ascending: false })
					.limit(MAX_ENTRIES);
				if (error) handlePostgrestError(error, "deposits");
				return (data ?? []).map(mapDepositEntryRow);
			},
			enabled: uuidSchema.safeParse(leaseId).success,
			...QUERY_CACHE_TIMES.DETAIL,
		}),
};

export const depositMutations = {
	record: () =>
		mutationOptions<void, Error, RecordDepositInput>({
			mutationKey: mutationKeys.deposits.record,
			mutationFn: async (input) => {
				const { leaseId, amount, receivedDate, heldWhere } = parseInput(
					recordDepositSchema,
					input,
				);
				const { error } = await createClient().rpc("record_deposit_received", {
					p_lease_id: leaseId,
					p_amount: amount,
					p_received_date: receivedDate,
					...(heldWhere === "" ? {} : { p_held_where: heldWhere }),
				});
				if (error) handlePostgrestError(error, "deposits");
			},
		}),

	reverse: () =>
		mutationOptions<void, Error, ReverseDepositInput>({
			mutationKey: mutationKeys.deposits.reverse,
			mutationFn: async (input) => {
				const { entryId } = parseInput(reverseDepositSchema, input);
				const { error } = await createClient().rpc("reverse_deposit_entry", {
					p_entry_id: entryId,
					p_today: formatLocalYmd(new Date()),
				});
				if (error) handlePostgrestError(error, "deposits");
			},
		}),
};
