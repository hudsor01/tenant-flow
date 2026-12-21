"use client";

import { FilePenLine } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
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
	 * without it, so it closes in order through the refetch that makes the
	 * lease active and removes the trigger.
	 */
	showTrigger: boolean;
	/**
	 * Opens the lease page's file picker for the signed copy. Called inside
	 * the click on the toast's "Upload signed copy", so the browser lets the
	 * picker open.
	 */
	onUploadSignedCopy: () => void;
	/**
	 * Where focus goes once the dialog closes after a save (its trigger is
	 * going with the draft status) or over a trigger already gone.
	 */
	onFocusAfterClose: () => void;
}

/** Long enough to read the result and reach for the upload. */
const SIGNED_TOAST_DURATION_MS = 10_000;

/**
 * "Signed on paper" for a draft lease (dashboard audit 2026-12-12): an owner
 * whose tenant signed a paper lease had to find the Status field in the edit
 * form to make it active. E-signing stays the first action on a draft (Send
 * for Signature sits before this); this is the plain path for the paper copy.
 *
 * The save closes the dialog and says so in one toast, whose "Upload signed
 * copy" action opens the page's Documents picker (fix list 2026-12 UX-4: a
 * second dialog, "Upload signed copy / Not now", opened after every save).
 *
 * The host keeps it mounted whatever the lease's status and passes
 * `showTrigger`: the save makes the lease active, the detail refetches, and
 * the trigger goes while the dialog is still closing.
 */
export function MarkSignedOnPaperButton({
	leaseId,
	showTrigger,
	onUploadSignedCopy,
	onFocusAfterClose,
}: MarkSignedOnPaperButtonProps) {
	const [open, setOpen] = useState(false);
	// Set by a save: the trigger is on its way out, so focus goes to the host.
	const savedRef = useRef(false);
	const mutation = useMarkSignedOnPaperMutation();
	// The toast outlives this render: its action calls the host's current
	// callback, and it leaves with the page whose picker it opens.
	const uploadRef = useRef(onUploadSignedCopy);
	useEffect(() => {
		uploadRef.current = onUploadSignedCopy;
	}, [onUploadSignedCopy]);
	const toastIdRef = useRef<string | number | null>(null);
	useEffect(
		() => () => {
			if (toastIdRef.current !== null) toast.dismiss(toastIdRef.current);
		},
		[],
	);

	const confirm = async () => {
		try {
			await mutation.mutateAsync(leaseId);
			savedRef.current = true;
			setOpen(false);
			toastIdRef.current = toast.success("Lease marked as signed", {
				description:
					"It's Active now. Keep the signed copy with the lease, now or later from Documents.",
				duration: SIGNED_TOAST_DURATION_MS,
				action: {
					label: "Upload signed copy",
					// In the click's own task, so the file picker may open.
					onClick: () => uploadRef.current(),
				},
			});
		} catch (error) {
			// createMutationCallbacks' onError fires the one sanitized toast.
			logger.error("Mark signed on paper failed", {
				error: error instanceof Error ? error.message : String(error),
			});
		}
	};

	return (
		<AlertDialog open={open} onOpenChange={setOpen}>
			{showTrigger && (
				<AlertDialogTrigger asChild>
					<Button variant="outline" size="sm">
						<FilePenLine className="size-4" aria-hidden="true" />
						Signed on paper
					</Button>
				</AlertDialogTrigger>
			)}
			<AlertDialogContent
				// After a save the trigger goes with the draft status (at once, or
				// when the detail refetches), and focus would drop to <body>: the
				// host names where it goes instead.
				onCloseAutoFocus={(event) => {
					if (showTrigger && !savedRef.current) return;
					savedRef.current = false;
					event.preventDefault();
					onFocusAfterClose();
				}}
			>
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
			</AlertDialogContent>
		</AlertDialog>
	);
}
