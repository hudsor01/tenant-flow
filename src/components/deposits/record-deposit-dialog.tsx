"use client";

/**
 * Records a security deposit the owner has already received (66.6 DEP-01).
 * Bookkeeping only: nothing here moves money. The amount starts at what is
 * still missing from the lease's agreed deposit, and any amount is accepted:
 * a deposit can come in parts, or differ from the lease (66.6-CONTEXT D-04).
 *
 * The form lives inside the dialog's content, so each open starts fresh. The
 * mutation owns the one toast.
 */

import { Landmark, Loader2 } from "lucide-react";
import { useState } from "react";
import { z } from "zod";
import {
	LedgerDateField,
	receivedDateSchema,
	toLedgerDateString,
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
import { useRecordDepositMutation } from "#hooks/api/use-deposits";
import { IconInputField } from "#lib/forms/fields/icon-input-field";
import { useAppForm } from "#lib/forms/form-hook";
import { createLogger } from "#lib/frontend-logger";

const logger = createLogger({ component: "RecordDepositDialog" });

const recordDepositFormSchema = z.object({
	amount: z
		.number({ error: "Enter an amount greater than $0." })
		.positive("Enter an amount greater than $0."),
	receivedDate: receivedDateSchema(
		"Choose the date you received this deposit.",
	),
	heldWhere: z.string().trim().max(80, "Use a shorter label."),
});

interface RecordDepositDialogProps {
	leaseId: string;
	/** Agreed deposit less what is held, in dollars; 0 or less fills nothing. */
	outstanding: number;
	open: boolean;
	onOpenChange: (open: boolean) => void;
}

export function RecordDepositDialog({
	leaseId,
	outstanding,
	open,
	onOpenChange,
}: RecordDepositDialogProps) {
	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent>
				<RecordDepositForm
					leaseId={leaseId}
					outstanding={outstanding}
					onClose={() => onOpenChange(false)}
				/>
			</DialogContent>
		</Dialog>
	);
}

function RecordDepositForm({
	leaseId,
	outstanding,
	onClose,
}: {
	leaseId: string;
	outstanding: number;
	onClose: () => void;
}) {
	const recordDeposit = useRecordDepositMutation(leaseId);
	// Fixed for this open: TanStack Form adopts new defaults while untouched.
	const [initialValues] = useState(() => ({
		amount: outstanding > 0 ? outstanding : (null as number | null),
		receivedDate: toLedgerDateString(new Date()),
		heldWhere: "",
	}));

	const form = useAppForm({
		defaultValues: initialValues,
		validators: { onChange: recordDepositFormSchema },
		onSubmit: async ({ value }) => {
			const parsed = recordDepositFormSchema.safeParse(value);
			if (!parsed.success) return;
			try {
				await recordDeposit.mutateAsync({ leaseId, ...parsed.data });
				onClose();
			} catch (error) {
				logger.error("Record deposit failed", {
					error: error instanceof Error ? error.message : String(error),
				});
			}
		},
	});

	return (
		<form
			onSubmit={(event) => {
				event.preventDefault();
				event.stopPropagation();
				void form.handleSubmit();
			}}
		>
			<DialogHeader>
				<DialogTitle>Record a deposit</DialogTitle>
				<DialogDescription className="mb-0">
					Log a security deposit you have already received. It is kept apart
					from rent. If it came in parts, add one entry per part.
				</DialogDescription>
			</DialogHeader>
			<DialogBody>
				<div className="my-4 space-y-4">
					<form.AppField name="amount">
						{(field) => (
							<field.NumberField
								label="Amount received"
								placeholder="0.00"
								step="0.01"
								min="0"
								inputMode="decimal"
							/>
						)}
					</form.AppField>
					<form.AppField name="receivedDate">
						{() => <LedgerDateField label="Date received" />}
					</form.AppField>
					<form.AppField name="heldWhere">
						{() => (
							<IconInputField
								label="Where it's held (optional)"
								icon={Landmark}
								placeholder="Bank or account name"
								maxLength={80}
								description="A label for your records. Leave out account numbers."
							/>
						)}
					</form.AppField>
				</div>
			</DialogBody>
			<DialogFooter>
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
									<Loader2 aria-hidden="true" className="size-4 animate-spin" />
								) : (
									<Landmark aria-hidden="true" className="size-4" />
								)}
								{isSubmitting ? "Recording..." : "Record deposit"}
							</Button>
						</>
					)}
				</form.Subscribe>
			</DialogFooter>
		</form>
	);
}
