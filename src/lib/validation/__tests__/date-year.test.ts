/**
 * The year rule every form's date shares (fix list P3 UX-12), and that each
 * schema behind a date field has it.
 */
import { describe, expect, it } from "vitest";
import type { z } from "zod";
import {
	maintenanceRequestSchema,
	propertyInspectionSchema,
	tenantNoticeSchema,
} from "#app/(owner)/documents/templates/components/template-schemas";
import {
	leaseEditSchema,
	validationSchema,
} from "#components/leases/lease-form-options";
import { ledgerDateSchema } from "#components/ledger/ledger-date-field";
import {
	propertyEditSchema,
	propertyFormOptions,
} from "#components/properties/property-form-options";
import {
	DATE_YEAR_MESSAGE,
	dateYearSchema,
	hasAllowedYear,
} from "#lib/validation/date-year";
import {
	expenseFormSchema,
	makeExpenseFormSchema,
	makeExpenseRecurrenceFormSchema,
	makeExpenseRecurrenceUpdateFormSchema,
} from "#lib/validation/expenses";
import { termsStepSchema } from "#lib/validation/lease-wizard.schemas";
import { scheduledDateFieldSchema } from "#lib/validation/maintenance";
import { rentalApplicationSchema } from "#lib/validation/rental-applications";

/** The messages a schema gives for one field, whatever else is missing. */
function messagesAt(schema: z.ZodType, values: object, name: string) {
	const result = schema.safeParse(values);
	return (result.error?.issues ?? [])
		.filter((issue) => issue.path[0] === name)
		.map((issue) => issue.message);
}

describe("hasAllowedYear", () => {
	it.each(["1900-01-01", "2100-12-31", "2026-12-21"])("takes %s", (date) => {
		expect(hasAllowedYear(date)).toBe(true);
	});

	it.each(["1899-12-31", "2101-01-01", "0202-07-01", "82026-01-01"])(
		"refuses %s",
		(date) => {
			expect(hasAllowedYear(date)).toBe(false);
		},
	);

	it.each(["", "not-a-date"])("leaves %j to the form's own rule", (text) => {
		expect(hasAllowedYear(text)).toBe(true);
	});
});

describe("dateYearSchema", () => {
	it("stops at the year, before the form's own rules", () => {
		const schema = dateYearSchema().regex(/^never$/, "own rule");
		expect(
			schema.safeParse("0202-07-01").error?.issues.map((i) => i.message),
		).toEqual([DATE_YEAR_MESSAGE]);
	});

	it("lets the saved date through, and only that one", () => {
		const schema = dateYearSchema("1850-06-01");
		expect(schema.safeParse("1850-06-01").success).toBe(true);
		expect(schema.safeParse("1850-06-02").success).toBe(false);
	});
});

const TODAY = "2026-12-21";
const RULE = { start_date: "2026-01-01" };

describe("every form's date has the year rule", () => {
	const propertySchema = propertyFormOptions.validators.onChange;
	const cases: [string, z.ZodType, string][] = [
		["expense date", makeExpenseFormSchema(), "expense_date"],
		["first date", makeExpenseRecurrenceFormSchema(TODAY), "expense_date"],
		["last date", makeExpenseRecurrenceFormSchema(TODAY), "end_date"],
		[
			"edited last date",
			makeExpenseRecurrenceUpdateFormSchema(RULE),
			"end_date",
		],
		["lease start", validationSchema, "start_date"],
		["lease end", validationSchema, "end_date"],
		["wizard start", termsStepSchema, "start_date"],
		["wizard end", termsStepSchema, "end_date"],
		["purchase date", propertySchema, "acquisition_date"],
		["move-in date", rentalApplicationSchema, "desired_move_in_date"],
		["inspection template", propertyInspectionSchema, "inspectionDate"],
		["notice issue date", tenantNoticeSchema, "issueDate"],
		["notice cure date", tenantNoticeSchema, "dueDate"],
		["maintenance template", maintenanceRequestSchema, "preferredDate"],
	];

	it.each(cases)("%s", (_label, schema, name) => {
		for (const date of ["0202-07-01", "2126-07-01", "82026-07-01"]) {
			expect(messagesAt(schema, { [name]: date }, name)).toEqual([
				DATE_YEAR_MESSAGE,
			]);
		}
		expect(messagesAt(schema, { [name]: "2026-07-01" }, name)).not.toContain(
			DATE_YEAR_MESSAGE,
		);
	});

	it.each([
		["ledger", ledgerDateSchema("Choose a date.")],
		["schedule work", scheduledDateFieldSchema],
	])("%s", (_label, schema) => {
		expect(
			schema.safeParse("2126-07-01").error?.issues.map((i) => i.message),
		).toEqual([DATE_YEAR_MESSAGE]);
	});

	it("keeps the ledger form's own message for an empty date", () => {
		expect(
			ledgerDateSchema("Choose a date.")
				.safeParse("")
				.error?.issues.map((i) => i.message),
		).toEqual(["Choose a date."]);
	});
});

describe("a saved out-of-range date never blocks another edit", () => {
	it("lease, whose signed dates the owner can't change", () => {
		const saved = { start_date: "2026-01-01", end_date: "82026-12-31" };
		const schema = leaseEditSchema(saved);
		expect(messagesAt(schema, saved, "end_date")).toEqual([]);
		expect(
			messagesAt(schema, { ...saved, end_date: "2200-12-31" }, "end_date"),
		).toEqual([DATE_YEAR_MESSAGE]);
	});

	it("property", () => {
		const saved = { acquisition_date: "1850-06-01" };
		const schema = propertyEditSchema(saved);
		expect(messagesAt(schema, saved, "acquisition_date")).toEqual([]);
		expect(
			messagesAt(
				schema,
				{ acquisition_date: "1851-06-01" },
				"acquisition_date",
			),
		).toEqual([DATE_YEAR_MESSAGE]);
	});

	it("expense, in the form and in the update's own check", () => {
		const saved = { expense_date: "1850-06-01" };
		for (const schema of [
			makeExpenseFormSchema(saved.expense_date),
			expenseFormSchema,
		]) {
			expect(messagesAt(schema, saved, "expense_date")).toEqual([]);
		}
	});

	it("recurring expense's last date", () => {
		const schema = makeExpenseRecurrenceUpdateFormSchema({
			...RULE,
			end_date: "2150-01-01",
		});
		expect(messagesAt(schema, { end_date: "2150-01-01" }, "end_date")).toEqual(
			[],
		);
	});
});
