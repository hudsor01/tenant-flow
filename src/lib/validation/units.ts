/**
 * Unit Validation Schemas
 *
 * Schema Pattern (Zod 4 Best Practices):
 * - InputSchema: User-provided fields only (no id, created_at, updated_at)
 * - Schema: Full schema = InputSchema.extend({ id, created_at, updated_at })
 * - UpdateSchema: InputSchema.partial()
 *
 * IMPORTANT: .omit() only accepts keys that exist in the source schema.
 * Zod 4 throws "Unrecognized key" errors for non-existent keys.
 */

import { z } from "zod";
import { VALIDATION_LIMITS } from "#lib/constants/billing";
import {
	blankOr,
	nonEmptyStringSchema,
	nonNegativeNumberSchema,
	nonNegativeWholeDollarSchema,
	positiveNumberSchema,
	requiredString,
	uuidSchema,
} from "./common";

// Unit status enum - matches PostgreSQL enum values exactly
// Values: 'available', 'occupied', 'maintenance', 'reserved'
export const unitStatusSchema = z.enum([
	"available",
	"occupied",
	"maintenance",
	"reserved",
]);

// Base unit input schema (for forms and API creation) - matches database exactly
export const unitInputSchema = z.object({
	property_id: uuidSchema,

	unit_number: nonEmptyStringSchema
		.min(1, "Unit number is required")
		.max(
			VALIDATION_LIMITS.UNIT_NUMBER_MAX_LENGTH,
			`Unit number cannot exceed ${VALIDATION_LIMITS.UNIT_NUMBER_MAX_LENGTH} characters`,
		),

	// 0 is a studio.
	bedrooms: nonNegativeNumberSchema
		.int("Bedrooms must be a whole number")
		.max(
			VALIDATION_LIMITS.UNIT_MAX_BEDROOMS,
			`Maximum ${VALIDATION_LIMITS.UNIT_MAX_BEDROOMS} bedrooms allowed`,
		)
		// Null is "not said", which the forms send for a blank field.
		.nullable()
		.default(1),

	bathrooms: positiveNumberSchema
		.max(
			VALIDATION_LIMITS.UNIT_MAX_BATHROOMS,
			`Maximum ${VALIDATION_LIMITS.UNIT_MAX_BATHROOMS} bathrooms allowed`,
		)
		.nullable()
		.default(1),

	square_feet: positiveNumberSchema
		.int("Square feet must be a whole number")
		.max(
			VALIDATION_LIMITS.UNIT_MAX_SQUARE_FEET,
			"Square feet seems unrealistic",
		)
		// PROP-05: nullable so the edit path can clear the optional square_feet
		// column by sending explicit null (unitUpdateSchema = partial() inherits it).
		.nullable()
		.optional(),

	// units.rent_amount is an integer column — reject decimals client-side so a
	// CSV row fails validation with a readable message instead of a raw 22P02.
	rent_amount: nonNegativeWholeDollarSchema.max(
		VALIDATION_LIMITS.UNIT_RENT_MAXIMUM,
		"Rent amount seems unrealistic",
	),

	rent_currency: z.string().default("USD"),

	rent_period: z.string().default("monthly"),

	status: z.string().default("available"),
});

// Unit update schema (partial input)
const unitUpdateSchema = unitInputSchema.partial();

// Unit query schema (for search/filtering)
const unitQuerySchema = z.object({
	search: z.string().optional(),
	property_id: uuidSchema.optional(),
	status: unitStatusSchema.optional(),
	min_rent_amount: nonNegativeNumberSchema.optional(),
	max_rent_amount: nonNegativeNumberSchema.optional(),
	bedrooms: nonNegativeNumberSchema.int().optional(),
	bathrooms: positiveNumberSchema.optional(),
	min_square_feet: positiveNumberSchema.int().optional(),
	max_square_feet: positiveNumberSchema.int().optional(),
	sort_by: z
		.enum([
			"unit_number",
			"rent_amount",
			"bedrooms",
			"bathrooms",
			"square_feet",
			"created_at",
		])
		.optional(),
	sort_order: z.enum(["asc", "desc"]).optional().default("asc"),
	page: z.coerce
		.number()
		.int()
		.positive()
		.default(VALIDATION_LIMITS.API_QUERY_DEFAULT_PAGE),
	limit: z.coerce
		.number()
		.int()
		.positive()
		.max(VALIDATION_LIMITS.API_QUERY_MAX_LIMIT)
		.default(VALIDATION_LIMITS.API_QUERY_DEFAULT_LIMIT),
});

