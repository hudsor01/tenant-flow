/**
 * Unit tests for the rent roll's key factory and query leaf
 * (`rent-roll-keys.ts`) and, through the leaf, its RPC-boundary mapper
 * (`rent-roll-mapper.ts`) (66.5-16).
 *
 * Load-bearing here:
 *  - MONEY BOUNDARY (D-02): `get_rent_roll` returns dollars, as a JSON number
 *    or a numeric string, and the mapper never scales them (`"1500.00"` is
 *    1500, never 150000).
 *  - ROLL-04 (D-04): an untracked lease's figures, and every aggregate with no
 *    tracked lease under it, stay `null`; a server change that sent $0 instead
 *    is rejected at the boundary rather than rendered as "$0 owed".
 *  - The leaf sends the owner's day as `p_today` and the month as its first day.
 */

import { QueryClient } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DiagnosticError } from "#lib/diagnostic-error";
import { createQueryChain } from "#test/mocks/supabase-query-mock";

const { mockRpc, mockFrom, mockHandlePostgrestError } = vi.hoisted(() => ({
	mockRpc: vi.fn(),
	mockFrom: vi.fn(),
	mockHandlePostgrestError: vi.fn((error: { message: string }) => {
		throw new Error(`PostgREST error: ${error.message}`);
	}),
}));

vi.mock("#lib/supabase/client", () => ({
	createClient: () => ({ rpc: mockRpc, from: mockFrom }),
}));

vi.mock("#lib/postgrest-error-handler", () => ({
	handlePostgrestError: mockHandlePostgrestError,
}));

import { rentRollKeys, rentRollQueries } from "../rent-roll-keys";

const MONTH = "2026-12";
const TODAY = "2026-12-14";

const PROPERTY_A = "1a2b3c4d-0000-4000-8000-000000000001";
const PROPERTY_B = "1a2b3c4d-0000-4000-8000-000000000002";
const UNIT_1 = "2b3c4d5e-0000-4000-8000-000000000001";
const UNIT_2 = "2b3c4d5e-0000-4000-8000-000000000002";
const UNIT_3 = "2b3c4d5e-0000-4000-8000-000000000003";
const LEASE_1 = "3c4d5e6f-0000-4000-8000-000000000001";
const LEASE_2 = "3c4d5e6f-0000-4000-8000-000000000002";

const UNTRACKED_FIGURES = {
	charged: null,
	received: null,
	month_balance: null,
	earlier_balance: null,
	total_owed: null,
};

function trackedRow() {
	return {
		kind: "lease",
		unit_id: UNIT_1,
		unit_number: "1",
		lease_id: LEASE_1,
		lease_status: "active",
		tenant_name: "Ada Tenant",
		rent_amount: 1500,
		tracked: true,
		charged: "1500.00",
		received: 1000,
		month_balance: "500.00",
		earlier_balance: 150.5,
		total_owed: "650.50",
		has_month_charge: true,
		days_late: 10,
	};
}

function untrackedRow() {
	return {
		kind: "lease",
		unit_id: UNIT_2,
		unit_number: "2",
		lease_id: LEASE_2,
		lease_status: "active",
		tenant_name: "Ben Tenant",
		rent_amount: 1200,
		tracked: false,
		...UNTRACKED_FIGURES,
		has_month_charge: null,
		days_late: null,
	};
}

function vacantRow() {
	return {
		kind: "vacant",
		unit_id: UNIT_3,
		unit_number: "B",
		lease_id: null,
		lease_status: null,
		tenant_name: null,
		rent_amount: null,
		tracked: null,
		...UNTRACKED_FIGURES,
		has_month_charge: null,
		days_late: null,
	};
}

