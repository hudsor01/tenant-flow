"use client";

import {
	Bath,
	Bed,
	DollarSign,
	MoreHorizontal,
	Pencil,
	Ruler,
	Trash2,
} from "lucide-react";
import Link from "next/link";
import { Badge } from "#components/ui/badge";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuSeparator,
	DropdownMenuTrigger,
} from "#components/ui/dropdown-menu";
import { IconButton } from "#components/ui/icon-button";
import { TableCell, TableRow } from "#components/ui/table";
import { cn } from "#lib/utils";
import type { Unit, UnitStatus } from "#types/core";
import {
	formatUnitCurrency,
	statusConfig,
} from "./property-units-table-config";

interface UnitTableRowProps {
	unit: Unit;
	onDelete: (unit: Unit) => void;
}

export function UnitTableRow({ unit, onDelete }: UnitTableRowProps) {
	const status = (unit.status as UnitStatus) || "available";
	const config = statusConfig[status];
	const StatusIcon = config.icon;

	return (
		<TableRow>
			<TableCell className="font-medium">{unit.unit_number || "-"}</TableCell>
			<TableCell className="hidden sm:table-cell">
				<div className="flex items-center gap-3">
					<span className="flex items-center gap-1">
						<Bed className="size-3 text-muted-foreground" />
						{unit.bedrooms ?? 0}
					</span>
					<span className="flex items-center gap-1">
						<Bath className="size-3 text-muted-foreground" />
						{unit.bathrooms ?? 0}
					</span>
				</div>
			</TableCell>
			<TableCell className="hidden md:table-cell">
				{unit.square_feet ? (
					<span className="flex items-center gap-1">
						<Ruler className="size-3 text-muted-foreground" />
						{unit.square_feet.toLocaleString()}
					</span>
				) : (
					"-"
				)}
			</TableCell>
			<TableCell>
				<span className="flex items-center gap-1 font-medium">
					<DollarSign className="size-3 text-muted-foreground" />
					{formatUnitCurrency(unit.rent_amount)}
				</span>
			</TableCell>
			<TableCell>
				<Badge variant={config.variant}>
					<StatusIcon className="size-3" />
					{config.label}
				</Badge>
			</TableCell>
			<TableCell className="hidden lg:table-cell">
				{status === "occupied" ? (
					<span className="text-muted-foreground">Tenant assigned</span>
				) : (
					<span className="text-muted-foreground">-</span>
				)}
			</TableCell>
			<TableCell className="text-right">
				<DropdownMenu>
					<DropdownMenuTrigger asChild>
						<IconButton
							variant="ghost"
							className="size-8"
							label={`Actions for unit ${unit.unit_number}`}
						>
							<MoreHorizontal className="size-4" />
						</IconButton>
					</DropdownMenuTrigger>
					<DropdownMenuContent align="end">
						{/* C-02: the unit's edit route, a modal over the property. */}
						<DropdownMenuItem asChild className="gap-2">
							<Link
								href={`/units/${unit.id}/edit?property=${encodeURIComponent(unit.property_id)}`}
							>
								<Pencil className="size-4" />
								Edit
							</Link>
						</DropdownMenuItem>
						<DropdownMenuSeparator />
						<DropdownMenuItem
							onClick={() => onDelete(unit)}
							disabled={status === "occupied"}
							variant="destructive"
							className={cn(
								"gap-2",
								status === "occupied" && "opacity-50 cursor-not-allowed",
							)}
						>
							<Trash2 className="size-4" />
							Delete
						</DropdownMenuItem>
					</DropdownMenuContent>
				</DropdownMenu>
			</TableCell>
		</TableRow>
	);
}
