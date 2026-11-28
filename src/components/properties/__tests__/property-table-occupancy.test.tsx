/**
 * The properties list's Occupancy column states occupancy from occupied and
 * total units, as the dashboard does (B-04). It read "Full" whenever no unit
 * was available or in maintenance: at zero units, and with a reserved unit.
 */
import type { VirtualItem } from "@tanstack/react-virtual";
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { transformToPropertyItem } from "#app/(owner)/properties/components/property-transforms";
import { TooltipProvider } from "#components/ui/tooltip";
import type { Property, Unit } from "#types/core";
import { PropertyTable } from "../property-table";

vi.mock("#hooks/api/use-property-mutations", () => ({
	useDeletePropertyMutation: () => ({ mutateAsync: vi.fn() }),
	useUpdatePropertyMutation: () => ({ mutateAsync: vi.fn() }),
}));

vi.mock("@tanstack/react-virtual", () => ({
	useVirtualizer: ({ count }: { count: number }) => ({
		getTotalSize: () => count * 64,
		getVirtualItems: (): VirtualItem[] =>
			Array.from({ length: count }, (_, index) => ({
				index,
				start: index * 64,
				size: 64,
				end: index * 64 + 64,
				key: index,
				lane: 0,
			})),
		measureElement: () => undefined,
	}),
}));

const BASE: Property = {
	acquisition_cost: null,
	acquisition_date: null,
	address_line1: "1 Main St",
	address_line2: null,
	city: "Austin",
	country: "US",
	created_at: "2026-01-01T00:00:00Z",
	date_sold: null,
	id: "p1",
	name: "Maple Court",
	owner_user_id: "owner-1",
	postal_code: "78701",
	property_type: "APARTMENT",
	sale_price: null,
	search_vector: null,
	state: "TX",
	status: "active",
	updated_at: "2026-01-01T00:00:00Z",
};

function unit(id: string, status: Unit["status"]): Unit {
	return {
		id,
		property_id: "p1",
		owner_user_id: "owner-1",
		unit_number: id,
		bedrooms: 1,
		bathrooms: 1,
		square_feet: 600,
		rent_amount: 1000,
		rent_currency: "USD",
		rent_period: "month",
		status,
		created_at: "2026-01-01T00:00:00Z",
		updated_at: "2026-01-01T00:00:00Z",
	};
}

function renderRow(units: Unit[]) {
	const property = transformToPropertyItem(BASE, units, undefined);
	render(
		<TooltipProvider>
			<PropertyTable
				properties={[property]}
				selectedRows={new Set()}
				onSelectRow={vi.fn()}
				onSelectAll={vi.fn()}
				onView={undefined}
				onEdit={undefined}
				onDelete={undefined}
			/>
		</TooltipProvider>,
	);
	const rows = screen.getAllByRole("row");
	const row = rows[rows.length - 1];
	if (!row) throw new Error("no property row");
	return row;
}

describe("the properties list's Occupancy column (B-04)", () => {
	it("is headed Occupancy, next to an Occupied rate column", () => {
		renderRow([]);
		expect(
			screen.getByRole("columnheader", { name: "Occupancy" }),
		).toBeInTheDocument();
		expect(
			screen.getByRole("columnheader", { name: /^occupied$/i }),
		).toBeInTheDocument();
		expect(
			screen.queryByRole("columnheader", { name: "Status" }),
		).not.toBeInTheDocument();
	});

	it.each([
		{ name: "no units", units: [], label: "No units", count: "0/0" },
		{
			name: "one vacant unit",
			units: [unit("u1", "available")],
			label: "Vacant",
			count: "0/1",
		},
		{
			name: "a reserved unit",
			units: [unit("u1", "reserved")],
			label: "Vacant",
			count: "0/1",
		},
		{
			name: "one of three occupied",
			units: [
				unit("u1", "occupied"),
				unit("u2", "available"),
				unit("u3", "reserved"),
			],
			label: "Partly vacant",
			count: "1/3",
		},
		{
			name: "every unit occupied",
			units: [unit("u1", "occupied"), unit("u2", "occupied")],
			label: "Occupied",
			count: "2/2",
		},
	])("reads $label with $name, never Full", ({ units, label, count }) => {
		const row = renderRow(units);
		expect(within(row).getByText(label)).toBeInTheDocument();
		expect(within(row).getByText(count)).toBeInTheDocument();
		expect(within(row).queryByText("Full")).not.toBeInTheDocument();
	});

	it("shows a whole-percent rate and keeps the maintenance chip", () => {
		const row = renderRow([
			unit("u1", "occupied"),
			unit("u2", "maintenance"),
			unit("u3", "available"),
		]);
		expect(within(row).getByText("33%")).toBeInTheDocument();
		expect(within(row).getByText("Partly vacant")).toBeInTheDocument();
		expect(within(row).getByText(/in maintenance/)).toBeInTheDocument();
	});
});
