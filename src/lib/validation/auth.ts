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

// The one rule for a new password, on every surface that sets one: sign-up,
// password reset, Settings and the change-password dialog. Length only: asking
// for a number, a symbol and both cases turned away a long password at sign-up
// (2026-12-29). Supabase Auth holds the same minimum and refuses passwords
// known from data breaches.
const PASSWORD_HINT = `At least ${VALIDATION_LIMITS.PASSWORD_MIN_LENGTH} characters`;
export const PASSWORD_TOO_SHORT_MESSAGE = `Password must be at least ${VALIDATION_LIMITS.PASSWORD_MIN_LENGTH} characters`;
export const isLongEnoughPassword = (value: string): boolean =>
	value.length >= VALIDATION_LIMITS.PASSWORD_MIN_LENGTH;
/** The rule, and how far a password typed so far is from meeting it. */
export const passwordHint = (value: string): string => {
	const missing = VALIDATION_LIMITS.PASSWORD_MIN_LENGTH - value.length;
	return value.length > 0 && missing > 0
		? `${PASSWORD_HINT}, ${missing} to go`
		: PASSWORD_HINT;
};
const newPasswordSchema = z
	.string()
	.refine(isLongEnoughPassword, PASSWORD_TOO_SHORT_MESSAGE);

// Login form validation schema
export const loginZodSchema = z.object({
	email: z.email({ error: "Please enter a valid email address" }),
	password: z.string().min(1, "Password is required"),
});

// Register form validation schema
export const registerZodSchema = z
	.object({
		email: z.email({ error: "Please enter a valid email address" }),
		password: newPasswordSchema,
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
	password: newPasswordSchema,
});
