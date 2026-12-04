"use client";

import { DollarSign, Plus } from "lucide-react";
import type { SubmitEvent } from "react";
import { useState } from "react";
import { Button } from "#components/ui/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
	DialogTrigger,
} from "#components/ui/dialog";
import { useCreateExpenseMutation } from "#hooks/api/use-expense-mutations";
import { formatLocalYmd } from "#lib/formatters/date";
import { formatUnitLabel } from "#lib/formatters/unit-label";
import { useAppForm } from "#lib/forms/form-hook";
import { createLogger } from "#lib/frontend-logger";
import { expenseFormFieldSchemas } from "#lib/validation/maintenance";

const logger = createLogger({ component: "AddExpenseDialog" });

interface AddExpenseDialogProps {
	maintenanceId: string;
	/** The request's property: the expense is recorded on it (66.4 D-02). */
	propertyId: string;
	/** The request's unit: the expense is recorded on it too. */
	unitId: string;
	/** The property's name, for the description; null when unknown. */
	propertyName: string | null;
	/** The unit's number, for the description; null when it has none. */
	unitNumber: string | null;
	/**
	 * The request's assigned vendor, which prefills Vendor Name (still
	 * editable): `expenses` has no vendor FK, only the free-text vendor_name
	 * (QA 2026-11-29 F42).
	 */
	vendorName?: string | null | undefined;
}

export function AddExpenseDialog({
	maintenanceId,
	propertyId,
	unitId,
	propertyName,
	unitNumber,
	vendorName,
}: AddExpenseDialogProps) {
	const [open, setOpen] = useState(false);
	const assignedVendor = vendorName ?? "";
	// One write path for every expense (66.4 D-23): the factory mutation, whose
	// fan-out refreshes this request's Expenses card and every other reader,
	// and whose callbacks raise the one success or failure message.
	const createExpense = useCreateExpenseMutation();
	const location = [propertyName, formatUnitLabel(unitNumber)]
		.filter((part): part is string => !!part)
		.join(", ");
	const form = useAppForm({
		defaultValues: {
			vendor_name: assignedVendor,
			amount: "",
			// Default to today in the owner's local zone so the date input matches
			// the calendar day they're looking at (not the UTC day).
			expense_date: formatLocalYmd(new Date()),
			description: "",
		},
		// The field validators (expenseFormFieldSchemas) have passed by the time
		// this runs, so a missing or malformed amount shows inline under the
		// field (A-04), not in a toast notification.
		onSubmit: async ({ value }) => {
			try {
				await createExpense.mutateAsync({
					property_id: propertyId,
					unit_id: unitId,
					maintenance_request_id: maintenanceId,
					// A cost recorded on a maintenance request is a repair (D-17).
					category: "repairs",
					amount: value.amount,
					expense_date: value.expense_date,
					vendor_name: value.vendor_name,
					description: value.description,
				});
				setOpen(false);
				form.reset({
					...form.state.values,
					vendor_name: assignedVendor,
					amount: "",
					description: "",
				});
			} catch (error) {
				// The mutation's onError owns the single failure toast; only log here.
				logger.error("Add expense failed", {
					error: error instanceof Error ? error.message : String(error),
				});
			}
		},
	});

	const handleSubmit = (e: SubmitEvent) => {
		e.preventDefault();
		form.handleSubmit();
	};

	// A vendor assigned after this mounted reaches an untouched form when the
	// dialog opens; a name the owner typed stays.
	const handleOpenChange = (next: boolean) => {
		if (next && !form.state.isDirty) {
			form.reset({ ...form.state.values, vendor_name: assignedVendor });
		}
		setOpen(next);
	};

	return (
		<Dialog open={open} onOpenChange={handleOpenChange}>
			<DialogTrigger asChild>
				<Button variant="outline" size="sm" className="gap-1.5">
					<Plus className="size-4" />
					Add Expense
				</Button>
			</DialogTrigger>
			<DialogContent>
				<DialogHeader>
					<DialogTitle>Add Expense</DialogTitle>
					<DialogDescription className="mb-0">
						{location
							? `Record a cost for this maintenance request at ${location}.`
							: "Record a cost for this maintenance request."}
					</DialogDescription>
				</DialogHeader>
				{/* noValidate: the browser's own bubbles would pre-empt the inline
				    field messages. */}
				<form onSubmit={handleSubmit} className="space-y-4" noValidate>
					<form.AppField name="vendor_name">
						{(field) => (
							<field.TextField
								id="vendor"
								label="Vendor Name"
								placeholder="e.g., ABC Plumbing"
							/>
						)}
					</form.AppField>
					<form.AppField
						name="amount"
						validators={{ onChange: expenseFormFieldSchemas.amount }}
					>
						{(field) => (
							<field.IconInputField
								label="Amount *"
								icon={DollarSign}
								type="number"
								min="0"
								step="0.01"
								placeholder="0.00"
							/>
						)}
					</form.AppField>
					<form.AppField
						name="expense_date"
						validators={{ onChange: expenseFormFieldSchemas.expense_date }}
					>
						{(field) => <field.TextField label="Date *" type="date" />}
					</form.AppField>
					<form.AppField name="description">
						{(field) => (
							<field.TextareaField
								label="Description"
								placeholder="Brief description of the expense"
								rows={2}
							/>
						)}
					</form.AppField>
					<DialogFooter>
						<Button
							type="button"
							variant="outline"
							onClick={() => setOpen(false)}
						>
							Cancel
						</Button>
						<form.Subscribe selector={(state) => state.isSubmitting}>
							{(isSubmitting) => (
								<Button type="submit" disabled={isSubmitting}>
									{isSubmitting ? "Adding..." : "Add Expense"}
								</Button>
							)}
						</form.Subscribe>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	);
}
