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

function propertyRow(id: string, name: string) {
	return { id, name, status: "active" };
}

describe("propertyQueries.allProperties", () => {
	beforeEach(() => {
		mockFrom.mockReset();
	});

	it("reads past PostgREST's 1000-row page until a short page", async () => {
		const full = Array.from({ length: 1000 }, (_, i) =>
			propertyRow(`p${i}`, `Property ${i}`),
		);
		const first = createQueryChain({ data: full });
		const second = createQueryChain({
			data: [propertyRow("p1000", "Property 1000")],
		});
		mockFrom.mockReturnValueOnce(first).mockReturnValueOnce(second);

		const result = await propertyQueries.allProperties().queryFn?.({} as never);

		expect(first.neq).toHaveBeenCalledWith("status", "inactive");
		expect(first.order).toHaveBeenCalledWith("id", { ascending: true });
		expect(first.range).toHaveBeenCalledWith(0, 999);
		expect(second.range).toHaveBeenCalledWith(1000, 1999);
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
