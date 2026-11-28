"use client";

import type { VirtualItem } from "@tanstack/react-virtual";
import { Building2, Eye, MapPin, Pencil, Trash2, Wrench } from "lucide-react";
import Image from "next/image";
import { OccupancyBadge } from "#components/dashboard/components/occupancy-badge";
import {
	getVirtualRowStyle,
	VIRTUAL_ROW_CLASS,
} from "#components/shared/virtualized-table-row";
import { Badge } from "#components/ui/badge";
import { Button } from "#components/ui/button";
import { Checkbox } from "#components/ui/checkbox";
import {
	Tooltip,
	TooltipContent,
	TooltipTrigger,
} from "#components/ui/tooltip";
import {
	portfolioOccupancy,
	propertyTypeLabel,
} from "#lib/constants/status-types";
import { cn } from "#lib/utils";
import { formatCurrency } from "#lib/utils/currency";
import type { ColumnId } from "./property-table-types";
import { PROPERTY_COLUMN_CLASS } from "./property-table-types";
import type { PropertyItem } from "./types";

interface PropertyTableRowProps {
	property: PropertyItem;
	virtualRow: VirtualItem;
	isSelected: boolean;
	visibleColumns: Set<ColumnId>;
	onSelectRow: (id: string) => void;
	onView: ((id: string) => void) | undefined;
	onEdit: ((id: string) => void) | undefined;
	onDelete: ((id: string) => void) | undefined;
}

