/**
 * Lease Creation Wizard Validation Schemas
 *
 * Step-by-step validation for the unified lease creation wizard.
 * These schemas validate each step independently and provide a combined
 * schema for the final submission.
 */
import { z } from "zod";
import { VALIDATION_LIMITS } from "#lib/constants/billing";
import {
	nonNegativeWholeDollarSchema,
	positiveWholeDollarSchema,
	uuidSchema,
} from "./common";
import { dateYearSchema } from "./date-year";

/**
 * US State codes for governing law selection; the wizard's Governing State
 * picker offers exactly these.
 */
export const usStateSchema = z.enum([
	"AL",
	"AK",
	"AZ",
	"AR",
	"CA",
	"CO",
	"CT",
	"DE",
	"FL",
	"GA",
	"HI",
	"ID",
	"IL",
	"IN",
	"IA",
	"KS",
	"KY",
	"LA",
	"ME",
	"MD",
	"MA",
	"MI",
	"MN",
	"MS",
	"MO",
	"MT",
	"NE",
	"NV",
	"NH",
	"NJ",
	"NM",
	"NY",
	"NC",
	"ND",
	"OH",
	"OK",
	"OR",
	"PA",
	"RI",
	"SC",
	"SD",
	"TN",
	"TX",
	"UT",
	"VT",
	"VA",
	"WA",
	"WV",
	"WI",
	"WY",
	"DC",
]);

/**
 * Date string validation (YYYY-MM-DD format)
 */
const dateStringSchema = dateYearSchema()
	.regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be in YYYY-MM-DD format")
	.refine((val) => {
		const date = new Date(`${val}T00:00:00.000Z`);
		if (isNaN(date.getTime())) return false;
		const [year, month, day] = val.split("-").map(Number);
		return (
			date.getUTCFullYear() === year &&
			date.getUTCMonth() + 1 === month &&
			date.getUTCDate() === day
		);
	}, "Invalid date");

/**
 * A fixed term ends after it starts; a month-to-month lease (a null end
 * date, QA 2026-11-29 F36) has no end to check.
 */
function endDateAfterStart(data: {
	start_date: string;
	end_date: string | null;
}): boolean {
	if (data.end_date === null) return true;
	const start = new Date(`${data.start_date}T00:00:00.000Z`);
	const end = new Date(`${data.end_date}T00:00:00.000Z`);
	return end > start;
}

const END_DATE_AFTER_START_ERROR = {
	error: "End date must be after start date",
	path: ["end_date"],
};

/**
 * Step 1: Property, Unit, and Tenant Selection
 * Validates: Requirements 2.1, 2.2, 2.3, 2.4, 2.5
 */
export const selectionStepSchema = z.object({
	property_id: uuidSchema.describe("Selected property"),
	unit_id: uuidSchema.describe("Selected unit within the property"),
	primary_tenant_id: uuidSchema.describe("Primary tenant for the lease"),
});

export type SelectionStepData = z.infer<typeof selectionStepSchema>;

/**
 * Step 2: Lease Terms (dates and financial details)
 * Validates: Requirements 3.1, 3.2, 3.3, 3.4, 3.5
 */
