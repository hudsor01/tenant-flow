import { describe, expect, it } from "vitest";
import {
	isLongEnoughPassword,
	registerZodSchema,
	signupFormSchema,
} from "#lib/validation/auth";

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
