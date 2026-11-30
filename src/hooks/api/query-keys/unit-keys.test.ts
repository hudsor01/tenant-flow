/**
 * The unit list names each unit's property from its own embed (66.2-39 fix
 * round 3, cycle 2, F23).
 *
 * The units page looked each unit's property up in
 * `propertyQueries.selectOptions()`, which lists active properties only, so
 * a unit whose property the owner deleted (a property soft-delete does not
 * cascade to its units) still listed, with no property. The list now embeds
 * `properties(name, status)` through the unit's foreign key and names a
 * deleted property as the reports do: "Gamma Flats (deleted)".
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createQueryChain } from "#test/mocks/supabase-query-mock";

const { mockFrom } = vi.hoisted(() => ({ mockFrom: vi.fn() }));
vi.mock("#lib/supabase/client", () => ({
	createClient: () => ({ from: mockFrom }),
}));
vi.mock("#lib/postgrest-error-handler", () => ({
	handlePostgrestError: vi.fn(),
}));

import { unitQueries } from "./unit-keys";

const ROW = {
	id: "u1",
	property_id: "p1",
	owner_user_id: "owner-1",
	unit_number: "2B",
	bedrooms: 2,
	bathrooms: 1,
	square_feet: 850,
	rent_amount: 1500,
	rent_currency: "USD",
	rent_period: "month",
	status: "occupied",
	created_at: "2026-01-01T00:00:00Z",
	updated_at: "2026-01-01T00:00:00Z",
};

beforeEach(() => {
	vi.clearAllMocks();
});

describe("unitQueries.list", () => {
	it("embeds each unit's property and names a deleted one as deleted", async () => {
		const chain = createQueryChain({
			data: [
				{ ...ROW, properties: { name: "Maple Court", status: "active" } },
				{
					...ROW,
					id: "u2",
					property_id: "p2",
					properties: { name: "Gamma Flats", status: "inactive" },
				},
			],
			count: 2,
		});
		mockFrom.mockReturnValue(chain);

		const result = await unitQueries
			.list({ limit: 100 })
			.queryFn?.({} as never);

		expect(mockFrom).toHaveBeenCalledWith("units");
		expect(chain.select).toHaveBeenCalledWith(
			expect.stringMatching(/, properties\(name, status\)$/),
			{ count: "exact" },
		);
		expect(chain.neq).toHaveBeenCalledWith("status", "inactive");
		expect(result?.data.map((unit) => [unit.id, unit.propertyName])).toEqual([
			["u1", "Maple Court"],
			["u2", "Gamma Flats (deleted)"],
		]);
		expect(result?.data[0]).not.toHaveProperty("properties");
		expect(result?.data[0]).toMatchObject(ROW);
	});
});

/**
 * The units page and the unit pickers read every unit, in the order people
 * count them (QA 2026-11-29 F21, F23): `list({ limit })` held one page, and
 * every list came back in creation order ("PH-A, 102, 101").
 */
describe("unitQueries.allUnits", () => {
	function unitRow(
		id: string,
		unitNumber: string,
		property: { id: string; name: string },
	) {
		return {
			...ROW,
			id,
			unit_number: unitNumber,
			property_id: property.id,
			properties: { name: property.name, status: "active" },
		};
	}

	it("reads past PostgREST's 1000-row page until a short page", async () => {
		const maple = { id: "p1", name: "Maple Court" };
		const full = Array.from({ length: 1000 }, (_, i) =>
			unitRow(`u${i}`, String(i + 1), maple),
		);
		const first = createQueryChain({ data: full });
		const second = createQueryChain({
			data: [unitRow("u1000", "1001", maple)],
		});
		mockFrom.mockReturnValueOnce(first).mockReturnValueOnce(second);

		const result = await unitQueries.allUnits().queryFn?.({} as never);

		expect(first.neq).toHaveBeenCalledWith("status", "inactive");
		expect(first.order).toHaveBeenCalledWith("id", { ascending: true });
		expect(first.range).toHaveBeenCalledWith(0, 999);
		expect(second.range).toHaveBeenCalledWith(1000, 1999);
		expect(mockFrom).toHaveBeenCalledTimes(2);
		expect(result).toHaveLength(1001);
		expect(result?.at(-1)?.unit_number).toBe("1001");
	});

	it("groups the units by property name, then orders them by number", async () => {
		const maple = { id: "p1", name: "Maple Court" };
		const birch = { id: "p2", name: "Birch Flats" };
		mockFrom.mockReturnValue(
			createQueryChain({
				data: [
					unitRow("a", "PH-A", maple),
					unitRow("b", "102", maple),
					unitRow("c", "10", birch),
					unitRow("d", "101", maple),
					unitRow("e", "9", birch),
				],
			}),
		);

		const result = await unitQueries.allUnits().queryFn?.({} as never);

		expect(
			result?.map((unit) => `${unit.propertyName} ${unit.unit_number}`),
		).toEqual([
			"Birch Flats 9",
			"Birch Flats 10",
			"Maple Court 101",
			"Maple Court 102",
			"Maple Court PH-A",
		]);
	});
});

describe("the per-property unit lists", () => {
	it("order each property's units by number, not as text", async () => {
		const rows = ["PH-A", "102", "10", "9"].map((unit_number, i) => ({
			...ROW,
			id: `u${i}`,
			unit_number,
		}));
		for (const options of [
			unitQueries.byProperty("p1"),
			unitQueries.listByProperty("p1"),
			unitQueries.availableByProperty("p1"),
		]) {
			mockFrom.mockReturnValue(createQueryChain({ data: rows }));
			const result = await options.queryFn?.({} as never);
			expect(result?.map((unit) => unit.unit_number)).toEqual([
				"9",
				"10",
				"102",
				"PH-A",
			]);
		}
	});
});
