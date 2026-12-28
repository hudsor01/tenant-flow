"use client";

/**
 * Records money kept from a held deposit (66.6 DEP-02). Rent owed names the
 * ledger charge it pays, and the database records that payment with it, so the
 * same rent is never counted twice (66.6-CONTEXT D-07). Any other reason can
 * point to a room of the move-out inspection and to an expense.
 *
 * Picking a charge or an expense fills the amount and the description, never
 * over something the owner typed.
 */

import { useQuery } from "@tanstack/react-query";
import { Minus } from "lucide-react";
import { useRef, useState } from "react";
import { z } from "zod";
import { chargePeriodLabel } from "#components/ledger/charge-period-label";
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
import {
	DEDUCTION_REASONS,
	depositQueries,
} from "#hooks/api/query-keys/deposit-keys";
import { expenseQueries } from "#hooks/api/query-keys/expense-keys";
import { rentLedgerQueries } from "#hooks/api/query-keys/rent-ledger-keys";
import { useDeductDepositMutation } from "#hooks/api/use-deposits";
import { formatDate } from "#lib/formatters/date";
import { useAppForm } from "#lib/forms/form-hook";
import { createLogger } from "#lib/frontend-logger";
import { openCharges, toLedgerScale } from "#lib/ledger/ledger-math";
import { formatCurrency } from "#lib/utils/currency";
import { DEDUCTION_REASON_LABELS } from "./deduction-reasons";
import { DepositFormFooter } from "./deposit-form-footer";

const logger = createLogger({ component: "DeductionDialog" });

/** The select's own value for "not linked": an empty one is not selectable. */
const NONE = "none";

/** The property's latest expenses offered as a link. */
const EXPENSE_CHOICES = 100;

const REASON_OPTIONS = DEDUCTION_REASONS.map((value) => ({
	value,
	label: DEDUCTION_REASON_LABELS[value],
}));

function deductionFormSchema(held: number) {
	return z
		.object({
			reason: z
				.string()
				.refine(
					(value) => DEDUCTION_REASONS.some((known) => known === value),
					"Choose a reason.",
				),
			chargeId: z.string(),
			amount: z
				.number({ error: "Enter an amount greater than $0." })
				.positive("Enter an amount greater than $0.")
				.max(held, `You hold ${formatCurrency(held)} for this lease.`),
			date: receivedDateSchema("Choose the date of this deduction."),
			description: z
				.string()
				.trim()
				.min(1, "Describe the deduction.")
				.max(500, "Use a shorter description."),
			roomId: z.string(),
			expenseId: z.string(),
		})
		.refine((form) => form.reason !== "unpaid_rent" || form.chargeId !== "", {
			path: ["chargeId"],
			error: "Choose which charge this deduction pays.",
		});
}

/** A move-out room to start the deduction from. */
interface DeductionRoom {
	id: string;
	description: string;
}

interface DeductionDialogProps {
	leaseId: string;
	/** Fills the reason, room and description, all still editable. */
	room?: DeductionRoom | undefined;
	/** The lease's property, whose expenses can be linked; null offers none. */
	propertyId: string | null;
	/** Dollars held now: the most that can be kept. */
	held: number;
	open: boolean;
	onOpenChange: (open: boolean) => void;
}

export function DeductionDialog({
	open,
	onOpenChange,
	...form
}: DeductionDialogProps) {
	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent>
				<DeductionForm {...form} onClose={() => onOpenChange(false)} />
			</DialogContent>
		</Dialog>
	);
}

