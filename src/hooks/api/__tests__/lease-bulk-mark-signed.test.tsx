/**
 * The leases table's bulk "Mark signed" hook (P1-9, 2026-12-21): what it
 * reports and what it refreshes. The run resolves with counts even when
 * leases fail, so the toast is the only report of a partial failure; and it
 * refreshes what the single "Signed on paper" refreshes, with each lease's
 * own detail.
 */

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { createElement } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { toastSuccess, toastWarning, toastError, bulkFn } = vi.hoisted(() => ({
	toastSuccess: vi.fn(),
	toastWarning: vi.fn(),
	toastError: vi.fn(),
	bulkFn: vi.fn(),
}));

vi.mock("sonner", () => ({
	toast: { success: toastSuccess, warning: toastWarning, error: toastError },
}));

vi.mock("../query-keys/lease-mutation-options", async (importOriginal) => {
	const actual =
		await importOriginal<
			typeof import("../query-keys/lease-mutation-options")
		>();
	return {
		...actual,
		leaseMutations: {
			...actual.leaseMutations,
			markSignedOnPaperBulk: () => ({
				mutationKey: ["test", "markSignedOnPaperBulk"],
				mutationFn: bulkFn,
			}),
		},
	};
});

import { blogQueries } from "../query-keys/blog-keys";
import { leaseQueries } from "../query-keys/lease-keys";
import { ownerDashboardKeys } from "../query-keys/owner-dashboard-keys";
import { rentRollKeys } from "../query-keys/rent-roll-keys";
import { tenantQueries } from "../query-keys/tenant-keys";
import { unitQueries } from "../query-keys/unit-keys";
import { useMarkSignedOnPaperBulkMutation } from "../use-lease-mutations";

const REFRESHED: ReadonlyArray<readonly [string, readonly unknown[]]> = [
	["the leases lists", [...leaseQueries.lists(), { limit: 1000 }]],
	["the expiring leases", leaseQueries.expiring()],
	["the first lease's detail", leaseQueries.detail("lease-1").queryKey],
	["the second lease's detail", leaseQueries.detail("lease-2").queryKey],
	["the tenants lists", [...tenantQueries.lists(), {}]],
	["the units", [...unitQueries.all(), "list"]],
	["the dashboard", [...ownerDashboardKeys.all, "stats"]],
	["the rent roll", [...rentRollKeys.all, "2026-12"]],
];
const OTHER_DETAIL: readonly unknown[] =
	leaseQueries.detail("lease-9").queryKey;
const CONTROL_KEY = blogQueries.reviewQueue().queryKey;

function setup() {
	const queryClient = new QueryClient({
		defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
	});
	for (const [, key] of REFRESHED) queryClient.setQueryData(key, { seeded: 1 });
	queryClient.setQueryData(OTHER_DETAIL, { seeded: 1 });
	queryClient.setQueryData(CONTROL_KEY, []);
	const wrapper = ({ children }: { children: ReactNode }) =>
		createElement(QueryClientProvider, { client: queryClient }, children);
	return { queryClient, wrapper };
}

const isStale = (client: QueryClient, key: readonly unknown[]) =>
	client.getQueryState(key)?.isInvalidated ?? false;

const run = (wrapper: (p: { children: ReactNode }) => ReactNode) =>
	renderHook(() => useMarkSignedOnPaperBulkMutation(), {
		wrapper,
	}).result.current.mutateAsync(["lease-1", "lease-2"]);

describe("useMarkSignedOnPaperBulkMutation", () => {
	beforeEach(() => {
		toastSuccess.mockReset();
		toastWarning.mockReset();
		toastError.mockReset();
		bulkFn.mockReset();
	});

	it("reports a clean run as a success", async () => {
		bulkFn.mockResolvedValue({ activated: 2, failed: 0 });
		const { wrapper } = setup();
		await run(wrapper);
		expect(toastSuccess).toHaveBeenCalledTimes(1);
		expect(toastSuccess).toHaveBeenCalledWith("2 marked signed");
		expect(toastWarning).not.toHaveBeenCalled();
	});

	it("reports a partial failure as a warning with both counts, never as a success", async () => {
		bulkFn.mockResolvedValue({ activated: 1, failed: 1 });
		const { wrapper } = setup();
		await run(wrapper);
		expect(toastWarning).toHaveBeenCalledTimes(1);
		expect(toastWarning).toHaveBeenCalledWith(
			"1 marked signed, 1 could not be",
		);
		expect(toastSuccess).not.toHaveBeenCalled();
		expect(toastError).not.toHaveBeenCalled();
	});

	it("reports a run in which no lease could be marked as a warning", async () => {
		bulkFn.mockResolvedValue({ activated: 0, failed: 2 });
		const { wrapper } = setup();
		await run(wrapper);
		expect(toastWarning).toHaveBeenCalledWith(
			"0 marked signed, 2 could not be",
		);
		expect(toastSuccess).not.toHaveBeenCalled();
	});

	it.each(REFRESHED)("refreshes %s", async (_name, key) => {
		bulkFn.mockResolvedValue({ activated: 1, failed: 1 });
		const { queryClient, wrapper } = setup();
		await run(wrapper);
		expect(isStale(queryClient, key)).toBe(true);
	});

	it("leaves another lease's detail and unrelated data alone", async () => {
		bulkFn.mockResolvedValue({ activated: 2, failed: 0 });
		const { queryClient, wrapper } = setup();
		await run(wrapper);
		expect(isStale(queryClient, OTHER_DETAIL)).toBe(false);
		expect(isStale(queryClient, CONTROL_KEY)).toBe(false);
	});
});
