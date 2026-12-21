"use client";

/**
 * Record-receipt dialog (LEDGER-02, D-02).
 *
 * Bookkeeping, not facilitation. The owner logs a payment they ALREADY
 * received, against a SPECIFIC charge. `method` is a free-text LABEL (cash,
 * check, Zelle) with suggested chips — there is no rail, no card form, no
 * "pay now", and nothing here ever moves money.
 *
 * Per-charge allocation (D-02): a receipt always names the charge it pays down.
 * A partial payment is simply an amount smaller than what remains, recorded as
 * its own receipt; several receipts against one charge are expected and the
 * form never objects. Overpaying is allowed too and lands as a credit balance,
 * which is why no maximum is enforced against the remaining amount.
 *
 * MONEY (D-00): dollars end to end. The amount input collects dollars, zod
 * validates dollars, the mutation writes `numeric(10,2)` dollars, and the
 * charge picker renders with `formatCurrency`. No cents representation exists
 * in this subsystem, so any scaling would be the v8.0 hundredfold bug
 * (statically enforced by `rent-ledger-money.test.ts`).
 *
 * PREFILL (fix list P3 UX-1): picking a charge fills the amount with what is
 * still owed on it and the date with its due date, capped at today (a receipt
 * is money already received). An amount or date the owner set themselves is
 * left alone. A ledger with one open charge opens with that charge chosen. The
 * form lives inside the dialog's content, so it mounts on each open with that
 * open's charges and needs no reset on close.
 *
 * Toasts: `useRecordReceiptMutation` already fires the single "Payment
 * recorded" toast via `createMutationCallbacks`. This form must not toast again.
 */

import { format, parseISO } from "date-fns";
import { Loader2, ReceiptText } from "lucide-react";
import { useRef, useState } from "react";
import { z } from "zod";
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
import { useRecordReceiptMutation } from "#hooks/api/use-rent-ledger";
import { useAppForm } from "#lib/forms/form-hook";
import { createLogger } from "#lib/frontend-logger";
import {
	CENT_TOLERANCE,
	type LedgerEntry,
	toLedgerScale,
} from "#lib/ledger/ledger-math";
import { formatCurrency } from "#lib/utils/currency";
import {
	LEDGER_DATE_PATTERN,
	LedgerDateField,
	toLedgerDateString,
} from "./ledger-date-field";
import { ReceiptMethodField } from "./receipt-method-field";

const logger = createLogger({ component: "RecordReceiptDialog" });

const CHARGE_TYPE_LABELS: Record<string, string> = {
	rent: "Rent",
	late_fee: "Late fee",
	manual_charge: "Other charge",
	opening: "Opening balance",
	credit: "Credit",
};

const recordReceiptFormSchema = z.object({
	chargeId: z.uuid({ error: "Choose which charge this payment applies to." }),
	amount: z
		.number({ error: "Enter an amount greater than $0." })
		.positive("Enter an amount greater than $0."),
	receivedDate: z
		.string()
		.regex(LEDGER_DATE_PATTERN, "Choose the date you received this payment."),
	method: z
		.string()
		.trim()
		.min(1, "Add a label for how this was received (cash, check, Zelle).")
		.max(40, "Use a shorter label for how this was received."),
});

/** "Rent July 2026" / "Late fee Jul 3, 2026" — the period the charge covers. */
function chargePeriodLabel(charge: LedgerEntry): string {
	const typeLabel = CHARGE_TYPE_LABELS[charge.type] ?? "Charge";
	const parsed = parseISO(charge.entryDate);
	if (Number.isNaN(parsed.getTime())) return typeLabel;
	return charge.type === "rent"
		? `${typeLabel} ${format(parsed, "MMMM yyyy")}`
		: `${typeLabel} ${format(parsed, "MMM d, yyyy")}`;
}

/** What picking `charge` fills in: what is still owed on it, and its day. */
function chargePrefill(charge: LedgerEntry, today: string) {
	const remaining = toLedgerScale(charge.amount - charge.receiptsSum);
	const due = charge.dueDate ?? charge.entryDate;
	return {
		// Nothing owed (a credit, an overpaid charge): the owner types the amount.
		amount: remaining > CENT_TOLERANCE ? remaining : null,
		// Never a future day: the payment has already been received.
		receivedDate: LEDGER_DATE_PATTERN.test(due) && due < today ? due : today,
	};
}

/** A ledger with one open charge opens with it chosen and filled in. */
function makeDefaultValues(charges: readonly LedgerEntry[], today: string) {
	const only = charges.length === 1 ? charges[0] : undefined;
	const prefill = only ? chargePrefill(only, today) : null;
	return {
		chargeId: only?.id ?? "",
		amount: prefill ? prefill.amount : (null as number | null),
		receivedDate: prefill?.receivedDate ?? today,
		method: "",
	};
}

interface RecordReceiptDialogProps {
	leaseId: string;
	/** Open/partial charges this payment can be applied to. */
	charges: readonly LedgerEntry[];
	open: boolean;
	onOpenChange: (open: boolean) => void;
}

export function RecordReceiptDialog({
	leaseId,
	charges,
	open,
	onOpenChange,
}: RecordReceiptDialogProps) {
	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent>
				<RecordReceiptForm
					leaseId={leaseId}
					charges={charges}
					onClose={() => onOpenChange(false)}
				/>
			</DialogContent>
		</Dialog>
	);
}

