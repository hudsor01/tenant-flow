"use client";

import { DollarSign, Plus } from "lucide-react";
import type { SubmitEvent } from "react";
import { useState } from "react";
import { toast } from "sonner";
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
import { formatLocalYmd } from "#lib/formatters/date";
import { useAppForm } from "#lib/forms/form-hook";
import { createLogger } from "#lib/frontend-logger";
import { createClient } from "#lib/supabase/client";
import { expenseFormFieldSchemas } from "#lib/validation/maintenance";

const logger = createLogger({ component: "AddExpenseDialog" });

interface AddExpenseDialogProps {
	maintenanceId: string;
	/**
	 * The request's assigned vendor, which prefills Vendor Name (still
	 * editable): `expenses` has no vendor FK, only the free-text vendor_name
	 * (QA 2026-11-29 F42).
	 */
	vendorName?: string | null | undefined;
	onSuccess: () => void;
}

export function AddExpenseDialog({
	maintenanceId,
	vendorName,
	onSuccess,
}: AddExpenseDialogProps) {
	const [open, setOpen] = useState(false);
	const assignedVendor = vendorName ?? "";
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
		// field (A-04) instead of as a toast.
		onSubmit: async ({ value }) => {
			try {
				const supabase = createClient();
				const { error } = await supabase.from("expenses").insert({
					maintenance_request_id: maintenanceId,
					vendor_name: value.vendor_name.trim() || null,
					amount: Number.parseFloat(value.amount),
					expense_date: value.expense_date,
					description: value.description.trim() || null,
				});
				if (error) throw error;
				toast.success("Expense added successfully");
				setOpen(false);
				form.reset({
					...form.state.values,
					vendor_name: assignedVendor,
					amount: "",
					description: "",
				});
				onSuccess();
			} catch (error) {
				logger.error("Failed to add expense", { error });
				toast.error("Failed to add expense");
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
						Record an expense for this maintenance request.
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