export const termsStepSchema = z
	.object({
		start_date: dateStringSchema.describe("Lease start date"),
		// QA 2026-11-29 F36: null is a month-to-month lease, which has no end
		// date and runs until the owner terminates it. Left unset (undefined),
		// a fixed term still needs one.
		end_date: dateStringSchema
			.nullable()
			.describe("Lease end date; null for month-to-month"),
		rent_amount: positiveWholeDollarSchema
			.max(
				VALIDATION_LIMITS.RENT_MAXIMUM_VALUE,
				"Rent amount seems unrealistic",
			)
			.describe("Monthly rent in whole dollars"),
		security_deposit: nonNegativeWholeDollarSchema
			.max(
				VALIDATION_LIMITS.RENT_MAXIMUM_VALUE,
				"Security deposit seems unrealistic",
			)
			// Labeled "Optional, defaults to $0" in the UI — default it so an
			// omitted deposit doesn't block lease creation (matches late_fee_amount).
			.default(0)
			.describe("Security deposit in whole dollars"),
		payment_day: z
			.number()
			.int("Payment day must be a whole number")
			.min(1, "Payment day must be between 1 and 31")
			.max(31, "Payment day must be between 1 and 31")
			.default(1)
			.describe("Day of month rent is due"),
		grace_period_days: z
			.number()
			.int("Grace period must be a whole number")
			.min(0, "Grace period cannot be negative")
			.max(30, "Grace period cannot exceed 30 days")
			.default(3)
			.describe("Days after due date before late fee applies"),
		late_fee_amount: nonNegativeWholeDollarSchema
			.max(
				VALIDATION_LIMITS.RENT_MAXIMUM_VALUE,
				"Late fee amount seems unrealistic",
			)
			.default(0)
			.describe("Late fee amount in whole dollars"),
	})
	.refine(endDateAfterStart, END_DATE_AFTER_START_ERROR);

export type TermsStepData = z.infer<typeof termsStepSchema>;

/**
 * B-06: a utility is either included in rent or the tenant's responsibility,
 * never both. Shared by the details step, the combined wizard schema and the
 * lease edit form.
 */
export function utilitiesDoNotOverlap(data: {
	utilities_included: string[];
	tenant_responsible_utilities: string[];
}): boolean {
	const included = new Set(data.utilities_included);
	return !data.tenant_responsible_utilities.some((u) => included.has(u));
}

export const UTILITIES_OVERLAP_ERROR = {
	error: "A utility is either included in rent or the tenant's, not both",
	path: ["tenant_responsible_utilities"],
};

/**
 * Step 3: Lease Details (occupancy, pets, utilities, disclosures)
 * Validates: Requirements 4.1, 4.2, 4.3, 4.4
 */
export const leaseDetailsStepSchema = z
	.object({
		max_occupants: z
			.number()
			.int("Maximum occupants must be a whole number")
			.min(1, "At least 1 occupant required")
			.max(20, "Maximum occupants cannot exceed 20")
			.optional()
			.describe("Maximum number of occupants allowed"),
		pets_allowed: z
			.boolean()
			.default(false)
			.describe("Whether pets are allowed"),
		pet_deposit: nonNegativeWholeDollarSchema
			.max(
				VALIDATION_LIMITS.RENT_MAXIMUM_VALUE,
				"Pet deposit seems unrealistic",
			)
			.optional()
			.describe("One-time pet deposit in whole dollars"),
		pet_rent: nonNegativeWholeDollarSchema
			.max(VALIDATION_LIMITS.RENT_MAXIMUM_VALUE, "Pet rent seems unrealistic")
			.optional()
			.describe("Monthly pet rent in whole dollars"),
		utilities_included: z
			.array(z.string())
			.default([])
			.describe("Utilities included in rent"),
		tenant_responsible_utilities: z
			.array(z.string())
			.default([])
			.describe("Utilities tenant is responsible for"),
		property_rules: z
			.string()
			.max(5000, "Property rules cannot exceed 5000 characters")
			.optional()
			.describe("Additional property rules and restrictions"),
		property_built_before_1978: z
			.boolean()
			.default(false)
			.describe(
				"Whether property was built before 1978 (lead paint disclosure)",
			),
		lead_paint_disclosure_acknowledged: z
			.boolean()
			.optional()
			.describe("Tenant acknowledged lead paint disclosure"),
		governing_state: usStateSchema
			.default("TX")
			.describe("State whose laws govern the lease"),
	})
	.refine(
		(data) => {
			// Property 8: Lead paint disclosure requirement
			// If property built before 1978, lead paint disclosure must be acknowledged
			if (data.property_built_before_1978) {
				return data.lead_paint_disclosure_acknowledged === true;
			}
			return true;
		},
		{
			error:
				"Lead paint disclosure acknowledgment is required for properties built before 1978",
			path: ["lead_paint_disclosure_acknowledged"],
		},
	)
	.refine(utilitiesDoNotOverlap, UTILITIES_OVERLAP_ERROR);

