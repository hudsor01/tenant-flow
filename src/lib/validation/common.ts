/**
 * Common validation schemas and functions
 * Shared across frontend and backend for consistency
 *
 * Zod 4 Best Practices:
 * - Use top-level validators: z.email(), z.uuid(), z.url() (not z.string().email())
 * - Use z.stringbool() for env-style boolean parsing
 * - Use z.file() for file upload validation
 * - Use .meta() for schema documentation
 */

import { z } from "zod";
import { VALIDATION_LIMITS } from "#lib/constants/billing";

/**
 * Email validation schema (Zod 4 top-level)
 * @example emailSchema.parse('user@example.com')
 */
export const emailSchema = z
	.email({ error: "Please enter a valid email address" })
	.meta({
		description: "Valid email address",
		examples: ["user@example.com", "admin@tenantflow.app"],
	});

/**
 * UUID validation schema (Zod 4 top-level)
 * RFC 9562/4122 compliant UUID validation
 * @example uuidSchema.parse('550e8400-e29b-41d4-a716-446655440000')
 */
export const uuidSchema = z.uuid({ error: "Invalid UUID format" }).meta({
	description: "RFC 4122 compliant UUID identifier",
	examples: ["550e8400-e29b-41d4-a716-446655440000"],
	format: "uuid",
});

/**
 * Required picker value (a Select/Combobox storing a row id, "" when nothing is
 * chosen). An empty value fails with `message` and stops there, so the user
 * never sees the raw uuid rule (B-07); a non-empty value must still be a UUID.
 * @example requiredUuidSelectionSchema("Select a unit").parse(unitId)
 */
export function requiredUuidSelectionSchema(message: string) {
	return z.string().min(1, { error: message, abort: true }).pipe(uuidSchema);
}

/**
 * URL validation schema with security checks
 * Only allows http/https protocols, blocks localhost in production
 */
export const urlSchema = z
	.url({ error: "Invalid URL format" })
	.refine((url) => isValidUrl(url), {
		error: "URL must use http/https protocol",
	})
	.meta({
		description: "Valid HTTP/HTTPS URL",
		examples: ["https://example.com", "https://tenantflow.app/properties"],
		format: "uri",
	});

/** Required non-empty string schema */
export const requiredString = z.string().min(1, "This field is required");

/**
 * Non-empty string schema with trimming. The emptiness check aborts (L-12,
 * B-07): zod 4 runs every check by default, so without `abort` an empty value
 * also fails any `.min(N)` chained on by a caller and the field shows two
 * stacked errors.
 */
export const nonEmptyStringSchema = z
	.string()
	.trim()
	.min(1, { error: "This field cannot be empty", abort: true });

/** Required title schema (1-200 characters) */
export const requiredTitle = z
	.string()
	.trim()
	.min(1, "Title is required")
	.max(
		VALIDATION_LIMITS.TITLE_MAX_LENGTH,
		`Title cannot exceed ${VALIDATION_LIMITS.TITLE_MAX_LENGTH} characters`,
	);

/** Required description schema (1-2000 characters) */
export const requiredDescription = z
	.string()
	.trim()
	.min(1, "Description is required")
	.max(
		VALIDATION_LIMITS.DESCRIPTION_MAX_LENGTH,
		`Description cannot exceed ${VALIDATION_LIMITS.DESCRIPTION_MAX_LENGTH} characters`,
	);

/** Non-negative number schema (>= 0) */
export const nonNegativeNumberSchema = z
	.number()
	.min(0, "Value must be non-negative");

/** Positive number schema (> 0) */
export const positiveNumberSchema = z
	.number()
	.positive("Value must be positive");

/**
 * Positive whole-dollar amount (integer, > 0).
 * Money columns (`leases.*_amount`, `units.rent_amount`,
 * `maintenance_requests.estimated_cost`) are `integer` (whole dollars) in prod,
 * so a fractional value fails 22P02 at insert. Enforce whole dollars client-side
 * rather than silently rounding. Do NOT swap this in for `positiveNumberSchema`
 * on non-money fields (e.g. `units.bathrooms` is legitimately fractional).
 */
export const positiveWholeDollarSchema = z
	.number()
	.int("Enter a whole dollar amount (no cents)")
	.positive("Value must be positive");

/** Non-negative whole-dollar amount (integer, >= 0). See positiveWholeDollarSchema. */
export const nonNegativeWholeDollarSchema = z
	.number()
	.int("Enter a whole dollar amount (no cents)")
	.min(0, "Value must be non-negative");

/**
 * Optional whole-dollar amount for a STRING-typed input (empty stays valid).
 * For fields whose form value is always a string ("" when empty) that must map
 * to an integer money column — rejects decimals and negatives, accepts empty.
 * The message names no field (B-08) so any whole-dollar input can reuse it.
 */
export const optionalWholeDollarStringSchema = z
	.string()
	.refine(
		(v) => v.trim() === "" || (/^\d+$/.test(v.trim()) && Number(v) > 0),
		"Enter whole dollars greater than 0, like 250 (no cents)",
	);

