"use client";

import { DollarSign } from "lucide-react";
import { useRouter } from "next/navigation";
import { Button } from "#components/ui/button";
import { UNIT_STATUS_LABELS } from "#lib/constants/status-types";
import { withForm } from "#lib/forms/form-hook";
import { cn } from "#lib/utils";
import { unitFormFieldSchemas } from "#lib/validation/units";
import type { Property as SharedProperty } from "#types/core";
import { unitFormOptions } from "./unit-form-options";

type Property = Pick<SharedProperty, "id" | "name">;

const STATUS_OPTIONS = (
	["available", "occupied", "maintenance", "reserved"] as const
).map((value) => ({ value, label: UNIT_STATUS_LABELS[value] }));

// A new unit starts Vacant or under Maintenance, the rule the property detail's
// add-unit drawer held before it routed here (C-02).
const CREATE_STATUS_OPTIONS = STATUS_OPTIONS.filter(
	(option) => option.value === "available" || option.value === "maintenance",
);

export const UnitFormFields = withForm({
	...unitFormOptions,
	props: {
		properties: undefined as Property[] | undefined,
		mode: "create" as "create" | "edit",
		isSubmitting: false,
		isAuthLoading: false,
	},
	render: function UnitFormFields({
		form,
		properties,
		mode,
		isSubmitting,
		isAuthLoading,
	}) {
		const router = useRouter();
		const propertyOptions =
			properties?.map((property) => ({
				value: property.id,
				label: property.name,
			})) ?? [];
		return (
			<>
				<div className="grid grid-cols-1 gap-4 md:grid-cols-2">
					<form.AppField
						name="property_id"
						validators={{ onChange: unitFormFieldSchemas.property_id }}
					>
						{(field) => (
							<field.SelectField
								label="Property *"
								placeholder="Select a property"
								options={propertyOptions}
								{...(mode === "edit"
									? {
											description:
												"Its expenses and recurring expenses move with it.",
										}
									: {})}
							/>
						)}
					</form.AppField>

					<form.AppField
						name="unit_number"
						validators={{ onChange: unitFormFieldSchemas.unit_number }}
					>
						{(field) => (
							<field.TextField
								label="Unit Number *"
								placeholder="e.g., 101, A1"
								autoFocus
							/>
						)}
					</form.AppField>
				</div>

				<div className="grid grid-cols-1 gap-4 md:grid-cols-3">
					<form.AppField
						name="bedrooms"
						validators={{ onChange: unitFormFieldSchemas.bedrooms }}
					>
						{(field) => (
							<field.TextField
								label="Bedrooms (Optional)"
								type="number"
								min="0"
							/>
						)}
					</form.AppField>

					<form.AppField
						name="bathrooms"
						validators={{ onChange: unitFormFieldSchemas.bathrooms }}
					>
						{(field) => (
							<field.TextField
								label="Bathrooms (Optional)"
								type="number"
								min="0"
								step="0.5"
							/>
						)}
					</form.AppField>

					<form.AppField
						name="square_feet"
						validators={{ onChange: unitFormFieldSchemas.square_feet }}
					>
						{(field) => (
							<field.TextField
								label="Square Feet (Optional)"
								type="number"
								min="0"
								placeholder="e.g., 850"
							/>
						)}
					</form.AppField>
				</div>

				<div className="grid grid-cols-1 gap-4 md:grid-cols-2">
					<form.AppField
						name="rent_amount"
						validators={{ onChange: unitFormFieldSchemas.rent_amount }}
					>
						{(field) => (
							<field.IconInputField
								label="Monthly Rent *"
								icon={DollarSign}
								type="number"
								min="0"
								step="1"
								placeholder="0"
							/>
						)}
					</form.AppField>

					<form.AppField name="status">
						{(field) =>
							mode === "create" ? (
								<field.SelectField
									label="Status *"
									options={CREATE_STATUS_OPTIONS}
									description={`Only ${UNIT_STATUS_LABELS.available} or ${UNIT_STATUS_LABELS.maintenance} can be set for new units`}
								/>
							) : (
								<field.SelectField label="Status *" options={STATUS_OPTIONS} />
							)
						}
					</form.AppField>
				</div>

				<div className="flex justify-end gap-3">
					<Button
						type="button"
						variant="outline"
						onClick={() => router.back()}
						disabled={isSubmitting}
					>
						Cancel
					</Button>
					<Button
						type="submit"
						disabled={isSubmitting || isAuthLoading}
						className={cn(isAuthLoading && "animate-pulse")}
					>
						{isSubmitting
							? mode === "create"
								? "Creating..."
								: "Saving..."
							: mode === "create"
								? "Create Unit"
								: "Save Changes"}
					</Button>
				</div>
			</>
		);
	},
});
