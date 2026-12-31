"use client";

/**
 * One item of the rent roll's virtual list (66.5 UI-SPEC S2): a property
 * header (44px), a lease or vacant row (64px) or a property subtotal (56px).
 *
 * - UI-06: an untracked lease reads "Not tracked" in every ledger cell and
 *   offers Start tracking, never a $0.00 or a dash (D-04, ROLL-04).
 * - UI-07: a vacant unit shows its label and Vacant, and nothing else.
 * - UI-08: the Days late cell and the narrow line 2 read the one status.
 * - UI-09: Total owed is never coloured; the badge carries the meaning.
 * - UI-10: the unit label opens the lease's ledger; the only action is Send
 *   late notice, on late rows, when the page supplies the handler.
 * - P3 UX-2: with a selection, a lease with an unpaid balance this month has a
 *   checkbox; every other row keeps the column's cell empty.
 * - The subtotal's figures are the ones SQL summed, never added up here.
 *
 * Each cell carries `py-0`: globals.css' base `th, td` padding would push the
 * 44px touch-floor button past the fixed row (fixed-virtual-row-cells).
 */

import type { VirtualItem } from "@tanstack/react-virtual";
import { format } from "date-fns";
import { CircleCheck, Send, TriangleAlert } from "lucide-react";
import Link from "next/link";
import {
	getVirtualRowStyle,
	VIRTUAL_ROW_CLASS,
} from "#components/shared/virtualized-table-row";
import { Badge } from "#components/ui/badge";
import { Checkbox } from "#components/ui/checkbox";
import { IconButton } from "#components/ui/icon-button";
import type {
	RentRollProperty,
	RentRollRow,
} from "#hooks/api/query-keys/rent-roll-keys";
import { formatCount } from "#lib/formatters/count";
import { parseLocalYmd } from "#lib/formatters/date";
import { formatUnitName } from "#lib/formatters/unit-label";
import { cn } from "#lib/utils";
import { formatCurrency } from "#lib/utils/currency";
import { payableLease } from "./rent-roll-bulk";
import type { RentRollItem } from "./rent-roll-items";
import {
	deriveRentRollRowStatus,
	RENT_ROLL_STATUS_LABELS,
	type RentRollRowStatus,
	rentRollTenantName,
} from "./rent-roll-row-status";

/**
 * The roll's columns (UI-SPEC S2), each class applied to its header and its
 * cells so they line up. They step on the table card's own width
 * (`@container/rent-roll`, UI-05), not the viewport's: the sidebar decides
 * what fits. Unit takes the room left over and truncates. Actions has no
 * side padding so the 44px button fits its 48px column. The column ends at
 * the scroll box's clipping edge, so the button sits at its start: the 4px
 * left on its right holds the 3px focus ring, which centring (2px a side)
 * clipped by 1px (66.5 review cycle 5).
 *
 * `select` renders only when a lease can be marked paid; the table then
 * carries `data-selectable`, and Unit gives up its left padding. Below 480px
 * Unit's right padding and Total owed give up the rest of the 40px, so the
 * unit's name and status keep the width they have without the column.
 */
export const RENT_ROLL_COLUMN_CLASS = {
	select: "flex w-10 shrink-0 items-center pl-4 pr-2",
	unit: "flex flex-1 min-w-0 items-center px-4 group-data-selectable/rent-roll:pl-0 @max-[30rem]/rent-roll:group-data-selectable/rent-roll:pr-2",
	leaseRent:
		"hidden @min-[60rem]/rent-roll:flex w-28 shrink-0 items-center justify-end px-2",
	charged:
		"hidden @min-[44rem]/rent-roll:flex w-28 shrink-0 items-center justify-end px-2",
	received:
		"hidden @min-[44rem]/rent-roll:flex w-28 shrink-0 items-center justify-end px-2",
	earlierBalance:
		"hidden @min-[52rem]/rent-roll:flex w-32 shrink-0 items-center justify-end px-2",
	totalOwed:
		"flex w-28 shrink-0 items-center justify-end px-2 @max-[30rem]/rent-roll:group-data-selectable/rent-roll:w-24 @max-[30rem]/rent-roll:group-data-selectable/rent-roll:px-1",
	daysLate:
		"hidden @min-[30rem]/rent-roll:flex w-32 shrink-0 items-center pl-6 pr-2",
	actions: "flex w-12 shrink-0 items-center justify-start px-0",
} as const;

