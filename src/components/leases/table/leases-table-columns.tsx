import type { VirtualItem } from "@tanstack/react-virtual";
import {
	ArrowUpDown,
	Eye,
	MoreHorizontal,
	Pencil,
	RefreshCw,
	XCircle,
} from "lucide-react";
import type { ReactNode } from "react";
import { getStatusConfig } from "#components/leases/detail/lease-detail-utils";
import {
	getVirtualRowStyle,
	VIRTUAL_ROW_CLASS,
} from "#components/shared/virtualized-table-row";
import { Badge } from "#components/ui/badge";
import { Checkbox } from "#components/ui/checkbox";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuLabel,
	DropdownMenuSeparator,
	DropdownMenuTrigger,
} from "#components/ui/dropdown-menu";
import { IconButton } from "#components/ui/icon-button";
import { MONTH_TO_MONTH_LABEL } from "#lib/constants/status-types";
import { formatDate } from "#lib/formatters/date";
import { formatUnitLabel } from "#lib/formatters/unit-label";
import { cn } from "#lib/utils";
import { formatLeaseMoney } from "#lib/utils/currency";
import type { LeaseDisplay, SortField } from "./lease-utils";

/**
 * Per-column layout classes shared by the leases `<thead>` cells and the
 * flex-row `<td>`s so columns stay aligned with the header. Header + rows apply
 * the SAME class per column; responsive columns (property: `hidden lg:flex`,
 * rent: `hidden md:flex`) toggle on both together.
 *
 * QA 2026-11-29 F44: Property takes the larger share of the free width
 * (`flex-[1.5]` beside Tenant's `flex-1`); a fixed 12rem truncated property
 * names while Tenant took the rest. Actions is one 44px menu button on every
 * row, so its cell no longer sizes to the most actions a row has.
 */
export const LEASE_COLUMN_CLASS = {
	checkbox: "flex w-12 shrink-0 items-center",
	tenant: "flex flex-1 min-w-0 items-center",
	property: "hidden lg:flex flex-[1.5] min-w-0 items-center",
	rent: "hidden md:flex w-28 shrink-0 items-center justify-end",
	status: "flex w-32 shrink-0 items-center",
	actions: "flex w-20 shrink-0 items-center justify-end",
} as const;

/**
 * A column header's label: title case at the body size, as the dashboard's
 * portfolio table writes its headers (QA 2026-11-29 F44: these were small
 * uppercase).
 */
export const LEASE_HEADER_LABEL_CLASS = "text-sm font-medium text-foreground";

export function SortHeader({
	field,
	sortField,
	children,
	className = "",
	onSort,
}: {
	field: SortField;
	sortField: SortField;
	children: ReactNode;
	className?: string;
	onSort: (field: SortField) => void;
}) {
	return (
		<button
			onClick={() => onSort(field)}
			className={`flex items-center gap-1 hover:text-foreground transition-colors group ${className}`}
		>
			{children}
			<ArrowUpDown
				className={`w-3.5 h-3.5 transition-colors ${sortField === field ? "text-primary" : "text-muted-foreground/50 group-hover:text-muted-foreground"}`}
			/>
		</button>
	);
}

function StatusBadge({ status }: { status: string }) {
	const config = getStatusConfig(status);
	return <Badge variant={config.variant}>{config.label}</Badge>;
}

interface LeaseRowProps {
	lease: LeaseDisplay;
	virtualRow: VirtualItem;
	measureElement: (node: Element | null) => void;
	isSelected: boolean;
	onToggleSelect: (id: string) => void;
	onView: (id: string) => void;
	onEdit: (id: string) => void;
	onRenew: (lease: LeaseDisplay) => void;
	onTerminate: (lease: LeaseDisplay) => void;
}