// Export types
export type UnitInput = z.infer<typeof unitInputSchema>;
export type UnitUpdateInput = z.infer<typeof unitUpdateSchema>;
export type UnitQuery = z.infer<typeof unitQuerySchema>;

/**
 * A required number typed into a string-backed input: empty fails with
 * `requiredMessage` and stops there, anything else must read as a number
 * before `schema` checks it.
 */
function requiredNumberString(requiredMessage: string, schema: z.ZodNumber) {
	return z
		.string()
		.trim()
		.min(1, { error: requiredMessage, abort: true })
		.pipe(z.coerce.number({ error: "Enter a number" }))
		.pipe(schema);
}

/** `requiredNumberString`, or left blank. */
function optionalNumberString(schema: z.ZodNumber) {
	return blankOr(requiredNumberString("Enter a number", schema));
}

/** A checked optional number field's value: null when it was left blank. */
export function optionalNumber(value: string): number | null {
	return value.trim() === "" ? null : Number(value);
}

/**
 * Per-field validators for the string-backed unit forms (the property page's
 * add/edit unit panels and UnitForm), attached as each field's
 * `validators.onChange` so a rule renders inline under its field (L-13, A-04)
 * instead of as a toast. The rules mirror the columns: rent is whole dollars
 * above $0 (`units.rent_amount` is integer), bedrooms a whole number from 0 (a
 * studio), bathrooms from 0 in any step. Bedrooms, bathrooms and square feet
 * may be left blank.
 */
export const unitFormFieldSchemas = {
	// A pick from the loaded property list, so presence is the whole rule.
	property_id: z.string().min(1, "Property is required"),
	unit_number: z
		.string()
		.trim()
		.min(1, { error: "Unit number is required", abort: true })
		.max(
			VALIDATION_LIMITS.UNIT_NUMBER_MAX_LENGTH,
			`Unit number cannot exceed ${VALIDATION_LIMITS.UNIT_NUMBER_MAX_LENGTH} characters`,
		),
	bedrooms: optionalNumberString(
		z
			.number()
			.int("Bedrooms must be a whole number")
			.min(0, "Bedrooms can't be negative (use 0 for a studio)")
			.max(
				VALIDATION_LIMITS.UNIT_MAX_BEDROOMS,
				`Maximum ${VALIDATION_LIMITS.UNIT_MAX_BEDROOMS} bedrooms allowed`,
			),
	),
	bathrooms: optionalNumberString(
		z
			.number()
			.min(0, "Bathrooms can't be negative")
			.max(
				VALIDATION_LIMITS.UNIT_MAX_BATHROOMS,
				`Maximum ${VALIDATION_LIMITS.UNIT_MAX_BATHROOMS} bathrooms allowed`,
			),
	),
	square_feet: optionalNumberString(
		z
			.number()
			.int("Square feet must be a whole number")
			.min(0, "Square feet can't be negative")
			.max(
				VALIDATION_LIMITS.UNIT_MAX_SQUARE_FEET,
				"Square feet seems unrealistic",
			),
	),
	rent_amount: requiredNumberString(
		"Monthly rent is required",
		z
			.number()
			.int("Enter whole dollars, like 1500 (no cents)")
			.positive("Monthly rent must be more than $0")
			.max(
				VALIDATION_LIMITS.UNIT_RENT_MAXIMUM,
				"Rent amount seems unrealistic",
			),
	),
};

// Frontend-specific form schema (handles string inputs from HTML forms) - matches database exactly
const unitFormSchema = z.object({
	property_id: requiredString,
	unit_number: requiredString,
	bedrooms: z.string().optional(),
	bathrooms: z.string().optional(),
	square_feet: z.string().optional(),
	rent_amount: z.string().optional(),
	status: z.string().optional(),
});

// Transform function for converting form data to API format - matches database exactly
const transformUnitFormData = (data: UnitFormData) => ({
	property_id: data.property_id,
	unit_number: data.unit_number,
	bedrooms: data.bedrooms ? parseInt(data.bedrooms, 10) : 1,
	bathrooms: data.bathrooms ? parseFloat(data.bathrooms) : 1,
	square_feet: data.square_feet ? parseInt(data.square_feet, 10) : undefined,
	rent_amount: data.rent_amount ? parseFloat(data.rent_amount) : 0,
	status: data.status || "available",
});

export type UnitFormData = z.infer<typeof unitFormSchema>;
export type TransformedUnitData = ReturnType<typeof transformUnitFormData>;
