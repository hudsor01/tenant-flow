import { formOptions } from "@tanstack/react-form";
import { z } from "zod";
import {
	nonNegativeWholeDollarSchema,
	positiveWholeDollarSchema,
} from "#lib/validation/common";
import {
	leaseDetailsStepSchema,
	UTILITIES_OVERLAP_ERROR,
	utilitiesDoNotOverlap,
} from "#lib/validation/lease-wizard.schemas";
import {
	type LeaseCreate,
	type LeaseUpdateInput,
	leaseInputSchema,
} from "#lib/validation/leases";
import type { LeaseEditLocks } from "./lease-terms-lock";

// The wizard's rules for the terms it sets at creation, which the edit form
// now edits too (QA 2026-11-29 F35); nullable here, as their columns are.
const terms = leaseInputSchema.shape;
const details = leaseDetailsStepSchema.shape;

/**
 * Validates the full lease form on blur + submit. Passed as a Standard Schema
 * directly (no `safeParse` / `z.treeifyError`) — its shape already matches the
 * form values, so TanStack runs it and maps issues to fields.
 */
export const validationSchema = z
	.object({
		unit_id: z.string().min(1, "Unit is required"),
		primary_tenant_id: z.string().min(1, "Primary tenant is required"),
		start_date: z.string().min(1, "Start date is required"),
		end_date: z.string().min(1, "End date is required"),
		// leases.rent_amount / security_deposit are integer (whole-dollar) columns.
		rent_amount: positiveWholeDollarSchema,
		security_deposit: nonNegativeWholeDollarSchema,
		rent_currency: z.string().min(1, "Currency is required"),
		payment_day: z
			.number()
			.min(1)
			.max(31, "Payment day must be between 1 and 31"),
		lease_status: z.string().min(1, "Lease status is required"),
		grace_period_days: terms.grace_period_days.unwrap().nullable(),
		late_fee_amount: terms.late_fee_amount.unwrap().nullable(),
		max_occupants: details.max_occupants.unwrap().nullable(),
		pets_allowed: z.boolean(),
		pet_deposit: details.pet_deposit.unwrap().nullable(),
		pet_rent: details.pet_rent.unwrap().nullable(),
		utilities_included: z.array(z.string()),
		tenant_responsible_utilities: z.array(z.string()),
		property_rules: details.property_rules.unwrap(),
	})
	.refine(
		(data) => {
			// Only cross-check once both dates are present; the min(1) checks above
			// own the "required" errors.
			if (!data.start_date || !data.end_date) return true;
			const start = new Date(`${data.start_date}T00:00:00.000Z`);
			const end = new Date(`${data.end_date}T00:00:00.000Z`);
			return end > start;
		},
		{ error: "End date must be after start date", path: ["end_date"] },
	)
	.refine(utilitiesDoNotOverlap, UTILITIES_OVERLAP_ERROR);

/**
 * Shared options for the lease create/edit form — spread into both `useAppForm`
 * (lease-form) and the section `withForm` components. The static `defaultValues`
 * fix the value types; `useAppForm` overrides them with the runtime (edit-mode)
 * values.
 */
export const leaseFormOptions = formOptions({
	defaultValues: {
		unit_id: "",
		primary_tenant_id: "",
		start_date: "",
		end_date: "",
		rent_amount: 0,
		security_deposit: 0,
		rent_currency: "USD",
		payment_day: 1,
		lease_status: "draft",
		grace_period_days: null as number | null,
		late_fee_amount: null as number | null,
		max_occupants: null as number | null,
		pets_allowed: false,
		pet_deposit: null as number | null,
		pet_rent: null as number | null,
		utilities_included: [] as string[],
		tenant_responsible_utilities: [] as string[],
		property_rules: "",
	},
	// Single `onChange` validator, deliberately NOT `onBlur` + `onSubmit` (D4).
	// A form-level `onBlur` schema only re-evaluates on blur, so any value set
	// programmatically (a Select, a calendar popover) never refreshes `canSubmit`.
	// `FormApi.handleSubmit` then early-returns on that stale flag BEFORE it calls
	// `validateAllFields("submit")`, so the click silently does nothing.
	// Registering the same schema under `onSubmit` as well would also write the
	// identical message under two errorMap keys and render it twice.
	validators: {
		onChange: validationSchema,
	},
});

type LeaseFormValues = typeof leaseFormOptions.defaultValues;

/**
 * The form offers only the writable workflow statuses; 'expired' is a
 * cron-set, read-only display state (part of the widened core LeaseStatus
 * union) and is never selectable here, so narrow to the mutation-input union
 * rather than the display union.
 */
function writableStatus(value: LeaseFormValues): LeaseCreate["lease_status"] {
	return value.lease_status as LeaseCreate["lease_status"];
}

/**
 * The edit form's UPDATE: every editable column, and none of a locked one
 * (QA 2026-11-29 F35). A locked column is left out rather than resent, so a
 * value the form normalizes (a null payment day shown as 1) can never trip
 * `reject_signed_lease_term_edits`. Pet fees clear when pets are not
 * allowed, and empty rules clear the column.
 */
export function leaseUpdatePayload(
	value: LeaseFormValues,
	locks: LeaseEditLocks,
): LeaseUpdateInput {
	const petsAllowed = value.pets_allowed;
	return {
		...(locks.signing
			? {}
			: {
					unit_id: value.unit_id,
					primary_tenant_id: value.primary_tenant_id,
					start_date: value.start_date,
					end_date: value.end_date,
					lease_status: writableStatus(value),
				}),
		...(locks.financial
			? {}
			: {
					rent_amount: value.rent_amount,
					security_deposit: value.security_deposit,
					rent_currency: value.rent_currency,
					payment_day: value.payment_day,
					grace_period_days: value.grace_period_days,
					late_fee_amount: value.late_fee_amount,
				}),
		max_occupants: value.max_occupants,
		pets_allowed: petsAllowed,
		pet_deposit: petsAllowed ? value.pet_deposit : null,
		pet_rent: petsAllowed ? value.pet_rent : null,
		utilities_included: value.utilities_included,
		tenant_responsible_utilities: value.tenant_responsible_utilities,
		property_rules:
			value.property_rules.trim() === "" ? null : value.property_rules,
	};
}

/** The create form's INSERT: the core terms it offers. */
export function leaseCreatePayload(value: LeaseFormValues): LeaseCreate {
	return {
		unit_id: value.unit_id,
		primary_tenant_id: value.primary_tenant_id,
		start_date: value.start_date,
		end_date: value.end_date,
		rent_amount: value.rent_amount,
		security_deposit: value.security_deposit,
		rent_currency: value.rent_currency,
		payment_day: value.payment_day,
		lease_status: writableStatus(value),
		tenant_ids: [value.primary_tenant_id],
	};
}
