"use client";

import { withForm } from "#lib/forms/form-hook";
import { propertyFormOptions } from "./property-form-options";

export const AcquisitionDetailsSection = withForm({
	...propertyFormOptions,
	render: function AcquisitionDetailsSection({ form }) {
		return (
			<div className="space-y-4 border rounded-lg p-6">
				<div>
					<h3 className="typography-large">Acquisition Details</h3>
					<p className="mt-1 mb-0 text-sm text-muted-foreground">
						Optional. Kept with the property for your records; TenantFlow
						doesn&apos;t calculate depreciation.
					</p>
				</div>
				<div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
					<form.AppField name="acquisition_cost">
						{(field) => (
							<field.NumberField
								label="Purchase Price"
								step="0.01"
								min="0"
								placeholder="e.g. 250000"
							/>
						)}
					</form.AppField>
					<form.AppField name="acquisition_date">
						{(field) => <field.DateField label="Purchase Date" />}
					</form.AppField>
				</div>
			</div>
		);
	},
});
