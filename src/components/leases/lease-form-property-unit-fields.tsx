"use client";

import { Field, FieldLabel } from "#components/ui/field";
import { LoadingSpinner } from "#components/ui/loading-spinner";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "#components/ui/select";
import { formatUnitLabel } from "#lib/formatters/unit-label";
import { withForm } from "#lib/forms/form-hook";
import type { Property, Unit } from "#types/core";
import { leaseFormOptions } from "./lease-form-options";

export const LeaseFormPropertyUnitFields = withForm({
	...leaseFormOptions,
	props: {
		properties: [] as Pick<Property, "id" | "name">[],
		propertiesIsLoading: false,
		propertiesIsError: false,
		units: [] as Pick<Unit, "id" | "unit_number">[],
		unitsIsError: false,
		selectedPropertyId: "",
		onPropertyChange: (() => {}) as (propertyId: string) => void,
		/** Why the unit (and so its property) is locked, or null (QA 2026-11-29 F35). */
		signingLock: null as string | null,
	},
	render: function LeaseFormPropertyUnitFields({
		form,
		properties,
		propertiesIsLoading,
		propertiesIsError,
		units,
		unitsIsError,
		selectedPropertyId,
		onPropertyChange,
		signingLock,
	}) {
		const unitOptions = units.map((unit) => ({
			value: unit.id,
			label: formatUnitLabel(unit.unit_number) ?? "Unnamed unit",
		}));
		const locked = signingLock !== null;
		return (
			<>
				{/* Property Selection (for filtering units, not stored in lease). Full
				    width like the Unit field under it: alone in a two-column grid
				    it took half the row and truncated the property's name. */}
				<div>
					<Field>
						<FieldLabel htmlFor="property-select">Property *</FieldLabel>
						<Select
							value={selectedPropertyId}
							onValueChange={(value) => {
								onPropertyChange(value);
								form.setFieldValue("unit_id", "");
							}}
							disabled={propertiesIsError || locked}
						>
							<SelectTrigger id="property-select">
								<SelectValue placeholder="Select property" />
							</SelectTrigger>
							<SelectContent>
								{propertiesIsLoading ? (
									<div className="flex-center p-4">
										<LoadingSpinner size="sm" />
									</div>
								) : properties.length === 0 ? (
									<div className="flex-center p-4 text-muted-foreground">
										No properties available
									</div>
								) : (
									properties.map((property) => (
										<SelectItem key={property.id} value={property.id}>
											{property.name}
										</SelectItem>
									))
								)}
							</SelectContent>
						</Select>
					</Field>

					{propertiesIsError && (
						<p className="text-sm text-destructive-text mt-2 mb-0">
							Failed to load properties. Please refresh to retry.
						</p>
					)}
				</div>

				{unitsIsError && (
					<p className="text-sm text-destructive-text mt-2">
						Failed to load units for the selected property. Please retry.
					</p>
				)}

				<form.AppField name="unit_id">
					{(field) => (
						<field.SelectField
							label="Unit *"
							placeholder="Select unit"
							options={unitOptions}
							disabled={!selectedPropertyId || locked}
							{...(signingLock ? { description: signingLock } : {})}
						/>
					)}
				</form.AppField>
			</>
		);
	},
});