function RecordReceiptForm({
	leaseId,
	charges,
	onClose,
}: {
	leaseId: string;
	charges: readonly LedgerEntry[];
	onClose: () => void;
}) {
	const recordReceipt = useRecordReceiptMutation(leaseId);
	const today = toLedgerDateString(new Date());
	// Fixed for this open: TanStack Form adopts new defaults while a form is
	// untouched, so a refetch of the charges would refill it under the owner.
	const [initialValues] = useState(() => makeDefaultValues(charges, today));
	// What the form itself last filled in: a pick replaces only these, never
	// an amount or a date the owner set.
	const filled = useRef({
		amount: initialValues.amount,
		receivedDate: initialValues.receivedDate,
	});

	const form = useAppForm({
		defaultValues: initialValues,
		// onChange ONLY, deliberately:
		//  - not onBlur, because the method chips and the calendar popover set
		//    values programmatically without ever blurring a field, and TanStack's
		//    `handleSubmit` early-returns on a stale `canSubmit` before it
		//    revalidates — a filled form would refuse to submit.
		//  - not additionally onSubmit, because submitting runs the onChange,
		//    onBlur and onSubmit validators together; registering the same schema
		//    twice writes the same message under two errorMap keys and the field
		//    renders it twice.
		// `FieldError` only renders for touched fields, and `handleSubmit` touches
		// every field, so an untouched form stays quiet until it is submitted.
		validators: { onChange: recordReceiptFormSchema },
		onSubmit: async ({ value }) => {
			// Re-parse rather than narrow by hand: the same schema that produced the
			// field errors also produces the mutation payload, so `amount` arrives as
			// a number without a cast and the two can never disagree.
			const parsed = recordReceiptFormSchema.safeParse(value);
			if (!parsed.success) return;
			try {
				await recordReceipt.mutateAsync({ leaseId, ...parsed.data });
				onClose();
			} catch (error) {
				// The mutation's onError owns the single failure toast; only log here.
				logger.error("Record receipt failed", {
					error: error instanceof Error ? error.message : String(error),
				});
			}
		},
	});

	const prefillFrom = (chargeId: string) => {
		const charge = charges.find((candidate) => candidate.id === chargeId);
		if (!charge) return;
		const next = chargePrefill(charge, today);
		const amount = form.getFieldValue("amount");
		if (amount === null || amount === filled.current.amount) {
			// Only a real change is written: setting an untouched, empty amount
			// to empty again would mark it touched and show its error.
			if (next.amount !== amount) form.setFieldValue("amount", next.amount);
			filled.current.amount = next.amount;
		}
		if (form.getFieldValue("receivedDate") === filled.current.receivedDate) {
			form.setFieldValue("receivedDate", next.receivedDate);
			filled.current.receivedDate = next.receivedDate;
		}
	};

	const chargeOptions = charges.map((charge) => ({
		value: charge.id,
		label: `${chargePeriodLabel(charge)} · ${formatCurrency(charge.amount - charge.receiptsSum)} due`,
	}));
	const hasCharges = chargeOptions.length > 0;

	return (
		<form
			onSubmit={(event) => {
				event.preventDefault();
				event.stopPropagation();
				void form.handleSubmit();
			}}
		>
			<DialogHeader>
				<DialogTitle>Record a payment received</DialogTitle>
				<DialogDescription className="mb-0">
					Log money you have already received against a single charge. Recording
					a partial payment is fine: add one receipt per payment.
				</DialogDescription>
			</DialogHeader>
			<DialogBody>
				<div className="mt-4 space-y-4">
					<form.AppField
						name="chargeId"
						listeners={{ onChange: ({ value }) => prefillFrom(value) }}
					>
						{(field) => (
							<field.SelectField
								label="Applies to charge"
								options={chargeOptions}
								placeholder={hasCharges ? "Choose a charge" : "No charges yet"}
								disabled={!hasCharges}
							/>
						)}
					</form.AppField>
					{hasCharges ? null : (
						<p className="text-sm text-muted-foreground">
							This ledger has no charges yet. Start tracking rent or add a line
							first, then record the payment against it.
						</p>
					)}
					<form.AppField name="amount">
						{(field) => (
							<field.NumberField
								label="Amount received"
								placeholder="0.00"
								step="0.01"
								min="0"
								inputMode="decimal"
								// Not autoFocused: the charge comes first and fills this
								// in, and leaving an empty focused amount to reach the
								// charge marked it touched, so its error showed before
								// anything was typed (UX-1). The dialog focuses its first
								// control, the charge.
							/>
						)}
					</form.AppField>
					<form.AppField name="receivedDate">
						{() => <LedgerDateField label="Date received" />}
					</form.AppField>
					<form.AppField name="method">
						{() => <ReceiptMethodField />}
					</form.AppField>
				</div>
			</DialogBody>
			<DialogFooter>
				{/* Deliberately NOT gated on `canSubmit`. A form-level onBlur
						    validator invalidates the whole form on every blur, so a
						    canSubmit-disabled button disables itself on the blur that the
						    submit click itself causes and swallows that click. Submitting
						    an invalid form is the accessible behaviour anyway: it marks
						    every field touched and surfaces all validation copy at once. */}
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
							<Button type="submit" disabled={isSubmitting || !hasCharges}>
								{isSubmitting ? (
									<Loader2 aria-hidden="true" className="size-4 animate-spin" />
								) : (
									<ReceiptText aria-hidden="true" className="size-4" />
								)}
								{isSubmitting ? "Recording..." : "Record receipt"}
							</Button>
						</>
					)}
				</form.Subscribe>
			</DialogFooter>
		</form>
	);
}
