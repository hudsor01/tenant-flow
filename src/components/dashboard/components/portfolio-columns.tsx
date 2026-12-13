"use client";

import type { ColumnDef } from "@tanstack/react-table";
import { Eye, MoreHorizontal, Pencil } from "lucide-react";
import Link from "next/link";
import { OccupancyBadge } from "#components/dashboard/components/occupancy-badge";
import { DataTableColumnHeader } from "#components/data-table/data-table-column-header";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuLabel,
	DropdownMenuTrigger,
} from "#components/ui/dropdown-menu";
import { IconButton } from "#components/ui/icon-button";
import {
	PORTFOLIO_OCCUPANCY_LABELS,
	type PortfolioOccupancy,
} from "#lib/constants/status-types";
import { formatCurrency } from "#lib/utils/currency";
import type { PortfolioRow } from "../dashboard-types";

/**
 * Faceted-filter options for the Occupancy column (DT-04 source), from the one
 * label map. `DataTableFacetedFilter` reads these off `columnMeta.options`.
 */
const OCCUPANCY_OPTIONS = (
	Object.keys(PORTFOLIO_OCCUPANCY_LABELS) as PortfolioOccupancy[]
).map((value) => ({ label: PORTFOLIO_OCCUPANCY_LABELS[value], value }));

/**
 * A header's sort trigger is a padded button, so its label sat 2px right of a
 * left-aligned column's cells and, with the chevron after it, 30px left of a
 * right-aligned column's figures (QA 2026-11-29 F43). The trigger's margin
 * cancels its padding on the aligned side, and a right-aligned header puts
 * its chevron first, so each label lines up with its cells.
 */
const HEADER_START = "-ml-2";
const HEADER_END = "ml-0 -mr-2 flex-row-reverse";

/**
 * Open-maintenance cell: an amber count when > 0, a muted em dash otherwise,
 * the empty-value glyph every owner table shows (QA 2026-11-29 F43). Amber,
 * the warning companion the KPI tile's rise and the Needs attention rows use:
 * an open request is something to look at, not an error, and red put one
 * leaky faucet on a par with a failed save (dashboard audit 2026-12-12).
 */
function MaintenanceCell({ openCount }: { openCount: number }) {
	if (openCount > 0) {
		return (
			<span className="text-sm font-medium tabular-nums text-warning-text">
				{openCount} open
			</span>
		);
	}
	return (
		<span className="text-sm text-muted-foreground">
			<span aria-hidden="true">—</span>
			<span className="sr-only">No open requests</span>
		</span>
	);
}

/**
 * A row's actions, behind one "more" menu as the units table's are (QA
 * 2026-11-29 F43): the column used to hold an Edit link hidden until the row
 * was hovered, so the header named actions no row showed.
 */
function PortfolioRowActions({ row }: { row: PortfolioRow }) {
	return (
		<DropdownMenu>
			<DropdownMenuTrigger asChild>
				<IconButton variant="ghost" label={`Actions for ${row.property}`}>
					<MoreHorizontal className="size-4" aria-hidden="true" />
				</IconButton>
			</DropdownMenuTrigger>
			<DropdownMenuContent align="end">
				<DropdownMenuLabel>Actions</DropdownMenuLabel>
				<DropdownMenuItem asChild>
					<Link href={`/properties/${row.id}`}>
						<Eye className="mr-2 size-4" aria-hidden="true" />
						View property
					</Link>
				</DropdownMenuItem>
				<DropdownMenuItem asChild>
					<Link href={`/properties/${row.id}/edit`}>
						<Pencil className="mr-2 size-4" aria-hidden="true" />
						Edit property
					</Link>
				</DropdownMenuItem>
			</DropdownMenuContent>
		</DropdownMenu>
	);
}

/**
 * The 6-column portfolio table model (DT-03).
 *
 * - Property/Units/Occupancy/Scheduled Rent are sortable; Maintenance/Actions
 *   are not.
 * - Units shows each property's occupied and total units. There is no tenants
 *   column: it repeated the occupied units as "N tenants" ("1 tenants") under
 *   a name no tenant record backed.
 * - Property carries a custom name||address filterFn (W-3 search parity). Search
 *   filters this column, so its id "property" is the pinned nuqs search key.
 * - Occupancy carries faceted metadata (DT-04) + an array-membership filterFn.
 * - Every column has meta.label for DataTableViewOptions (DT-05).
 */
