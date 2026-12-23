"use client";

import type { VirtualItem } from "@tanstack/react-virtual";
import { FileText, MoreHorizontal, Pencil, Trash2 } from "lucide-react";
import {
	getVirtualRowStyle,
	VIRTUAL_ROW_CLASS,
} from "#components/shared/virtualized-table-row";
import { Button } from "#components/ui/button";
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
import { formatPhone } from "#lib/formatters/phone";
import { formatUnitLabel } from "#lib/formatters/unit-label";
import { cn } from "#lib/utils";
import type { TenantItem } from "#types/sections/tenants";
import {
	TENANT_COLUMN_CLASS,
	TenantLeaseStatusBadge,
} from "./tenant-table-helpers";

interface TenantTableRowProps {
	tenant: TenantItem;
	virtualRow: VirtualItem;
	isSelected: boolean;
	onSelect: (id: string) => void;
	onView: (id: string) => void;
	onEdit: (id: string) => void;
	onDelete: (id: string) => void;
	onViewLease: (leaseId: string) => void;
}

export function TenantTableRow({
	tenant,
	virtualRow,
	isSelected,
	onSelect,
	onView,
	onEdit,
	onDelete,
	onViewLease,
}: TenantTableRowProps) {
	// Extract to a local const so TypeScript narrows it into the onClick closure
	// (a `tenant.leaseId` property access is NOT narrowed there → TS2345).
	const leaseId = tenant.leaseId;

	return (
		<tr
			data-index={virtualRow.index}
			aria-rowindex={virtualRow.index + 2}
			role="row"
			style={getVirtualRowStyle(virtualRow)}
			className={cn(
				VIRTUAL_ROW_CLASS,
				"hover:bg-muted/50 transition-colors",
				isSelected && "bg-primary/5",
			)}
		>
			<td className={cn(TENANT_COLUMN_CLASS.checkbox, "px-4 py-0")} role="cell">
				<Checkbox
					checked={isSelected}
					onCheckedChange={() => onSelect(tenant.id)}
					aria-label={`Select ${tenant.fullName}`}
				/>
			</td>
			<td className={cn(TENANT_COLUMN_CLASS.name, "px-4 py-0")} role="cell">
				<button
					onClick={() => onView(tenant.id)}
					className="font-medium text-foreground hover:text-primary-text hover:underline transition-colors text-left truncate"
				>
					{tenant.fullName}
				</button>
			</td>
			<td className={cn(TENANT_COLUMN_CLASS.email, "px-4 py-0")} role="cell">
				<span className="text-sm text-muted-foreground truncate">
					{tenant.email || "—"}
				</span>
			</td>
			<td className={cn(TENANT_COLUMN_CLASS.phone, "px-4 py-0")} role="cell">
				<span className="text-sm text-muted-foreground truncate">
					{tenant.phone ? formatPhone(tenant.phone) : "—"}
				</span>
			</td>
			<td className={cn(TENANT_COLUMN_CLASS.property, "px-4 py-0")} role="cell">
				{tenant.currentProperty ? (
					<div className="text-left min-w-0">
						<p className="mb-0 text-sm text-foreground truncate">
							{tenant.currentProperty}
						</p>
						{tenant.currentUnit && (
							<p className="mb-0 text-xs text-muted-foreground truncate">
								{formatUnitLabel(tenant.currentUnit)}
							</p>
						)}
					</div>
				) : (
					<span className="text-sm text-muted-foreground">—</span>
				)}
			</td>
			<td className={cn(TENANT_COLUMN_CLASS.status, "px-4 py-0")} role="cell">
				<TenantLeaseStatusBadge status={tenant.leaseStatus} />
			</td>
			<td className={cn(TENANT_COLUMN_CLASS.lease, "px-4 py-0")} role="cell">
				{tenant.leaseStatus === "active" && leaseId ? (
					<Button
						variant="ghost"
						size="sm"
						className="h-auto p-0 text-primary-text"
						onClick={() => onViewLease(leaseId)}
					>
						<FileText className="mr-1 size-3.5" />
						View
					</Button>
				) : (
					<span className="text-sm text-muted-foreground">—</span>
				)}
			</td>
			<td className={cn(TENANT_COLUMN_CLASS.actions, "px-4 py-0")} role="cell">
				{/* One "more" menu per row, as the units table's rows have (QA
				    2026-11-29 F34: a pencil and a trash icon here, a menu
				    there). Its button names its tenant ("Actions for Jane Doe",
				    not one "Actions" per row: A-05) and its items say what they
				    do. A confirmed delete's focus is the page's
				    (useDeleteFocusReturn, C-01): the menu leaves with the row. */}
				<DropdownMenu>
					<DropdownMenuTrigger asChild>
						<IconButton
							variant="ghost"
							label={`Actions for ${tenant.fullName}`}
						>
							<MoreHorizontal className="size-4" aria-hidden="true" />
						</IconButton>
					</DropdownMenuTrigger>
					<DropdownMenuContent align="end">
						<DropdownMenuLabel>Actions</DropdownMenuLabel>
						<DropdownMenuItem onClick={() => onEdit(tenant.id)}>
							<Pencil className="mr-2 size-4" aria-hidden="true" />
							Edit tenant
						</DropdownMenuItem>
						<DropdownMenuSeparator />
						<DropdownMenuItem
							variant="destructive"
							onClick={() => onDelete(tenant.id)}
						>
							<Trash2 className="mr-2 size-4" aria-hidden="true" />
							Delete tenant
						</DropdownMenuItem>
					</DropdownMenuContent>
				</DropdownMenu>
			</td>
		</tr>
	);
}
