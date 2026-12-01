/**
 * The query a lease's timeline reads (FIX-02): its lifecycle changes, the
 * activity rows log_lease_lifecycle_activity() writes (migration
 * *_lease_lifecycle_activity), keyed under the lease's detail so every
 * detail invalidation refreshes it.
 */
import { QueryClient } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createQueryChain } from "#test/mocks/supabase-query-mock";

const { mockFrom, mockHandlePostgrestError } = vi.hoisted(() => ({
	mockFrom: vi.fn(),
	mockHandlePostgrestError: vi.fn((error: unknown): never => {
		throw error;
	}),
}));
vi.mock("#lib/supabase/client", () => ({
	createClient: () => ({ from: mockFrom }),
}));
vi.mock("#lib/postgrest-error-handler", () => ({
	handlePostgrestError: mockHandlePostgrestError,
}));

import { LEASE_LIFECYCLE_TITLES } from "../lease-history-mapper";
import { leaseQueries } from "../lease-keys";

function strictClient(): QueryClient {
	return new QueryClient({ defaultOptions: { queries: { retry: false } } });
}

describe("leaseQueries.history", () => {
	beforeEach(() => {
		mockFrom.mockReset();
		mockHandlePostgrestError.mockClear();
	});

	it("reads one lease's lifecycle rows, newest first and capped", async () => {
		const chain = createQueryChain({
			data: [
				{
					id: "a2",
					title: "Lease renewed",
					created_at: "2026-11-29T15:00:00Z",
				},
				{
					id: "a1",
					title: "Lease activated",
					created_at: "2026-11-01T10:00:00Z",
				},
			],
			error: null,
		});
		mockFrom.mockReturnValue(chain);

		const rows = await new QueryClient().query(leaseQueries.history("lease-1"));

		expect(mockFrom).toHaveBeenCalledWith("activity");
		expect(chain.select).toHaveBeenCalledWith("id, title, created_at");
		expect(chain.eq).toHaveBeenCalledWith("entity_type", "lease");
		expect(chain.eq).toHaveBeenCalledWith("entity_id", "lease-1");
		expect(chain.in).toHaveBeenCalledWith("title", [...LEASE_LIFECYCLE_TITLES]);
		expect(chain.not).toHaveBeenCalledWith("created_at", "is", null);
		expect(chain.order).toHaveBeenCalledWith("created_at", {
			ascending: false,
		});
		expect(chain.limit).toHaveBeenCalledWith(100);
		expect(rows).toEqual([
			{ id: "a2", title: "Lease renewed", created_at: "2026-11-29T15:00:00Z" },
			{
				id: "a1",
				title: "Lease activated",
				created_at: "2026-11-01T10:00:00Z",
			},
		]);
	});

	it("excludes the create's 'Lease created' row by reading only the lifecycle titles", () => {
		expect(LEASE_LIFECYCLE_TITLES).toEqual([
			"Lease renewed",
			"Lease terminated",
			"Lease expired",
			"Lease ended",
			"Lease activated",
			"Signature request cancelled",
			"Lease end date changed",
			"Lease status changed",
		]);
		expect(LEASE_LIFECYCLE_TITLES).not.toContain("Lease created");
	});

	it("keys under the lease's detail so every detail invalidation refreshes it", () => {
		const key = leaseQueries.history("lease-1").queryKey;
		expect(key).toEqual([...leaseQueries.details(), "lease-1", "history"]);
		const detailKey = leaseQueries.detail("lease-1").queryKey;
		expect(key.slice(0, detailKey.length)).toEqual([...detailKey]);
	});

	it("is disabled without a lease id", () => {
		expect(leaseQueries.history("").enabled).toBe(false);
	});

	it("is disabled for a route param that is not a UUID", () => {
		expect(leaseQueries.history("not-a-uuid").enabled).toBe(false);
		expect(
			leaseQueries.history("740fc428-0f55-4542-a8e5-8b215962b6af").enabled,
		).toBe(true);
	});

	it.each([
		[
			"without its time",
			{ id: "a1", title: "Lease renewed", created_at: null },
		],
		[
			"with a non-string id",
			{ id: 7, title: "Lease renewed", created_at: "x" },
		],
		[
			"with a title outside the lifecycle set",
			{ id: "a1", title: "Lease created", created_at: "2026-11-01T10:00:00Z" },
		],
		["that is not an object", null],
	])("rejects a row %s", async (_label, row) => {
		mockFrom.mockReturnValue(createQueryChain({ data: [row], error: null }));
		await expect(
			strictClient().query(leaseQueries.history("lease-1")),
		).rejects.toMatchObject({
			message: expect.stringContaining("mapLeaseLifecycleActivityRow"),
		});
	});

	it("routes a PostgREST error through handlePostgrestError", async () => {
		const error = {
			message: "permission denied",
			code: "42501",
			details: "",
			hint: "",
		};
		mockFrom.mockReturnValue(createQueryChain({ data: null, error }));
		await expect(
			strictClient().query(leaseQueries.history("lease-1")),
		).rejects.toMatchObject({ message: "permission denied" });
		expect(mockHandlePostgrestError).toHaveBeenCalledWith(error, "activity");
	});
});
