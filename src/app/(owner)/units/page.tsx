"use client";

import { useQuery } from "@tanstack/react-query";
import type { ColumnDef } from "@tanstack/react-table";
import { Edit, Home, MoreVertical, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRef, useState } from "react";
import { DataTable } from "#components/data-table/data-table";
import { DataTableToolbar } from "#components/data-table/data-table-toolbar";
import { OwnerErrorBox } from "#components/shared/owner-error-box";
import {
	AlertDialog,
	AlertDialogAction,
	AlertDialogCancel,
	AlertDialogContent,
	AlertDialogDescription,
	AlertDialogFooter,
	AlertDialogHeader,
	AlertDialogTitle,
} from "#components/ui/alert-dialog";
import { Badge } from "#components/ui/badge";
import { Button } from "#components/ui/button";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuLabel,
	DropdownMenuSeparator,
	DropdownMenuTrigger,
} from "#components/ui/dropdown-menu";
import {
	Empty,
	EmptyDescription,
	EmptyHeader,
	EmptyMedia,
	EmptyTitle,
} from "#components/ui/empty";
import { IconButton } from "#components/ui/icon-button";
import { Skeleton } from "#components/ui/skeleton";
import { type UnitListRow, unitQueries } from "#hooks/api/query-keys/unit-keys";
import { useDeleteUnitMutation } from "#hooks/api/use-unit";
import { useClientDataTable } from "#hooks/use-client-data-table";
import { useDeleteFocusReturn } from "#hooks/use-delete-focus-return";
import {
	UNIT_STATUS_LABELS,
	unitStatusLabel,
} from "#lib/constants/status-types";
import { formatCurrency } from "#lib/utils/currency";
import type { Unit } from "#types/core";