export const portfolioColumns: ColumnDef<PortfolioRow>[] = [
	{
		id: "property",
		accessorKey: "property",
		// Explicit column.getSize() widths drive BOTH header and body cells in the
		// virtualized display:grid/flex table (the alignment source of truth).
		size: 240,
		header: ({ column }) => (
			<DataTableColumnHeader
				column={column}
				label="Property"
				className={HEADER_START}
			/>
		),
		meta: { label: "Property" },
		enableSorting: true,
		enableColumnFilter: true,
		// Explicit case-insensitive, locale-aware sort matching the prior dashboard's
		// `a.property.localeCompare(b.property)`. Without it TanStack's `auto` sortingFn
		// inspects flatRows.slice(10) and, for <=10 filtered rows, falls back to the
		// case-SENSITIVE `basic` fn ("Zebra" before "abby") — diverging from parity.
		// property is ALSO the default-sorted column, so this is hit on first paint.
		sortingFn: (rowA, rowB) =>
			rowA.original.property.localeCompare(rowB.original.property),
		// W-3: match the search string against NAME or ADDRESS (case-insensitive
		// substring), preserving dashboard.tsx parity. A default substring filter
		// on the property accessor alone would drop address matches (regression).
		filterFn: (row, _columnId, value) => {
			const query = String(value).toLowerCase();
			const name = (row.original.property ?? "").toLowerCase();
			const address = (row.original.address ?? "").toLowerCase();
			return name.includes(query) || address.includes(query);
		},
		cell: ({ row }) => (
			// `title` shows a name or address the column truncates in full on
			// hover (dashboard audit 2026-12-12: an 85-character name ended in
			// "Garden A…" with no way to read the rest); the text itself is
			// whole in the DOM, so screen readers already read all of it.
			<div className="min-w-0">
				<div className="truncate font-medium" title={row.original.property}>
					{row.original.property}
				</div>
				<div
					className="truncate text-muted-foreground text-xs"
					title={row.original.address}
				>
					{row.original.address}
				</div>
			</div>
		),
	},
	{
		id: "units",
		accessorKey: "units",
		size: 90,
		header: ({ column }) => (
			<DataTableColumnHeader
				column={column}
				label="Units"
				className={HEADER_START}
			/>
		),
		meta: { label: "Units" },
		enableSorting: true,
		// Hand-rolled dashboard sorts units by occupied count.
		sortingFn: (rowA, rowB) =>
			rowA.original.units.occupied - rowB.original.units.occupied,
		// A property with no units reads "—", the table's empty-value glyph,
		// not "0/0 occupied" beside its "No units" badge (dashboard audit
		// 2026-12-12). The glyph is hidden from screen readers and adds no
		// words of its own: the row's Occupancy badge says "No units" once.
		cell: ({ row }) =>
			row.original.units.total === 0 ? (
				<span className="text-sm text-muted-foreground" aria-hidden="true">
					—
				</span>
			) : (
				<span className="tabular-nums">
					{row.original.units.occupied}/{row.original.units.total}
					<span className="ml-1 text-xs text-muted-foreground">occupied</span>
				</span>
			),
	},
	{
		id: "occupancy",
		accessorKey: "occupancy",
		size: 120,
		header: ({ column }) => (
			<DataTableColumnHeader
				column={column}
				label="Occupancy"
				className={HEADER_START}
			/>
		),
		meta: {
			label: "Occupancy",
			variant: "multiSelect",
			options: OCCUPANCY_OPTIONS,
		},
		enableSorting: true,
		// Explicit localeCompare for the same reason as the Property column: the
		// default `auto` sortingFn falls back to case-sensitive `basic` for <=10
		// filtered rows. The values are lowercase so the order matches, but
		// pinning it keeps parity with the deleted table (symmetric with
		// `property`).
		sortingFn: (rowA, rowB) =>
			rowA.original.occupancy.localeCompare(rowB.original.occupancy),
		enableColumnFilter: true,
		// Faceted filter writes a string[] of selected occupancies; include the
		// row when its occupancy is among them.
		filterFn: (row, _columnId, value) => {
			if (!Array.isArray(value) || value.length === 0) return true;
			return (value as string[]).includes(row.original.occupancy);
		},
		cell: ({ row }) => <OccupancyBadge occupancy={row.original.occupancy} />,
	},
	{
		id: "rent",
		accessorKey: "rent",
		// L-10 (D15): the active leases' rent, named as the KPI tile names it;
		// the basis grows by the two characters the longer name adds.
		size: 140,
		header: ({ column }) => (
			<DataTableColumnHeader
				column={column}
				label="Scheduled Rent"
				className={HEADER_END}
			/>
		),
		meta: { label: "Scheduled Rent", align: "right" },
		enableSorting: true,
		cell: ({ row }) => (
			<div className="text-right tabular-nums">
				{formatCurrency(row.original.rent, {
					minimumFractionDigits: 0,
					maximumFractionDigits: 0,
				})}
			</div>
		),
	},
	{
		id: "maintenance",
		accessorKey: "maintenanceOpen",
		size: 110,
		header: ({ column }) => (
			<DataTableColumnHeader
				column={column}
				label="Maintenance"
				className={HEADER_END}
			/>
		),
		meta: { label: "Maintenance", align: "right" },
		enableSorting: false,
		cell: ({ row }) => (
			<MaintenanceCell openCount={row.original.maintenanceOpen} />
		),
	},
	{
		id: "actions",
		size: 80,
		// The header names the column for assistive tech only; the menu
		// button is the cell's whole content, at the cell's end as the
		// header's right alignment says.
		header: () => <span className="sr-only">Actions</span>,
		meta: { label: "Actions", align: "right" },
		enableSorting: false,
		enableHiding: false,
		cell: ({ row }) => <PortfolioRowActions row={row.original} />,
	},
];
