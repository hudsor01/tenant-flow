"use client";

import {
	Field,
	FieldDescription,
	FieldError,
	FieldLabel,
} from "#components/ui/field";
import { Input } from "#components/ui/input";
import { withForm } from "#lib/forms/form-hook";
import { propertyFormOptions } from "../property-form-options";

export const PropertyAddressSection = withForm({
	...propertyFormOptions,
	render: function PropertyAddressSection({ form }) {
		return (
			<>
				<form.AppField name="address_line1">
					{(field) => (
						<field.TextField
							label="Address *"
							autoComplete="street-address"
							placeholder="123 Main St"
						/>
					)}
				</form.AppField>

				<form.AppField name="address_line2">
					{(field) => (
						<field.TextField
							label="Address Line 2 (Optional)"
							placeholder="Apt, Suite, Unit, etc."
						/>
					)}
				</form.AppField>

				<div className="grid grid-cols-1 gap-4 md:grid-cols-3">
					<form.AppField name="city">
						{(field) => (
							<field.TextField
								label="City *"
								autoComplete="address-level2"
								placeholder="City"
							/>
						)}
					</form.AppField>

					{/* State uppercases as you type + caps at 2 chars so the schema's
					    2-letter-code rule passes on what was typed. Kept inline
					    (TanStack validators don't write back a normalized value). */}
					<form.AppField name="state">
						{(field) => {
							const isInvalid =
								field.state.meta.isTouched && !field.state.meta.isValid;
							return (
								<Field data-invalid={isInvalid}>
									<FieldLabel htmlFor="state">State *</FieldLabel>
									<Input
										id="state"
										name="state"
										autoComplete="address-level1"
										placeholder="CA"
										maxLength={2}
										value={field.state.value}
										onChange={(event) =>
											field.handleChange(event.target.value.toUpperCase())
										}
										onBlur={field.handleBlur}
										aria-invalid={isInvalid}
									/>
									{isInvalid && <FieldError errors={field.state.meta.errors} />}
								</Field>
							);
						}}
					</form.AppField>

					<form.AppField name="postal_code">
						{(field) => (
							<field.TextField
								label="ZIP Code *"
								autoComplete="postal-code"
								inputMode="numeric"
								placeholder="12345"
							/>
						)}
					</form.AppField>
				</div>

				{/* US only (D2, B-03): every property saves with country "US", so
				    the country is shown, not chosen. */}
				<Field>
					<FieldLabel htmlFor="country">Country</FieldLabel>
					<Input
						id="country"
						name="country"
						value="United States"
						readOnly
						aria-describedby="country-description"
					/>
					<FieldDescription id="country-description">
						TenantFlow supports properties in the United States.
					</FieldDescription>
				</Field>
			</>
		);
	},
});