export function LeaseRow({
	lease,
	virtualRow,
	measureElement,
	isSelected,
	onToggleSelect,
	onView,
	onEdit,
	onRenew,
	onTerminate,
}: LeaseRowProps) {
	const unitLabel = formatUnitLabel(lease.original.unit?.unit_number);
	return (
		<tr
			ref={measureElement}
			data-index={virtualRow.index}
			aria-rowindex={virtualRow.index + 2}
			role="row"
			style={getVirtualRowStyle(virtualRow, { measured: true })}
			className={cn(
				VIRTUAL_ROW_CLASS,
				"hover:bg-muted/50 transition-colors",
				isSelected && "bg-primary/5",
			)}
		>
			<td className={cn(LEASE_COLUMN_CLASS.checkbox, "px-4 py-3")} role="cell">
				<Checkbox
					checked={isSelected}
					onCheckedChange={() => onToggleSelect(lease.id)}
					aria-label={`Select lease ${lease.tenantName}`}
				/>
			</td>
			<td className={cn(LEASE_COLUMN_CLASS.tenant, "px-4 py-3")} role="cell">
				<div className="min-w-0">
					<button
						onClick={() => onView(lease.id)}
						className="font-medium text-foreground hover:text-primary-text hover:underline transition-colors text-left truncate max-w-full"
					>
						{lease.tenantName}
					</button>
					<p className="mb-0 text-xs text-muted-foreground truncate">
						{formatDate(lease.startDate, { fallback: "N/A" })} -{" "}
						{lease.endDate === null
							? MONTH_TO_MONTH_LABEL
							: formatDate(lease.endDate, { fallback: "N/A" })}
					</p>
					<p className="mb-0 text-sm text-muted-foreground lg:hidden truncate">
						{lease.propertyName}
					</p>
				</div>
			</td>
			<td className={cn(LEASE_COLUMN_CLASS.property, "px-4 py-3")} role="cell">
				<div className="min-w-0">
					<p className="mb-0 text-sm text-foreground truncate">
						{lease.propertyName}
					</p>
					{/* "Unit 4B", a named unit bare, and no line for a unit with
					    no number (QA 2026-11-29 F37: "Unit N/A"). */}
					{unitLabel && (
						<p className="mb-0 text-xs text-muted-foreground truncate">
							{unitLabel}
						</p>
					)}
				</div>
			</td>
			{/* Monthly rent, integer whole dollars (QA 2026-11-29 F44, F30). */}
			<td className={cn(LEASE_COLUMN_CLASS.rent, "px-4 py-3")} role="cell">
				<span className="text-sm text-foreground tabular-nums">
					{formatLeaseMoney(lease.rentAmount)}
				</span>
			</td>
			<td className={cn(LEASE_COLUMN_CLASS.status, "px-4 py-3")} role="cell">
				<StatusBadge status={lease.status} />
			</td>
			<td className={cn(LEASE_COLUMN_CLASS.actions, "px-4 py-3")} role="cell">
				{/* One menu per row, as the units list has (QA 2026-11-29 F44): a
				    draft row's two icons and an active row's four put each row's
				    actions at a different width and position. The menu lists only
				    the actions the row's lease takes. */}
				<DropdownMenu>
					<DropdownMenuTrigger asChild>
						<IconButton
							variant="ghost"
							label={`Actions for lease ${lease.tenantName}`}
						>
							<MoreHorizontal className="size-4" aria-hidden="true" />
						</IconButton>
					</DropdownMenuTrigger>
					<DropdownMenuContent align="end">
						<DropdownMenuLabel>Actions</DropdownMenuLabel>
						<DropdownMenuItem onClick={() => onView(lease.id)}>
							<Eye className="mr-2 size-4" aria-hidden="true" />
							View Lease
						</DropdownMenuItem>
						<DropdownMenuItem onClick={() => onEdit(lease.id)}>
							<Pencil className="mr-2 size-4" aria-hidden="true" />
							Edit Lease
						</DropdownMenuItem>
						{/* The stored status, not the row's: an active lease within 30
						    days of its end shows "Expiring", and is the one most in
						    need of renewal. */}
						{lease.original.lease_status === "active" && (
							<>
								<DropdownMenuSeparator />
								<DropdownMenuItem onClick={() => onRenew(lease)}>
									<RefreshCw className="mr-2 size-4" aria-hidden="true" />
									Renew Lease
								</DropdownMenuItem>
								<DropdownMenuItem
									variant="destructive"
									onClick={() => onTerminate(lease)}
								>
									<XCircle className="mr-2 size-4" aria-hidden="true" />
									Terminate Lease
								</DropdownMenuItem>
							</>
						)}
					</DropdownMenuContent>
				</DropdownMenu>
			</td>
		</tr>
	);
}
