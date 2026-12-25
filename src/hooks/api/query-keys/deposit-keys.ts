/**
 * A lease's security deposit (66.6 DEP-01, DEP-02): what was received,
 * deducted and returned, and the day the tenant moved out.
 *
 * Kept apart from the rent ledger (66.6-CONTEXT D-01), with one meeting point:
 * a deduction for unpaid rent also posts a receipt on the charge it pays, and
 * reversing either reverses both, server-side (D-07). `deposit_entries` is
 * append-only and has no client write path: every write is an RPC, and a
 * correction posts the exact negation.
 *
 * MONEY: `amount` is `numeric(10,2)` DOLLARS end to end, never scaled.
 */

import { mutationOptions, queryOptions } from "@tanstack/react-query";
import { z } from "zod";
import { QUERY_CACHE_TIMES } from "#lib/constants/query-config";
import { DiagnosticError } from "#lib/diagnostic-error";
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

export const DEDUCTION_REASONS = [
	"unpaid_rent",
	"cleaning",
	"damage",
	"other",
] as const;
type DeductionReason = (typeof DEDUCTION_REASONS)[number];

const DEPOSIT_KINDS = ["received", "deduction", "returned"] as const;
type DepositKind = (typeof DEPOSIT_KINDS)[number];

export interface DepositEntry {
	id: string;
	kind: DepositKind;
	/**
	 * Signed dollars, so the amount held is their sum: received is positive, a
	 * deduction or return negative, a reversal the negation of its entry.
	 */
	amount: number;
	/** The day received (`YYYY-MM-DD`); on a reversal, the day it was posted. */
	entryDate: string;
	heldWhere: string | null;
	/** Deductions only. */
	reason: DeductionReason | null;
	description: string | null;
	/** The move-out inspection room a deduction points to. */
	roomName: string | null;
	/** Who was paid on the expense a deduction points to, or what it was for. */
	expenseName: string | null;
	reversesId: string | null;
}

const DEPOSIT_ENTRY_SELECT =
	"id, kind, amount, entry_date, held_where, reason, description, reverses_id, inspection_rooms(room_name), expenses(vendor_name, description)" as const;

/** PostgREST's `max_rows`; a lease has a handful of entries. */
const MAX_ENTRIES = 1000;

function mapDepositEntryRow(raw: unknown): DepositEntry {
	const mapper = "mapDepositEntryRow";
	const row = asRow(mapper, raw);
	const kind = DEPOSIT_KINDS.find((known) => known === row.kind);
	if (!kind) throw new DiagnosticError(`${mapper}: unknown kind`);
	const reason = nullableString(mapper, row, "reason");
	const knownReason = DEDUCTION_REASONS.find((known) => known === reason);
	if (reason !== null && !knownReason)
		throw new DiagnosticError(`${mapper}: unknown reason`);
	const room = row.inspection_rooms
		? asRow(mapper, row.inspection_rooms)
		: null;
	const expense = row.expenses ? asRow(mapper, row.expenses) : null;
	return {
		id: requireString(mapper, row, "id"),
		kind,
		amount: requireNumeric(mapper, row, "amount"),
		entryDate: requireString(mapper, row, "entry_date"),
		heldWhere: nullableString(mapper, row, "held_where"),
		reason: knownReason ?? null,
		description: nullableString(mapper, row, "description"),
		roomName: room ? nullableString(mapper, room, "room_name") : null,
		expenseName: expense
			? (nullableString(mapper, expense, "vendor_name") ??
				nullableString(mapper, expense, "description"))
			: null,
		reversesId: nullableString(mapper, row, "reverses_id"),
	};
}

const amountSchema = z
	.number({ error: "Enter an amount greater than $0." })
	.positive("Enter an amount greater than $0.")
	.max(99_999_999.99, "That amount is too large to record.");
const daySchema = z
	.string({ error: "Choose a date." })
	.regex(/^\d{4}-\d{2}-\d{2}$/, "Choose a valid date.");

const recordDepositSchema = z.object({
	leaseId: uuidSchema,
	amount: amountSchema,
	receivedDate: daySchema,
	heldWhere: z.string().trim().max(80, "Use a shorter label."),
});

const deductSchema = z.object({
	leaseId: uuidSchema,
	amount: amountSchema,
	date: daySchema,
	reason: z.enum(DEDUCTION_REASONS, { error: "Choose a reason." }),
	description: z
		.string()
		.trim()
		.min(1, "Describe the deduction.")
		.max(500, "Use a shorter description."),
	/** The unpaid charge it pays: with `unpaid_rent`, and only then. */
	chargeId: uuidSchema.nullable(),
	roomId: uuidSchema.nullable(),
	expenseId: uuidSchema.nullable(),
});

const giveBackSchema = z.object({
	leaseId: uuidSchema,
	amount: amountSchema,
	returnedOn: daySchema,
	movedOutOn: daySchema,
	description: z.string().trim().max(500, "Use a shorter note."),
});

