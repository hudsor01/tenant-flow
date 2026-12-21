"use client";

import { FilePenLine } from "lucide-react";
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
import { useMarkSignedOnPaperMutation } from "#hooks/api/use-lease-mutations";
import { createLogger } from "#lib/frontend-logger";
import { markSignedConfirmText } from "./mark-signed-on-paper-text";

const logger = createLogger({ component: "MarkSignedOnPaperButton" });

// One lease's wording; the leases table's bulk "Mark signed" shares it.
const CONFIRM_TEXT = markSignedConfirmText(1);

interface MarkSignedOnPaperButtonProps {
	leaseId: string;
	/**
	 * Whether the trigger shows: on a draft only. The dialog stays mounted
	 * without it, so the step after the save survives the refetch that makes
	 * the lease active and removes the trigger.
	 */
	showTrigger: boolean;
	/**
	 * Opens the lease page's file picker for the signed copy. Called inside
	 * the click on "Upload signed copy", so the browser lets the picker open.
	 */
	onUploadSignedCopy: () => void;
	/** Where focus goes once the dialog closes over a trigger that is gone. */
	onFocusAfterClose: () => void;
}

/**
 * "Signed on paper" for a draft lease (dashboard audit 2026-12-12): an owner
 * whose tenant signed a paper lease had to find the Status field in the edit
 * form to make it active. E-signing stays the first action on a draft (Send
 * for Signature sits before this); this is the plain path for the paper copy.
 *
 * The host keeps it mounted whatever the lease's status and passes
 * `showTrigger`: the save makes the lease active, the detail refetches, and
 * a button mounted on drafts only took its "Lease marked as signed" step
 * away with it.
 */
export function MarkSignedOnPaperButton({
	leaseId,
	showTrigger,
	onUploadSignedCopy,
	onFocusAfterClose,
}: MarkSignedOnPaperButtonProps) {
	const [open, setOpen] = useState(false);
	// After the save the dialog offers the signed copy's upload, optional.
	const [done, setDone] = useState(false);
	const mutation = useMarkSignedOnPaperMutation();

	const onOpenChange = (next: boolean) => {
		setOpen(next);
		if (!next) setDone(false);
	};

	const uploadSignedCopy = () => {
		// In the click's own task, so the file picker may open.
		onUploadSignedCopy();
		onOpenChange(false);
	};

	const confirm = async () => {
		try {
			await mutation.mutateAsync(leaseId);
			setDone(true);
		} catch (error) {
			// createMutationCallbacks' onError fires the one sanitized toast.
			logger.error("Mark signed on paper failed", {
				error: error instanceof Error ? error.message : String(error),
			});
		}
	};

	return (
		<AlertDialog open={open} onOpenChange={onOpenChange}>
			{showTrigger && (
				<AlertDialogTrigger asChild>
					<Button variant="outline" size="sm">
						<FilePenLine className="size-4" aria-hidden="true" />
						Signed on paper
					</Button>
				</AlertDialogTrigger>
			)}
			<AlertDialogContent
				// Once the lease is active its trigger is gone, and focus would
				// drop to <body>: the host names where it goes instead.
				onCloseAutoFocus={(event) => {
					if (showTrigger) return;
					event.preventDefault();
					onFocusAfterClose();
				}}
			>
				{done ? (
					<>
						<AlertDialogHeader>
							<AlertDialogTitle>Lease marked as signed</AlertDialogTitle>
							<AlertDialogDescription className="mb-0">
								It&apos;s Active now. Upload the signed copy to keep it with the
								lease, or do it later from Documents.
							</AlertDialogDescription>
						</AlertDialogHeader>
						<AlertDialogFooter>
							<AlertDialogCancel>Not now</AlertDialogCancel>
							<AlertDialogAction
								onClick={(event) => {
									event.preventDefault();
									uploadSignedCopy();
								}}
							>
								Upload signed copy
							</AlertDialogAction>
						</AlertDialogFooter>
					</>
				) : (
					<>
						<AlertDialogHeader>
							<AlertDialogTitle>{CONFIRM_TEXT.title}</AlertDialogTitle>
							<AlertDialogDescription className="mb-0">
								{CONFIRM_TEXT.description}
							</AlertDialogDescription>
						</AlertDialogHeader>
						<AlertDialogFooter>
							<AlertDialogCancel disabled={mutation.isPending}>
								{CONFIRM_TEXT.keep}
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
					</>
				)}
			</AlertDialogContent>
		</AlertDialog>
	);
}