export function PropertyTableRow({
	property,
	virtualRow,
	isSelected,
	visibleColumns,
	onSelectRow,
	onView,
	onEdit,
	onDelete,
}: PropertyTableRowProps) {
	const isColumnVisible = (columnId: ColumnId) => visibleColumns.has(columnId);

	return (
		<tr
			data-index={virtualRow.index}
			aria-rowindex={virtualRow.index + 2}
			role="row"
			style={getVirtualRowStyle(virtualRow)}
			className={cn(
				VIRTUAL_ROW_CLASS,
				"hover:bg-muted/30 transition-colors",
				isSelected && "bg-primary/5",
			)}
		>
			<td
				className={cn(PROPERTY_COLUMN_CLASS.checkbox, "px-4 py-3")}
				role="cell"
			>
				<Checkbox
					aria-label={`Select ${property.name}`}
					checked={isSelected}
					onCheckedChange={() => onSelectRow(property.id)}
				/>
			</td>
			{isColumnVisible("property") && (
				<td
					className={cn(PROPERTY_COLUMN_CLASS.property, "px-4 py-3")}
					role="cell"
				>
					<div className="flex items-center gap-3 min-w-0">
						<div className="w-10 h-10 rounded-sm overflow-hidden bg-muted shrink-0">
							{property.imageUrl ? (
								<Image
									src={property.imageUrl}
									alt={property.name}
									width={40}
									height={40}
									className="object-cover w-full h-full"
								/>
							) : (
								<div className="w-full h-full flex items-center justify-center">
									<Building2 className="w-5 h-5 text-muted-foreground" />
								</div>
							)}
						</div>
						<div className="min-w-0">
							{/* Truncated in its column, the whole name stays in the text
							    (assistive technology reads it) and shows on hover. */}
							<p
								className="mb-0 font-medium text-foreground truncate"
								title={property.name}
							>
								{property.name}
							</p>
							<p className="mb-0 text-xs text-muted-foreground truncate">
								{propertyTypeLabel(property.propertyType)}
							</p>
						</div>
					</div>
				</td>
			)}
			{isColumnVisible("address") && (
				<td
					className={cn(PROPERTY_COLUMN_CLASS.address, "px-4 py-3")}
					role="cell"
				>
					<div className="flex items-center gap-1.5 text-sm text-muted-foreground min-w-0">
						<MapPin className="w-3.5 h-3.5 shrink-0" />
						<span className="truncate">
							{property.addressLine1}, {property.city}
						</span>
					</div>
				</td>
			)}
			{isColumnVisible("units") && (
				<td
					className={cn(PROPERTY_COLUMN_CLASS.units, "px-4 py-3")}
					role="cell"
				>
					<span className="text-sm font-medium text-foreground">
						{property.occupiedUnits}/{property.totalUnits}
					</span>
				</td>
			)}
			{isColumnVisible("occupancy") && (
				<td
					className={cn(PROPERTY_COLUMN_CLASS.occupancy, "px-4 py-3")}
					role="cell"
				>
					<div className="flex items-center gap-2">
						<div className="w-16 h-2 bg-muted rounded-full overflow-hidden">
							<div
								className={cn(
									"h-full rounded-full",
									property.totalUnits > 0 &&
										property.occupiedUnits >= property.totalUnits
										? "bg-success-text"
										: property.occupancyRate >= 80
											? "bg-info-text"
											: "bg-warning-text",
								)}
								style={{ width: `${property.occupancyRate}%` }}
							/>
						</div>
						<span className="text-sm font-medium text-foreground">
							{property.occupancyRate}%
						</span>
					</div>
				</td>
			)}
			{isColumnVisible("status") && (
				<td
					className={cn(PROPERTY_COLUMN_CLASS.status, "px-4 py-3")}
					role="cell"
				>
					{/* B-04: occupancy from occupied/total units, the dashboard's
					    badge. "Full" showed whenever no unit was available or in
					    maintenance: at zero units, or with a reserved one. */}
					<div className="flex items-center gap-1">
						<OccupancyBadge
							occupancy={portfolioOccupancy(
								property.occupiedUnits,
								property.totalUnits,
							)}
						/>
						{property.maintenanceUnits > 0 && (
							<Badge variant="warning" className="border-0">
								<Wrench className="w-3 h-3 mr-1" aria-hidden="true" />
								{property.maintenanceUnits}
								<span className="sr-only"> in maintenance</span>
							</Badge>
						)}
					</div>
				</td>
			)}
			{isColumnVisible("revenue") && (
				<td
					className={cn(PROPERTY_COLUMN_CLASS.revenue, "px-4 py-3")}
					role="cell"
				>
					<span className="text-sm font-medium text-success-text">
						{formatCurrency(property.monthlyRevenue)}
					</span>
				</td>
			)}
			<td
				className={cn(PROPERTY_COLUMN_CLASS.actions, "px-4 py-3")}
				role="cell"
			>
				<div className="flex items-center justify-end gap-1">
					<Tooltip>
						<TooltipTrigger asChild>
							<Button
								variant="ghost"
								size="icon"
								onClick={() => onView?.(property.id)}
								className="size-8 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1"
								aria-label={`View ${property.name}`}
							>
								<Eye className="w-4 h-4" />
							</Button>
						</TooltipTrigger>
						<TooltipContent>View</TooltipContent>
					</Tooltip>
					<Tooltip>
						<TooltipTrigger asChild>
							<Button
								variant="ghost"
								size="icon"
								onClick={() => onEdit?.(property.id)}
								className="size-8 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1"
								aria-label={`Edit ${property.name}`}
							>
								<Pencil className="w-4 h-4" />
							</Button>
						</TooltipTrigger>
						<TooltipContent>Edit</TooltipContent>
					</Tooltip>
					<Tooltip>
						<TooltipTrigger asChild>
							<Button
								variant="ghost"
								size="icon"
								onClick={() => onDelete?.(property.id)}
								className="size-8 hover:text-destructive-text hover:bg-destructive/10 dark:hover:bg-destructive/10 dark:hover:text-destructive-text focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1"
								aria-label={`Delete ${property.name}`}
							>
								<Trash2 className="w-4 h-4" />
							</Button>
						</TooltipTrigger>
						<TooltipContent>Delete</TooltipContent>
					</Tooltip>
				</div>
			</td>
		</tr>
	);
}
