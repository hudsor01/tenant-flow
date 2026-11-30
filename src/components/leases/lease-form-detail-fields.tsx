"use client";

import { Checkbox } from "#components/ui/checkbox";
import {
	Field,
	FieldError,
	FieldGroup,
	FieldLabel,
	FieldLegend,
	FieldSet,
} from "#components/ui/field";
import { withForm } from "#lib/forms/form-hook";
import { leaseFormOptions } from "./lease-form-options";
import { UTILITY_OPTIONS } from "./wizard/utility-options";

type UtilityList = "utilities_included" | "tenant_responsible_utilities";

/**
 * The lease's occupancy, pets, utilities and rules: the wizard's details step
 * sets them at creation, and they could not be changed after it (QA
 * 2026-11-29 F35). None of them locks, whatever the lease's signing state
 * (`reject_signed_lease_term_edits` leaves them out).
 */
export const LeaseFormDetailFields = withForm({
	...leaseFormOptions,
	render: function LeaseFormDetailFields({ form }) {
		// B-06, as the wizard's details step: a utility is either included in
		// rent or the tenant's, never both, so checking it in one list removes
		// it from the other.
		const toggleUtility = (list: UtilityList, utility: string) => {
			const other: UtilityList =
				list === "utilities_included"
					? "tenant_responsible_utilities"
					: "utilities_included";
			const current = form.getFieldValue(list);
			if (current.includes(utility)) {
				form.setFieldValue(
					list,
					current.filter((u) => u !== utility),
				);
				return;
			}
			form.setFieldValue(list, [...current, utility]);
			form.setFieldValue(
				other,
				form.getFieldValue(other).filter((u) => u !== utility),
			);
		};

		const utilityGroup = (
			list: UtilityList,
			legend: string,
			idPrefix: string,
		) => (
			<form.AppField name={list}>
				{(field) => {
					const isInvalid =
						field.state.meta.isTouched && !field.state.meta.isValid;
					const legendId = `${idPrefix}-legend`;
					return (
						<FieldSet>
							<FieldLegend id={legendId} variant="label">
								{legend}
							</FieldLegend>
							<FieldGroup
								data-slot="checkbox-group"
								className="data-[slot=checkbox-group]:gap-2"
							>
								{UTILITY_OPTIONS.map((utility) => {
									const id = `${idPrefix}-${utility.value}`;
									return (
										<Field
											key={utility.value}
											orientation="horizontal"
											className="gap-2"
											data-invalid={isInvalid}
										>
											{/* Named by its utility and its list ("Water Included
											    in Rent"): both lists share the utility labels. */}
											<Checkbox
												id={id}
												aria-labelledby={`${id}-label ${legendId}`}
												aria-invalid={isInvalid}
												checked={field.state.value.includes(utility.value)}
												onCheckedChange={() => {
													toggleUtility(list, utility.value);
													field.handleBlur();
												}}
											/>
											<FieldLabel
												id={`${id}-label`}
												htmlFor={id}
												className="font-normal"
											>
												{utility.label}
											</FieldLabel>
										</Field>
									);
								})}
							</FieldGroup>
							{isInvalid && <FieldError errors={field.state.meta.errors} />}
						</FieldSet>
					);
				}}
			</form.AppField>
		);

		return (
			<>
				<div className="space-y-4">
					<h2 className="text-base font-medium">Occupancy &amp; Pets</h2>
					<div className="grid grid-cols-1 gap-4 md:grid-cols-2">
						<form.AppField name="max_occupants">
							{(field) => (
								<field.NumberField
									label="Maximum Occupants"
									min="1"
									max="20"
									step="1"
									placeholder="e.g. 2"
								/>
							)}
						</form.AppField>
						<form.AppField name="pets_allowed">
							{(field) => <field.SwitchField label="Pets Allowed" />}
						</form.AppField>
					</div>
					<form.Subscribe selector={(state) => state.values.pets_allowed}>
						{(petsAllowed) =>
							petsAllowed ? (
								<div className="grid grid-cols-1 gap-4 md:grid-cols-2">
									<form.AppField name="pet_deposit">
										{(field) => (
											<field.NumberField
												label="Pet Deposit ($)"
												min="0"
												step="1"
												placeholder="0"
											/>
										)}
									</form.AppField>
									<form.AppField name="pet_rent">
										{(field) => (
											<field.NumberField
												label="Monthly Pet Rent ($)"
												min="0"
												step="1"
												placeholder="0"
											/>
										)}
									</form.AppField>
								</div>
							) : null
						}
					</form.Subscribe>
				</div>

				<div className="space-y-4">
					<h2 className="text-base font-medium">Utilities</h2>
					<div className="grid grid-cols-1 gap-6 sm:grid-cols-2">
						{utilityGroup("utilities_included", "Included in Rent", "included")}
						{utilityGroup(
							"tenant_responsible_utilities",
							"Tenant Responsible",
							"tenant",
						)}
					</div>
				</div>

				<form.AppField name="property_rules">
					{(field) => (
						<field.TextareaField
							label="Property Rules"
							placeholder="Enter any additional property rules or restrictions..."
							rows={4}
							maxLength={5000}
						/>
					)}
				</form.AppField>
			</>
		);
	},
});
