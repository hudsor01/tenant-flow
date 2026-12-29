/**
 * Every write that can move a lease into or out of the dashboard's ending-soon
 * window, or rename what that card prints, refreshes both ending-soon queries
 * (dashboard audit F1). Neither sits under leaseQueries.lists(), so a hook
 * that invalidated lists() alone left the Needs attention count and the
 * expiring card stale until staleTime. Each factory's mutationFn is a no-op;
 * the two ending-soon keys and an unrelated control key are seeded.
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
vi.mock("../query-keys/tenant-mutation-options", async (importOriginal) => {
	const actual =
		await importOriginal<
			typeof import("../query-keys/tenant-mutation-options")
		>();
	return { ...actual, tenantMutations: noOpFactories(actual.tenantMutations) };
});
vi.mock("../query-keys/unit-keys", async (importOriginal) => {
	const actual =
		await importOriginal<typeof import("../query-keys/unit-keys")>();
	return { ...actual, unitMutations: noOpFactories(actual.unitMutations) };
});

import { leaseQueries } from "../query-keys/lease-keys";
import { maintenanceQueries } from "../query-keys/maintenance-keys";
import { tenantQueries } from "../query-keys/tenant-keys";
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
import {
	useCancelSignatureRequestMutation,
	useResendSignatureRequestMutation,
	useSendLeaseForSignatureMutation,
	useSignLeaseAsOwnerMutation,
} from "../use-lease-signature-mutations";
import {
	useDeleteTenantMutation,
	useUpdateTenantMutation,
} from "../use-tenant-mutations";
import { useDeleteUnitMutation, useUpdateUnitMutation } from "../use-unit";

const TODAY = "2026-12-12";
const COUNT_KEY = leaseQueries.expiringCount(TODAY).queryKey;
const LIST_KEY = leaseQueries.expiringEnriched(TODAY).queryKey;
const TENANT_PAGE_KEY = tenantQueries.withLease("tenant-1").queryKey;
const CONTROL_KEY = maintenanceQueries.stats().queryKey;

function setup() {
	const queryClient = new QueryClient({
		defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
	});
	queryClient.setQueryData(COUNT_KEY, 2);
	queryClient.setQueryData(LIST_KEY, []);
	queryClient.setQueryData<unknown>(TENANT_PAGE_KEY, { id: "tenant-1" });
	queryClient.setQueryData(CONTROL_KEY, {
		open: 0,
		assigned: 0,
		in_progress: 0,
		needs_reassignment: 0,
		completed: 0,
		completed_this_month: 0,
		cancelled: 0,
		on_hold: 0,
		urgent: 0,
		total: 0,
	});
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
		name: "send for signature",
		run: (wrapper) =>
			renderHook(() => useSendLeaseForSignatureMutation(), {
				wrapper,
			}).result.current.mutateAsync({ leaseId: "lease-1" } as never),
	},
	{
		name: "owner signs",
		run: (wrapper) =>
			renderHook(() => useSignLeaseAsOwnerMutation(), {
				wrapper,
			}).result.current.mutateAsync("lease-1" as never),
	},
	{
		name: "cancel signature request",
		run: (wrapper) =>
			renderHook(() => useCancelSignatureRequestMutation(), {
				wrapper,
			}).result.current.mutateAsync("lease-1" as never),
	},
	{
		name: "resend signature request",
		run: (wrapper) =>
			renderHook(() => useResendSignatureRequestMutation(), {
				wrapper,
			}).result.current.mutateAsync({ leaseId: "lease-1" } as never),
	},
	{
		name: "update tenant (the card prints the name)",
		run: (wrapper) =>
			renderHook(() => useUpdateTenantMutation(), {
				wrapper,
			}).result.current.mutateAsync({ id: "tenant-1", data: {} }),
	},
	{
		name: "delete tenant",
		run: (wrapper) =>
			renderHook(() => useDeleteTenantMutation(), {
				wrapper,
			}).result.current.mutateAsync("tenant-1"),
	},
	{
		name: "update unit (the card prints the label)",
		run: (wrapper) =>
			renderHook(() => useUpdateUnitMutation(), {
				wrapper,
			}).result.current.mutateAsync({ id: "unit-1", data: {} } as never),
	},
	{
		name: "delete unit",
		run: (wrapper) =>
			renderHook(() => useDeleteUnitMutation(), {
				wrapper,
			}).result.current.mutateAsync("unit-1"),
	},
];

describe("ending-soon invalidation (dashboard audit F1)", () => {
	it.each(CASES)(
		"$name refreshes the ending-soon count and list",
		async ({ run }) => {
			const { queryClient, wrapper } = setup();
			await run(wrapper);

			expect(isStale(queryClient, COUNT_KEY)).toBe(true);
			expect(isStale(queryClient, LIST_KEY)).toBe(true);
		},
	);

	it("leaves an unrelated query alone (negative control)", async () => {
		const { queryClient, wrapper } = setup();
		await CASES[0]?.run(wrapper);

		expect(isStale(queryClient, CONTROL_KEY)).toBe(false);
	});

	it("puts both ending-soon queries under one prefix", () => {
		const prefix = leaseQueries.expiring();
		expect(COUNT_KEY.slice(0, prefix.length)).toEqual([...prefix]);
		expect(LIST_KEY.slice(0, prefix.length)).toEqual([...prefix]);
	});
});

/**
 * The tenant page reads `withLease(id)`, which sits beside `lists()`, not under
 * it: a lease write that refreshed only the lists left the page showing the old
 * lease until staleTime (v10.0 audit).
 */
const LEASE_WRITES = [
	// Resending the request changes nothing the tenant page shows.
	...CASES.filter(({ name }) => !/tenant|unit|resend/.test(name)),
	{
		name: "delete lease",
		run: (wrapper: (p: { children: ReactNode }) => ReactNode) =>
			renderHook(() => useDeleteLeaseMutation(), {
				wrapper,
			}).result.current.mutateAsync("lease-1"),
	},
	{
		name: "signed on paper, in bulk",
		run: (wrapper: (p: { children: ReactNode }) => ReactNode) =>
			renderHook(() => useMarkSignedOnPaperBulkMutation(), {
				wrapper,
			}).result.current.mutateAsync(["lease-1"]),
	},
];

describe("a lease write refreshes the tenant page", () => {
	it("covers every write that changes a lease", () => {
		expect(LEASE_WRITES).toHaveLength(10);
	});

	it.each(LEASE_WRITES)("$name", async ({ run }) => {
		const { queryClient, wrapper } = setup();
		await run(wrapper);
		expect(isStale(queryClient, TENANT_PAGE_KEY)).toBe(true);
	});
});
