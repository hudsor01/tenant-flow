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

const logger = createLogger({ component: "MarkSignedOnPaperButton" });

/** The lease page's Documents Upload button, which "Upload signed copy" opens. */
export const SIGNED_COPY_UPLOAD_ID = "lease-documents-upload";

/**
 * "Signed on paper" for a draft lease (dashboard audit 2026-12-12): an owner
 * whose tenant signed a paper lease had to find the Status field in the edit
 * form to make it active. E-signing stays the first action on a draft (Send
 * for Signature sits before this); this is the plain path for the paper copy.
 */
export function MarkSignedOnPaperButton({ leaseId }: { leaseId: string }) {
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
		document.getElementById(SIGNED_COPY_UPLOAD_ID)?.click();
		onOpenChange(false);
	};

	const confirm = async () => {
		try {
			await mutation.mutateAsync({
				id: leaseId,
				data: { lease_status: "active" },
			});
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
			<AlertDialogTrigger asChild>
				<Button variant="outline" size="sm">
					<FilePenLine className="size-4" aria-hidden="true" />
					Signed on paper
				</Button>
			</AlertDialogTrigger>
			<AlertDialogContent>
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
							<AlertDialogTitle>Mark this lease as signed?</AlertDialogTitle>
							<AlertDialogDescription className="mb-0">
								Use this when you and the tenant signed the lease outside
								TenantFlow. It becomes Active, and its rent counts from its
								start date. TenantFlow records no signatures for it.
							</AlertDialogDescription>
						</AlertDialogHeader>
						<AlertDialogFooter>
							<AlertDialogCancel disabled={mutation.isPending}>
								Keep as draft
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