/** Below 480px the Days late column is hidden and line 2 leads with the status. */
const NARROW_ONLY = "@min-[30rem]/rent-roll:hidden";

const START_TRACKING_CLASS =
	"text-primary-text underline-offset-4 hover:underline";

const FIGURE_CLASS =
	"whitespace-nowrap text-sm font-medium tabular-nums text-foreground";

/** The rows checked for the bulk Mark paid, by lease (fix list P3 UX-2). */
export interface RentRollSelection {
	selectedIds: ReadonlySet<string>;
	onToggle: (leaseId: string) => void;
	onToggleAll: () => void;
	/** Whether every lease that can be selected is. */
	allSelected: boolean;
}

type SendLateNotice = (row: RentRollRow, property: RentRollProperty) => void;

interface RentRollTableRowProps {
	item: RentRollItem;
	virtualRow: VirtualItem;
	onSendLateNotice: SendLateNotice | undefined;
	/** Present when the table has its checkbox column. */
	selection: RentRollSelection | undefined;
	/** When tracking starts, by lease, for those where it hasn't yet. */
	startsOn: ReadonlyMap<string, string> | undefined;
	/** Names the unit without opening a ledger (the sample roll). */
	readOnly: boolean;
}

/** The checkbox column's cell on a row that has nothing to select. */
function EmptySelectCell() {
	return (
		<td className={cn(RENT_ROLL_COLUMN_CLASS.select, "py-0")} role="cell" />
	);
}

function ledgerHref(leaseId: string | null): string {
	return `/leases/${leaseId ?? ""}?tab=ledger`;
}

/** A ledger figure in dollars, or Not tracked for an untracked lease (UI-06). */
function LedgerFigure({ value }: { value: number | null }) {
	return value === null ? (
		<span className="text-xs text-muted-foreground">
			{RENT_ROLL_STATUS_LABELS.not_tracked}
		</span>
	) : (
		<span className={FIGURE_CLASS}>{formatCurrency(value)}</span>
	);
}

/** An untracked lease's way to its ledger: the link's text and its name. */
interface TrackingLink {
	text: string;
	label: string;
}

/** "Start tracking", or "Starts Jan 1" when the owner already chose a day. */
function trackingLink(startsOn: string | undefined, who: string): TrackingLink {
	const day = startsOn ? parseLocalYmd(startsOn) : null;
	if (!day) return { text: "Start tracking", label: `Start tracking, ${who}` };
	const text = `Starts ${format(day, "MMM d")}`;
	return { text, label: `${text}, rent tracking, ${who}` };
}

function StartTrackingLink({
	href,
	tracking,
	className,
}: {
	href: string;
	tracking: TrackingLink;
	className?: string;
}) {
	return (
		<Link
			href={href}
			aria-label={tracking.label}
			className={cn(START_TRACKING_CLASS, className)}
		>
			{tracking.text}
		</Link>
	);
}

/** The Days late cell (UI-08). */
function DaysLate({
	status,
	href,
	tracking,
}: {
	status: RentRollRowStatus;
	href: string;
	tracking: TrackingLink;
}) {
	switch (status.kind) {
		case "late":
			return (
				<Badge variant="danger" size="sm">
					<TriangleAlert aria-hidden="true" />
					{`${formatCount(status.daysLate, "day")} late`}
				</Badge>
			);
		case "paid":
			return (
				<Badge variant="success" size="sm">
					<CircleCheck aria-hidden="true" />
					{RENT_ROLL_STATUS_LABELS.paid}
				</Badge>
			);
		case "not_late":
			return (
				<>
					<span aria-hidden="true" className="text-sm text-muted-foreground">
						–
					</span>
					<span className="sr-only">{RENT_ROLL_STATUS_LABELS.not_late}</span>
				</>
			);
		case "not_tracked":
			return (
				<StartTrackingLink
					href={href}
					tracking={tracking}
					className="text-sm"
				/>
			);
		case "vacant":
			return null;
	}
}

