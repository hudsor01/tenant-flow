"use client";

import { ColumnDef } from "@tanstack/react-table";
import { MapPin, Trash2 } from "lucide-react";
import Link from "next/link";
import { toast } from "sonner";
import {
	MaintenanceAgingBadge,
	MaintenancePriorityBadge,
	MaintenanceStatusBadge,
} from "#components/maintenance/maintenance-badges";
import {
	AlertDialog,
	AlertDialogAction,
	AlertDialogCancel,
	AlertDialogContent,
	AlertDialogDescription,
	AlertDialogFooter,
	AlertDialogHeader,
	AlertDialogTitle,
	AlertDialogTrigger,
} from "#components/ui/alert-dialog";
import { Button } from "#components/ui/button";
import type { MaintenanceListRow } from "#hooks/api/query-keys/maintenance-mappers";
import { useDeleteMaintenanceRequest } from "#hooks/api/use-maintenance";
import { formatUnitLabel } from "#lib/formatters/unit-label";
import { createLogger } from "#lib/frontend-logger";

const logger = createLogger({ component: "MaintenanceTableColumns" });

export const columns: ColumnDef<MaintenanceListRow>[] = [
	{
		accessorKey: "title",
		header: "Request",
		meta: { label: "Request" },
		cell: ({ row }) => {
			const request = row.original;
			return (
				<Link
					href={`/maintenance/${request.id}`}
					className="hover:underline block"
				>
					<div className="flex flex-col gap-1">
						<span className="font-medium text-foreground line-clamp-1">
							{request.title ?? request.description}
						</span>
						<MaintenanceAgingBadge createdAt={request.created_at} />
					</div>
				</Link>
			);
		},
	},
	{
		accessorKey: "propertyName",
		header: "Location",
		meta: { label: "Location" },
		cell: ({ row }) => {
			const request = row.original;
			const propertyName = request.propertyName ?? "Unknown Property";
			const { unitNumber } = request;

			return (
				<div className="flex items-center gap-1.5 text-sm text-muted-foreground">
					<MapPin className="w-3.5 h-3.5 shrink-0" />
					<span className="truncate">
						{propertyName}
						{unitNumber && ` · ${formatUnitLabel(unitNumber)}`}
					</span>
				</div>
			);
		},
	},
	{
		accessorKey: "vendorName",
		header: "Vendor",
		meta: { label: "Vendor" },
		cell: ({ row }) => {
			const { vendorName } = row.original;
			return vendorName ? (
				<span className="block truncate text-sm text-foreground">
					{vendorName}
				</span>
			) : (
				<span className="text-sm text-muted-foreground">No vendor</span>
			);
		},
	},
	{
		accessorKey: "status",
		header: "Status",
		meta: { label: "Status" },
		cell: ({ row }) => (
			<MaintenanceStatusBadge status={row.getValue("status") as string} />
		),
	},
	{
		accessorKey: "priority",
		header: "Priority",
		meta: { label: "Priority" },
		cell: ({ row }) => (
			<MaintenancePriorityBadge priority={row.getValue("priority") as string} />
		),
	},
	{
		id: "actions",
		header: "Actions",
		cell: ({ row }) => <MaintenanceActionsCell request={row.original} />,
	},
];

/**
 * The row's Edit link and Delete. The delete goes through
 * useDeleteMaintenanceRequest, as the detail page's does: the request's
 * expenses cascade with it, and the hook refreshes every expense reader.
 */
function MaintenanceActionsCell({ request }: { request: MaintenanceListRow }) {
	const deleteRequest = useDeleteMaintenanceRequest();
	const isDeleting = deleteRequest.isPending;

	const handleDelete = async () => {
		try {
			await deleteRequest.mutateAsync(request.id);
			toast.success("Request deleted");
		} catch (error) {
			// The hook's onError raised the one sanitized toast; only log here.
			logger.error("Delete maintenance request failed", {
				error: error instanceof Error ? error.message : String(error),
			});
		}
	};

	return (
		<div className="flex items-center gap-2">
			<Button asChild size="sm" variant="ghost">
				<Link href={`/maintenance/${request.id}/edit`}>Edit</Link>
			</Button>
			<AlertDialog>
				<AlertDialogTrigger asChild>
					<Button
						size="sm"
						variant="ghost"
						className="text-destructive-text hover:text-destructive-text hover:bg-destructive/10 dark:hover:bg-destructive/10 dark:hover:text-destructive-text"
						disabled={isDeleting}
						aria-label="Delete request"
					>
						<Trash2 className="size-4" />
					</Button>
				</AlertDialogTrigger>
				<AlertDialogContent>
					<AlertDialogHeader>
						<AlertDialogTitle>
							Delete request "{request.title ?? request.description}"?
						</AlertDialogTitle>
						{/* A hard delete: its expenses and photos cascade with it, and the
						delete queues its files (receipts, photos, documents) for the
						storage-cleanup function, which removes them on a later run. */}
						<AlertDialogDescription className="mb-0">
							This permanently deletes the maintenance request with its
							expenses, receipts, photos and documents. This can't be undone.
						</AlertDialogDescription>
					</AlertDialogHeader>
					<AlertDialogFooter>
						<AlertDialogCancel disabled={isDeleting}>Cancel</AlertDialogCancel>
						<AlertDialogAction
							disabled={isDeleting}
							variant="destructive"
							onClick={handleDelete}
						>
							{isDeleting ? "Deleting..." : "Delete"}
						</AlertDialogAction>
					</AlertDialogFooter>
				</AlertDialogContent>
			</AlertDialog>
		</div>
	);
}
