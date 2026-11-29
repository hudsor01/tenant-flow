/**
 * QA 2026-11-29 F50: the inspection page's header read "Property" and never
 * showed the unit. The detail select embedded neither, and the page cast the
 * inspection to `property.name` / `unit.name` shapes nothing filled. The query
 * now fetches both and hands them on as the contract's `property` and `unit`.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createQueryChain } from "#test/mocks/supabase-query-mock";

const { supabaseFromMock } = vi.hoisted(() => ({
	supabaseFromMock: vi.fn(),
}));

vi.mock("#lib/supabase/client", () => ({
	createClient: () => ({ from: supabaseFromMock }),
}));

import { inspectionQueries } from "../inspection-keys";

const ID = "7d4d97db-5cd8-4798-a584-0ce663cafb98";

function detailRow(overrides: Record<string, unknown>) {
	return {
		id: ID,
		inspection_type: "move_in",
		status: "pending",
		inspection_rooms: [],
		...overrides,
	};
}

describe("inspectionQueries.detailQuery names the property and unit", () => {
	beforeEach(() => supabaseFromMock.mockReset());

	it("selects the property and unit embeds and maps them", async () => {
		const chain = createQueryChain({
			data: detailRow({
				properties: { name: "Lakeview House", address_line1: "48 Lakeview" },
				units: { unit_number: "Main House" },
			}),
		});
		supabaseFromMock.mockReturnValue(chain);

		const result = await inspectionQueries
			.detailQuery(ID)
			.queryFn?.({} as never);

		const select = String(chain.select?.mock.calls[0]?.[0] ?? "");
		expect(select).toContain("properties(name, address_line1)");
		expect(select).toContain("units(unit_number)");
		expect(result?.property).toEqual({
			name: "Lakeview House",
			address_line1: "48 Lakeview",
		});
		expect(result?.unit).toEqual({ unit_number: "Main House" });
		expect(result).not.toHaveProperty("properties");
		expect(result).not.toHaveProperty("units");
	});

	it("maps a missing embed to null", async () => {
		supabaseFromMock.mockReturnValue(
			createQueryChain({ data: detailRow({ properties: null, units: null }) }),
		);

		const result = await inspectionQueries
			.detailQuery(ID)
			.queryFn?.({} as never);

		expect(result?.property).toBeNull();
		expect(result?.unit).toBeNull();
	});
});
