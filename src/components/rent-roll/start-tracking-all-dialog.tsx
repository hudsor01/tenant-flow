"use client";

/**
 * The rent roll's bulk Start tracking (fix list P3 UX-3): one date for every
 * untracked lease, each ledger opening at $0. The per-lease dialog
 * (`TrackSinceDialog`, the lease's Ledger tab) stays the way to enter an
 * opening balance or answer its month-rent and prorated-rent questions, and
 * this one says so.
 *
 * The date starts at the first of the month rather than today: with a $0
 * opening balance, rent due earlier in the month would be on no ledger line
 * at all, and the roll would show the month as not charged.
 *
 * `useStartTrackingBulkMutation` fires the one toast with both counts; this
 * form must not toast again.
 */

import { CalendarPlus, Info, Loader2 } from "lucide-react";
import type { ComponentProps } from "react";
import { z } from "zod";
import {
	LEDGER_DATE_PATTERN,
	LedgerDateField,
} from "#components/ledger/ledger-date-field";
import { Button } from "#components/ui/button";
import {
	Dialog,
	DialogBody,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "#components/ui/dialog";
import { useStartTrackingBulkMutation } from "#hooks/api/use-rent-ledger";
import { formatCount } from "#lib/formatters/count";
import { useAppForm } from "#lib/forms/form-hook";
import { createLogger } from "#lib/frontend-logger";

const logger = createLogger({ component: "StartTrackingAllDialog" });

const startTrackingAllFormSchema = z.object({
	startDate: z
		.string()
		.regex(LEDGER_DATE_PATTERN, "Choose a start date for the ledgers."),
});

interface StartTrackingAllDialogProps {
	/** The roll's month, `YYYY-MM`. */
	month: string;
	leaseIds: readonly string[];
	onClose: () => void;
	/** Runs as a confirmed run ends, so focus can leave the bulk bar. */
	onConfirmed: () => void;
	contentProps: ComponentProps<typeof DialogContent>;
}

export function StartTrackingAllDialog({
	month,
	leaseIds,
	onClose,
	onConfirmed,
	contentProps,
}: StartTrackingAllDialogProps) {
	const startTracking = useStartTrackingBulkMutation();
	const leases = formatCount(leaseIds.length, "lease");

	const form = useAppForm({
		defaultValues: { startDate: `${month}-01` },
		// onChange only, as in record-receipt-dialog.
		validators: { onChange: startTrackingAllFormSchema },
		onSubmit: async ({ value }) => {
			const parsed = startTrackingAllFormSchema.safeParse(value);
			if (!parsed.success) return;
			try {
				await startTracking.mutateAsync({ leaseIds, ...parsed.data });
				onConfirmed();
				onClose();
			} catch (error) {
				// The mutation's onError owns the failure toast; only log here.
				logger.error("Bulk start tracking failed", {
					error: error instanceof Error ? error.message : String(error),
				});
			}
		},
	});

	return (
		<Dialog
			open
			onOpenChange={(open) => {
				if (!open && !startTracking.isPending) onClose();
			}}
		>
			<DialogContent {...contentProps}>
				<form
					onSubmit={(event) => {
						event.preventDefault();
						event.stopPropagation();
						void form.handleSubmit();
					}}
				>
					<DialogHeader>
						<DialogTitle>Start tracking all untracked leases</DialogTitle>
						<DialogDescription className="mb-0">
							{`Starts a rent ledger for ${leases} from one date, with an opening balance of $0.`}
						</DialogDescription>
					</DialogHeader>
					<DialogBody>
						<div className="mt-4 space-y-4">
							<form.AppField name="startDate">
								{() => (
									<LedgerDateField label="Start tracking from" autoFocus />
								)}
							</form.AppField>
							<div className="flex gap-2 rounded-md border bg-muted/40 p-3 text-sm text-muted-foreground">
								<Info aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
								<div className="flex flex-col gap-2">
									<p className="mb-0">
										Rent due on or after this date is added as owed. Rent due
										before it isn&apos;t.
									</p>
									<p className="mb-0">
										Does a tenant already owe rent from before this date, or
										does a lease need a prorated first month? Start that lease
										from its own Ledger tab first, then start the rest here.
									</p>
								</div>
							</div>
						</div>
					</DialogBody>
					<DialogFooter className="mt-4">
						<form.Subscribe selector={(state) => state.isSubmitting}>
							{(isSubmitting) => (
								<>
									<Button
										type="button"
										variant="outline"
										onClick={onClose}
										disabled={isSubmitting}
									>
										Cancel
									</Button>
									<Button type="submit" disabled={isSubmitting}>
										{isSubmitting ? (
											<Loader2
												aria-hidden="true"
												className="size-4 animate-spin"
											/>
										) : (
											<CalendarPlus aria-hidden="true" className="size-4" />
										)}
										{isSubmitting ? "Starting..." : `Start tracking ${leases}`}
									</Button>
								</>
							)}
						</form.Subscribe>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	);
}
