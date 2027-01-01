import { describe, expect, it } from "vitest";
import {
	isLongEnoughPassword,
	passwordHint,
	registerZodSchema,
	signupFormSchema,
} from "#lib/validation/auth";

// A visitor was refused three times in a row for length (2026-12-30).
describe("the password hint counts down", () => {
	it.each([
		["", "At least 12 characters"],
		["a", "At least 12 characters, 11 to go"],
		["maple river", "At least 12 characters, 1 to go"],
		["maple rivers", "At least 12 characters"],
		["maple river stone", "At least 12 characters"],
	])("%s: %s", (password, hint) => {
		expect(passwordHint(password)).toBe(hint);
	});
});

const email = "jamie@example.com";

describe("a new password needs 12 characters and nothing else", () => {
	it.each([
		["Str0ng!Passw0rd", true],
		// The shape a visitor was refused for on 2026-12-29: only a number missing.
		["Strong!Password", true],
		["maple river stone", true],
		["111111111111", true],
		["Str0ng!Pas1", false],
		["", false],
	])("%s: %s", (password, ok) => {
		expect(isLongEnoughPassword(password)).toBe(ok);
		expect(signupFormSchema.safeParse({ email, password }).success).toBe(ok);
		expect(
			registerZodSchema.safeParse({
				email,
				password,
				confirmPassword: password,
			}).success,
		).toBe(ok);
	});
});
