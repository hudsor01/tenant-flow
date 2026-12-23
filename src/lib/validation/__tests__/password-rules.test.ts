import { describe, expect, it } from "vitest";
import { PASSWORD_RULES, signupFormSchema } from "#lib/validation/auth";

const accepted = (password: string) =>
	signupFormSchema.safeParse({ email: "jamie@example.com", password }).success;
const allTicked = (password: string) =>
	PASSWORD_RULES.every((rule) => rule.test(password));

describe("PASSWORD_RULES ticks off exactly what the sign-up form accepts", () => {
	it.each([
		["Str0ng!Passw0rd", true],
		["Str0ng!Pass1", true],
		["Str0ng!Pas1", false],
		["str0ng!passw0rd", false],
		["STR0NG!PASSW0RD", false],
		["Strong!Password", false],
		["Str0ngPassw0rd", false],
		["", false],
	])("%s: %s", (password, ok) => {
		expect(accepted(password)).toBe(ok);
		expect(allTicked(password)).toBe(ok);
	});
});