/**
 * Line 2's lead below 480px, where the Days late column is hidden: one
 * element per status, a flex item that truncates itself. No box around it
 * clips, so the Start tracking link keeps its 3px focus ring on every side
 * (the VD-34 class; 66.5 review cycle 5). That link is underlined at rest:
 * beside the muted tenant name its colour alone does not set it apart
 * (1.11:1, WCAG 1.4.1). globals.css draws a link's underline transparent
 * until hover, so `decoration-current` paints it, and offset 2 keeps it
 * inside the link's own 16px truncating box.
 */
function NarrowStatus({
	status,
	href,
	tracking,
}: {
	status: RentRollRowStatus;
	href: string;
	tracking: TrackingLink;
}) {
	if (status.kind === "late") {
		return (
			<span
				className={cn(NARROW_ONLY, "min-w-0 truncate text-destructive-text")}
			>
				{`${formatCount(status.daysLate, "day")} late`}
			</span>
		);
	}
	if (status.kind === "paid") {
		return (
			<span className={cn(NARROW_ONLY, "min-w-0 truncate text-success-text")}>
				{RENT_ROLL_STATUS_LABELS.paid}
			</span>
		);
	}
	if (status.kind === "not_tracked") {
		return (
			<StartTrackingLink
				href={href}
				tracking={tracking}
				className={cn(
					NARROW_ONLY,
					"min-w-0 truncate underline decoration-current underline-offset-2",
				)}
			/>
		);
	}
	return null;
}

function rowProps(virtualRow: VirtualItem) {
	return {
		"data-index": virtualRow.index,
		"aria-rowindex": virtualRow.index + 2,
		role: "row",
		style: getVirtualRowStyle(virtualRow),
	} as const;
}