export default function UnitsPage() {
	const [deleteunit_id, setDeleteunit_id] = useState<string | null>(null);
	const deleteUnitMutation = useDeleteUnitMutation();
	// C-01: the deleted row's actions menu leaves with the row, so a confirmed
	// delete sends focus to the unit list region.
	const listRegionRef = useRef<HTMLDivElement>(null);
	const deleteFocus = useDeleteFocusReturn(listRegionRef);

	// Fetch all units (filtering handled by DataTable)
	const {
		data: unitsResponse,
		isLoading,
		error,
	} = useQuery(unitQueries.list({ limit: 100 }));

	const units = unitsResponse?.data ?? [];
	// The confirmation names the unit it deletes.
	const unitToDeleteNumber =
		units.find((unit) => unit.id === deleteunit_id)?.unit_number ?? null;

	const handleDeleteClick = (unit_id: string) => {
		setDeleteunit_id(unit_id);
	};

	const handleDeleteConfirm = () => {
		if (deleteunit_id) {
			deleteFocus.markConfirmed();
			deleteUnitMutation.mutate(deleteunit_id, {
				onSuccess: () => {
					setDeleteunit_id(null);
				},
			});
		}
	};

	const getStatusBadge = (status: Unit["status"]) => {
		const variants: Record<
			Unit["status"],
			"default" | "secondary" | "destructive" | "outline"
		> = {
			available: "secondary",
			occupied: "default",
			maintenance: "destructive",
			reserved: "outline",
		};

		return <Badge variant={variants[status]}>{unitStatusLabel(status)}</Badge>;
	};

	const columns: ColumnDef<UnitListRow>[] = [
		{
			id: "unit_number",
			accessorKey: "unit_number",
			header: "Unit Number",
			meta: {
				label: "Unit Number",
				variant: "text",
				placeholder: "Search unit number...",
			},
			enableColumnFilter: true,
			cell: ({ row }) => (
				<span className="font-medium">{row.original.unit_number}</span>
			),
		},
		{
			// Each unit's property by name, from the list's own embed: the column
			// printed the first eight characters of its id ("Property ID:
			// 3f2a9c1e..."), and a lookup in the select options (active
			// properties only) left a deleted property's units with none.
			accessorKey: "property_id",
			header: "Property",
			meta: { label: "Property" },
			cell: ({ row }) => (
				<span className="text-muted-foreground">
					{row.original.propertyName ?? "-"}
				</span>
			),
		},
		{
			id: "bedrooms",
			accessorKey: "bedrooms",
			header: "Bedrooms",
			meta: {
				label: "Bedrooms",
				variant: "number",
			},
			enableColumnFilter: true,
		},
		{
			id: "bathrooms",
			accessorKey: "bathrooms",
			header: "Bathrooms",
			meta: {
				label: "Bathrooms",
				variant: "number",
			},
			enableColumnFilter: true,
		},
		{
			id: "square_feet",
			accessorKey: "square_feet",
			header: "Square Feet",
			meta: {
				label: "Square Feet",
				variant: "number",
			},
			enableColumnFilter: true,
			cell: ({ row }) =>
				row.original.square_feet ? `${row.original.square_feet} sq ft` : "-",
		},
		{
			id: "rent_amount",
			accessorKey: "rent_amount",
			header: "Rent",
			meta: {
				label: "Rent Amount",
				variant: "number",
			},
			enableColumnFilter: true,
			cell: ({ row }) =>
				row.original.rent_amount
					? `${formatCurrency(row.original.rent_amount, { minimumFractionDigits: 0, maximumFractionDigits: 0 })}/mo`
					: "-",
		},
		{
			id: "status",
			accessorKey: "status",
			header: "Status",
			meta: {
				label: "Status",
				variant: "select",
				options: (
					["available", "occupied", "maintenance", "reserved"] as const
				).map((value) => ({ label: UNIT_STATUS_LABELS[value], value })),
			},
			enableColumnFilter: true,
			cell: ({ row }) => getStatusBadge(row.original.status),
		},
		{
			id: "actions",
			cell: ({ row }) => {
				const unit = row.original;
				return (
					<DropdownMenu>
						<DropdownMenuTrigger asChild>
							<IconButton
								variant="ghost"
								label={`Actions for unit ${unit.unit_number}`}
							>
								<MoreVertical className="size-4" aria-hidden="true" />
							</IconButton>
						</DropdownMenuTrigger>
						<DropdownMenuContent align="end">
							<DropdownMenuLabel>Actions</DropdownMenuLabel>
							<DropdownMenuItem asChild>
								<Link href={`/units/${unit.id}/edit`}>
									<Edit className="mr-2 size-4" />
									Edit Unit
								</Link>
							</DropdownMenuItem>
							<DropdownMenuSeparator />
							<DropdownMenuItem
								disabled={unit.status === "occupied"}
								onClick={() => handleDeleteClick(unit.id)}
								variant="destructive"
							>
								<Trash2 className="mr-2 size-4" />
								Delete
							</DropdownMenuItem>
						</DropdownMenuContent>
					</DropdownMenu>
				);
			},
		},
	];

	const { table } = useClientDataTable({
		data: units,
		columns,
		initialState: {
			pagination: {
				pageIndex: 0,
				pageSize: 10,
			},
		},
	});

	if (error) {
		return (
			<div className="p-6 lg:p-8">
				<OwnerErrorBox
					title="Error Loading Units"
					message="Failed to load units"
				/>
			</div>
		);
	}

	if (isLoading) {
		return (
			<div className="p-6 lg:p-8 space-y-6">
				<div className="flex-between">
					<div>
						<Skeleton className="h-8 w-24 mb-2" />
						<Skeleton className="h-5 w-64" />
					</div>
					<Skeleton className="h-10 w-28" />
				</div>
				<div className="space-y-2">
					<Skeleton className="h-12 w-full" />
					<Skeleton className="h-12 w-full" />
					<Skeleton className="h-12 w-full" />
					<Skeleton className="h-12 w-full" />
					<Skeleton className="h-12 w-full" />
				</div>
			</div>
		);
	}

	return (
		<div className="p-6 lg:p-8 space-y-6">
			{/* Header */}
			<div className="flex-between">
				<div>
					<h1 className="typography-h1">Units</h1>
					<p className="mb-0 text-muted-foreground">
						Manage your rental units across all properties
					</p>
				</div>
				<Button asChild>
					<Link href="/units/new">Add Unit</Link>
				</Button>
			</div>

			{/* DataTable with Toolbar. tabIndex -1: where focus lands after a
			    confirmed delete (C-01). */}
			<div
				ref={listRegionRef}
				role="region"
				aria-label="Unit list"
				tabIndex={-1}
				className="outline-none"
			>
				{units.length === 0 ? (
					<Empty>
						<EmptyHeader>
							<EmptyMedia variant="icon">
								<Home />
							</EmptyMedia>
							<EmptyTitle>No units found</EmptyTitle>
							<EmptyDescription className="mb-0">
								Get started by creating your first unit
							</EmptyDescription>
						</EmptyHeader>
					</Empty>
				) : (
					<DataTable table={table}>
						<DataTableToolbar table={table} />
					</DataTable>
				)}
			</div>

			{/* Delete Confirmation Dialog */}
			<AlertDialog
				open={!!deleteunit_id}
				onOpenChange={() => setDeleteunit_id(null)}
			>
				<AlertDialogContent {...deleteFocus.contentProps}>
					<AlertDialogHeader>
						<AlertDialogTitle>
							{unitToDeleteNumber
								? `Delete unit ${unitToDeleteNumber}?`
								: "Delete this unit?"}
						</AlertDialogTitle>
						{/* A soft delete (status 'inactive'), not a permanent one. */}
						<AlertDialogDescription className="mb-0">
							This marks the unit as inactive, so it leaves your unit lists. Its
							lease history is kept.
						</AlertDialogDescription>
					</AlertDialogHeader>
					<AlertDialogFooter>
						<AlertDialogCancel>Cancel</AlertDialogCancel>
						<AlertDialogAction
							onClick={handleDeleteConfirm}
							disabled={deleteUnitMutation.isPending}
							variant="destructive"
						>
							{deleteUnitMutation.isPending ? "Deleting..." : "Delete"}
						</AlertDialogAction>
					</AlertDialogFooter>
				</AlertDialogContent>
			</AlertDialog>
		</div>
	);
}
