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

/**
 * "Signed on paper" for a draft lease (dashboard audit 2026-12-12): an owner
 * whose tenant signed a paper lease had to find the Status field in the edit
 * form to make it active. E-signing stays the first action on a draft (Send
 * for Signature sits before this); this is the plain path for the paper copy.
 */
export function MarkSignedOnPaperButton({ leaseId }: { leaseId: string }) {
	const [open, setOpen] = useState(false);
	const mutation = useMarkSignedOnPaperMutation();

	const confirm = async () => {
		try {
			await mutation.mutateAsync({
				id: leaseId,
				data: { lease_status: "active" },
			});
			setOpen(false);
		} catch (error) {
			// createMutationCallbacks' onError fires the one sanitized toast.
			logger.error("Mark signed on paper failed", {
				error: error instanceof Error ? error.message : String(error),
			});
		}
	};

	return (
		<AlertDialog open={open} onOpenChange={setOpen}>
			<AlertDialogTrigger asChild>
				<Button variant="outline" size="sm">
					<FilePenLine className="size-4" aria-hidden="true" />
					Signed on paper
				</Button>
			</AlertDialogTrigger>
			<AlertDialogContent>
				<AlertDialogHeader>
					<AlertDialogTitle>Mark this lease as signed?</AlertDialogTitle>
					<AlertDialogDescription className="mb-0">
						Use this when you and the tenant signed the lease outside
						TenantFlow. It becomes Active, and its rent counts from its start
						date. TenantFlow records no signatures for it; you can upload the
						signed copy under Documents.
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
			</AlertDialogContent>
		</AlertDialog>
	);
}