function DeductionForm({
	leaseId,
	room,
	propertyId,
	held,
	onClose,
}: Pick<DeductionDialogProps, "leaseId" | "room" | "propertyId" | "held"> & {
	onClose: () => void;
}) {
	const deduct = useDeductDepositMutation(leaseId);
	const ledger = useQuery(rentLedgerQueries.entries(leaseId));
	const rooms = useQuery(depositQueries.moveOutRooms(leaseId));
	const expenses = useQuery({
		...expenseQueries.filtered({
			...(propertyId ? { propertyId } : {}),
			limit: EXPENSE_CHOICES,
			withTotal: false,
		}),
		enabled: propertyId !== null,
	});
	// The most this form can keep, fixed for this open.
	const [schema] = useState(() => deductionFormSchema(held));
	const [initialValues] = useState(() => ({
		reason: room ? "damage" : "",
		chargeId: "",
		amount: null as number | null,
		date: toLedgerDateString(new Date()),
		description: room?.description ?? "",
		roomId: room?.id ?? NONE,
		expenseId: NONE,
	}));
	// What a pick last filled in: a later pick replaces only that.
	const filled = useRef<{ amount: number | null; description: string }>({
		amount: null,
		description: "",
	});

	const form = useAppForm({
		defaultValues: initialValues,
		validators: { onChange: schema },
		onSubmit: async ({ value }) => {
			const parsed = schema.safeParse(value);
			const reason = DEDUCTION_REASONS.find((known) => known === value.reason);
			if (!parsed.success || !reason) return;
			const { chargeId, roomId, expenseId, amount, date, description } =
				parsed.data;
			const paysRent = reason === "unpaid_rent";
			const link = (id: string) => (paysRent || id === NONE ? null : id);
			try {
				await deduct.mutateAsync({
					leaseId,
					amount,
					date,
					reason,
					description,
					chargeId: paysRent ? chargeId : null,
					roomId: link(roomId),
					expenseId: link(expenseId),
				});
				onClose();
			} catch (error) {
				logger.error("Record deduction failed", {
					error: error instanceof Error ? error.message : String(error),
				});
			}
		},
	});

	const fillFrom = (amount: number, description: string) => {
		const next = { amount: Math.min(toLedgerScale(amount), held), description };
		const current = form.getFieldValue("amount");
		if (current === null || current === filled.current.amount) {
			form.setFieldValue("amount", next.amount);
			filled.current.amount = next.amount;
		}
		if (
			description !== "" &&
			form.getFieldValue("description") === filled.current.description
		) {
			form.setFieldValue("description", description);
			filled.current.description = description;
		}
	};

	const charges = openCharges(ledger.data ?? []);
	const expenseRows = propertyId ? (expenses.data?.rows ?? []) : [];

	return (
		<form
			onSubmit={(event) => {
				event.preventDefault();
				event.stopPropagation();
				void form.handleSubmit();
			}}
		>
			<DialogHeader>
				<DialogTitle>Add a deduction</DialogTitle>
				<DialogDescription className="mb-0">
					Record an amount you are keeping from the deposit. You hold{" "}
					{formatCurrency(held)}. Add one entry per item.
				</DialogDescription>
			</DialogHeader>
			<DialogBody>
				<div className="my-4 space-y-4">
					<form.AppField name="reason">
						{(field) => (
							<field.SelectField
								label="Reason"
								options={REASON_OPTIONS}
								placeholder="Choose a reason"
							/>
						)}
					</form.AppField>
					<form.Subscribe
						selector={(state) => state.values.reason === "unpaid_rent"}
					>
						{(paysRent) =>
							paysRent ? (
								<form.AppField
									name="chargeId"
									listeners={{
										onChange: ({ value }) => {
											const charge = charges.find((c) => c.id === value);
											if (charge)
												fillFrom(
													charge.amount - charge.receiptsSum,
													chargePeriodLabel(charge),
												);
										},
									}}
								>
									{(field) => (
										<field.SelectField
											label="Charge it pays"
											options={charges.map((charge) => ({
												value: charge.id,
												label: `${chargePeriodLabel(charge)} · ${formatCurrency(charge.amount - charge.receiptsSum)} due`,
											}))}
											placeholder={
												charges.length > 0
													? "Choose a charge"
													: "No unpaid charges"
											}
											disabled={charges.length === 0}
											description={
												charges.length > 0
													? "This also records the payment on the rent ledger."
													: ledger.isError
														? "We couldn't load this lease's charges. Close this and try again."
														: "Only a charge on this lease's ledger can be paid from the deposit."
											}
										/>
									)}
								</form.AppField>
							) : (
								<>
									{rooms.data && rooms.data.length > 0 ? (
										<form.AppField name="roomId">
											{(field) => (
												<field.SelectField
													label="Move-out inspection room (optional)"
													options={[
														{ value: NONE, label: "None" },
														...rooms.data.map((room) => ({
															value: room.id,
															label: room.name,
														})),
													]}
												/>
											)}
										</form.AppField>
									) : null}
									{expenseRows.length > 0 ? (
										<form.AppField
											name="expenseId"
											listeners={{
												onChange: ({ value }) => {
													const row = expenseRows.find((e) => e.id === value);
													if (row) fillFrom(row.amount, row.description ?? "");
												},
											}}
										>
											{(field) => (
												<field.SelectField
													label="Expense (optional)"
													options={[
														{ value: NONE, label: "None" },
														...expenseRows.map((row) => ({
															value: row.id,
															label: [
																formatDate(row.expense_date),
																row.vendor_name || row.description,
																formatCurrency(row.amount),
															]
																.filter(Boolean)
																.join(" · "),
														})),
													]}
												/>
											)}
										</form.AppField>
									) : null}
								</>
							)
						}
					</form.Subscribe>
					<form.AppField name="amount">
						{(field) => (
							<field.NumberField
								label="Amount kept"
								placeholder="0.00"
								step="0.01"
								min="0"
								inputMode="decimal"
							/>
						)}
					</form.AppField>
					<form.AppField name="date">
						{() => <LedgerDateField label="Date" />}
					</form.AppField>
					<form.AppField name="description">
						{(field) => (
							<field.TextareaField
								label="Description"
								placeholder="What was cleaned, damaged or owed"
								maxLength={500}
								rows={2}
							/>
						)}
					</form.AppField>
				</div>
			</DialogBody>
			<form.Subscribe selector={(state) => state.isSubmitting}>
				{(isSubmitting) => (
					<DepositFormFooter
						icon={Minus}
						label="Add deduction"
						isSubmitting={isSubmitting}
						onCancel={onClose}
					/>
				)}
			</form.Subscribe>
		</form>
	);
}
