/**
 * What the rent roll's two bulk runs report (fix list P3 UX-2, UX-3): the run
 * resolves with counts even when leases fail, so the one toast is the only
 * report of a partial failure. What they refresh is pinned with the single
 * writes, in rent-ledger-invalidation.test.tsx.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook } from "@testing-library/react";
import { createElement, type ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { toast, bulkFn } = vi.hoisted(() => ({
	toast: { success: vi.fn(), warning: vi.fn(), error: vi.fn() },
	bulkFn: vi.fn(),
}));

vi.mock("sonner", () => ({ toast }));
vi.mock("../query-keys/rent-ledger-bulk-mutation-options", () => ({
	rentLedgerBulkMutations: {
		markMonthPaid: () => ({ mutationFn: bulkFn }),
		startTracking: () => ({ mutationFn: bulkFn }),
	},
}));

import {
	useMarkMonthPaidBulkMutation,
	useStartTrackingBulkMutation,
} from "../use-rent-ledger";

const wrapper = ({ children }: { children: ReactNode }) =>
	createElement(QueryClientProvider, { client: new QueryClient() }, children);

const markPaid = () =>
	renderHook(() => useMarkMonthPaidBulkMutation(), {
		wrapper,
	}).result.current.mutateAsync({
		month: "2026-12",
		leases: [{ leaseId: "l1", balance: 1500 }],
		receivedDate: "2026-12-14",
		method: "Check",
	});

const start = () =>
	renderHook(() => useStartTrackingBulkMutation(), {
		wrapper,
	}).result.current.mutateAsync({ leaseIds: ["l1"], startDate: "2026-12-01" });

beforeEach(() => {
	vi.clearAllMocks();
});

describe.each([
	{
		name: "Mark paid",
		run: markPaid,
		clean: "2 marked paid",
		partial: "1 marked paid, 2 could not be",
	},
	{
		name: "Start tracking",
		run: start,
		clean: "Tracking started for 2 leases",
		partial: "Tracking started for 1 lease, 2 could not be started",
	},
])("$name", ({ run, clean, partial }) => {
	it("reports a clean run as one success", async () => {
		bulkFn.mockResolvedValue({ done: 2, failed: 0 });
		await run();
		expect(toast.success.mock.calls).toEqual([[clean]]);
		expect(toast.warning).not.toHaveBeenCalled();
	});

	it("reports a run that left leases out as a warning with both counts", async () => {
		bulkFn.mockResolvedValue({ done: 1, failed: 2 });
		await run();
		expect(toast.warning.mock.calls).toEqual([[partial]]);
		expect(toast.success).not.toHaveBeenCalled();
		expect(toast.error).not.toHaveBeenCalled();
	});
});
