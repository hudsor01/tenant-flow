/**
 * Lease Validation Schemas
 *
 * Schema Pattern (Zod 4 Best Practices):
 * - InputSchema: User-provided fields only (no id, created_at, updated_at)
 * - Schema: Full schema = InputSchema.extend({ id, created_at, updated_at })
 * - CreateSchema: InputSchema.omit({ fields_with_server_defaults })
 * - UpdateSchema: InputSchema.partial()
 *
 * IMPORTANT: .omit() only accepts keys that exist in the source schema.
 * Zod 4 throws "Unrecognized key" errors for non-existent keys.
 */

import { z } from "zod";
import { VALIDATION_LIMITS } from "#lib/constants/billing";
import {
	nonNegativeNumberSchema,
	nonNegativeWholeDollarSchema,
	positiveNumberSchema,
	positiveWholeDollarSchema,
	requiredString,
	uuidSchema,
} from "./common";
import { leaseDetailsStepSchema } from "./lease-wizard.schemas";

// Lease status enum validation
// Workflow: draft -> pending_signature -> active -> ended/terminated
const lease_statusSchema = z.enum([
	"draft", // Owner creating/editing terms
	"pending_signature", // Sent to tenant for signing
	"active", // Both parties signed, billing active
	"ended", // Natural end of lease term
	"terminated", // Early termination
]);

// Lease payment day validation (1-31 for day of month)
const paymentDaySchema = z
	.number()
	.int("Payment day must be a whole number")
	.min(1, "Payment day must be between 1 and 31")
	.max(31, "Payment day must be between 1 and 31");

// Base lease input schema (matches database exactly)
export const leaseInputSchema = z.object({
	unit_id: uuidSchema,
	primary_tenant_id: uuidSchema,

	start_date: z.string().min(1, "Start date is required"),
	// QA 2026-11-29 F36: null is a month-to-month lease, which has no end date.
	end_date: z.string().min(1, "End date is required").nullable(),

	// Money columns are integer (whole dollars) in prod — the bulk-import RPC's
	// numeric params would otherwise silently round a decimal on assignment.
	rent_amount: positiveWholeDollarSchema.max(
		VALIDATION_LIMITS.RENT_MAXIMUM_VALUE,
		"Rent amount seems unrealistic",
	),

	rent_currency: z
		.string()
		.min(3, "Currency code must be 3 characters")
		.max(3, "Currency code must be 3 characters")
		.default("USD"),

	security_deposit: nonNegativeWholeDollarSchema.max(
		VALIDATION_LIMITS.RENT_MAXIMUM_VALUE,
		"Security deposit seems unrealistic",
	),

	payment_day: paymentDaySchema,

	grace_period_days: z
		.number()
		.int("Grace period must be a whole number")
		.min(0, "Grace period cannot be negative")
		.max(30, "Grace period cannot exceed 30 days")
		.optional(),

	late_fee_amount: nonNegativeWholeDollarSchema
		.max(
			VALIDATION_LIMITS.RENT_MAXIMUM_VALUE,
			"Late fee amount seems unrealistic",
		)
		.optional(),

	late_fee_days: z
		.number()
		.int("Late fee days must be a whole number")
		.min(0, "Late fee days cannot be negative")
		.max(30, "Late fee days cannot exceed 30 days")
		.optional(),

	lease_status: lease_statusSchema.default("draft"),
});

// Lease update schema (partial input). The edit form also writes the terms
// the wizard sets at creation (QA 2026-11-29 F35), each nullable where its
// column is, so an edit can clear it.
const leaseUpdateSchema = leaseInputSchema.partial().extend({
	id: uuidSchema.optional(),
	lease_status: lease_statusSchema.optional(),
	grace_period_days: leaseInputSchema.shape.grace_period_days.nullable(),
	late_fee_amount: leaseInputSchema.shape.late_fee_amount.nullable(),
	max_occupants: leaseDetailsStepSchema.shape.max_occupants.nullable(),
	pets_allowed: z.boolean().optional(),
	pet_deposit: leaseDetailsStepSchema.shape.pet_deposit.nullable(),
	pet_rent: leaseDetailsStepSchema.shape.pet_rent.nullable(),
	utilities_included: z.array(z.string()).optional(),
	tenant_responsible_utilities: z.array(z.string()).optional(),
	property_rules: leaseDetailsStepSchema.shape.property_rules.nullable(),
});

// Lease query schema (for search/filtering)
const leaseQuerySchema = z.object({
	search: z.string().optional(),
	unit_id: uuidSchema.optional(),
	primary_tenant_id: uuidSchema.optional(),
	lease_status: lease_statusSchema.optional(),
	start_after: z.string().optional(),
	start_before: z.string().optional(),
	end_after: z.string().optional(),
	end_before: z.string().optional(),
	min_rent: nonNegativeNumberSchema.optional(),
	max_rent: nonNegativeNumberSchema.optional(),
	has_auto_pay: z.boolean().optional(),
	sort_by: z
		.enum([
			"start_date",
			"end_date",
			"rent_amount",
			"created_at",
			"lease_status",
		])
		.optional(),
	sort_order: z.enum(["asc", "desc"]).optional().default("asc"),
	page: z.coerce.number().int().positive().default(1),
	limit: z.coerce
		.number()
		.int()
		.positive()
		.max(VALIDATION_LIMITS.API_QUERY_MAX_LIMIT)
		.default(20),
});

