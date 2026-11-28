import { afterEach, describe, expect, it, vi } from "vitest";
import {
	emailSchema,
	isValidEmail,
	isValidUrl,
	isValidUUID,
	nonEmptyStringSchema,
	nonNegativeNumberSchema,
	nonNegativeWholeDollarSchema,
	optionalCentsAmountStringSchema,
	optionalPhoneSchema,
	optionalWholeDollarStringSchema,
	phoneSchema,
	positiveNumberSchema,
	positiveWholeDollarSchema,
	requiredCentsAmountStringSchema,
	requiredDescription,
	requiredString,
	requiredTitle,
	requiredUuidSelectionSchema,
	safeIntegerSchema,
	stringBoolSchema,
	urlSchema,
	uuidSchema,
} from "../common";

describe("emailSchema", () => {
	it("accepts valid email", () => {
		expect(emailSchema.safeParse("user@example.com").success).toBe(true);
	});
	it("rejects invalid email", () => {
		expect(emailSchema.safeParse("not-an-email").success).toBe(false);
	});
	it("rejects empty string", () => {
		expect(emailSchema.safeParse("").success).toBe(false);
	});
});
describe("uuidSchema", () => {
	it("accepts valid UUID", () => {
		expect(
			uuidSchema.safeParse("550e8400-e29b-41d4-a716-446655440000").success,
		).toBe(true);
	});
	it("rejects invalid UUID", () => {
		expect(uuidSchema.safeParse("not-a-uuid").success).toBe(false);
	});
	it("rejects empty string", () => {
		expect(uuidSchema.safeParse("").success).toBe(false);
	});
});
describe("urlSchema", () => {
	it("accepts valid https URL", () => {
		expect(urlSchema.safeParse("https://example.com").success).toBe(true);
	});
	it("accepts valid http URL", () => {
		expect(urlSchema.safeParse("http://example.com").success).toBe(true);
	});
	it("rejects empty string", () => {
		expect(urlSchema.safeParse("").success).toBe(false);
	});
	it("rejects malformed URL", () => {
		expect(urlSchema.safeParse("not-a-url").success).toBe(false);
	});
});
describe("isValidUrl", () => {
	it("accepts https URL", () => {
		expect(isValidUrl("https://example.com")).toBe(true);
	});
	it("accepts http URL", () => {
		expect(isValidUrl("http://example.com")).toBe(true);
	});
	it("rejects javascript: URL", () => {
		expect(isValidUrl("javascript:alert(1)")).toBe(false);
	});
	it("rejects ftp: URL", () => {
		expect(isValidUrl("ftp://files.example.com")).toBe(false);
	});
	it("rejects empty string", () => {
		expect(isValidUrl("")).toBe(false);
	});
	it("rejects malformed URL", () => {
		expect(isValidUrl("not a url at all")).toBe(false);
	});
	afterEach(() => {
		vi.unstubAllEnvs();
	});
	it("rejects localhost in production", () => {
		vi.stubEnv("NODE_ENV", "production");
		expect(isValidUrl("http://localhost:3000")).toBe(false);
		expect(isValidUrl("http://127.0.0.1:3000")).toBe(false);
	});
	it("allows localhost in development", () => {
		vi.stubEnv("NODE_ENV", "development");
		expect(isValidUrl("http://localhost:3000")).toBe(true);
	});
});
describe("isValidEmail", () => {
	it("accepts valid email", () => {
		expect(isValidEmail("user@example.com")).toBe(true);
	});
	it("rejects email without @", () => {
		expect(isValidEmail("userexample.com")).toBe(false);
	});
	it("rejects email without domain", () => {
		expect(isValidEmail("user@")).toBe(false);
	});
	it("rejects empty string", () => {
		expect(isValidEmail("")).toBe(false);
	});
	it("rejects email exceeding 254 characters", () => {
		expect(isValidEmail("a".repeat(250) + "@b.com")).toBe(false);
	});
});
describe("isValidUUID", () => {
	it("accepts valid UUID", () => {
		expect(isValidUUID("550e8400-e29b-41d4-a716-446655440000")).toBe(true);
	});
	it("accepts uppercase UUID", () => {
		expect(isValidUUID("550E8400-E29B-41D4-A716-446655440000")).toBe(true);
	});
	it("rejects non-UUID string", () => {
		expect(isValidUUID("not-a-uuid")).toBe(false);
	});
	it("rejects empty string", () => {
		expect(isValidUUID("")).toBe(false);
	});
});
describe("requiredString", () => {
	it("accepts non-empty string", () => {
		expect(requiredString.safeParse("hello").success).toBe(true);
	});
	it("rejects empty string", () => {
		expect(requiredString.safeParse("").success).toBe(false);
	});
});
describe("nonEmptyStringSchema", () => {
	it("accepts non-empty string", () => {
		expect(nonEmptyStringSchema.safeParse("hello").success).toBe(true);
	});
	it("rejects empty string", () => {
		expect(nonEmptyStringSchema.safeParse("").success).toBe(false);
	});
	it("rejects whitespace-only string", () => {
		expect(nonEmptyStringSchema.safeParse("   ").success).toBe(false);
	});
	it("stops at the empty check so a chained length rule does not stack (B-07)", () => {
		const r = nonEmptyStringSchema.min(10, "too short").safeParse("");
		expect(r.error?.issues.map((issue) => issue.message)).toEqual([
			"This field cannot be empty",
		]);
	});
	it("still reports a chained rule for a non-empty value", () => {
		const r = nonEmptyStringSchema.min(10, "too short").safeParse("abc");
		expect(r.error?.issues.map((issue) => issue.message)).toEqual([
			"too short",
		]);
	});
});
describe("requiredUuidSelectionSchema", () => {
	const schema = requiredUuidSelectionSchema("Select a unit");
	it("reports the given message for an empty pick, never the uuid rule", () => {
		const r = schema.safeParse("");
		expect(r.error?.issues.map((issue) => issue.message)).toEqual([
			"Select a unit",
		]);
	});
	it("accepts a UUID", () => {
		expect(
			schema.safeParse("550e8400-e29b-41d4-a716-446655440000").success,
		).toBe(true);
	});
	it("rejects a non-empty non-UUID", () => {
		expect(schema.safeParse("unit-1").success).toBe(false);
	});
});
describe("requiredTitle", () => {
	it("accepts valid title", () => {
		expect(requiredTitle.safeParse("My Title").success).toBe(true);
	});
	it("rejects empty string", () => {
		expect(requiredTitle.safeParse("").success).toBe(false);
	});
	it("rejects title exceeding 200 characters", () => {
		expect(requiredTitle.safeParse("x".repeat(201)).success).toBe(false);
	});
	it("accepts title at exactly 200 characters", () => {
		expect(requiredTitle.safeParse("x".repeat(200)).success).toBe(true);
	});
});
describe("requiredDescription", () => {
	it("accepts valid description", () => {
		expect(requiredDescription.safeParse("A valid description").success).toBe(
			true,
		);
	});
	it("rejects empty string", () => {
		expect(requiredDescription.safeParse("").success).toBe(false);
	});
	it("rejects description exceeding 2000 characters", () => {
		expect(requiredDescription.safeParse("x".repeat(2001)).success).toBe(false);
	});
});
describe("nonNegativeNumberSchema", () => {
	it("accepts zero", () => {
		expect(nonNegativeNumberSchema.safeParse(0).success).toBe(true);
	});
	it("accepts positive number", () => {
		expect(nonNegativeNumberSchema.safeParse(42).success).toBe(true);
	});
	it("rejects negative number", () => {
		expect(nonNegativeNumberSchema.safeParse(-1).success).toBe(false);
	});
});
describe("positiveNumberSchema", () => {
	it("accepts positive number", () => {
		expect(positiveNumberSchema.safeParse(1).success).toBe(true);
	});
	it("rejects zero", () => {
		expect(positiveNumberSchema.safeParse(0).success).toBe(false);
	});
	it("rejects negative number", () => {
		expect(positiveNumberSchema.safeParse(-5).success).toBe(false);
	});
});
describe("positiveWholeDollarSchema", () => {
	it("accepts a positive whole dollar amount", () => {
		expect(positiveWholeDollarSchema.safeParse(1500).success).toBe(true);
	});
	it("rejects a fractional (cents) amount", () => {
		expect(positiveWholeDollarSchema.safeParse(1500.5).success).toBe(false);
	});
	it("rejects zero and negatives", () => {
		expect(positiveWholeDollarSchema.safeParse(0).success).toBe(false);
		expect(positiveWholeDollarSchema.safeParse(-10).success).toBe(false);
	});
});
describe("nonNegativeWholeDollarSchema", () => {
	it("accepts zero and positive whole dollars", () => {
		expect(nonNegativeWholeDollarSchema.safeParse(0).success).toBe(true);
		expect(nonNegativeWholeDollarSchema.safeParse(300).success).toBe(true);
	});
	it("rejects a fractional amount", () => {
		expect(nonNegativeWholeDollarSchema.safeParse(300.5).success).toBe(false);
	});
	it("rejects negatives", () => {
		expect(nonNegativeWholeDollarSchema.safeParse(-1).success).toBe(false);
	});
});
describe("optionalWholeDollarStringSchema", () => {
	it("accepts an empty string (optional)", () => {
		expect(optionalWholeDollarStringSchema.safeParse("").success).toBe(true);
		expect(optionalWholeDollarStringSchema.safeParse("   ").success).toBe(true);
	});
	it("accepts a positive whole-dollar string", () => {
		expect(optionalWholeDollarStringSchema.safeParse("250").success).toBe(true);
	});
	it("rejects a cents string and a negative/zero string", () => {
		expect(optionalWholeDollarStringSchema.safeParse("250.50").success).toBe(
			false,
		);
		expect(optionalWholeDollarStringSchema.safeParse("-50").success).toBe(
			false,
		);
		expect(optionalWholeDollarStringSchema.safeParse("0").success).toBe(false);
	});
	it("names no particular field in its message (B-08)", () => {
		const r = optionalWholeDollarStringSchema.safeParse("12.34");
		expect(r.error?.issues.map((issue) => issue.message)).toEqual([
			"Enter whole dollars greater than 0, like 250 (no cents)",
		]);
	});
});
describe("requiredCentsAmountStringSchema", () => {
	const schema = requiredCentsAmountStringSchema("Enter the amount");
	const messages = (v: string) =>
		schema.safeParse(v).error?.issues.map((issue) => issue.message) ?? [];
	it("accepts dollars with up to two decimals", () => {
		expect(messages("12")).toEqual([]);
		expect(messages("12.3")).toEqual([]);
		expect(messages("12.34")).toEqual([]);
	});
	it("reports one message per failure", () => {
		expect(messages("")).toEqual(["Enter the amount"]);
		expect(messages("12.345")).toEqual(["Enter dollars and cents, like 12.34"]);
		expect(messages("-5")).toEqual(["Enter dollars and cents, like 12.34"]);
		expect(messages("0.00")).toEqual(["Enter an amount greater than $0"]);
		expect(messages("100000000")).toEqual(["Amount seems unrealistic"]);
	});
});
describe("optionalCentsAmountStringSchema", () => {
	it("accepts empty and dollars-and-cents", () => {
		expect(optionalCentsAmountStringSchema.safeParse("").success).toBe(true);
		expect(optionalCentsAmountStringSchema.safeParse("0").success).toBe(true);
		expect(optionalCentsAmountStringSchema.safeParse("85.00").success).toBe(
			true,
		);
	});
	it("rejects sub-cent and out-of-range values", () => {
		expect(optionalCentsAmountStringSchema.safeParse("85.555").success).toBe(
			false,
		);
		expect(optionalCentsAmountStringSchema.safeParse("100000000").success).toBe(
			false,
		);
	});
});
describe("optionalPhoneSchema", () => {
	it("accepts an empty string (optional)", () => {
		expect(optionalPhoneSchema.safeParse("").success).toBe(true);
	});
	it("accepts a valid phone number", () => {
		expect(optionalPhoneSchema.safeParse("+1 (555) 123-4567").success).toBe(
			true,
		);
	});
	it("rejects a malformed non-empty phone", () => {
		expect(optionalPhoneSchema.safeParse("abc").success).toBe(false);
	});
});
describe("safeIntegerSchema", () => {
	it("accepts integer", () => {
		expect(safeIntegerSchema.safeParse(42).success).toBe(true);
	});
	it("rejects float", () => {
		expect(safeIntegerSchema.safeParse(3.14).success).toBe(false);
	});
});
describe("phoneSchema", () => {
	it("accepts valid US phone with formatting", () => {
		expect(phoneSchema.safeParse("+1 (555) 123-4567").success).toBe(true);
	});
	it("accepts plain digits phone number", () => {
		expect(phoneSchema.safeParse("5551234567").success).toBe(true);
	});
	it("rejects phone with letters", () => {
		expect(phoneSchema.safeParse("555-CALL-ME").success).toBe(false);
	});
	it("rejects phone shorter than 10 characters", () => {
		expect(phoneSchema.safeParse("12345").success).toBe(false);
	});
	it("rejects phone exceeding 20 characters", () => {
		expect(phoneSchema.safeParse("1".repeat(21)).success).toBe(false);
	});
	it("reports an empty phone as required, not as a character rule (L-16)", () => {
		for (const value of ["", "   "]) {
			const r = phoneSchema.safeParse(value);
			expect(r.error?.issues.map((issue) => issue.message)).toEqual([
				"Enter a phone number",
			]);
		}
	});
});
describe("stringBoolSchema", () => {
	it('parses "true" to true', () => {
		const r = stringBoolSchema.safeParse("true");
		expect(r.success).toBe(true);
		if (r.success) expect(r.data).toBe(true);
	});
	it('parses "false" to false', () => {
		const r = stringBoolSchema.safeParse("false");
		expect(r.success).toBe(true);
		if (r.success) expect(r.data).toBe(false);
	});
	it('parses "1" to true', () => {
		const r = stringBoolSchema.safeParse("1");
		expect(r.success).toBe(true);
		if (r.success) expect(r.data).toBe(true);
	});
	it('parses "0" to false', () => {
		const r = stringBoolSchema.safeParse("0");
		expect(r.success).toBe(true);
		if (r.success) expect(r.data).toBe(false);
	});
});
