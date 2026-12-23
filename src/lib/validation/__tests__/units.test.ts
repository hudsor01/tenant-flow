/**
 * The unit forms' per-field rules (L-13, A-04): each renders inline under its
 * field, so each must fail with ONE plain message.
 */
import { describe, expect, it } from "vitest";
import { unitFormFieldSchemas } from "../units";

function messages(
	schema: (typeof unitFormFieldSchemas)[keyof typeof unitFormFieldSchemas],
	value: string,
) {
	const result = schema.safeParse(value);
	return result.success ? [] : result.error.issues.map((i) => i.message);
}

describe("unitFormFieldSchemas", () => {
	it("requires a property pick", () => {
		expect(messages(unitFormFieldSchemas.property_id, "")).toEqual([
			"Property is required",
		]);
		expect(
			messages(
				unitFormFieldSchemas.property_id,
				"550e8400-e29b-41d4-a716-446655440000",
			),
		).toEqual([]);
	});

	it("requires a unit number and bounds its length", () => {
		expect(messages(unitFormFieldSchemas.unit_number, "  ")).toEqual([
			"Unit number is required",
		]);
		expect(messages(unitFormFieldSchemas.unit_number, "A1")).toEqual([]);
		expect(
			messages(unitFormFieldSchemas.unit_number, "x".repeat(21)),
		).toHaveLength(1);
	});

	it("accepts a studio (0 bedrooms) and rejects fractional or negative", () => {
		expect(messages(unitFormFieldSchemas.bedrooms, "0")).toEqual([]);
		expect(messages(unitFormFieldSchemas.bedrooms, "")).toEqual([]);
		expect(messages(unitFormFieldSchemas.bedrooms, "1.5")).toEqual([
			"Bedrooms must be a whole number",
		]);
		expect(messages(unitFormFieldSchemas.bedrooms, "-1")).toEqual([
			"Bedrooms can't be negative (use 0 for a studio)",
		]);
	});

	it("accepts half bathrooms and 0, rejects negative", () => {
		expect(messages(unitFormFieldSchemas.bathrooms, "1.5")).toEqual([]);
		expect(messages(unitFormFieldSchemas.bathrooms, "0")).toEqual([]);
		expect(messages(unitFormFieldSchemas.bathrooms, "")).toEqual([]);
		expect(messages(unitFormFieldSchemas.bathrooms, "-1")).toEqual([
			"Bathrooms can't be negative",
		]);
		expect(messages(unitFormFieldSchemas.bathrooms, "abc")).toEqual([
			"Enter a number",
		]);
	});

	it("leaves square feet optional but checks a value", () => {
		expect(messages(unitFormFieldSchemas.square_feet, "")).toEqual([]);
		expect(messages(unitFormFieldSchemas.square_feet, "850")).toEqual([]);
		expect(messages(unitFormFieldSchemas.square_feet, "-5")).toEqual([
			"Square feet can't be negative",
		]);
	});

	it("requires whole-dollar rent above $0", () => {
		expect(messages(unitFormFieldSchemas.rent_amount, "")).toEqual([
			"Monthly rent is required",
		]);
		expect(messages(unitFormFieldSchemas.rent_amount, "1500")).toEqual([]);
		expect(messages(unitFormFieldSchemas.rent_amount, "1500.50")).toEqual([
			"Enter whole dollars, like 1500 (no cents)",
		]);
		expect(messages(unitFormFieldSchemas.rent_amount, "0")).toEqual([
			"Monthly rent must be more than $0",
		]);
	});
});