/** Dollars with optional cents, as typed: "12", "12.5", "12.34". */
const DOLLARS_AND_CENTS = /^\d+(\.\d{1,2})?$/;
/** The largest value a numeric(10,2) money column holds. */
const NUMERIC_10_2_MAX = 99_999_999.99;
const DOLLARS_AND_CENTS_MESSAGE = "Enter dollars and cents, like 12.34";

/**
 * Required dollars-and-cents amount for a STRING-typed input, for numeric(10,2)
 * money columns (`expenses.amount`). Empty fails with `requiredMessage` and
 * stops there; otherwise the amount must be above $0 with at most two
 * decimals.
 */
export function requiredCentsAmountStringSchema(requiredMessage: string) {
	return z
		.string()
		.trim()
		.min(1, { error: requiredMessage, abort: true })
		.regex(DOLLARS_AND_CENTS, { error: DOLLARS_AND_CENTS_MESSAGE, abort: true })
		.refine((v) => Number(v) > 0, "Enter an amount greater than $0")
		.refine((v) => Number(v) <= NUMERIC_10_2_MAX, "Amount seems unrealistic");
}

/**
 * Optional dollars-and-cents amount for a STRING-typed input ("" when empty),
 * for nullable numeric(10,2) money columns (`vendors.hourly_rate`).
 */
export const optionalCentsAmountStringSchema = z
	.string()
	.trim()
	.refine((v) => v === "" || DOLLARS_AND_CENTS.test(v), {
		error: DOLLARS_AND_CENTS_MESSAGE,
		abort: true,
	})
	.refine(
		(v) => v === "" || Number(v) <= NUMERIC_10_2_MAX,
		"Amount seems unrealistic",
	);

/**
 * Safe integer schema (Zod 4)
 * Validates integers within JavaScript's safe integer range
 */
export const safeIntegerSchema = z.int({ error: "Must be a valid integer" });

/**
 * Phone number validation schema. An empty value fails with a required-field
 * message and stops there (L-16) instead of reporting the character rule.
 */
export const phoneSchema = z
	.string()
	.trim()
	.min(1, { error: "Enter a phone number", abort: true })
	.regex(
		/^[\d+()-\s]+$/,
		"Phone number can only contain digits, +, (), -, and spaces",
	)
	.min(10, "Phone number must be at least 10 characters")
	.max(
		VALIDATION_LIMITS.CONTACT_FORM_PHONE_MAX_LENGTH,
		`Phone number cannot exceed ${VALIDATION_LIMITS.CONTACT_FORM_PHONE_MAX_LENGTH} characters`,
	)
	.meta({
		description: "Phone number with optional formatting",
		examples: ["+1 (555) 123-4567", "555-123-4567", "5551234567"],
		format: "phone",
	});

/**
 * Optional phone field for a STRING-typed input that is always present ("" when
 * empty). `phoneSchema.optional()` would run `.min(10)` on "" (never undefined)
 * and reject it, breaking the "phone is optional" UX — accept empty OR a valid
 * phone instead. Mirrors `tenantEditSchema.emergency_contact_phone`.
 */
export const optionalPhoneSchema = z.union([z.literal(""), phoneSchema]);

/**
 * Environment-style boolean parsing (Zod 4)
 * Parses string values to boolean:
 * - true: "true", "1", "yes", "on", "y", "enabled"
 * - false: "false", "0", "no", "off", "n", "disabled"
 *
 * @example stringBoolSchema.parse("true") // => true
 * @example stringBoolSchema.parse("0") // => false
 */
export const stringBoolSchema = z.stringbool();

/**
 * Validate email format
 */
export function isValidEmail(email: string): boolean {
	const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
	return emailRegex.test(email) && email.length <= 254;
}

/**
 * Validate URL format and security
 */
export function isValidUrl(url: string): boolean {
	try {
		const parsedUrl = new URL(url);

		// Only allow http and https protocols
		if (!["http:", "https:"].includes(parsedUrl.protocol)) {
			return false;
		}

		// Prevent localhost in production
		if (
			process.env["NODE_ENV"] === "production" &&
			(parsedUrl.hostname === "localhost" || parsedUrl.hostname === "127.0.0.1")
		) {
			return false;
		}

		return true;
	} catch {
		return false;
	}
}

/**
 * Validate UUID format
 */
export function isValidUUID(uuid: string): boolean {
	const uuidRegex =
		/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
	return uuidRegex.test(uuid);
}

/**
 * A text field that may be left blank and otherwise passes `schema`. A union
 * with `""` would answer "Invalid input" in place of the schema's message.
 */
export function blankOr(schema: z.ZodType<unknown, string>) {
	return z
		.string()
		.trim()
		.superRefine((value, ctx) => {
			if (value === "") return;
			for (const { message } of schema.safeParse(value).error?.issues ?? []) {
				ctx.addIssue({ code: "custom", message });
			}
		});
}
