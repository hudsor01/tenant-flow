"use client";

import {
	Building2,
	EditIcon,
	MoreHorizontalIcon,
	TrashIcon,
} from "lucide-react";
import Link from "next/link";
import { Badge } from "#components/ui/badge";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuLabel,
	DropdownMenuSeparator,
	DropdownMenuTrigger,
} from "#components/ui/dropdown-menu";
import { IconButton } from "#components/ui/icon-button";
import type { UnitListRow } from "#hooks/api/query-keys/unit-keys";
import { cn } from "#lib/utils";

interface UnitActionsProps {
	unit: UnitListRow;
	/** Opens the page's delete confirmation for this unit (C-01). */
	onDelete: (unit: UnitListRow) => void;
}

/**
 * A unit row's actions menu (QA 2026-11-28 C-02, D11).
 *
 * Edit opens the unit route, intercepted as a modal over the list, with
 * `?property=` when the row names its property, as the property detail's Edit
 * does. The list's columns already show every field the old View Details
 * dialog repeated, so the menu links to the unit's property instead. The
 * delete confirmation lives on the page (C-01): the row, and this menu with
 * it, leaves the list once the delete lands, so the page sends focus to the
 * list.
 */
export function UnitActions({ unit, onDelete }: UnitActionsProps) {
	const canDelete = unit.status !== "occupied";
	const propertyKnown = unit.propertyName !== null;
	const editHref = propertyKnown
		? `/units/${unit.id}/edit?property=${encodeURIComponent(unit.property_id)}`
		: `/units/${unit.id}/edit`;

	return (
		<div className="flex-center">
			<DropdownMenu>
				<DropdownMenuTrigger asChild>
					<IconButton
						variant="ghost"
						label={`Actions for unit ${unit.unit_number}`}
						className="text-muted-foreground hover:text-foreground"
					>
						<MoreHorizontalIcon className="size-4" aria-hidden="true" />
					</IconButton>
				</DropdownMenuTrigger>
				<DropdownMenuContent align="end" className="w-56">
					<DropdownMenuLabel className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
						Unit <span className="normal-case">{unit.unit_number}</span> Actions
					</DropdownMenuLabel>
					<DropdownMenuSeparator />
					{propertyKnown && (
						<DropdownMenuItem asChild className="gap-2">
							<Link
								href={`/properties/${encodeURIComponent(unit.property_id)}`}
							>
								<Building2 className="size-4 text-primary" />
								<span>View Property</span>
							</Link>
						</DropdownMenuItem>
					)}
					<DropdownMenuItem asChild className="gap-2">
						<Link href={editHref}>
							<EditIcon className="size-4 text-accent" />
							<span>Edit Unit</span>
						</Link>
					</DropdownMenuItem>
					<DropdownMenuSeparator />
					<DropdownMenuItem
						onClick={() => onDelete(unit)}
						disabled={!canDelete}
						variant="destructive"
						className={cn(
							"gap-2",
							canDelete ? "cursor-pointer" : "opacity-50 cursor-not-allowed",
						)}
					>
						<TrashIcon className="size-4" />
						<span>Delete Unit</span>
						{!canDelete && (
							<Badge variant="secondary" className="ml-auto text-xs">
								Occupied
							</Badge>
						)}
					</DropdownMenuItem>
				</DropdownMenuContent>
			</DropdownMenu>
		</div>
	);
}
