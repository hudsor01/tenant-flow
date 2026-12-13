"use client";

import { Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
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
import { useDeleteLeaseMutation } from "#hooks/api/use-lease-mutations";
import { createLogger } from "#lib/frontend-logger";

const logger = createLogger({ component: "DeleteLeaseButton" });

/**
 * Deletes a lease that is not running or out for signature (the header shows
 * it for DELETABLE_LEASE_STATUSES only), after a confirmation, then returns
 * to the leases list. The mutation's own toasts say how it went.
 */
export function DeleteLeaseButton({ leaseId }: { leaseId: string }) {
	const [open, setOpen] = useState(false);
	const router = useRouter();
	const deleteLease = useDeleteLeaseMutation();

	const handleDelete = async () => {
		try {
			await deleteLease.mutateAsync(leaseId);
			setOpen(false);
			router.push("/leases");
		} catch (error) {
			// The mutation's onError shows the one error toast; only log here.
			logger.error("Delete lease failed", {
				error: error instanceof Error ? error.message : String(error),
			});
		}
	};

	return (
		<AlertDialog open={open} onOpenChange={setOpen}>
			<AlertDialogTrigger asChild>
				<Button
					variant="outline"
					size="sm"
					className="text-destructive-text hover:text-destructive-text hover:bg-destructive/10 dark:hover:bg-destructive/20 dark:hover:text-destructive-text"
				>
					<Trash2 className="size-4" aria-hidden="true" />
					Delete Lease
				</Button>
			</AlertDialogTrigger>
			<AlertDialogContent>
				<AlertDialogHeader>
					<AlertDialogTitle>Delete this lease?</AlertDialogTitle>
					<AlertDialogDescription className="mb-0">
						It leaves your leases, totals and reports. Its rent records and
						documents are kept. You can't undo this from the app.
					</AlertDialogDescription>
				</AlertDialogHeader>
				<AlertDialogFooter>
					<AlertDialogCancel disabled={deleteLease.isPending}>
						Keep Lease
					</AlertDialogCancel>
					<AlertDialogAction
						onClick={(event) => {
							event.preventDefault();
							void handleDelete();
						}}
						disabled={deleteLease.isPending}
						variant="destructive"
					>
						{deleteLease.isPending ? "Deleting..." : "Delete Lease"}
					</AlertDialogAction>
				</AlertDialogFooter>
			</AlertDialogContent>
		</AlertDialog>
	);
}
