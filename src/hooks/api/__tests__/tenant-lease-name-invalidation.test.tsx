/**
 * A tenant rename or delete refreshes every lease reader that prints the
 * tenant's name: the lease list (LEASE_LIST_SELECT embeds the primary
 * tenant), the lease detail, the palette's lease search, and the ending-soon
 * card. Invalidating leaseQueries.expiring() alone left the list, detail and
 * search showing the old name until staleTime. The tenant mutationFns are
 * no-ops; the lease keys and an unrelated control key are seeded.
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
					mutationFn: async () => ({ id: "tenant-1" }),
				}),
			]),
		) as T,
}));

vi.mock("../query-keys/tenant-mutation-options", async (importOriginal) => {
	const actual =
		await importOriginal<
			typeof import("../query-keys/tenant-mutation-options")
		>();
	return { ...actual, tenantMutations: noOpFactories(actual.tenantMutations) };
});

import { leaseQueries } from "../query-keys/lease-keys";
import { maintenanceQueries } from "../query-keys/maintenance-keys";
import {
	useDeleteTenantMutation,
	useUpdateTenantMutation,
} from "../use-tenant-mutations";

const LEASE_READERS = {
	list: [...leaseQueries.lists(), { page: 1 }],
	detail: leaseQueries.detail("lease-1").queryKey,
	search: leaseQueries.search("smith").queryKey,
} as const;
const CONTROL_KEY = maintenanceQueries.stats().queryKey;

function setup() {
	const queryClient = new QueryClient({
		defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
	});
	for (const key of Object.values(LEASE_READERS)) {
		queryClient.setQueryData(key, { seeded: true });
	}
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

describe("tenant writes refresh the lease readers that print the name", () => {
	it.each(Object.entries(LEASE_READERS))(
		"a tenant rename marks the lease %s stale",
		async (_reader, key) => {
			const { queryClient, wrapper } = setup();
			await renderHook(() => useUpdateTenantMutation(), {
				wrapper,
			}).result.current.mutateAsync({
				id: "tenant-1",
				data: { first_name: "Renamed" },
			});
			expect(isStale(queryClient, key)).toBe(true);
		},
	);

	it.each(Object.entries(LEASE_READERS))(
		"a tenant delete marks the lease %s stale",
		async (_reader, key) => {
			const { queryClient, wrapper } = setup();
			await renderHook(() => useDeleteTenantMutation(), {
				wrapper,
			}).result.current.mutateAsync("tenant-1");
			expect(isStale(queryClient, key)).toBe(true);
		},
	);

	it("leaves an unrelated query alone (negative control)", async () => {
		const { queryClient, wrapper } = setup();
		await renderHook(() => useUpdateTenantMutation(), {
			wrapper,
		}).result.current.mutateAsync({ id: "tenant-1", data: {} });
		expect(isStale(queryClient, CONTROL_KEY)).toBe(false);
	});
});