/** A full roll: a tracked property first, an untracked-only property second. */
function fixture() {
	return {
		month: "2026-12-01",
		today: TODAY,
		earliest_month: "2026-10-01",
		totals: {
			charged: "1500.00",
			received: "1000.00",
			month_balance: "500.00",
			earlier_balance: "150.50",
			total_owed: "650.50",
			late_leases: 1,
			tracked_leases: 1,
			untracked_leases: 1,
			vacant_units: 1,
			units: 3,
			properties: 2,
		},
		properties: [
			{
				property_id: PROPERTY_A,
				property_name: "Alpha House",
				address_line1: "1 Main St",
				unit_count: 2,
				subtotal: {
					charged: 1500,
					received: 1000,
					month_balance: 500,
					earlier_balance: 150.5,
					total_owed: 650.5,
					tracked_leases: 1,
					untracked_leases: 0,
				},
				rows: [trackedRow(), vacantRow()],
			},
			{
				property_id: PROPERTY_B,
				property_name: "Beta Flats",
				address_line1: null,
				unit_count: 1,
				subtotal: {
					...UNTRACKED_FIGURES,
					tracked_leases: 0,
					untracked_leases: 1,
				},
				rows: [untrackedRow()],
			},
		],
	};
}

function fetchRoll() {
	const client = new QueryClient({
		defaultOptions: { queries: { retry: false } },
	});
	return client.query(rentRollQueries.month(MONTH, TODAY));
}

beforeEach(() => {
	mockRpc.mockReset();
	mockHandlePostgrestError.mockClear();
});

describe("rentRollKeys", () => {
	it("keys the roll by month and the owner's day under one root", () => {
		expect(rentRollKeys.all).toEqual(["rent-roll"]);
		expect(rentRollKeys.month("2026-12", "2026-12-14")).toEqual([
			"rent-roll",
			"month",
			"2026-12",
			"2026-12-14",
		]);
		expect(rentRollQueries.month(MONTH, TODAY).queryKey).toEqual(
			rentRollKeys.month(MONTH, TODAY),
		);
	});
});

describe("rentRollQueries.month", () => {
	it("calls get_rent_roll with the month's first day and the owner's day", async () => {
		mockRpc.mockResolvedValue({ data: fixture(), error: null });
		await fetchRoll();
		expect(mockRpc).toHaveBeenCalledTimes(1);
		expect(mockRpc).toHaveBeenCalledWith("get_rent_roll", {
			p_month: "2026-12-01",
			p_today: "2026-12-14",
		});
	});

	it("is disabled for a malformed month", () => {
		expect(rentRollQueries.month("2026-1", TODAY).enabled).toBe(false);
		expect(rentRollQueries.month("", TODAY).enabled).toBe(false);
		expect(rentRollQueries.month("2026-12-01", TODAY).enabled).toBe(false);
		expect(rentRollQueries.month("2026-13", TODAY).enabled).toBe(false);
		expect(rentRollQueries.month("0000-06", TODAY).enabled).toBe(false);
		expect(rentRollQueries.month("1899-12", TODAY).enabled).toBe(false);
		expect(rentRollQueries.month(MONTH, TODAY).enabled).toBe(true);
	});

	it("routes an RPC error through handlePostgrestError as 'rent roll'", async () => {
		const error = { message: "boom", code: "XX000" };
		mockRpc.mockResolvedValue({ data: null, error });
		await expect(fetchRoll()).rejects.toMatchObject({
			message: expect.stringContaining("PostgREST error: boom"),
		});
		expect(mockHandlePostgrestError).toHaveBeenCalledWith(error, "rent roll");
	});
});

