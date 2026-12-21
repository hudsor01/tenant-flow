"use client";

/**
 * The rent roll's bulk Mark paid (fix list P3 UX-2): one date and one method
 * for every selected lease, each recorded for what it still owes for the
 * month. The bookkeeping act of the Record receipt dialog, repeated: the
 * payments have already been received, and no money moves.
 *
 * `useMarkMonthPaidBulkMutation` fires the one toast with both counts; this
 * form must not toast again. It stays open, and can't be dismissed, while the
 * run is under way.
 */

import { Loader2, ReceiptText } from "lucide-react";
import type { ComponentProps } from "react";
import { z } from "zod";
import {
	LEDGER_DATE_PATTERN,
	LedgerDateField,
	toLedgerDateString,
} from "#components/ledger/ledger-date-field";
import { ReceiptMethodField } from "#components/ledger/receipt-method-field";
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
import type { LeaseMonthBalance } from "#hooks/api/query-keys/rent-ledger-bulk-mutation-options";
import { useMarkMonthPaidBulkMutation } from "#hooks/api/use-rent-ledger";
import { formatCount } from "#lib/formatters/count";
import { useAppForm } from "#lib/forms/form-hook";
import { createLogger } from "#lib/frontend-logger";
import { formatCurrency } from "#lib/utils/currency";
import { balanceTotal } from "./rent-roll-bulk";
import { rentRollMonthLabel } from "./rent-roll-month";

const logger = createLogger({ component: "MarkPaidDialog" });

// The date rule and the method's copy are the Record receipt form's; the
// future date is refused here because one slip would repeat on every lease.
const markPaidFormSchema = z.object({
	receivedDate: z
		.string()
		.regex(LEDGER_DATE_PATTERN, "Choose the date you received the payments.")
		.refine(
			(value) => value <= toLedgerDateString(new Date()),
			"Choose today or an earlier date.",
		),
	method: z
		.string()
		.trim()
		.min(1, "Add a label for how this was received (cash, check, Zelle).")
		.max(40, "Use a shorter label for how this was received."),
});

interface MarkPaidDialogProps {
	/** The roll's month, `YYYY-MM`. */
	month: string;
	/** The selected leases, with what each owes for the month. */
	leases: readonly LeaseMonthBalance[];
	onClose: () => void;
	/** Runs as a confirmed run ends, so focus can leave the bulk bar. */
	onConfirmed: () => void;
	contentProps: ComponentProps<typeof DialogContent>;
}

export function MarkPaidDialog({
	month,
	leases,
	onClose,
	onConfirmed,
	contentProps,
}: MarkPaidDialogProps) {
	const markPaid = useMarkMonthPaidBulkMutation();

	const form = useAppForm({
		defaultValues: {
			receivedDate: toLedgerDateString(new Date()),
			method: "",
		},
		// onChange only, as in record-receipt-dialog.
		validators: { onChange: markPaidFormSchema },
		onSubmit: async ({ value }) => {
			const parsed = markPaidFormSchema.safeParse(value);
			if (!parsed.success) return;
			try {
				await markPaid.mutateAsync({ month, leases, ...parsed.data });
				onConfirmed();
				onClose();
			} catch (error) {
				// The mutation's onError owns the failure toast; only log here.
				logger.error("Bulk mark paid failed", {
					error: error instanceof Error ? error.message : String(error),
				});
			}
		},
	});

	return (
		<Dialog
			open
			onOpenChange={(open) => {
				if (!open && !markPaid.isPending) onClose();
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
						<DialogTitle>
							{`Mark ${formatCount(leases.length, "lease")} paid`}
						</DialogTitle>
						<DialogDescription className="mb-0">
							{`Records what ${leases.length === 1 ? "this lease" : "each lease"} still owes for ${rentRollMonthLabel(month)}, ${formatCurrency(balanceTotal(leases))} in total, as money you have already received. Earlier balances aren't included.`}
						</DialogDescription>
					</DialogHeader>
					<DialogBody>
						<div className="mt-4 space-y-4">
							<form.AppField name="receivedDate">
								{() => <LedgerDateField label="Date received" autoFocus />}
							</form.AppField>
							<form.AppField name="method">
								{() => <ReceiptMethodField />}
							</form.AppField>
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
											<ReceiptText aria-hidden="true" className="size-4" />
										)}
										{isSubmitting ? "Recording..." : "Mark paid"}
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
