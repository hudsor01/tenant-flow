"use client";

import {
	Field,
	FieldDescription,
	FieldError,
	FieldLabel,
} from "#components/ui/field";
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

/** A whole-dollar amount typed into a number input: empty is 0. */
function parseWholeDollars(raw: string): number {
	return raw === "" ? 0 : Math.round(Number.parseFloat(raw));
}

export const LeaseFormFinancialFields = withForm({
	...leaseFormOptions,
	props: {
		/** Why the money terms are locked, or null (QA 2026-11-29 F35). */
		financialLock: null as string | null,
		/** Why the status is locked (out for signature), or null. */
		statusLock: null as string | null,
		/** The grace period and late fee, which the edit form offers. */
		showLateTerms: false,
	},
	render: function LeaseFormFinancialFields({
		form,
		financialLock,
		statusLock,
		showLateTerms,
	}) {
		const locked = financialLock !== null;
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
											// Whole dollars only — leases.rent_amount is an integer column.
											field.handleChange(parseWholeDollars(event.target.value));
										}}
										onBlur={field.handleBlur}
										disabled={locked}
										aria-invalid={isInvalid}
									/>
									{financialLock && (
										<FieldDescription>{financialLock}</FieldDescription>
									)}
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
									{/* Optional, as on the wizard's terms step (QA 2026-11-29
									    F35: it was required here). */}
									<FieldLabel htmlFor="security_deposit">
										Security Deposit
									</FieldLabel>
									<Input
										id="security_deposit"
										type="number"
										min="0"
										step="1"
										value={field.state.value}
										onChange={(event) => {
											// Whole dollars only — leases.security_deposit is an integer column.
											field.handleChange(parseWholeDollars(event.target.value));
										}}
										onBlur={field.handleBlur}
										disabled={locked}
										aria-invalid={isInvalid}
									/>
									<FieldDescription>
										{financialLock ?? "Optional, defaults to $0"}
									</FieldDescription>
									{isInvalid && <FieldError errors={field.state.meta.errors} />}
								</Field>
							);
						}}
					</form.AppField>
				</div>

				<form.AppField name="lease_status">
					{(field) => (
						<field.SelectField
							label="Status *"
							options={STATUS_OPTIONS}
							disabled={statusLock !== null}
							{...(statusLock ? { description: statusLock } : {})}
						/>
					)}
				</form.AppField>

				<div className="grid grid-cols-1 gap-4 md:grid-cols-2">
					<form.AppField name="rent_currency">
						{(field) => (
							<field.SelectField
								label="Currency *"
								options={CURRENCY_OPTIONS}
								disabled={locked}
								{...(financialLock ? { description: financialLock } : {})}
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
										disabled={locked}
										aria-invalid={isInvalid}
									/>
									{financialLock && (
										<FieldDescription>{financialLock}</FieldDescription>
									)}
									{isInvalid && <FieldError errors={field.state.meta.errors} />}
								</Field>
							);
						}}
					</form.AppField>
				</div>

				{/* The wizard's grace period and late fee, editable after creation
				    (QA 2026-11-29 F35). Empty clears the column. */}
				{showLateTerms && (
					<div className="grid grid-cols-1 gap-4 md:grid-cols-2">
						<form.AppField name="grace_period_days">
							{(field) => (
								<field.NumberField
									label="Grace Period (days)"
									min="0"
									max="30"
									step="1"
									disabled={locked}
									description={financialLock ?? "Days before late fee"}
								/>
							)}
						</form.AppField>
						<form.AppField name="late_fee_amount">
							{(field) => (
								<field.NumberField
									label="Late Fee ($)"
									min="0"
									step="1"
									disabled={locked}
									description={financialLock ?? "Optional, none when empty"}
								/>
							)}
						</form.AppField>
					</div>
				)}
			</>
		);
	},
});
