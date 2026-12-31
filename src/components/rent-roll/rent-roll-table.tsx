"use client";

/**
 * The rent roll table (66.5 UI-SPEC S2, UI-04, D-10): the virtualized flex
 * table of the expenses, tenants and properties lists. An owner's unit count
 * is unbounded, so only the items in view are in the DOM. The RPC's property
 * groups are flattened into headers, rows and subtotals (`flattenRentRoll`),
 * each kind at its fixed height, in the RPC's order.
 *
 * No sorting and no totals of its own: every figure is the one SQL sent, and
 * the grand total is the page's strip (UI-01), not a row here.
 */

import { useVirtualizer } from "@tanstack/react-virtual";
import { useRef } from "react";
import { Checkbox } from "#components/ui/checkbox";
import { ScrollRegion } from "#components/ui/scroll-region";
import type {
	RentRoll,
	RentRollProperty,
	RentRollRow,
} from "#hooks/api/query-keys/rent-roll-keys";
import { cn } from "#lib/utils";
import {
	flattenRentRoll,
	RENT_ROLL_ITEM_HEIGHT,
	type RentRollItem,
} from "./rent-roll-items";
import { rentRollMonthLabel } from "./rent-roll-month";
import {
	RENT_ROLL_COLUMN_CLASS,
	type RentRollSelection,
	RentRollTableRow,
} from "./rent-roll-table-row";

const HEADER_CELL_CLASS =
	"py-3 text-sm font-medium text-foreground whitespace-nowrap";

/** The header row's visible columns, in order, before Actions. */
const HEADER_COLUMNS = [
	{ label: "Unit", className: RENT_ROLL_COLUMN_CLASS.unit },
	{ label: "Lease rent", className: RENT_ROLL_COLUMN_CLASS.leaseRent },
	{ label: "Charged", className: RENT_ROLL_COLUMN_CLASS.charged },
	{ label: "Received", className: RENT_ROLL_COLUMN_CLASS.received },
	{
		label: "Earlier balance",
		className: RENT_ROLL_COLUMN_CLASS.earlierBalance,
	},
	{ label: "Total owed", className: RENT_ROLL_COLUMN_CLASS.totalOwed },
	{ label: "Days late", className: RENT_ROLL_COLUMN_CLASS.daysLate },
] as const;

interface RentRollTableProps {
	roll: RentRoll;
	/** Opens the late notice for a late row; without it no row offers one. */
	onSendLateNotice?: (row: RentRollRow, property: RentRollProperty) => void;
	/** The bulk Mark paid's selection; without it there is no checkbox column. */
	selection?: RentRollSelection;
	/** When tracking starts, by lease, for those where it hasn't yet. */
	startsOn?: ReadonlyMap<string, string>;
	/** The sample roll: its leases do not exist, so no unit opens a ledger. */
	readOnly?: boolean;
}

/** A key that follows the item, not its index, across months. */
function itemKey(item: RentRollItem): string {
	switch (item.kind) {
		case "property":
		case "subtotal":
			return `${item.kind}:${item.property.propertyId}`;
		case "lease":
		case "vacant":
			return `${item.kind}:${item.row.unitId}:${item.row.leaseId ?? ""}`;
	}
}

export function RentRollTable({
	roll,
	onSendLateNotice,
	selection,
	startsOn,
	readOnly = false,
}: RentRollTableProps) {
	const items = flattenRentRoll(roll);
	const tableScrollRef = useRef<HTMLDivElement>(null);
	const rowVirtualizer = useVirtualizer({
		count: items.length,
		getScrollElement: () => tableScrollRef.current,
		estimateSize: (index) =>
			RENT_ROLL_ITEM_HEIGHT[items[index]?.kind ?? "lease"],
		// The virtualizer re-measures when getItemKey changes, never when only
		// estimateSize does: keying by item (a new function per roll) makes a
		// roll of the same length but another mix of kinds take its own heights.
		getItemKey: (index) => {
			const item = items[index];
			return item ? itemKey(item) : index;
		},
		overscan: 5,
	});

	return (
		// A tab stop while it scrolls (WCAG 2.1.1): a roll of vacant rows only,
		// or one whose links are not yet rendered, has nothing else to focus.
		// A named region, so that stop says what it is (4.1.2). scroll-pt-12
		// (48px) clears the 45px sticky header: a row control Tab scrolls into
		// view stops below it, never under it (2.4.11). scroll-pb-1 (4px) pads
		// the bottom edge: a control forward Tab brings in there stops 4px
		// above it, so the edge clips none of its 3px focus ring, as the
		// sidebar's scroll-py-2 does (VD-34).
		<ScrollRegion
			ref={tableScrollRef}
			role="region"
			aria-label={`Rent roll, ${rentRollMonthLabel(roll.month.slice(0, 7))}`}
			className="overflow-auto scroll-pt-12 scroll-pb-1 max-h-[max(20rem,calc(100dvh-420px))]"
		>
			{/* grid/flex strip the implicit table ARIA roles, so explicit role
			    attributes are restored on every structural element (the
			    expenses table precedent). */}
			<table
				className="group/rent-roll grid w-full"
				role="table"
				data-selectable={selection ? "" : undefined}
				aria-rowcount={items.length + 1}
			>
				<thead
					className="grid sticky top-0 z-10 bg-muted border-b border-border"
					role="rowgroup"
				>
					<tr className="flex w-full" role="row" aria-rowindex={1}>
						{selection ? (
							<th
								role="columnheader"
								className={cn(RENT_ROLL_COLUMN_CLASS.select, "py-3")}
							>
								<Checkbox
									aria-label="Select all leases with an unpaid balance"
									checked={selection.allSelected}
									onCheckedChange={() => selection.onToggleAll()}
								/>
							</th>
						) : null}
						{HEADER_COLUMNS.map((column) => (
							<th
								key={column.label}
								role="columnheader"
								className={cn(column.className, HEADER_CELL_CLASS)}
							>
								{column.label}
							</th>
						))}
						<th
							role="columnheader"
							className={cn(RENT_ROLL_COLUMN_CLASS.actions, HEADER_CELL_CLASS)}
						>
							<span className="sr-only">Actions</span>
						</th>
					</tr>
				</thead>
				<tbody
					className="relative grid divide-y divide-border"
					role="rowgroup"
					style={{ height: `${rowVirtualizer.getTotalSize()}px` }}
				>
					{rowVirtualizer.getVirtualItems().map((virtualRow) => {
						const item = items[virtualRow.index];
						if (!item) return null;
						return (
							<RentRollTableRow
								key={itemKey(item)}
								item={item}
								virtualRow={virtualRow}
								onSendLateNotice={onSendLateNotice}
								selection={selection}
								startsOn={startsOn}
								readOnly={readOnly}
							/>
						);
					})}
				</tbody>
			</table>
		</ScrollRegion>
	);
}