function LeaseRow({
	property,
	row,
	virtualRow,
	onSendLateNotice,
	selection,
	startsOn,
	readOnly,
}: {
	property: RentRollProperty;
	row: RentRollRow;
	virtualRow: VirtualItem;
	onSendLateNotice: SendLateNotice | undefined;
	selection: RentRollSelection | undefined;
	startsOn: ReadonlyMap<string, string> | undefined;
	readOnly: boolean;
}) {
	const status = deriveRentRollRowStatus(row);
	const unitText = formatUnitName(row.unitNumber);
	const tenantName = rentRollTenantName(row);
	const href = ledgerHref(row.leaseId);
	const tracking = trackingLink(
		startsOn?.get(row.leaseId ?? ""),
		`${unitText}, ${tenantName}`,
	);
	const payable = payableLease(row);

	return (
		<tr
			{...rowProps(virtualRow)}
			className={cn(VIRTUAL_ROW_CLASS, "hover:bg-muted/50 transition-colors")}
		>
			{selection === undefined ? null : payable === null ? (
				<EmptySelectCell />
			) : (
				<td className={cn(RENT_ROLL_COLUMN_CLASS.select, "py-0")} role="cell">
					<Checkbox
						aria-label={`Select ${unitText}, ${tenantName}`}
						checked={selection.selectedIds.has(payable.leaseId)}
						onCheckedChange={() => selection.onToggle(payable.leaseId)}
					/>
				</td>
			)}
			<td className={cn(RENT_ROLL_COLUMN_CLASS.unit, "py-0")} role="cell">
				<div className="min-w-0 flex-1">
					{/* The visible label leads the name (label in name); the tenant
					    tells two leases on one unit apart. */}
					{readOnly ? (
						<div className="truncate text-sm font-medium text-foreground">
							{unitText}
						</div>
					) : (
						<Link
							href={href}
							aria-label={`${unitText}, ${tenantName}, open ledger`}
							className="block truncate text-sm font-medium text-foreground hover:text-primary-text hover:underline"
						>
							{unitText}
						</Link>
					)}
					{/* Line 2 is a flex row, not one truncating box. The status
					    lead truncates itself (NarrowStatus); the separator sits in
					    the name's own truncating span, so when the lead takes the
					    whole line at 320px no "·" is left hanging after it. */}
					<div className="flex min-w-0 items-center text-xs text-muted-foreground">
						<NarrowStatus status={status} href={href} tracking={tracking} />
						<span className="min-w-0 flex-1 truncate">
							{status.kind === "late" ||
							status.kind === "paid" ||
							status.kind === "not_tracked" ? (
								<span className={cn(NARROW_ONLY, "whitespace-pre")}>
									{" · "}
								</span>
							) : null}
							{tenantName}
						</span>
					</div>
				</div>
			</td>
			<td className={cn(RENT_ROLL_COLUMN_CLASS.leaseRent, "py-0")} role="cell">
				{row.rentAmount === null ? null : (
					<span className="whitespace-nowrap text-sm tabular-nums text-muted-foreground">
						{formatCurrency(row.rentAmount)}
					</span>
				)}
			</td>
			<td className={cn(RENT_ROLL_COLUMN_CLASS.charged, "py-0")} role="cell">
				<LedgerFigure value={row.charged} />
			</td>
			<td className={cn(RENT_ROLL_COLUMN_CLASS.received, "py-0")} role="cell">
				<LedgerFigure value={row.received} />
			</td>
			<td
				className={cn(RENT_ROLL_COLUMN_CLASS.earlierBalance, "py-0")}
				role="cell"
			>
				<LedgerFigure value={row.earlierBalance} />
			</td>
			<td className={cn(RENT_ROLL_COLUMN_CLASS.totalOwed, "py-0")} role="cell">
				<LedgerFigure value={row.totalOwed} />
			</td>
			<td className={cn(RENT_ROLL_COLUMN_CLASS.daysLate, "py-0")} role="cell">
				<DaysLate status={status} href={href} tracking={tracking} />
			</td>
			<td className={cn(RENT_ROLL_COLUMN_CLASS.actions, "py-0")} role="cell">
				{onSendLateNotice && status.kind === "late" ? (
					<IconButton
						variant="ghost"
						label={`Send late notice to ${tenantName}, ${unitText}`}
						onClick={() => onSendLateNotice(row, property)}
					>
						<Send className="size-4" aria-hidden="true" />
					</IconButton>
				) : null}
			</td>
		</tr>
	);
}

/** UI-07: the unit and Vacant; no link, no figure, no action. */
function VacantRow({
	row,
	virtualRow,
	selectable,
}: {
	row: RentRollRow;
	virtualRow: VirtualItem;
	selectable: boolean;
}) {
	return (
		<tr {...rowProps(virtualRow)} className={VIRTUAL_ROW_CLASS}>
			{selectable ? <EmptySelectCell /> : null}
			<td className={cn(RENT_ROLL_COLUMN_CLASS.unit, "py-0")} role="cell">
				<div className="min-w-0 flex-1">
					<div className="truncate text-sm font-medium text-foreground">
						{formatUnitName(row.unitNumber)}
					</div>
					<div className="truncate text-xs text-muted-foreground">
						{RENT_ROLL_STATUS_LABELS.vacant}
					</div>
				</div>
			</td>
			<td
				className={cn(RENT_ROLL_COLUMN_CLASS.leaseRent, "py-0")}
				role="cell"
			/>
			<td className={cn(RENT_ROLL_COLUMN_CLASS.charged, "py-0")} role="cell" />
			<td className={cn(RENT_ROLL_COLUMN_CLASS.received, "py-0")} role="cell" />
			<td
				className={cn(RENT_ROLL_COLUMN_CLASS.earlierBalance, "py-0")}
				role="cell"
			/>
			<td
				className={cn(RENT_ROLL_COLUMN_CLASS.totalOwed, "py-0")}
				role="cell"
			/>
			<td className={cn(RENT_ROLL_COLUMN_CLASS.daysLate, "py-0")} role="cell" />
			<td className={cn(RENT_ROLL_COLUMN_CLASS.actions, "py-0")} role="cell" />
		</tr>
	);
}

