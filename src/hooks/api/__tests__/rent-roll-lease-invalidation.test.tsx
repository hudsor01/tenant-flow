/**
 * Every lease write that can change what the monthly rent roll shows refreshes
 * it (66.5-16, UI-SPEC S1 "Data freshness"). The roll lists leases that are
 * neither draft, pending nor deleted, for the month their dates cover, with
 * their rent and tenant: creating, editing, activating (on paper or by the
 * owner's signature), terminating, renewing or deleting a lease moves it, and
 * `rentRollKeys.all` sits under no other key a lease write invalidates. Each
 * factory's mutationFn is a no-op; a roll key and an unrelated control key are
 * seeded.
 */

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { createElement } from "react";
import { describe, expect, it, vi } from "vitest";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const { noOpFactories } = vi.hoisted(() => ({
	noOpFactories: <T extends Record<string, unknown>>(actual: T): T =>
		Object.fromEntries(
			Object.keys(actual).map((name) => [
				name,
				() => ({
					mutationKey: ["test", name],
					mutationFn: async () => ({ id: "lease-1" }),
				}),
			]),
		) as T,
}));

vi.mock("../query-keys/lease-mutation-options", async (importOriginal) => {
	const actual =
		await importOriginal<
			typeof import("../query-keys/lease-mutation-options")
		>();
	return { ...actual, leaseMutations: noOpFactories(actual.leaseMutations) };
});

import { blogQueries } from "../query-keys/blog-keys";
import { rentLedgerKeys } from "../query-keys/rent-ledger-keys";
import { rentRollQueries } from "../query-keys/rent-roll-keys";
import {
	useRenewLeaseMutation,
	useTerminateLeaseMutation,
} from "../use-lease-lifecycle-mutations";
import {
	useCreateLeaseMutation,
	useDeleteLeaseMutation,
	useMarkSignedOnPaperBulkMutation,
	useMarkSignedOnPaperMutation,
	useUpdateLeaseMutation,
} from "../use-lease-mutations";
import { useSignLeaseAsOwnerMutation } from "../use-lease-signature-mutations";

const ROLL_KEY: readonly unknown[] = rentRollQueries.month(
	"2026-12",
	"2026-12-14",
).queryKey;
const CONTROL_KEY = blogQueries.reviewQueue().queryKey;

function setup() {
	const queryClient = new QueryClient({
		defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
	});
	queryClient.setQueryData(ROLL_KEY, { seeded: 1 });
	queryClient.setQueryData(CONTROL_KEY, []);
	const wrapper = ({ children }: { children: ReactNode }) =>
		createElement(QueryClientProvider, { client: queryClient }, children);
	return { queryClient, wrapper };
}

const isStale = (client: QueryClient, key: readonly unknown[]) =>
	client.getQueryState(key)?.isInvalidated ?? false;

const CASES: ReadonlyArray<{
	name: string;
	run: (wrapper: (p: { children: ReactNode }) => ReactNode) => Promise<unknown>;
}> = [
	{
		name: "create lease",
		run: (wrapper) =>
			renderHook(() => useCreateLeaseMutation(), {
				wrapper,
			}).result.current.mutateAsync({} as never),
	},
	{
		name: "update lease",
		run: (wrapper) =>
			renderHook(() => useUpdateLeaseMutation(), {
				wrapper,
			}).result.current.mutateAsync({ id: "lease-1", data: {} }),
	},
	{
		name: "signed on paper",
		run: (wrapper) =>
			renderHook(() => useMarkSignedOnPaperMutation(), {
				wrapper,
			}).result.current.mutateAsync("lease-1"),
	},
	{
		name: "mark signed, several leases (the leases table's selection bar)",
		run: (wrapper) =>
			renderHook(() => useMarkSignedOnPaperBulkMutation(), {
				wrapper,
			}).result.current.mutateAsync(["lease-1", "lease-2"]),
	},
	{
		name: "owner signs (the second signature activates the lease)",
		run: (wrapper) =>
			renderHook(() => useSignLeaseAsOwnerMutation(), {
				wrapper,
			}).result.current.mutateAsync("lease-1" as never),
	},
	{
		name: "terminate lease",
		run: (wrapper) =>
			renderHook(() => useTerminateLeaseMutation(), {
				wrapper,
			}).result.current.mutateAsync("lease-1"),
	},
	{
		name: "renew lease",
		run: (wrapper) =>
			renderHook(() => useRenewLeaseMutation(), {
				wrapper,
			}).result.current.mutateAsync({
				id: "lease-1",
				data: { end_date: "2027-12-31" },
			}),
	},
	{
		name: "delete lease",
		run: (wrapper) =>
			renderHook(() => useDeleteLeaseMutation(), {
				wrapper,
			}).result.current.mutateAsync("lease-1"),
	},
];

describe("a lease edit refreshes the lease's ledger", () => {
	// The grace period decides which lines are late; the Ledger tab's late
	// count gates Send late notice, so it must not keep the old answer.
	it("marks the lease's ledger summary and entries stale, not another lease's", async () => {
		const { queryClient, wrapper } = setup();
		const summary = rentLedgerKeys.summary("lease-1", "2026-12-14");
		const entries = rentLedgerKeys.entries("lease-1");
		const other = rentLedgerKeys.summary("lease-2", "2026-12-14");
		for (const key of [summary, entries, other]) {
			queryClient.setQueryData(key, { seeded: 1 });
		}
		await renderHook(() => useUpdateLeaseMutation(), {
			wrapper,
		}).result.current.mutateAsync({ id: "lease-1", data: {} });
		expect(isStale(queryClient, summary)).toBe(true);
		expect(isStale(queryClient, entries)).toBe(true);
		expect(isStale(queryClient, other)).toBe(false);
	});
});

describe("a lease write refreshes the rent roll", () => {
	it.each(CASES)("$name", async ({ run }) => {
		const { queryClient, wrapper } = setup();
		await run(wrapper);
		expect(isStale(queryClient, ROLL_KEY)).toBe(true);
		expect(isStale(queryClient, CONTROL_KEY)).toBe(false);
	});
});
