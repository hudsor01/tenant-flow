/**
 * QA 2026-11-29 F36: a month-to-month lease has no end date. The terms step
 * takes a null end date as month-to-month, while a fixed term (an end date
 * left unset) still needs one, after its start.
 */
import { describe, expect, it } from "vitest";
import { termsStepSchema } from "#lib/validation/lease-wizard.schemas";

const terms = {
	start_date: "2026-01-01",
	rent_amount: 1500,
	security_deposit: 0,
	payment_day: 1,
};

describe("termsStepSchema end date", () => {
	it("accepts a month-to-month lease (a null end date)", () => {
		const result = termsStepSchema.safeParse({ ...terms, end_date: null });
		expect(result.success).toBe(true);
		expect(result.data?.end_date).toBeNull();
	});

	it("still requires an end date for a fixed term", () => {
		const result = termsStepSchema.safeParse(terms);
		expect(result.success).toBe(false);
		expect(result.error?.issues.map((issue) => issue.path[0])).toContain(
			"end_date",
		);
	});

	it("requires a fixed term's end date to fall after its start", () => {
		expect(
			termsStepSchema.safeParse({ ...terms, end_date: "2026-01-01" }).success,
		).toBe(false);
		expect(
			termsStepSchema.safeParse({ ...terms, end_date: "2026-12-31" }).success,
		).toBe(true);
	});
});
