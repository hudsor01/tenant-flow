/**
 * tenantQueries.count: every tenant the owner holds, lease or no lease, for
 * the dashboard's setup checklist (get_dashboard_data_v2's tenant total
 * counts only tenants on a lease). A head-only exact count, the soft-deleted
 * left out, under `lists()` so tenant writes refresh it.
 */
import { QueryClient } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createQueryChain } from "#test/mocks/supabase-query-mock";

const { mockFrom } = vi.hoisted(() => ({ mockFrom: vi.fn() }));

vi.mock("#lib/supabase/client", () => ({
	createClient: () => ({ from: mockFrom }),
}));

import { tenantQueries } from "../tenant-keys";

describe("tenantQueries.count", () => {
	beforeEach(() => mockFrom.mockReset());

	it("counts the owner's tenants with no rows fetched, the inactive left out", async () => {
		const chain = createQueryChain({ data: null, error: null, count: 7 });
		mockFrom.mockReturnValue(chain);

		const count = await new QueryClient().query(tenantQueries.count());

		expect(count).toBe(7);
		expect(mockFrom).toHaveBeenCalledWith("tenants");
		expect(chain.select).toHaveBeenCalledWith("id", {
			count: "exact",
			head: true,
		});
		expect(chain.neq).toHaveBeenCalledWith("status", "inactive");
	});

	it("reads a missing count as zero", async () => {
		mockFrom.mockReturnValue(
			createQueryChain({ data: null, error: null, count: null }),
		);

		expect(await new QueryClient().query(tenantQueries.count())).toBe(0);
	});

	it("throws a PostgREST error rather than reading it as no tenants", async () => {
		mockFrom.mockReturnValue(
			createQueryChain({
				data: null,
				error: { message: "boom", code: "500", details: "", hint: "" },
				count: null,
			}),
		);

		await expect(
			new QueryClient({
				defaultOptions: { queries: { retry: false } },
			}).query(tenantQueries.count()),
		).rejects.toBeDefined();
	});

	it("sits under lists(), so every tenant write's invalidation refreshes it", () => {
		expect(tenantQueries.count().queryKey.slice(0, 2)).toEqual(
			tenantQueries.lists(),
		);
	});
});
