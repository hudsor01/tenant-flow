/**
 * leaseQueries.expiringCount: the whole window's count, so the dashboard
 * never reads "5 leases expiring" off a list that stops at five rows.
 */
import { QueryClient } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createQueryChain } from "#test/mocks/supabase-query-mock";

const { mockFrom } = vi.hoisted(() => ({ mockFrom: vi.fn() }));

vi.mock("#lib/supabase/client", () => ({
	createClient: () => ({ from: mockFrom }),
}));

import { EXPIRING_LEASE_WINDOW_DAYS, leaseQueries } from "../lease-keys";

describe("leaseQueries.expiringCount", () => {
	beforeEach(() => mockFrom.mockReset());

	it("counts active leases ending in the window, with no rows fetched", async () => {
		const chain = createQueryChain({ data: null, error: null, count: 8 });
		mockFrom.mockReturnValue(chain);

		const options = leaseQueries.expiringCount("2026-12-01");
		expect(options.queryKey).toEqual(
			expect.arrayContaining(["expiring", "count", EXPIRING_LEASE_WINDOW_DAYS]),
		);
		const count = await new QueryClient().query(options);

		expect(count).toBe(8);
		expect(chain.select).toHaveBeenCalledWith(
			"id, units:unit_id!inner(status, properties:property_id!inner(status))",
			{ count: "exact", head: true },
		);
		expect(chain.eq).toHaveBeenCalledWith("lease_status", "active");
		// A lease on a deleted unit or property is not counted (QA 2026-12-13).
		expect(chain.neq).toHaveBeenCalledWith("units.status", "inactive");
		expect(chain.neq).toHaveBeenCalledWith(
			"units.properties.status",
			"inactive",
		);
		expect(chain.gte).toHaveBeenCalledWith("end_date", "2026-12-01");
		expect(chain.lte).toHaveBeenCalledWith("end_date", "2027-01-30");
	});

	it("uses the window the expiring list uses", () => {
		expect(leaseQueries.expiringEnriched("2026-12-01").queryKey).toContain(
			EXPIRING_LEASE_WINDOW_DAYS,
		);
	});

	it("lists only leases on live units and properties", async () => {
		const chain = createQueryChain({ data: [], error: null });
		mockFrom.mockReturnValue(chain);

		await new QueryClient().query(leaseQueries.expiringEnriched("2026-12-01"));

		const selected = String(chain.select?.mock.calls[0]?.[0] ?? "");
		expect(selected).toMatch(/units:unit_id!inner \(/);
		expect(selected).toMatch(/properties:property_id!inner \(name, status\)/);
		expect(chain.neq).toHaveBeenCalledWith("units.status", "inactive");
		expect(chain.neq).toHaveBeenCalledWith(
			"units.properties.status",
			"inactive",
		);
	});
});

/**
 * Fix list P1-5: the application links list offers the units whose active
 * lease ends inside the same window, beside the vacant ones.
 */
describe("leaseQueries.endingSoonUnitIds", () => {
	beforeEach(() => mockFrom.mockReset());

	it("returns the units of active leases ending in the window, by day", async () => {
		const chain = createQueryChain({
			data: [{ unit_id: "unit-a" }, { unit_id: "unit-b" }],
			error: null,
		});
		mockFrom.mockReturnValue(chain);

		const options = leaseQueries.endingSoonUnitIds("2026-12-20");
		// Under expiring(), so a lease write refreshes it with the dashboard's.
		expect(options.queryKey.slice(0, 2)).toEqual(leaseQueries.expiring());
		expect(options.queryKey).toEqual([
			"leases",
			"expiring",
			"unit-ids",
			EXPIRING_LEASE_WINDOW_DAYS,
			"2026-12-20",
		]);
		const unitIds = await new QueryClient().query(options);

		expect(unitIds).toEqual(["unit-a", "unit-b"]);
		expect(mockFrom).toHaveBeenCalledWith("leases");
		expect(chain.select).toHaveBeenCalledWith("unit_id");
		expect(chain.eq).toHaveBeenCalledWith("lease_status", "active");
		// Date-only bounds, the owner's day through 60 days on: never an
		// instant, which the date column would read as its UTC day.
		expect(chain.gte).toHaveBeenCalledWith("end_date", "2026-12-20");
		expect(chain.lte).toHaveBeenCalledWith("end_date", "2027-02-18");
		expect(chain.limit).toHaveBeenCalledWith(1000);
	});

	it("rejects a day that is not a date", async () => {
		await expect(
			new QueryClient({
				defaultOptions: { queries: { retry: false } },
			}).query(leaseQueries.endingSoonUnitIds("not-a-day")),
		).rejects.toMatchObject({
			message: expect.stringContaining("Invalid owner day"),
		});
	});
});