export type LeaseDetailsStepData = z.infer<typeof leaseDetailsStepSchema>;

/**
 * Base lease wizard object schema (without refinements)
 * Used as foundation for both wizard and API schemas
 */
const leaseWizardBaseSchema = z.object({
	// Step 1: Selection
	property_id: uuidSchema,
	unit_id: uuidSchema,
	primary_tenant_id: uuidSchema,

	// Step 2: Terms
	start_date: dateStringSchema,
	end_date: dateStringSchema.nullable(),
	rent_amount: positiveWholeDollarSchema.max(
		VALIDATION_LIMITS.RENT_MAXIMUM_VALUE,
	),
	security_deposit: nonNegativeWholeDollarSchema
		.max(VALIDATION_LIMITS.RENT_MAXIMUM_VALUE)
		.default(0),
	payment_day: z.number().int().min(1).max(31).default(1),
	grace_period_days: z.number().int().min(0).max(30).default(3),
	late_fee_amount: nonNegativeWholeDollarSchema
		.max(VALIDATION_LIMITS.RENT_MAXIMUM_VALUE)
		.default(0),

	// Step 3: Lease Details
	max_occupants: z.number().int().min(1).max(20).optional(),
	pets_allowed: z.boolean().default(false),
	pet_deposit: nonNegativeWholeDollarSchema.optional(),
	pet_rent: nonNegativeWholeDollarSchema.optional(),
	utilities_included: z.array(z.string()).default([]),
	tenant_responsible_utilities: z.array(z.string()).default([]),
	property_rules: z.string().max(5000).optional(),
	property_built_before_1978: z.boolean().default(false),
	lead_paint_disclosure_acknowledged: z.boolean().optional(),
	governing_state: usStateSchema.default("TX"),

	// Status (always draft for new leases)
	lease_status: z.literal("draft").default("draft"),
});

/**
 * Complete lease creation wizard data with validation refinements
 * Combines all steps for final submission
 */
const leaseWizardSchema = leaseWizardBaseSchema
	.refine(endDateAfterStart, END_DATE_AFTER_START_ERROR)
	.refine(
		(data) => {
			if (data.property_built_before_1978) {
				return data.lead_paint_disclosure_acknowledged === true;
			}
			return true;
		},
		{
			error:
				"Lead paint disclosure acknowledgment is required for properties built before 1978",
			path: ["lead_paint_disclosure_acknowledged"],
		},
	)
	.refine(utilitiesDoNotOverlap, UTILITIES_OVERLAP_ERROR);

export type LeaseWizardData = z.infer<typeof leaseWizardSchema>;

/**
 * Create lease request schema (sent to backend)
 * Omits lease_status and adds rent_currency
 *
 * Note: Uses base schema (before refinements) to allow .omit()
 * Zod v4 doesn't allow .omit() on schemas with refinements
 */
const createLeaseWizardRequestSchema = leaseWizardBaseSchema
	.omit({
		lease_status: true,
	})
	.extend({
		rent_currency: z.string().length(3).default("USD"),
	});

export type CreateLeaseWizardRequest = z.infer<
	typeof createLeaseWizardRequestSchema
>;

/**
 * Wizard step identifiers
 */
export type WizardStep = "selection" | "terms" | "details" | "review";

/**
 * Wizard form state (partial data during wizard flow)
 */
export interface WizardFormState {
	currentStep: WizardStep;
	selection: Partial<SelectionStepData>;
	terms: Partial<TermsStepData>;
	details: Partial<LeaseDetailsStepData>;
	isSubmitting: boolean;
	error: string | null;
}
