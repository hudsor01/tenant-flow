"use client";

import { withForm } from "#lib/forms/form-hook";
import type { TenantWithLeaseInfo } from "#types/core";
import { leaseFormOptions } from "./lease-form-options";

export const LeaseFormTenantDateFields = withForm({
	...leaseFormOptions,
	props: {
		tenants: [] as Pick<TenantWithLeaseInfo, "id" | "name" | "email">[],
		/** Why the tenant and dates are locked, or null (QA 2026-11-29 F35). */
		signingLock: null as string | null,
	},
	render: function LeaseFormTenantDateFields({ form, tenants, signingLock }) {
		const tenantOptions = tenants.map((tenant) => ({
			value: tenant.id,
			label: tenant.name ?? tenant.email ?? "",
		}));
		const locked = signingLock !== null;
		const lockDescription = signingLock ? { description: signingLock } : {};
		return (
			<>
				<form.AppField name="primary_tenant_id">
					{(field) => (
						<field.SelectField
							label="Primary Tenant *"
							placeholder="Select tenant"
							options={tenantOptions}
							disabled={locked}
							{...lockDescription}
						/>
					)}
				</form.AppField>

				{/* QA 2026-11-29 F36: a month-to-month lease has no end date. Turning
				    it on clears the End Date, and the save sends a null end_date.
				    It is a date term, so it locks with the dates. */}
				<form.AppField
					name="month_to_month"
					listeners={{
						onChange: ({ value }) => {
							if (value) form.setFieldValue("end_date", "");
						},
					}}
				>
					{(field) => (
						<field.SwitchField
							label="Month-to-month (no end date)"
							disabled={locked}
						/>
					)}
				</form.AppField>

				<div className="grid grid-cols-1 gap-4 md:grid-cols-2">
					<form.AppField name="start_date">
						{(field) => (
							<field.DateField
								label="Start Date *"
								disabled={locked}
								{...lockDescription}
							/>
						)}
					</form.AppField>

					<form.Subscribe selector={(state) => state.values.month_to_month}>
						{(monthToMonth) => (
							<form.AppField name="end_date">
								{(field) =>
									monthToMonth ? (
										<field.DateField
											label="End Date"
											disabled
											description="No end date: runs month to month until terminated"
										/>
									) : (
										<field.DateField
											label="End Date *"
											disabled={locked}
											{...lockDescription}
										/>
									)
								}
							</form.AppField>
						)}
					</form.Subscribe>
				</div>
			</>
		);
	},
});