describe("rentRollQueries.upcomingLedgers", () => {
	const read = () =>
		new QueryClient({
			defaultOptions: { queries: { retry: false } },
		}).query(rentRollQueries.upcomingLedgers(TODAY));

	it("reads the leases whose ledger starts after the owner's day, under the roll's root", async () => {
		const chain = createQueryChain({
			data: [{ id: LEASE_2, ledger_start_date: "2027-01-01" }],
		});
		mockFrom.mockReturnValue(chain);

		await expect(read()).resolves.toEqual([
			{ leaseId: LEASE_2, startsOn: "2027-01-01" },
		]);
		expect(mockFrom).toHaveBeenCalledWith("leases");
		expect(chain.gt).toHaveBeenCalledWith("ledger_start_date", TODAY);
		// Every ledger write invalidates this root.
		expect(rentRollQueries.upcomingLedgers(TODAY).queryKey.slice(0, 1)).toEqual(
			[...rentRollKeys.all],
		);
	});

	it("routes an error through handlePostgrestError", async () => {
		mockFrom.mockReturnValue(createQueryChain({ error: { message: "boom" } }));
		await expect(read()).rejects.toMatchObject({
			message: "PostgREST error: boom",
		});
	});
});

describe("rent roll mapper", () => {
	it("maps the full roll to camelCase dollars without scaling, order kept", async () => {
		mockRpc.mockResolvedValue({ data: fixture(), error: null });
		const roll = await fetchRoll();

		expect(roll.month).toBe("2026-12-01");
		expect(roll.today).toBe(TODAY);
		expect(roll.earliestMonth).toBe("2026-10-01");
		expect(roll.properties.map((p) => p.propertyId)).toEqual([
			PROPERTY_A,
			PROPERTY_B,
		]);

		const [alpha, beta] = roll.properties;
		expect(alpha?.propertyName).toBe("Alpha House");
		expect(alpha?.addressLine1).toBe("1 Main St");
		expect(alpha?.unitCount).toBe(2);
		expect(beta?.addressLine1).toBeNull();
		expect(alpha?.rows.map((r) => r.unitId)).toEqual([UNIT_1, UNIT_3]);

		expect(alpha?.rows[0]).toEqual({
			kind: "lease",
			unitId: UNIT_1,
			unitNumber: "1",
			leaseId: LEASE_1,
			leaseStatus: "active",
			tenantName: "Ada Tenant",
			rentAmount: 1500,
			tracked: true,
			charged: 1500,
			received: 1000,
			monthBalance: 500,
			earlierBalance: 150.5,
			totalOwed: 650.5,
			hasMonthCharge: true,
			daysLate: 10,
		});
		expect(alpha?.subtotal).toEqual({
			charged: 1500,
			received: 1000,
			monthBalance: 500,
			earlierBalance: 150.5,
			totalOwed: 650.5,
			trackedLeases: 1,
			untrackedLeases: 0,
		});
		expect(roll.totals).toEqual({
			charged: 1500,
			received: 1000,
			monthBalance: 500,
			earlierBalance: 150.5,
			totalOwed: 650.5,
			lateLeases: 1,
			trackedLeases: 1,
			untrackedLeases: 1,
			vacantUnits: 1,
			units: 3,
			properties: 2,
		});
	});

	it("keeps an untracked row's five figures null, never 0 (ROLL-04)", async () => {
		mockRpc.mockResolvedValue({ data: fixture(), error: null });
		const roll = await fetchRoll();
		const row = roll.properties[1]?.rows[0];
		expect(row?.tracked).toBe(false);
		expect(row?.rentAmount).toBe(1200);
		expect(row?.charged).toBeNull();
		expect(row?.received).toBeNull();
		expect(row?.monthBalance).toBeNull();
		expect(row?.earlierBalance).toBeNull();
		expect(row?.totalOwed).toBeNull();
		expect(row?.daysLate).toBeNull();

		const vacant = roll.properties[0]?.rows[1];
		expect(vacant?.kind).toBe("vacant");
		expect(vacant?.leaseId).toBeNull();
		expect(vacant?.totalOwed).toBeNull();

		const subtotal = roll.properties[1]?.subtotal;
		expect(subtotal?.charged).toBeNull();
		expect(subtotal?.totalOwed).toBeNull();
	});

	it("keeps every total null when no lease is tracked", async () => {
		const base = fixture();
		const data = {
			...base,
			totals: {
				...base.totals,
				...UNTRACKED_FIGURES,
				late_leases: 0,
				tracked_leases: 0,
			},
		};
		mockRpc.mockResolvedValue({ data, error: null });
		const roll = await fetchRoll();
		expect(roll.totals.trackedLeases).toBe(0);
		expect(roll.totals.charged).toBeNull();
		expect(roll.totals.received).toBeNull();
		expect(roll.totals.monthBalance).toBeNull();
		expect(roll.totals.earlierBalance).toBeNull();
		expect(roll.totals.totalOwed).toBeNull();
	});

	it("maps an empty roll", async () => {
		mockRpc.mockResolvedValue({
			data: {
				...fixture(),
				earliest_month: null,
				totals: {
					...UNTRACKED_FIGURES,
					late_leases: 0,
					tracked_leases: 0,
					untracked_leases: 0,
					vacant_units: 0,
					units: 0,
					properties: 0,
				},
				properties: [],
			},
			error: null,
		});
		const roll = await fetchRoll();
		expect(roll.properties).toEqual([]);
		expect(roll.earliestMonth).toBeNull();
		expect(roll.totals.totalOwed).toBeNull();
	});

	describe("rejects a roll that breaks the contract", () => {
		/** Mutate a fresh fixture, fetch, and expect a DiagnosticError naming `path`. */
		async function expectRejected(
			mutate: (data: ReturnType<typeof fixture>) => unknown,
			path: string,
		) {
			mockRpc.mockResolvedValue({ data: mutate(fixture()), error: null });
			const error = await fetchRoll().then(
				() => null,
				(caught: unknown) => caught,
			);
			expect(error).toBeInstanceOf(DiagnosticError);
			expect(error).toMatchObject({
				message: expect.stringContaining(`'${path}'`),
			});
		}

		it("an untracked row carrying charged 0", async () => {
			await expectRejected((data) => {
				const row = data.properties[1]?.rows[0];
				if (row) Object.assign(row, { charged: 0 });
				return data;
			}, "properties.1.rows.0.charged");
		});

		it("a vacant row carrying a lease_id", async () => {
			await expectRejected((data) => {
				const row = data.properties[0]?.rows[1];
				if (row) Object.assign(row, { lease_id: LEASE_2 });
				return data;
			}, "properties.0.rows.1.lease_id");
		});

		it("a vacant row carrying a figure", async () => {
			await expectRejected((data) => {
				const row = data.properties[0]?.rows[1];
				if (row) Object.assign(row, { total_owed: "0.00" });
				return data;
			}, "properties.0.rows.1.total_owed");
		});

		it("a tracked row missing a figure", async () => {
			await expectRejected((data) => {
				const row = data.properties[0]?.rows[0];
				if (row) Object.assign(row, { total_owed: null });
				return data;
			}, "properties.0.rows.0.total_owed");
		});

		it("an aggregate with no tracked lease carrying $0", async () => {
			await expectRejected((data) => {
				const subtotal = data.properties[1]?.subtotal;
				if (subtotal) Object.assign(subtotal, { total_owed: "0.00" });
				return data;
			}, "properties.1.subtotal.total_owed");
		});

		it("totals with tracked leases but a null figure", async () => {
			await expectRejected((data) => {
				Object.assign(data.totals, { charged: null });
				return data;
			}, "totals.charged");
		});

		it("a missing property_name", async () => {
			await expectRejected((data) => {
				const property = data.properties[0];
				if (property) Reflect.deleteProperty(property, "property_name");
				return data;
			}, "properties.0.property_name");
		});

		it("a figure that is not a dollar amount", async () => {
			await expectRejected((data) => {
				Object.assign(data.totals, { received: "abc" });
				return data;
			}, "totals.received");
		});

		it("data that is not an object", async () => {
			for (const data of [null, [], "roll"]) {
				mockRpc.mockResolvedValue({ data, error: null });
				await expect(fetchRoll()).rejects.toBeInstanceOf(DiagnosticError);
			}
		});
	});
});
