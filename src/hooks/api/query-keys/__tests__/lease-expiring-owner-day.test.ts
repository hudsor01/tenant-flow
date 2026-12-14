/**
 * The dashboard's expiring-leases widget bounds `end_date`, a date column, by
 * the owner's local day (66.3.1). An instant would be cast to its UTC day:
 * at 23:30 CST on Dec 1 that is Dec 2, and a lease ending Dec 1 dropped off.
 */
import { QueryClient } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createQueryChain } from "#test/mocks/supabase-query-mock";

const { mockFrom } = vi.hoisted(() => ({ mockFrom: vi.fn() }));

vi.mock("#lib/supabase/client", () => ({
	createClient: () => ({ from: mockFrom }),
}));

import { leaseQueries } from "../lease-keys";

describe("leaseQueries.expiringEnriched on the owner's day", () => {
	beforeEach(() => {
		mockFrom.mockReset();
	});

	it("keys on the day and bounds end_date from it, not from the UTC instant", async () => {
		const chain = createQueryChain({ data: [], error: null });
		mockFrom.mockReturnValue(chain);

		const options = leaseQueries.expiringEnriched("2026-12-01");
		expect(options.queryKey.at(-1)).toBe("2026-12-01");

		await new QueryClient().query(options);

		expect(mockFrom).toHaveBeenCalledWith("leases");
		expect(chain.gte).toHaveBeenCalledWith("end_date", "2026-12-01");
		expect(chain.lte).toHaveBeenCalledWith("end_date", "2027-01-30");
	});

	it("refuses a day that is not a calendar date", async () => {
		mockFrom.mockReturnValue(createQueryChain({ data: [], error: null }));
		await expect(
			new QueryClient().query(leaseQueries.expiringEnriched("2026-02-30")),
		).rejects.toMatchObject({
			message: expect.stringContaining("Invalid owner day"),
		});
	});
});
