"use client";

import type { VirtualItem } from "@tanstack/react-virtual";
import { FileText, Pencil, Trash2 } from "lucide-react";
import {
	getVirtualRowStyle,
	VIRTUAL_ROW_CLASS,
} from "#components/shared/virtualized-table-row";
import { Button } from "#components/ui/button";
import { Checkbox } from "#components/ui/checkbox";
import {
	Tooltip,
	TooltipContent,
	TooltipTrigger,
} from "#components/ui/tooltip";
import { formatPhone } from "#lib/formatters/phone";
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
			<td className={cn(TENANT_COLUMN_CLASS.checkbox, "px-4 py-2")} role="cell">
				<Checkbox
					checked={isSelected}
					onCheckedChange={() => onSelect(tenant.id)}
					aria-label={`Select ${tenant.fullName}`}
				/>
			</td>
			<td className={cn(TENANT_COLUMN_CLASS.name, "px-4 py-2")} role="cell">
				<button
					onClick={() => onView(tenant.id)}
					className="font-medium text-foreground hover:text-primary-text hover:underline transition-colors text-left truncate"
				>
					{tenant.fullName}
				</button>
			</td>
			<td className={cn(TENANT_COLUMN_CLASS.email, "px-4 py-2")} role="cell">
				<span className="text-sm text-muted-foreground truncate">
					{tenant.email}
				</span>
			</td>
			<td className={cn(TENANT_COLUMN_CLASS.phone, "px-4 py-2")} role="cell">
				<span className="text-sm text-muted-foreground truncate">
					{tenant.phone ? formatPhone(tenant.phone) : "—"}
				</span>
			</td>
			<td className={cn(TENANT_COLUMN_CLASS.property, "px-4 py-2")} role="cell">
				{tenant.currentProperty ? (
					<div className="text-left min-w-0">
						<p className="mb-0 text-sm text-foreground truncate">
							{tenant.currentProperty}
						</p>
						{tenant.currentUnit && (
							<p className="mb-0 text-xs text-muted-foreground truncate">
								Unit {tenant.currentUnit}
							</p>
						)}
					</div>
				) : (
					<span className="text-sm text-muted-foreground">—</span>
				)}
			</td>
			<td className={cn(TENANT_COLUMN_CLASS.status, "px-4 py-2")} role="cell">
				<TenantLeaseStatusBadge status={tenant.leaseStatus} />
			</td>
			<td className={cn(TENANT_COLUMN_CLASS.lease, "px-4 py-2")} role="cell">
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
			<td className={cn(TENANT_COLUMN_CLASS.actions, "px-4 py-2")} role="cell">
				{/* A-05: each icon button names its tenant ("Edit Jane Doe", not
				    one "Edit" per row) and shows its action on hover, as the
				    properties table's row actions do. */}
				<div className="flex items-center justify-end gap-1">
					<Tooltip>
						<TooltipTrigger asChild>
							<Button
								variant="ghost"
								size="icon"
								className="h-8 w-8 min-h-8 min-w-8"
								onClick={() => onEdit(tenant.id)}
								aria-label={`Edit ${tenant.fullName}`}
							>
								<Pencil className="h-4 w-4" aria-hidden="true" />
							</Button>
						</TooltipTrigger>
						<TooltipContent>Edit</TooltipContent>
					</Tooltip>
					<Tooltip>
						<TooltipTrigger asChild>
							<Button
								variant="ghost"
								size="icon"
								className="h-8 w-8 min-h-8 min-w-8 text-destructive-text hover:text-destructive-text hover:bg-destructive/10 dark:hover:bg-destructive/10 dark:hover:text-destructive-text"
								onClick={() => onDelete(tenant.id)}
								aria-label={`Delete ${tenant.fullName}`}
							>
								<Trash2 className="h-4 w-4" aria-hidden="true" />
							</Button>
						</TooltipTrigger>
						<TooltipContent>Delete</TooltipContent>
					</Tooltip>
				</div>
			</td>
		</tr>
	);
}
