/**
 * The property pickers (new tenant, lease edit, maintenance) read every
 * active property, by name (QA 2026-11-29): `list()` held a page of the 50
 * newest, so an owner with more saw a picker missing properties.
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

import { propertyQueries } from "./property-keys";

/** A uuid-shaped property id whose text order is `n`'s order. */
function propertyId(n: number): string {
	return `00000000-0000-4000-8000-${n.toString(16).padStart(12, "0")}`;
}

/** A row as PROPERTY_SELECT_COLUMNS (and the picker's subset) returns it. */
function propertyRow(id: string, name: string) {
	return {
		id,
		owner_user_id: "00000000-0000-4000-8000-0000000000aa",
		name,
		address_line1: "1 Main St",
		address_line2: null,
		city: "Austin",
		state: "TX",
		postal_code: "78701",
		country: "US",
		property_type: "SINGLE_FAMILY",
		status: "active",
		date_sold: null,
		sale_price: null,
		acquisition_cost: null,
		acquisition_date: null,
		created_at: "2026-01-01T00:00:00Z",
		updated_at: "2026-01-01T00:00:00Z",
	};
}

describe("propertyQueries.allProperties", () => {
	beforeEach(() => {
		mockFrom.mockReset();
	});

	it("reads past PostgREST's 1000-row page from the last id read, until a short page", async () => {
		const full = Array.from({ length: 1000 }, (_, i) =>
			propertyRow(propertyId(i), `Property ${i}`),
		);
		const first = createQueryChain({ data: full });
		const second = createQueryChain({
			data: [propertyRow(propertyId(1000), "Property 1000")],
		});
		mockFrom.mockReturnValueOnce(first).mockReturnValueOnce(second);

		const result = await propertyQueries.allProperties().queryFn?.({} as never);

		expect(first.neq).toHaveBeenCalledWith("status", "inactive");
		expect(first.order).toHaveBeenCalledWith("id", { ascending: true });
		expect(first.limit).toHaveBeenCalledWith(1000);
		expect(first.gt).not.toHaveBeenCalled();
		expect(second.gt).toHaveBeenCalledWith("id", propertyId(999));
		expect(result).toHaveLength(1001);
	});

	it("orders properties by name, numbers counted as numbers", async () => {
		mockFrom.mockReturnValue(
			createQueryChain({
				data: [
					propertyRow("a", "Maple Court"),
					propertyRow("b", "birch Flats"),
					propertyRow("c", "Building 10"),
					propertyRow("d", "Building 9"),
				],
			}),
		);

		const result = await propertyQueries.allProperties().queryFn?.({} as never);

		expect(result?.map((property) => property.name)).toEqual([
			"birch Flats",
			"Building 9",
			"Building 10",
			"Maple Court",
		]);
	});
});

// 66.4-22 review cycle 4: the picker list was one read with no bound, cut
// silently at PostgREST's max_rows.
describe("propertyQueries.selectOptions", () => {
	beforeEach(() => {
		mockFrom.mockReset();
	});

	it("reads every active property in keyset pages, sorted by name", async () => {
		const full = Array.from({ length: 1000 }, (_, i) =>
			propertyRow(propertyId(i), `Property ${i}`),
		);
		const first = createQueryChain({ data: full });
		const second = createQueryChain({
			data: [propertyRow(propertyId(1000), "Aspen Row")],
		});
		mockFrom.mockReturnValueOnce(first).mockReturnValueOnce(second);

		const result = await propertyQueries.selectOptions().queryFn?.({} as never);

		expect(first.select).toHaveBeenCalledWith(
			"id, name, address_line1, city, state",
		);
		expect(first.neq).toHaveBeenCalledWith("status", "inactive");
		expect(first.order).toHaveBeenCalledWith("id", { ascending: true });
		expect(first.limit).toHaveBeenCalledWith(1000);
		expect(second.gt).toHaveBeenCalledWith("id", propertyId(999));
		expect(result).toHaveLength(1001);
		expect(result?.[0]?.name).toBe("Aspen Row");
	});
});
