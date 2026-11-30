"use client";

import { Field, FieldError, FieldLabel } from "#components/ui/field";
import { Input } from "#components/ui/input";
import { LEASE_STATUS_LABELS } from "#lib/constants/status-types";
import { withForm } from "#lib/forms/form-hook";
import { leaseFormOptions } from "./lease-form-options";

const STATUS_OPTIONS = [
	{ value: "draft", label: LEASE_STATUS_LABELS.draft },
	{ value: "pending_signature", label: LEASE_STATUS_LABELS.pending_signature },
	{ value: "active", label: LEASE_STATUS_LABELS.active },
	{ value: "ended", label: LEASE_STATUS_LABELS.ended },
	// 'expired' is cron-set + read-only (not in the write union) — shown disabled
	// so an already-expired lease's Status renders "Expired" instead of blank,
	// while staying non-selectable for any other lease.
	{ value: "expired", label: LEASE_STATUS_LABELS.expired, disabled: true },
	{ value: "terminated", label: LEASE_STATUS_LABELS.terminated },
];

const CURRENCY_OPTIONS = [
	{ value: "USD", label: "USD ($)" },
	{ value: "EUR", label: "EUR (€)" },
	{ value: "GBP", label: "GBP (£)" },
	{ value: "CAD", label: "CAD (C$)" },
];

export const LeaseFormFinancialFields = withForm({
	...leaseFormOptions,
	render: function LeaseFormFinancialFields({ form }) {
		return (
			<>
				{/* Rent Amount and Security Deposit — number fields with non-null
				    defaults (empty -> 0) kept inline; NumberField is for number|null. */}
				<div className="grid grid-cols-1 gap-4 md:grid-cols-2">
					<form.AppField name="rent_amount">
						{(field) => {
							const isInvalid =
								field.state.meta.isTouched && !field.state.meta.isValid;
							return (
								<Field data-invalid={isInvalid}>
									<FieldLabel htmlFor="rent_amount">Monthly Rent *</FieldLabel>
									<Input
										id="rent_amount"
										type="number"
										min="0"
										step="1"
										value={field.state.value}
										onChange={(event) => {
											const v = event.target.value;
											// Whole dollars only — leases.rent_amount is an integer column.
											field.handleChange(
												v === "" ? 0 : Math.round(Number.parseFloat(v)),
											);
										}}
										onBlur={field.handleBlur}
										aria-invalid={isInvalid}
									/>
									{isInvalid && <FieldError errors={field.state.meta.errors} />}
								</Field>
							);
						}}
					</form.AppField>

					<form.AppField name="security_deposit">
						{(field) => {
							const isInvalid =
								field.state.meta.isTouched && !field.state.meta.isValid;
							return (
								<Field data-invalid={isInvalid}>
									<FieldLabel htmlFor="security_deposit">
										Security Deposit *
									</FieldLabel>
									<Input
										id="security_deposit"
										type="number"
										min="0"
										step="1"
										value={field.state.value}
										onChange={(event) => {
											const v = event.target.value;
											// Whole dollars only — leases.security_deposit is an integer column.
											field.handleChange(
												v === "" ? 0 : Math.round(Number.parseFloat(v)),
											);
										}}
										onBlur={field.handleBlur}
										aria-invalid={isInvalid}
									/>
									{isInvalid && <FieldError errors={field.state.meta.errors} />}
								</Field>
							);
						}}
					</form.AppField>
				</div>

				<form.AppField name="lease_status">
					{(field) => (
						<field.SelectField label="Status *" options={STATUS_OPTIONS} />
					)}
				</form.AppField>

				<div className="grid grid-cols-1 gap-4 md:grid-cols-2">
					<form.AppField name="rent_currency">
						{(field) => (
							<field.SelectField
								label="Currency *"
								options={CURRENCY_OPTIONS}
							/>
						)}
					</form.AppField>

					<form.AppField name="payment_day">
						{(field) => {
							const isInvalid =
								field.state.meta.isTouched && !field.state.meta.isValid;
							return (
								<Field data-invalid={isInvalid}>
									<FieldLabel htmlFor="payment_day">Payment Day *</FieldLabel>
									<Input
										id="payment_day"
										type="number"
										min="1"
										max="31"
										value={field.state.value}
										onChange={(event) => {
											const v = event.target.value;
											field.handleChange(v === "" ? 1 : Number.parseInt(v, 10));
										}}
										onBlur={field.handleBlur}
										aria-invalid={isInvalid}
									/>
									{isInvalid && <FieldError errors={field.state.meta.errors} />}
								</Field>
							);
						}}
					</form.AppField>
				</div>
			</>
		);
	},
});
