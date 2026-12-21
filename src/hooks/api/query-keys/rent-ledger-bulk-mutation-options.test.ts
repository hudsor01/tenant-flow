/**
 * The rent roll's bulk ledger writes (fix list P3 UX-2, UX-3): the single
 * actions' own writes, one lease at a time, where a lease that fails is
 * counted and the rest go on.
 */
import { QueryClient } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockInsert, mockFrom, mockRpc, calls } = vi.hoisted(() => ({
	mockInsert: vi.fn(),
	mockFrom: vi.fn(),
	mockRpc: vi.fn(),
	calls: [] as string[],
}));

vi.mock("#lib/supabase/client", () => ({
	createClient: () => ({ from: mockFrom, rpc: mockRpc }),
}));
vi.mock("#lib/supabase/get-cached-user", () => ({
	getCachedUser: async () => ({ id: "9d4e0f63-1a5b-4c9d-8f34-8b9c0d1e2f34" }),
}));
vi.mock("#lib/postgrest-error-handler", () => ({
	handlePostgrestError: (error: { message: string }) => {
		throw new Error(error.message);
	},
}));
vi.mock("#lib/frontend-logger", () => ({
	createLogger: () => ({ error: vi.fn(), info: vi.fn(), warn: vi.fn() }),
}));

import { mutationKeys } from "../mutation-keys";
import { rentLedgerBulkMutations } from "./rent-ledger-bulk-mutation-options";

const OWNER = "9d4e0f63-1a5b-4c9d-8f34-8b9c0d1e2f34";
const LEASE_1 = "3f1a9c52-7d4e-4b8a-9c21-5e6f7a8b9c01";
const LEASE_2 = "3f1a9c52-7d4e-4b8a-9c21-5e6f7a8b9c02";
const LEASE_3 = "3f1a9c52-7d4e-4b8a-9c21-5e6f7a8b9c03";
/** Each lease's December rent charge. */
const CHARGE: Record<string, string> = {
	[LEASE_1]: "5b2c8d41-9e3f-4a7b-8d12-6f7a8b9c0d01",
	[LEASE_2]: "5b2c8d41-9e3f-4a7b-8d12-6f7a8b9c0d02",
	[LEASE_3]: "5b2c8d41-9e3f-4a7b-8d12-6f7a8b9c0d03",
};

const context = { client: new QueryClient(), meta: undefined };

/** What each lease's ledger has received against its $1,500 December rent. */
const received = new Map<string, number>();

const ledgerOf = (leaseId: string) => [
	{
		id: CHARGE[leaseId],
		kind: "charge",
		type: "rent",
		amount: "1500.00",
		entry_date: "2026-12-01",
		due_date: "2026-12-01",
		receipts_sum: received.get(leaseId) ?? 0,
	},
];

function markPaid(leases: Array<{ leaseId: string; balance: number }>) {
	const { mutationFn } = rentLedgerBulkMutations.markMonthPaid();
	if (!mutationFn) throw new Error("no mutationFn");
	return mutationFn(
		{ month: "2026-12", leases, receivedDate: "2026-12-14", method: "Zelle" },
		context,
	);
}

beforeEach(() => {
	calls.length = 0;
	received.clear();
	mockInsert.mockReset().mockImplementation(async (row) => {
		calls.push(`receipt ${row.lease_id}`);
		return { error: null };
	});
	mockFrom.mockReset().mockReturnValue({ insert: mockInsert });
	mockRpc.mockReset().mockImplementation(async (name, args) => {
		calls.push(`${name} ${args.p_lease_id}`);
		return name === "get_lease_ledger"
			? { data: ledgerOf(args.p_lease_id), error: null }
			: { data: null, error: null };
	});
});

describe("markMonthPaid", () => {
	it("records each lease's balance against its month charge, one lease after another", async () => {
		received.set(LEASE_2, 400);

		await expect(
			markPaid([
				{ leaseId: LEASE_1, balance: 1500 },
				{ leaseId: LEASE_2, balance: 1100 },
			]),
		).resolves.toEqual({ done: 2, failed: 0 });

		expect(mockFrom).toHaveBeenCalledWith("rent_receipts");
		expect(mockInsert.mock.calls.map(([row]) => row)).toEqual([
			{
				charge_id: CHARGE[LEASE_1],
				lease_id: LEASE_1,
				owner_user_id: OWNER,
				amount: 1500,
				method: "Zelle",
				received_date: "2026-12-14",
			},
			{
				charge_id: CHARGE[LEASE_2],
				lease_id: LEASE_2,
				owner_user_id: OWNER,
				amount: 1100,
				method: "Zelle",
				received_date: "2026-12-14",
			},
		]);
		expect(calls).toEqual([
			`get_lease_ledger ${LEASE_1}`,
			`receipt ${LEASE_1}`,
			`get_lease_ledger ${LEASE_2}`,
			`receipt ${LEASE_2}`,
		]);
	});

	it("counts a lease the database refuses and records the rest", async () => {
		mockInsert.mockResolvedValueOnce({ error: { message: "refused" } });

		await expect(
			markPaid([
				{ leaseId: LEASE_1, balance: 1500 },
				{ leaseId: LEASE_2, balance: 1500 },
				{ leaseId: LEASE_3, balance: 1500 },
			]),
		).resolves.toEqual({ done: 2, failed: 1 });
		expect(mockInsert).toHaveBeenCalledTimes(3);
	});

	it("never pays a lease whose balance changed since the owner confirmed it", async () => {
		// Paid in full, and paid in part, from another tab.
		received.set(LEASE_1, 1500);
		received.set(LEASE_2, 500);

		await expect(
			markPaid([
				{ leaseId: LEASE_1, balance: 1500 },
				{ leaseId: LEASE_2, balance: 1500 },
			]),
		).resolves.toEqual({ done: 0, failed: 2 });
		expect(mockInsert).not.toHaveBeenCalled();
	});

	it("has its own mutation key", () => {
		expect(rentLedgerBulkMutations.markMonthPaid().mutationKey).toEqual(
			mutationKeys.rentLedger.markMonthPaidBulk,
		);
	});
});

describe("startTracking", () => {
	const start = (leaseIds: string[]) => {
		const { mutationFn } = rentLedgerBulkMutations.startTracking();
		if (!mutationFn) throw new Error("no mutationFn");
		return mutationFn({ leaseIds, startDate: "2026-12-01" }, context);
	};

	it("starts each lease at $0 with neither optional answer", async () => {
		await expect(start([LEASE_1, LEASE_2])).resolves.toEqual({
			done: 2,
			failed: 0,
		});
		expect(mockRpc.mock.calls).toEqual(
			[LEASE_1, LEASE_2].map((leaseId) => [
				"start_lease_ledger",
				{
					p_lease_id: leaseId,
					p_start_date: "2026-12-01",
					p_opening_balance: 0,
				},
			]),
		);
	});

	it("counts a lease that can't be started and starts the rest", async () => {
		mockRpc.mockResolvedValueOnce({
			data: null,
			error: { message: "already started" },
		});
		await expect(start([LEASE_1, LEASE_2, LEASE_3])).resolves.toEqual({
			done: 2,
			failed: 1,
		});
		expect(mockRpc).toHaveBeenCalledTimes(3);
	});

	it("has its own mutation key", () => {
		expect(rentLedgerBulkMutations.startTracking().mutationKey).toEqual(
			mutationKeys.rentLedger.startTrackingBulk,
		);
	});
});
