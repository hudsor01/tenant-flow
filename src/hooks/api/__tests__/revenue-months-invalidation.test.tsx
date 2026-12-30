/**
 * A write that changes a month's scheduled rent or occupancy refreshes every
 * reader of get_revenue_trends_optimized (fix list P0-3, verdict M4) and of
 * get_occupancy_trends_optimized (its sibling). Each month counts the leases
 * running on its last day, on units that are not soft-deleted, a terminated
 * lease included: deleting a unit, or any write to a counted lease, moves
 * the Analytics Overview chart and margin, the Financial page, the Executive
 * Monthly Report, the properties insights' occupancy chart and the occupancy
 * report, not only the Dashboard. Each factory's mutationFn is a no-op; the
 * five readers' keys and an unrelated control key are seeded.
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
					mutationFn: async () => ({ id: "row-1" }),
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

vi.mock("../query-keys/unit-keys", async (importOriginal) => {
	const actual =
		await importOriginal<typeof import("../query-keys/unit-keys")>();
	return { ...actual, unitMutations: noOpFactories(actual.unitMutations) };
});

import { blogQueries } from "../query-keys/blog-keys";
import { financialQueries } from "../query-keys/financial-keys";
import { reportAnalyticsQueries } from "../query-keys/report-analytics-keys";
import { reportQueries } from "../query-keys/report-keys";
import { analyticsQueries } from "../use-analytics";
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
	useSignLeaseAsOwnerMutation,
} from "../use-lease-signature-mutations";
import { useDeleteUnitMutation } from "../use-unit";

const TODAY = "2026-12-20";
const READERS: ReadonlyArray<readonly [string, readonly unknown[]]> = [
	["the Financial page", analyticsQueries.financialPageData(TODAY).queryKey],
	["the Analytics Overview", analyticsQueries.overviewPageData(TODAY).queryKey],
	[
		"the Executive Monthly Report",
		reportQueries.monthlyRevenue(12, TODAY).queryKey,
	],
	[
		"the properties insights' occupancy chart",
		analyticsQueries.occupancyPageData(TODAY).queryKey,
	],
	[
		"the occupancy report",
		reportAnalyticsQueries.occupancyMetrics(TODAY).queryKey,
	],
];
const CONTROL_KEY = blogQueries.reviewQueue().queryKey;

function setup() {
	const queryClient = new QueryClient({
		defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
	});
	for (const [, key] of READERS) queryClient.setQueryData(key, { seeded: 1 });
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
		name: "delete unit",
		run: (wrapper) =>
			renderHook(() => useDeleteUnitMutation(), {
				wrapper,
			}).result.current.mutateAsync("unit-1"),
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
		name: "create lease",
		run: (wrapper) =>
			renderHook(() => useCreateLeaseMutation(), {
				wrapper,
			}).result.current.mutateAsync({} as never),
	},
	{
		name: "edit lease",
		run: (wrapper) =>
			renderHook(() => useUpdateLeaseMutation(), {
				wrapper,
			}).result.current.mutateAsync({ id: "lease-1", data: {} }),
	},
	{
		name: "delete lease",
		run: (wrapper) =>
			renderHook(() => useDeleteLeaseMutation(), {
				wrapper,
			}).result.current.mutateAsync("lease-1"),
	},
	{
		name: "signed on paper",
		run: (wrapper) =>
			renderHook(() => useMarkSignedOnPaperMutation(), {
				wrapper,
			}).result.current.mutateAsync("lease-1"),
	},
	{
		name: "signed on paper, in bulk",
		run: (wrapper) =>
			renderHook(() => useMarkSignedOnPaperBulkMutation(), {
				wrapper,
			}).result.current.mutateAsync(["lease-1"]),
	},
	{
		name: "owner signs",
		run: (wrapper) =>
			renderHook(() => useSignLeaseAsOwnerMutation(), {
				wrapper,
			}).result.current.mutateAsync("lease-1" as never),
	},
];

describe("a write that moves a month's scheduled rent or occupancy refreshes its readers", () => {
	it.each(CASES.map((c) => [c.name, c] as const))("%s", async (_name, c) => {
		const { queryClient, wrapper } = setup();
		await c.run(wrapper);
		for (const [reader, key] of READERS) {
			expect(isStale(queryClient, key), reader).toBe(true);
		}
		expect(isStale(queryClient, CONTROL_KEY)).toBe(false);
	});

	// Neither side of a cancelled request (pending, draft) is counted.
	it("a cancelled signature request leaves them alone (negative control)", async () => {
		const { queryClient, wrapper } = setup();
		await renderHook(() => useCancelSignatureRequestMutation(), {
			wrapper,
		}).result.current.mutateAsync("lease-1" as never);
		for (const [reader, key] of READERS) {
			expect(isStale(queryClient, key), reader).toBe(false);
		}
	});

	it("deleting a lease refreshes the financial statements", async () => {
		const { queryClient, wrapper } = setup();
		const statement = financialQueries.balanceSheet(TODAY, TODAY).queryKey;
		queryClient.setQueryData<unknown>(statement, { seeded: 1 });
		await renderHook(() => useDeleteLeaseMutation(), {
			wrapper,
		}).result.current.mutateAsync("lease-1");
		expect(isStale(queryClient, statement)).toBe(true);
	});
});
