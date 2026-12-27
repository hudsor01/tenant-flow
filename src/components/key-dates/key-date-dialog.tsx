"use client";

/** Adds or edits a date tracked on a property (phase 69, COMPLY-01). */

import { useQuery } from "@tanstack/react-query";
import { Check, Plus } from "lucide-react";
import { useState } from "react";
import { DepositFormFooter } from "#components/deposits/deposit-form-footer";
import {
	Dialog,
	DialogBody,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from "#components/ui/dialog";
import { documentQueries } from "#hooks/api/query-keys/document-keys";
import type { PropertyKeyDate } from "#hooks/api/query-keys/property-key-date-keys";
import {
	useCreateKeyDateMutation,
	useUpdateKeyDateMutation,
} from "#hooks/api/use-property-key-dates";
import { useAppForm } from "#lib/forms/form-hook";
import { createLogger } from "#lib/frontend-logger";
import {
	KEY_DATE_KINDS,
	KEY_DATE_LABEL_MAX,
	KEY_DATE_NOTES_MAX,
	KEY_DATE_REPEATS,
	keyDateFormSchema,
	NO_DOCUMENT,
} from "#lib/validation/property-key-dates";
import { documentName } from "./document-name";
import { KEY_DATE_KIND_LABELS, REPEAT_LABELS } from "./key-date-labels";

const logger = createLogger({ component: "KeyDateDialog" });

const KIND_OPTIONS = KEY_DATE_KINDS.map((value) => ({
	value,
	label: KEY_DATE_KIND_LABELS[value],
}));
const REPEAT_OPTIONS = KEY_DATE_REPEATS.map((value) => ({
	value,
	label: REPEAT_LABELS[value] ?? value,
}));

interface KeyDateDialogProps {
	propertyId: string;
	/** The date being edited; null adds one. */
	keyDate: PropertyKeyDate | null;
	open: boolean;
	onOpenChange: (open: boolean) => void;
}

export function KeyDateDialog({
	open,
	onOpenChange,
	...form
}: KeyDateDialogProps) {
	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent onInteractOutside={(event) => event.preventDefault()}>
				<KeyDateForm {...form} onClose={() => onOpenChange(false)} />
			</DialogContent>
		</Dialog>
	);
}

function KeyDateForm({
	propertyId,
	keyDate,
	onClose,
}: Pick<KeyDateDialogProps, "propertyId" | "keyDate"> & {
	onClose: () => void;
}) {
	const create = useCreateKeyDateMutation();
	const update = useUpdateKeyDateMutation();
	const documents = useQuery(
		documentQueries.list({ entityType: "property", entityId: propertyId }),
	);
	const [initialValues] = useState(() => ({
		kind: (keyDate?.kind ?? "insurance") as string,
		label: keyDate?.label ?? "",
		due_date: keyDate?.due_date ?? "",
		repeat: keyDate ? `${keyDate.repeat_months ?? "none"}` : "12",
		document_id: keyDate?.document_id ?? NO_DOCUMENT,
		notes: keyDate?.notes ?? "",
	}));
	const form = useAppForm({
		defaultValues: initialValues,
		validators: { onSubmit: keyDateFormSchema },
		onSubmit: async ({ value }) => {
			const parsed = keyDateFormSchema.safeParse(value);
			if (!parsed.success) return;
			try {
				if (keyDate) {
					await update.mutateAsync({ id: keyDate.id, values: parsed.data });
				} else {
					await create.mutateAsync({ propertyId, values: parsed.data });
				}
				onClose();
			} catch (error) {
				logger.error("Save key date failed", {
					error: error instanceof Error ? error.message : String(error),
				});
			}
		},
	});

	const files = (documents.data?.rows ?? []).map((file) => ({
		value: file.id,
		label: documentName(file),
	}));
	const linked = initialValues.document_id;
	const fileOptions = [
		{ value: NO_DOCUMENT, label: "No file" },
		// The linked file while the list loads, or past the list's cap.
		...(linked !== NO_DOCUMENT && !files.some((file) => file.value === linked)
			? [{ value: linked, label: "Linked file" }]
			: []),
		...files,
	];

	return (
		<form
			onSubmit={(event) => {
				event.preventDefault();
				event.stopPropagation();
				void form.handleSubmit();
			}}
		>
			<DialogHeader>
				<DialogTitle>
					{keyDate ? "Edit key date" : "Add a key date"}
				</DialogTitle>
				<DialogDescription className="mb-0">
					Keep track of a deadline for this property.
				</DialogDescription>
			</DialogHeader>
			<DialogBody>
				<div className="my-4 space-y-4">
					<form.AppField name="kind">
						{(field) => (
							<field.SelectField label="Type" options={KIND_OPTIONS} />
						)}
					</form.AppField>
					<form.AppField name="label">
						{(field) => (
							<field.TextField
								label="Name (optional)"
								maxLength={KEY_DATE_LABEL_MAX}
							/>
						)}
					</form.AppField>
					<div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
						<form.AppField name="due_date">
							{(field) => <field.DateField label="Next due date" />}
						</form.AppField>
						<form.AppField name="repeat">
							{(field) => (
								<field.SelectField label="Repeats" options={REPEAT_OPTIONS} />
							)}
						</form.AppField>
					</div>
					<form.AppField name="document_id">
						{(field) => (
							<field.SelectField
								label="File"
								options={fileOptions}
								description="Choose from the files in this property's Documents."
							/>
						)}
					</form.AppField>
					<form.AppField name="notes">
						{(field) => (
							<field.TextareaField
								label="Notes (optional)"
								maxLength={KEY_DATE_NOTES_MAX}
								rows={3}
							/>
						)}
					</form.AppField>
				</div>
			</DialogBody>
			<form.Subscribe selector={(state) => state.isSubmitting}>
				{(isSubmitting) => (
					<DepositFormFooter
						icon={keyDate ? Check : Plus}
						label={keyDate ? "Save changes" : "Add key date"}
						isSubmitting={isSubmitting}
						onCancel={onClose}
					/>
				)}
			</form.Subscribe>
		</form>
	);
}