// Lease creation schema (for API requests)
// New leases start in 'draft' status until sent for signature
// Note: Only omit fields that exist in leaseInputSchema (Zod 4 throws for non-existent keys)
const leaseCreateSchema = leaseInputSchema
	.omit({
		lease_status: true,
	})
	.extend({
		tenant_ids: z.array(uuidSchema).min(1, "At least one tenant is required"),
		lease_status: lease_statusSchema.default("draft"),
	});

// Lease termination schema
const leaseTerminationSchema = z.object({
	termination_date: z.string().min(1, "Termination date is required"),
	termination_reason: z
		.string()
		.min(1, "Termination reason is required")
		.max(500, "Termination reason cannot exceed 500 characters"),
	final_inspection_date: z.string().optional(),
	final_inspection_notes: z
		.string()
		.max(2000, "Inspection notes cannot exceed 2000 characters")
		.optional(),
	outstanding_amount: nonNegativeNumberSchema.default(0),
});

// Lease renewal schema
const leaseRenewalSchema = z.object({
	new_end_date: z.string().min(1, "New end date is required"),
	new_rent_amount: positiveNumberSchema.max(
		VALIDATION_LIMITS.RENT_MAXIMUM_VALUE,
		"New rent amount seems unrealistic",
	),
	renewal_notes: z
		.string()
		.max(2000, "Renewal notes cannot exceed 2000 characters")
		.optional(),
});

// Lease payment schedule schema
const leasePaymentScheduleSchema = z.object({
	frequency: z.enum(["monthly", "quarterly", "annually"]),
	next_payment_date: z.string().min(1, "Next payment date is required"),
	is_active: z.boolean().default(true),
});

// Schema for sending lease for signature
const sendForSignatureSchema = z.object({
	lease_id: uuidSchema,
	message: z
		.string()
		.max(1000, "Message cannot exceed 1000 characters")
		.optional(),
});

// Schema for signing a lease
const signLeaseSchema = z.object({
	lease_id: uuidSchema,
	signature_ip: z.string().optional(), // Captured server-side
	agreed_to_terms: z.literal(true, "You must agree to the lease terms"),
});

// Schema for lease with signature info (response)
const leaseWithSignatureSchema = leaseInputSchema.extend({
	id: uuidSchema,
	created_at: z.string(),
	updated_at: z.string(),
	owner_signed_at: z.string().nullable().optional(),
	owner_signature_ip: z.string().nullable().optional(),
	tenant_signed_at: z.string().nullable().optional(),
	tenant_signature_ip: z.string().nullable().optional(),
	sent_for_signature_at: z.string().nullable().optional(),
});

// Export types
export type SendForSignature = z.infer<typeof sendForSignatureSchema>;
export type SignLease = z.infer<typeof signLeaseSchema>;
export type LeaseWithSignature = z.infer<typeof leaseWithSignatureSchema>;

// Export types
export type LeaseUpdateInput = z.infer<typeof leaseUpdateSchema>;
export type LeaseQuery = z.infer<typeof leaseQuerySchema>;
export type LeaseCreate = z.infer<typeof leaseCreateSchema>;
export type LeaseTermination = z.infer<typeof leaseTerminationSchema>;
export type LeaseRenewal = z.infer<typeof leaseRenewalSchema>;
export type LeasePaymentSchedule = z.infer<typeof leasePaymentScheduleSchema>;

// Frontend-specific form schemas
const leaseFormSchema = z.object({
	unit_id: requiredString,
	primary_tenant_id: requiredString,
	start_date: requiredString,
	end_date: requiredString,
	rent_amount: z.string().min(1, "Rent amount is required"),
	security_deposit: z.string().optional(),
	payment_day: z.string().min(1, "Payment day is required"),
	grace_period_days: z.string().optional(),
	late_fee_amount: z.string().optional(),
	late_fee_days: z.string().optional(),
});

const leaseCreateFormSchema = leaseFormSchema.extend({
	tenant_ids: z.array(uuidSchema).min(1, "At least one tenant is required"),
});

// Transform functions for form data
const transformLeaseFormData = (data: LeaseFormValues) => ({
	unit_id: data.unit_id,
	primary_tenant_id: data.primary_tenant_id,
	start_date: data.start_date,
	end_date: data.end_date,
	rent_amount: parseFloat(data.rent_amount),
	security_deposit: data.security_deposit
		? parseFloat(data.security_deposit)
		: 0,
	payment_day: parseInt(data.payment_day, 10),
	grace_period_days: data.grace_period_days
		? parseInt(data.grace_period_days, 10)
		: undefined,
	late_fee_amount: data.late_fee_amount
		? parseFloat(data.late_fee_amount)
		: undefined,
	late_fee_days: data.late_fee_days
		? parseInt(data.late_fee_days, 10)
		: undefined,
});

export type LeaseFormValues = z.infer<typeof leaseFormSchema>;
export type LeaseCreateFormData = z.infer<typeof leaseCreateFormSchema>;
export type TransformedLeaseData = ReturnType<typeof transformLeaseFormData>;

// Schema for rejecting/declining a lease signature request
const rejectLeaseSchema = z.object({
	message: z
		.string()
		.max(1000, "Rejection message cannot exceed 1000 characters")
		.optional(),
});

export type RejectLease = z.infer<typeof rejectLeaseSchema>;
