"use client";

import { AlertTriangle } from "lucide-react";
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
import { useTerminateLeaseMutation } from "#hooks/api/use-lease-lifecycle-mutations";
import { createLogger } from "#lib/frontend-logger";
import type { Lease } from "#types/core";

const logger = createLogger({ component: "TerminateLeaseDialog" });

interface TerminateLeaseDialogProps {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	/** Only the id: the leases list passes its narrow row (LeaseListRow). */
	lease: Pick<Lease, "id">;
	onSuccess?: () => void;
	/**
	 * Radix's close-focus hook, run once the dialog has finished closing (its
	 * focus trap released): call `event.preventDefault()` to place focus
	 * yourself instead of on the trigger.
	 */
	onCloseAutoFocus?: (event: Event) => void;
}

export function TerminateLeaseDialog({
	open,
	onOpenChange,
	lease,
	onSuccess,
	onCloseAutoFocus,
}: TerminateLeaseDialogProps) {
	const terminateLease = useTerminateLeaseMutation();

	const handleConfirm = async () => {
		try {
			await terminateLease.mutateAsync(lease.id);
			// FORMFIX-08: useTerminateLeaseMutation's createMutationCallbacks fires the
			// single success toast; no form-level duplicate.
			onSuccess?.();
			onOpenChange(false);
		} catch (error) {
			// FORMFIX-08: the mutation's onError surfaces the single error toast; only log.
			logger.error("Terminate lease failed", {
				error: error instanceof Error ? error.message : String(error),
			});
		}
	};

	return (
		<AlertDialog open={open} onOpenChange={onOpenChange}>
			<AlertDialogContent {...(onCloseAutoFocus && { onCloseAutoFocus })}>
				<AlertDialogHeader>
					<AlertDialogTitle>Terminate this lease?</AlertDialogTitle>
					{/* lease_status 'terminated' and end_date today; the lease's edit page
					    can still change both, so nothing here is permanent. */}
					<AlertDialogDescription className="mb-0">
						This ends the lease today: its status becomes Terminated and its end
						date is set to today's date.
					</AlertDialogDescription>
				</AlertDialogHeader>
				<div className="space-y-6">
					{/* Warning Banner with Icon */}
					<div className="rounded-lg border border-destructive/50 bg-destructive/10 p-4">
						<div className="flex gap-3">
							<AlertTriangle className="size-5 text-destructive shrink-0" />
							<div className="space-y-1">
								<p className="typography-small text-destructive-text">
									Early Termination Warning
								</p>
								<p className="mb-0 text-muted-foreground">
									This lease will be marked as terminated immediately. Ensure
									all financial settlements are complete before proceeding.
								</p>
							</div>
						</div>
					</div>
				</div>
				<AlertDialogFooter>
					<AlertDialogCancel disabled={terminateLease.isPending}>
						Cancel
					</AlertDialogCancel>
					<AlertDialogAction
						onClick={handleConfirm}
						disabled={terminateLease.isPending}
						variant="destructive"
					>
						{terminateLease.isPending ? "Terminating..." : "Terminate Lease"}
					</AlertDialogAction>
				</AlertDialogFooter>
			</AlertDialogContent>
		</AlertDialog>
	);
}