const movedOutSchema = z.object({ leaseId: uuidSchema, movedOutOn: daySchema });

const reverseDepositSchema = z.object({ entryId: uuidSchema });

type RecordDepositInput = z.infer<typeof recordDepositSchema>;
type DeductInput = z.infer<typeof deductSchema>;
type GiveBackInput = z.infer<typeof giveBackSchema>;
type MovedOutInput = z.infer<typeof movedOutSchema>;
type ReverseDepositInput = z.infer<typeof reverseDepositSchema>;

/** The day the tenant moved out, and what to suggest until it is saved. */
interface DepositMoveOut {
	movedOutOn: string | null;
	/** The tenant record's own move-out date. */
	tenantMoveOutDate: string | null;
}

interface MoveOutRoom {
	id: string;
	name: string;
}

export const depositKeys = {
	all: ["deposits"] as const,
	forLease: (leaseId: string) => [...depositKeys.all, leaseId] as const,
};

export const depositQueries = {
	/** One lease's entries, newest first. */
	entries: (leaseId: string) =>
		queryOptions({
			queryKey: [...depositKeys.forLease(leaseId), "entries"] as const,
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

	moveOut: (leaseId: string) =>
		queryOptions({
			queryKey: [...depositKeys.forLease(leaseId), "move-out"] as const,
			queryFn: async (): Promise<DepositMoveOut> => {
				const { data, error } = await createClient()
					.from("leases")
					.select(
						"deposit_settlements(moved_out_on), tenants!leases_primary_tenant_id_fkey(move_out_date)",
					)
					.eq("id", leaseId)
					.maybeSingle();
				if (error) handlePostgrestError(error, "deposits");
				return {
					movedOutOn: data?.deposit_settlements?.moved_out_on ?? null,
					tenantMoveOutDate: data?.tenants?.move_out_date ?? null,
				};
			},
			enabled: uuidSchema.safeParse(leaseId).success,
			...QUERY_CACHE_TIMES.DETAIL,
		}),

	/** The rooms of the lease's move-out inspections, for a deduction's link. */
	moveOutRooms: (leaseId: string) =>
		queryOptions({
			queryKey: [...depositKeys.forLease(leaseId), "move-out-rooms"] as const,
			queryFn: async (): Promise<MoveOutRoom[]> => {
				const { data, error } = await createClient()
					.from("inspection_rooms")
					.select("id, room_name, inspections!inner(id)")
					.eq("inspections.lease_id", leaseId)
					.eq("inspections.inspection_type", "move_out")
					.order("created_at")
					.limit(MAX_ENTRIES);
				if (error) handlePostgrestError(error, "inspections");
				return (data ?? []).map((room) => ({
					id: room.id,
					name: room.room_name,
				}));
			},
			enabled: uuidSchema.safeParse(leaseId).success,
			// Inspection edits do not refresh this key: read it on each open.
			staleTime: 0,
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

	/** Money kept. With `unpaid_rent` it also pays the charge it names. */
	deduct: () =>
		mutationOptions<void, Error, DeductInput>({
			mutationKey: mutationKeys.deposits.deduct,
			mutationFn: async (input) => {
				const d = parseInput(deductSchema, input);
				const { error } = await createClient().rpc("record_deposit_deduction", {
					p_lease_id: d.leaseId,
					p_amount: d.amount,
					p_deducted_on: d.date,
					p_reason: d.reason,
					p_description: d.description,
					...(d.chargeId ? { p_charge_id: d.chargeId } : {}),
					...(d.roomId ? { p_inspection_room_id: d.roomId } : {}),
					...(d.expenseId ? { p_expense_id: d.expenseId } : {}),
				});
				if (error) handlePostgrestError(error, "deposits");
			},
		}),

	/** Money returned to the tenant, with the day they moved out. */
	giveBack: () =>
		mutationOptions<void, Error, GiveBackInput>({
			mutationKey: mutationKeys.deposits.giveBack,
			mutationFn: async (input) => {
				const r = parseInput(giveBackSchema, input);
				const { error } = await createClient().rpc("record_deposit_returned", {
					p_lease_id: r.leaseId,
					p_amount: r.amount,
					p_returned_on: r.returnedOn,
					p_moved_out_on: r.movedOutOn,
					...(r.description === "" ? {} : { p_description: r.description }),
				});
				if (error) handlePostgrestError(error, "deposits");
			},
		}),

	setMovedOut: () =>
		mutationOptions<void, Error, MovedOutInput>({
			mutationKey: mutationKeys.deposits.setMovedOut,
			mutationFn: async (input) => {
				const { leaseId, movedOutOn } = parseInput(movedOutSchema, input);
				const { error } = await createClient().rpc("set_deposit_moved_out", {
					p_lease_id: leaseId,
					p_moved_out_on: movedOutOn,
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