/** The property's figures as SQL summed them; Lease rent is never totalled. */
function SubtotalRow({
	property,
	virtualRow,
	selectable,
}: {
	property: RentRollProperty;
	virtualRow: VirtualItem;
	selectable: boolean;
}) {
	const { subtotal } = property;
	// No top border of its own: the body's divide-y already rules the line
	// above it, and a second 1px under that read as a 2px rule (66.5-24).
	return (
		<tr {...rowProps(virtualRow)} className={VIRTUAL_ROW_CLASS}>
			{selectable ? <EmptySelectCell /> : null}
			<td className={cn(RENT_ROLL_COLUMN_CLASS.unit, "py-0")} role="cell">
				<div className="min-w-0 flex-1">
					<div className="truncate text-sm font-medium text-foreground">
						{`${property.propertyName} total`}
					</div>
					{subtotal.untrackedLeases > 0 ? (
						<div className="truncate text-xs text-muted-foreground">
							{`${formatCount(subtotal.untrackedLeases, "lease")} not tracked, left out`}
						</div>
					) : null}
				</div>
			</td>
			<td
				className={cn(RENT_ROLL_COLUMN_CLASS.leaseRent, "py-0")}
				role="cell"
			/>
			<td className={cn(RENT_ROLL_COLUMN_CLASS.charged, "py-0")} role="cell">
				<LedgerFigure value={subtotal.charged} />
			</td>
			<td className={cn(RENT_ROLL_COLUMN_CLASS.received, "py-0")} role="cell">
				<LedgerFigure value={subtotal.received} />
			</td>
			<td
				className={cn(RENT_ROLL_COLUMN_CLASS.earlierBalance, "py-0")}
				role="cell"
			>
				<LedgerFigure value={subtotal.earlierBalance} />
			</td>
			<td className={cn(RENT_ROLL_COLUMN_CLASS.totalOwed, "py-0")} role="cell">
				<LedgerFigure value={subtotal.totalOwed} />
			</td>
			<td className={cn(RENT_ROLL_COLUMN_CLASS.daysLate, "py-0")} role="cell" />
			<td className={cn(RENT_ROLL_COLUMN_CLASS.actions, "py-0")} role="cell" />
		</tr>
	);
}

/**
 * The property's name and unit count, one header cell spanning the row. The
 * base `th` rule's semibold weight and muted fill are cancelled: the row
 * carries the tint.
 */
function PropertyHeaderRow({
	property,
	virtualRow,
	selectable,
}: {
	property: RentRollProperty;
	virtualRow: VirtualItem;
	selectable: boolean;
}) {
	return (
		<tr
			{...rowProps(virtualRow)}
			className={cn(VIRTUAL_ROW_CLASS, "bg-muted/40")}
		>
			<th
				role="rowheader"
				aria-colspan={selectable ? 9 : 8}
				className="flex min-w-0 flex-1 items-center bg-transparent px-4 py-0 text-sm font-medium text-foreground"
			>
				<span className="truncate">{property.propertyName}</span>
				<span className="ml-2 shrink-0 text-xs font-normal text-muted-foreground">
					{formatCount(property.unitCount, "unit")}
				</span>
			</th>
		</tr>
	);
}

export function RentRollTableRow({
	item,
	virtualRow,
	onSendLateNotice,
	selection,
	startsOn,
	readOnly,
}: RentRollTableRowProps) {
	const selectable = selection !== undefined;
	switch (item.kind) {
		case "property":
			return (
				<PropertyHeaderRow
					property={item.property}
					virtualRow={virtualRow}
					selectable={selectable}
				/>
			);
		case "lease":
			return (
				<LeaseRow
					property={item.property}
					row={item.row}
					virtualRow={virtualRow}
					onSendLateNotice={onSendLateNotice}
					selection={selection}
					startsOn={startsOn}
					readOnly={readOnly}
				/>
			);
		case "vacant":
			return (
				<VacantRow
					row={item.row}
					virtualRow={virtualRow}
					selectable={selectable}
				/>
			);
		case "subtotal":
			return (
				<SubtotalRow
					property={item.property}
					virtualRow={virtualRow}
					selectable={selectable}
				/>
			);
	}
}
