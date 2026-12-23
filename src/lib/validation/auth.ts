/**
 * Authentication validation schemas - CONSOLIDATED SHARED VALIDATION
 *
 * These schemas provide shared validation for authentication flows
 * Used across frontend and backend for consistency
 *
 * Zod 4 Best Practices:
 * - Use top-level validators: z.email(), z.uuid(), z.url()
 */

import { z } from "zod";
import { VALIDATION_LIMITS } from "#lib/constants/billing";

// AUTH FORM VALIDATION SCHEMAS

// Single source of truth for password complexity. Used by:
//  - registerZodSchema, signupFormSchema (this file)
//  - update-password-form.tsx, change-password-dialog.tsx, password-section.tsx
// Cycle-2 review (PR #724) caught three different password rules across
// these surfaces; consolidating here prevents drift.
export const PASSWORD_COMPLEXITY_RE =
	/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z0-9])/;
/** The same rule in words, shown under a new-password field before a mistake. */
export const PASSWORD_HINT = `At least ${VALIDATION_LIMITS.PASSWORD_MIN_LENGTH} characters, with upper and lower case, a number and a symbol.`;
/** The same rule in parts, each ticked off as a new password is typed. */
export const PASSWORD_RULES: readonly {
	label: string;
	test: (value: string) => boolean;
}[] = [
	{
		label: `${VALIDATION_LIMITS.PASSWORD_MIN_LENGTH} characters`,
		test: (value) => value.length >= VALIDATION_LIMITS.PASSWORD_MIN_LENGTH,
	},
	{ label: "Lowercase", test: (value) => /[a-z]/.test(value) },
	{ label: "Uppercase", test: (value) => /[A-Z]/.test(value) },
	{ label: "Number", test: (value) => /\d/.test(value) },
	{ label: "Symbol", test: (value) => /[^A-Za-z0-9]/.test(value) },
];
export const PASSWORD_COMPLEXITY_MESSAGE =
	"Password must contain uppercase, lowercase, a number, and a special character";

// Login form validation schema
export const loginZodSchema = z.object({
	email: z.email({ error: "Please enter a valid email address" }),
	password: z.string().min(1, "Password is required"),
});

// Register form validation schema
export const registerZodSchema = z
	.object({
		email: z.email({ error: "Please enter a valid email address" }),
		password: z
			.string()
			.min(
				VALIDATION_LIMITS.PASSWORD_MIN_LENGTH,
				`Password must be at least ${VALIDATION_LIMITS.PASSWORD_MIN_LENGTH} characters`,
			)
			.regex(PASSWORD_COMPLEXITY_RE, PASSWORD_COMPLEXITY_MESSAGE),
		confirmPassword: z.string(),
	})
	.refine((data) => data.password === data.confirmPassword, {
		error: "Passwords don't match",
		path: ["confirmPassword"],
	});

// Trial signup schema (the pricing / subscribe dialog). Deliberately short to
// reduce friction on the "start free" path: email and password only. The
// owner's name is not needed to open an account (the signup trigger falls back
// to the email address), and there is no confirm-password (a single field +
// browser autofill is enough).
export const signupFormSchema = z.object({
	email: z.email({ error: "Please enter a valid email address" }),
	password: z
		.string()
		.min(
			VALIDATION_LIMITS.PASSWORD_MIN_LENGTH,
			`Password must be at least ${VALIDATION_LIMITS.PASSWORD_MIN_LENGTH} characters`,
		)
		.regex(PASSWORD_COMPLEXITY_RE, PASSWORD_COMPLEXITY_MESSAGE),
});
