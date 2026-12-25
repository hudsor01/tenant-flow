/**
 * What a deposit write refreshes (66.6 DEP-04): each kind of entry changes the
 * balance sheet, the income statement or the cash flow, so every entry
 * mutation marks a cached statement stale. The move-out day changes none.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";

vi.mock("#lib/supabase/client", () => ({
	createClient: () => ({
		rpc: () => Promise.resolve({ data: null, error: null }),
	}),
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import { financialKeys } from "../query-keys/financial-keys";
import {
	useDeductDepositMutation,
	useRecordDepositMutation,
	useReturnDepositMutation,
	useReverseDepositMutation,
	useSetMovedOutMutation,
} from "../use-deposits";

const LEASE = "8c1d5f3a-2b64-4a9e-b7c3-1e5d9f0a2b48";
const DAY = "2026-12-01";
const STATEMENT = financialKeys.balanceSheet(DAY, DAY);

async function staleAfter(write: () => () => Promise<unknown>) {
	const queryClient = new QueryClient();
	queryClient.setQueryData(STATEMENT, { status: "ledger-unavailable" });
	const { result } = renderHook(write, {
		wrapper: ({ children }: { children: ReactNode }) => (
			<QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
		),
	});
	await result.current();
	return queryClient.getQueryState(STATEMENT)?.isInvalidated;
}

describe("a deposit entry refreshes the financial statements", () => {
	it("when a deposit is recorded", async () => {
		const stale = await staleAfter(() => {
			const { mutateAsync } = useRecordDepositMutation(LEASE);
			return () =>
				mutateAsync({
					leaseId: LEASE,
					amount: 100,
					receivedDate: DAY,
					heldWhere: "",
				});
		});
		expect(stale).toBe(true);
	});

	it("when part of it is kept", async () => {
		const stale = await staleAfter(() => {
			const { mutateAsync } = useDeductDepositMutation(LEASE);
			return () =>
				mutateAsync({
					leaseId: LEASE,
					amount: 10,
					date: DAY,
					reason: "cleaning",
					description: "Oven",
					chargeId: null,
					roomId: null,
					expenseId: null,
				});
		});
		expect(stale).toBe(true);
	});

	it("when it is returned", async () => {
		const stale = await staleAfter(() => {
			const { mutateAsync } = useReturnDepositMutation(LEASE);
			return () =>
				mutateAsync({
					leaseId: LEASE,
					amount: 10,
					returnedOn: DAY,
					description: "",
					movedOutOn: DAY,
				});
		});
		expect(stale).toBe(true);
	});

	it("when an entry is reversed", async () => {
		const stale = await staleAfter(() => {
			const { mutateAsync } = useReverseDepositMutation(LEASE);
			return () => mutateAsync({ entryId: LEASE });
		});
		expect(stale).toBe(true);
	});

	it("but not when only the move-out day is saved", async () => {
		const stale = await staleAfter(() => {
			const { mutateAsync } = useSetMovedOutMutation(LEASE);
			return () => mutateAsync({ leaseId: LEASE, movedOutOn: DAY });
		});
		expect(stale).toBe(false);
	});
});
