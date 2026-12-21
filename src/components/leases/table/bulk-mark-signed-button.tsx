"use client";

import { useState } from "react";
import { markSignedConfirmText } from "#components/leases/mark-signed-on-paper-text";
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
import { useMarkSignedOnPaperBulkMutation } from "#hooks/api/use-lease-mutations";
import { createLogger } from "#lib/frontend-logger";

const logger = createLogger({ component: "BulkMarkSignedButton" });

interface BulkMarkSignedButtonProps {
	/** The selected leases that are drafts: the only ones the action touches. */
	draftLeaseIds: string[];
}

/**
 * "Mark signed (N)" in the leases table's selection bar (P1-9, 2026-12-21):
 * imported leases arrive as drafts, and marking each one signed from its own
 * page did not scale. N counts the selected drafts; a selected lease in any
 * other status is left alone, and with no draft selected the button is off.
 * The confirm step is the single action's ("Signed on paper" on a lease's
 * page), and the result is one toast with both counts. The selection stays:
 * once the list refreshes, N is the drafts that could not be marked.
 */
export function BulkMarkSignedButton({
	draftLeaseIds,
}: BulkMarkSignedButtonProps) {
	const [open, setOpen] = useState(false);
	const mutation = useMarkSignedOnPaperBulkMutation();
	const count = draftLeaseIds.length;
	const text = markSignedConfirmText(count);

	const confirm = async () => {
		try {
			await mutation.mutateAsync(draftLeaseIds);
		} catch (error) {
			// createMutationCallbacks' onError fires the one sanitized toast.
			logger.error("Bulk mark signed failed", {
				error: error instanceof Error ? error.message : String(error),
			});
		}
		setOpen(false);
	};

	return (
		<AlertDialog open={open} onOpenChange={setOpen}>
			<AlertDialogTrigger asChild>
				<button
					type="button"
					disabled={count === 0 || mutation.isPending}
					className="px-3 py-1.5 text-sm font-medium text-muted-foreground hover:text-foreground border border-border rounded-sm hover:bg-muted transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
				>
					Mark signed ({count})
				</button>
			</AlertDialogTrigger>
			<AlertDialogContent>
				<AlertDialogHeader>
					<AlertDialogTitle>{text.title}</AlertDialogTitle>
					<AlertDialogDescription className="mb-0">
						{text.description}
					</AlertDialogDescription>
				</AlertDialogHeader>
				<AlertDialogFooter>
					<AlertDialogCancel disabled={mutation.isPending}>
						{text.keep}
					</AlertDialogCancel>
					<AlertDialogAction
						onClick={(event) => {
							event.preventDefault();
							void confirm();
						}}
						disabled={mutation.isPending}
					>
						{mutation.isPending ? "Marking…" : "Mark as signed"}
					</AlertDialogAction>
				</AlertDialogFooter>
			</AlertDialogContent>
		</AlertDialog>
	);
}
