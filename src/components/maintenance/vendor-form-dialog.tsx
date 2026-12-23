"use client";

import { Pencil, Plus } from "lucide-react";
import type { ReactElement, SubmitEvent } from "react";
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
import { Field, FieldLabel } from "#components/ui/field";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "#components/ui/select";
import {
	useCreateVendorMutation,
	useUpdateVendorMutation,
} from "#hooks/api/use-vendor";
import { useCurrentUser } from "#hooks/use-current-user";
import { VENDOR_TRADE_OPTIONS } from "#lib/constants/status-types";
import { phoneInputValue } from "#lib/formatters/phone";
import { useAppForm } from "#lib/forms/form-hook";
import { cn } from "#lib/utils";
import { vendorFormFieldSchemas } from "#lib/validation/vendors";
import type {
	Vendor,
	VendorCreateInput,
	VendorUpdateInput,
} from "#types/domain";

interface VendorFormDialogProps {
	vendor?: Vendor;
	onSuccess?: () => void;
	/** Runs with the vendor a create saved, for a caller that picks it. */
	onCreated?: (vendor: Vendor) => void;
	/** The button that opens the dialog, in place of the default one. */
	trigger?: ReactElement;
}

export function VendorFormDialog({
	vendor,
	onSuccess,
	onCreated,
	trigger,
}: VendorFormDialogProps) {
	const [open, setOpen] = useState(false);
	const isEditing = !!vendor;

	const { isLoading: isAuthLoading } = useCurrentUser();
	const createMutation = useCreateVendorMutation();
	const updateMutation = useUpdateVendorMutation();

	const form = useAppForm({
		defaultValues: {
			name: vendor?.name ?? "",
			email: vendor?.email ?? "",
			phone: phoneInputValue(vendor?.phone),
			trade: (vendor?.trade ?? "general") as VendorCreateInput["trade"],
			hourly_rate: vendor?.hourly_rate ? String(vendor.hourly_rate) : "",
			notes: vendor?.notes ?? "",
		},
		// The field validators (vendorFormFieldSchemas) have passed by the time
		// this runs: a missing name or a bad email, phone or rate shows inline
		// under its field (A-04) instead of silently disabling the submit.
		onSubmit: ({ value }) => {
			const name = value.name.trim();
			const email = value.email.trim();
			const phone = value.phone.trim();
			const hourlyRate = value.hourly_rate.trim();
			const notes = value.notes.trim();

			if (isEditing && vendor) {
				// PROP-05: on edit, send explicit null when an optional field is
				// cleared so the column is nulled (the create branch keeps
				// omit-on-empty so a new row never force-writes null). name/trade are
				// NOT-NULL and stay non-null; hourly_rate is nullable, so a cleared
				// value nulls it too.
				const updateData: VendorUpdateInput = {
					name,
					trade: value.trade,
					email: email || null,
					phone: phone || null,
					notes: notes || null,
					hourly_rate: hourlyRate ? Number.parseFloat(hourlyRate) : null,
				};
				updateMutation.mutate(
					{ id: vendor.id, data: updateData },
					{
						onSuccess: () => {
							setOpen(false);
							onSuccess?.();
						},
					},
				);
				return;
			}

			const data: VendorCreateInput = {
				name,
				trade: value.trade,
				...(email ? { email } : {}),
				...(phone ? { phone } : {}),
				...(hourlyRate ? { hourly_rate: Number.parseFloat(hourlyRate) } : {}),
				...(notes ? { notes } : {}),
			};
			createMutation.mutate(data, {
				onSuccess: (created) => {
					setOpen(false);
					form.reset();
					onSuccess?.();
					onCreated?.(created);
				},
			});
		},
	});

	const isSubmitting = createMutation.isPending || updateMutation.isPending;

	const handleSubmit = (e: SubmitEvent) => {
		e.preventDefault();
		// React bubbles a submit through the portal to the form this dialog is
		// opened from: saving a vendor would submit the maintenance request too.
		e.stopPropagation();
		form.handleSubmit();
	};

	return (
		<Dialog open={open} onOpenChange={setOpen}>
			<DialogTrigger asChild>
				{trigger ? (
					trigger
				) : isEditing ? (
					<Button
						type="button"
						variant="ghost"
						size="sm"
						className="gap-1.5 min-h-11"
					>
						<Pencil className="size-4" />
						Edit
					</Button>
				) : (
					<Button type="button" className="gap-1.5 min-h-11">
						<Plus className="size-4" />
						Add Vendor
					</Button>
				)}
			</DialogTrigger>
			<DialogContent>
				<DialogHeader>
					<DialogTitle>{isEditing ? "Edit Vendor" : "Add Vendor"}</DialogTitle>
					<DialogDescription className="mb-0">
						{isEditing
							? "Update vendor details."
							: "Add a new contractor or vendor to your roster."}
					</DialogDescription>
				</DialogHeader>
				{/* noValidate: the browser's own bubbles would pre-empt the inline
				    field messages. */}
				<form onSubmit={handleSubmit} className="space-y-4" noValidate>
					<form.AppField
						name="name"
						validators={{ onChange: vendorFormFieldSchemas.name }}
					>
						{(field) => (
							<field.TextField
								id="vendor-name"
								label="Name *"
								placeholder="Acme Plumbing"
								className="h-11"
							/>
						)}
					</form.AppField>
					<div className="grid grid-cols-2 gap-4">
						<form.AppField
							name="email"
							validators={{ onChange: vendorFormFieldSchemas.email }}
						>
							{(field) => (
								<field.TextField
									id="vendor-email"
									label="Email"
									type="email"
									placeholder="vendor@example.com"
									className="h-11"
								/>
							)}
						</form.AppField>
						<form.AppField
							name="phone"
							validators={{ onChange: vendorFormFieldSchemas.phone }}
						>
							{(field) => (
								<field.TextField
									id="vendor-phone"
									label="Phone"
									type="tel"
									placeholder="(555) 000-0000"
									className="h-11"
								/>
							)}
						</form.AppField>
					</div>
					<div className="grid grid-cols-2 gap-4">
						<form.Field name="trade">
							{(field) => (
								<Field>
									<FieldLabel htmlFor="vendor-trade">Trade *</FieldLabel>
									<Select
										value={field.state.value}
										onValueChange={(v) => {
											const option = VENDOR_TRADE_OPTIONS.find(
												(t) => t.value === v,
											);
											if (option) field.handleChange(option.value);
										}}
									>
										<SelectTrigger id="vendor-trade" className="h-11">
											<SelectValue placeholder="Select trade" />
										</SelectTrigger>
										<SelectContent>
											{VENDOR_TRADE_OPTIONS.map((t) => (
												<SelectItem key={t.value} value={t.value}>
													{t.label}
												</SelectItem>
											))}
										</SelectContent>
									</Select>
								</Field>
							)}
						</form.Field>
						<form.AppField
							name="hourly_rate"
							validators={{ onChange: vendorFormFieldSchemas.hourly_rate }}
						>
							{(field) => (
								<field.TextField
									id="vendor-rate"
									label="Hourly Rate ($)"
									type="number"
									min="0"
									step="0.01"
									placeholder="85.00"
									className="h-11"
								/>
							)}
						</form.AppField>
					</div>
					<form.AppField name="notes">
						{(field) => (
							<field.TextareaField
								id="vendor-notes"
								label="Notes"
								placeholder="Specializations, availability, or other notes..."
								rows={3}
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
						<Button
							type="submit"
							disabled={isSubmitting || isAuthLoading}
							className={cn(isAuthLoading && "animate-pulse")}
						>
							{isSubmitting
								? isEditing
									? "Saving..."
									: "Adding..."
								: isEditing
									? "Save Changes"
									: "Add Vendor"}
						</Button>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	);
}
