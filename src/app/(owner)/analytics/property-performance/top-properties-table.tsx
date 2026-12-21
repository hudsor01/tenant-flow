"use client";

import type { ColumnDef } from "@tanstack/react-table";
import { DataTable } from "#components/data-table/data-table";
import { DataTableToolbar } from "#components/data-table/data-table-toolbar";
import { useClientDataTable } from "#hooks/use-client-data-table";
import {
	formatCurrency,
	formatNumber,
	formatPercentage,
} from "#lib/utils/currency";
import type { PropertyPerformanceEntry } from "#types/analytics";

export function TopPropertiesTable({
	properties,
}: {
	properties: PropertyPerformanceEntry[];
}) {
	// Rent received is null on every row when the server cannot report it yet:
	// the column is left out rather than filled with $0.
	const rentReceivedAvailable = properties.some(
		(property) => property.rentReceived !== null,
	);
	const rentReceivedColumn: ColumnDef<PropertyPerformanceEntry> = {
		id: "rentReceived",
		accessorKey: "rentReceived",
		header: "Rent received",
		meta: {
			label: "Rent Received",
			variant: "number",
			placeholder: "Rent",
			align: "right",
		},
		enableColumnFilter: true,
		cell: ({ row }) => (
			<div className="text-right">
				{formatCurrency(row.original.rentReceived ?? 0)}
			</div>
		),
	};
	const columns: ColumnDef<PropertyPerformanceEntry>[] = [
		{
			id: "propertyName",
			accessorKey: "propertyName",
			header: "Property",
			meta: {
				label: "Property Name",
				variant: "text",
				placeholder: "Search property...",
			},
			enableColumnFilter: true,
		},
		{
			id: "occupancyRate",
			accessorKey: "occupancyRate",
			header: "Occupancy",
			meta: {
				label: "Occupancy Rate",
				variant: "number",
				placeholder: "Occupancy",
				align: "right",
			},
			enableColumnFilter: true,
			cell: ({ row }) => (
				<div className="text-right">
					{formatPercentage(row.original.occupancyRate)}
				</div>
			),
		},
		{
			id: "units",
			header: "Units",
			meta: { align: "right" },
			cell: ({ row }) => (
				<div className="text-right">
					{formatNumber(row.original.occupiedUnits)}/
					{formatNumber(row.original.totalUnits)}
				</div>
			),
		},
		...(rentReceivedAvailable ? [rentReceivedColumn] : []),
	];

	const { table } = useClientDataTable({
		data: properties,
		columns,
		// No page size of its own (fix list P2-8): the hook's default, 10, is one
		// of the "Rows per page" options, where this table's 6 was not and left
		// the select blank.
		// UIX-01: this route also renders ActiveUnitsTable — namespace the nuqs URL
		// keys so the two client tables don't share (and clobber) page/sort/filter
		// state.
		queryKeys: {
			page: "topPage",
			perPage: "topPerPage",
			sort: "topSort",
			filters: "topFilters",
			joinOperator: "topJoin",
		},
	});

	if (!properties.length) {
		return (
			<div className="text-center text-muted-foreground py-8">
				No property data available
			</div>
		);
	}

	return (
		<DataTable table={table}>
			<DataTableToolbar table={table} />
		</DataTable>
	);
}
