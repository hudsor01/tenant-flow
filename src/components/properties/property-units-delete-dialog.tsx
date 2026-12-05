"use client";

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
import type { useDeleteFocusReturn } from "#hooks/use-delete-focus-return";
import type { Unit } from "#types/core";

interface UnitDeleteDialogProps {
	deletingUnit: Unit | null;
	isPending: boolean;
	onConfirm: () => void;
	onCancel: () => void;
	/** Where focus goes on close (C-01): the units card after a delete. */
	focusReturn?: ReturnType<typeof useDeleteFocusReturn>["contentProps"];
}

export function UnitDeleteDialog({
	deletingUnit,
	isPending,
	onConfirm,
	onCancel,
	focusReturn,
}: UnitDeleteDialogProps) {
	return (
		<AlertDialog
			open={!!deletingUnit}
			onOpenChange={(open) => {
				if (!open) onCancel();
			}}
		>
			<AlertDialogContent {...focusReturn}>
				<AlertDialogHeader>
					<AlertDialogTitle>
						{deletingUnit?.unit_number
							? `Delete unit ${deletingUnit.unit_number}?`
							: "Delete this unit?"}
					</AlertDialogTitle>
					{/* A soft delete (status 'inactive'), not a permanent one. It
					    stops the unit's recurring expenses and keeps its expenses
					    (_expense_lifecycle_safety.sql). */}
					<AlertDialogDescription className="mb-0">
						This marks the unit as inactive, so it leaves your unit lists. Its
						lease history and expenses are kept, and its recurring expenses
						stop.
					</AlertDialogDescription>
				</AlertDialogHeader>
				<AlertDialogFooter>
					<AlertDialogCancel>Cancel</AlertDialogCancel>
					<AlertDialogAction onClick={onConfirm} variant="destructive">
						{isPending ? "Deleting..." : "Delete"}
					</AlertDialogAction>
				</AlertDialogFooter>
			</AlertDialogContent>
		</AlertDialog>
	);
}
