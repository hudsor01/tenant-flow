/**
 * What the units list shows (QA 2026-11-29 F17, F20, F21, F23).
 *
 * - Its tab and its h1 both read "Units".
 * - The table names each unit's property from the unit list's own embed
 *   (66.2-39 fix round 3, the F23 class). The page cast the list's rows to
 *   UnitRowWithRelations, whose `property` no query fills, so the Unit
 *   Details cell never showed a property at all.
 * - The figures are Stat tiles, neutral: /properties/units drew a coloured
 *   dot per tile and the maintenance line in red.
 * - It lists every unit `allUnits` returns, in that order, and sorts the unit
 *   column as people count. No dashboard revenue chart rides along.
 */

import {
	QueryClient,
	QueryClientProvider,
	queryOptions,
} from "@tanstack/react-query";
import {
	getCoreRowModel,
	getSortedRowModel,
	useReactTable,
} from "@tanstack/react-table";
import { render, renderHook, screen, within } from "@testing-library/react";
import { createElement } from "react";
import { describe, expect, it, vi } from "vitest";
import type { UnitListRow } from "#hooks/api/query-keys/unit-keys";
import { unitColumns } from "../columns";

const UNIT_ROW = {
	id: "u1",
	property_id: "p9",
	owner_user_id: "o1",
	unit_number: "2B",
	bedrooms: 2,
	bathrooms: 1,
	square_feet: 850,
	rent_amount: 1450,
	rent_currency: "USD",
	rent_period: "monthly",
	status: "occupied",
	created_at: "2026-01-01T00:00:00Z",
	updated_at: "2026-01-01T00:00:00Z",
} as const;

const { rows } = vi.hoisted(() => ({ rows: { current: [] as unknown[] } }));

vi.mock("#hooks/api/query-keys/unit-keys", () => ({
	unitQueries: {
		allUnits: () =>
			queryOptions({
				queryKey: ["test", "units"],
				queryFn: async () => rows.current,
			}),
		stats: () =>
			queryOptions({
				queryKey: ["test", "unit-stats"],
				queryFn: async () => ({
					total: 12,
					occupied: 9,
					vacant: 2,
					maintenance: 1,
					occupancyRate: 75,
				}),
			}),
	},
}));
vi.mock("#hooks/api/use-unit", () => ({
	useDeleteUnitMutation: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));

import { metadata } from "../layout";
import UnitsPage from "../page";

function renderPage(list: UnitListRow[]) {
	rows.current = list;
	const client = new QueryClient({
		defaultOptions: { queries: { retry: false, staleTime: Infinity } },
	});
	return render(
		createElement(QueryClientProvider, { client }, createElement(UnitsPage)),
	);
}

describe("the units table's property line", () => {
	it("names the property the list embeds, a deleted one included", async () => {
		renderPage([{ ...UNIT_ROW, propertyName: "Gamma Flats (deleted)" }]);
		expect(await screen.findByText("Unit 2B")).toBeInTheDocument();
		expect(screen.getByText("Gamma Flats (deleted)")).toBeInTheDocument();
	});

	it("prints no property line for a unit with no property row", async () => {
		renderPage([{ ...UNIT_ROW, propertyName: null }]);
		const unit = await screen.findByText("Unit 2B");
		expect(unit.parentElement?.textContent).toBe("Unit 2B");
	});
});

describe("the units page", () => {
	// F17: the tab reads what the page's heading does.
	it("is titled Units in its tab and its h1", async () => {
		expect(metadata.title).toEqual({ absolute: "Units | TenantFlow" });
		renderPage([]);
		expect(
			await screen.findByRole("heading", { level: 1, name: "Units" }),
		).toBeInTheDocument();
	});

	it("puts its figures on neutral Stat tiles", async () => {
		renderPage([{ ...UNIT_ROW, propertyName: "Maple Court" }]);
		await screen.findByText("75% occupancy");
		const tiles = [...document.querySelectorAll("[data-slot=stat]")];
		expect(
			tiles.map((tile) => [
				tile.querySelector("[data-slot=stat-label]")?.textContent,
				tile.querySelector("[data-slot=stat-value]")?.textContent,
			]),
		).toEqual([
			["Total Units", "12"],
			["Occupied", "9"],
			["Vacant", "2"],
			["Maintenance", "1"],
		]);
		for (const tile of tiles) {
			for (const part of tile.querySelectorAll(
				"[data-slot=stat-value], [data-slot=stat-description]",
			)) {
				expect(part.className).not.toMatch(
					/text-(success|warning|destructive|info|primary)/,
				);
			}
			expect(tile.querySelector(".rounded-full")).toBeNull();
		}
		// The dashboard's revenue chart rode along on /properties/units.
		expect(screen.queryByText(/revenue/i)).toBeNull();
	});

	it("lists the units in the order allUnits returns", async () => {
		renderPage(units(["2", "10", "PH-A", "9"]));
		await screen.findByText("Unit 10");
		const table = screen.getByRole("table");
		expect(
			within(table)
				.getAllByText(/^Unit (?!Details)/)
				.map((cell) => cell.textContent),
		).toEqual(["Unit 2", "Unit 10", "Unit PH-A", "Unit 9"]);
	});

	it("sorts the unit column by number, not as text", () => {
		const { result } = renderHook(() =>
			useReactTable({
				data: units(["PH-A", "10", "2", "9"]),
				columns: unitColumns,
				getCoreRowModel: getCoreRowModel(),
				getSortedRowModel: getSortedRowModel(),
				initialState: { sorting: [{ id: "unit_number", desc: false }] },
			}),
		);
		expect(
			result.current.getRowModel().rows.map((row) => row.original.unit_number),
		).toEqual(["2", "9", "10", "PH-A"]);
	});
});

function units(numbers: string[]): UnitListRow[] {
	return numbers.map((unit_number, i) => ({
		...UNIT_ROW,
		id: `u${i}`,
		unit_number,
		propertyName: "Maple Court",
	}));
}
