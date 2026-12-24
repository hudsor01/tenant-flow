"use client";

/**
 * Records money returned to the tenant from a held deposit, with the day they
 * moved out (66.6 DEP-02, 66.6-CONTEXT D-10). Bookkeeping only: the owner has
 * already sent the money.
 */

import { Undo } from "lucide-react";
import { useState } from "react";
import { z } from "zod";
import {
	LedgerDateField,
	receivedDateSchema,
	toLedgerDateString,
} from "#components/ledger/ledger-date-field";
import {
	Dialog,
	DialogBody,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from "#components/ui/dialog";
import { useReturnDepositMutation } from "#hooks/api/use-deposits";
import { useAppForm } from "#lib/forms/form-hook";
import { createLogger } from "#lib/frontend-logger";
import { formatCurrency } from "#lib/utils/currency";
import { DepositFormFooter } from "./deposit-form-footer";

const logger = createLogger({ component: "ReturnDialog" });

function returnFormSchema(held: number) {
	return z.object({
		amount: z
			.number({ error: "Enter an amount greater than $0." })
			.positive("Enter an amount greater than $0.")
			.max(held, `You hold ${formatCurrency(held)} for this lease.`),
		returnedOn: receivedDateSchema("Choose the date you returned it."),
		movedOutOn: receivedDateSchema("Choose the day the tenant moved out."),
		description: z.string().trim().max(500, "Use a shorter note."),
	});
}

interface ReturnDialogProps {
	leaseId: string;
	/** Dollars held now: what the amount starts at, and the most accepted. */
	held: number;
	/** The day to start the move-out field on; "" leaves it to the owner. */
	movedOutOn: string;
	open: boolean;
	onOpenChange: (open: boolean) => void;
}

export function ReturnDialog({
	open,
	onOpenChange,
	...form
}: ReturnDialogProps) {
	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent>
				<ReturnForm {...form} onClose={() => onOpenChange(false)} />
			</DialogContent>
		</Dialog>
	);
}

function ReturnForm({
	leaseId,
	held,
	movedOutOn,
	onClose,
}: Pick<ReturnDialogProps, "leaseId" | "held" | "movedOutOn"> & {
	onClose: () => void;
}) {
	const giveBack = useReturnDepositMutation(leaseId);
	const [schema] = useState(() => returnFormSchema(held));
	const [initialValues] = useState(() => ({
		amount: held as number | null,
		returnedOn: toLedgerDateString(new Date()),
		movedOutOn,
		description: "",
	}));

	const form = useAppForm({
		defaultValues: initialValues,
		validators: { onChange: schema },
		onSubmit: async ({ value }) => {
			const parsed = schema.safeParse(value);
			if (!parsed.success) return;
			try {
				await giveBack.mutateAsync({ leaseId, ...parsed.data });
				onClose();
			} catch (error) {
				logger.error("Record return failed", {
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
				<DialogTitle>Record a return</DialogTitle>
				<DialogDescription className="mb-0">
					Log deposit money you have already returned to the tenant. Add any
					deductions first.
				</DialogDescription>
			</DialogHeader>
			<DialogBody>
				<div className="my-4 space-y-4">
					<form.AppField name="amount">
						{(field) => (
							<field.NumberField
								label="Amount returned"
								placeholder="0.00"
								step="0.01"
								min="0"
								inputMode="decimal"
							/>
						)}
					</form.AppField>
					<form.AppField name="returnedOn">
						{() => <LedgerDateField label="Date returned" />}
					</form.AppField>
					<form.AppField name="movedOutOn">
						{() => <LedgerDateField label="Day the tenant moved out" />}
					</form.AppField>
					<form.AppField name="description">
						{(field) => (
							<field.TextField
								label="How it was returned (optional)"
								placeholder="Check 1042, mailed"
								maxLength={500}
							/>
						)}
					</form.AppField>
				</div>
			</DialogBody>
			<form.Subscribe selector={(state) => state.isSubmitting}>
				{(isSubmitting) => (
					<DepositFormFooter
						icon={Undo}
						label="Record return"
						isSubmitting={isSubmitting}
						onCancel={onClose}
					/>
				)}
			</form.Subscribe>
		</form>
	);
}
