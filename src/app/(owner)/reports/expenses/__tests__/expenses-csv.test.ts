import { describe, expect, it } from "vitest";

import type { ExpenseRow } from "#hooks/api/query-keys/expense-keys";
import * as expensesCsv from "../expenses-csv";
import { buildExpensesCsv } from "../expenses-csv";

const row = (overrides: Partial<ExpenseRow> = {}): ExpenseRow => ({
	id: "exp-1",
	amount: 1500,
	description: "Plumbing repair",
	expense_date: "2026-07-11",
	vendor_name: "Acme Plumbing",
	category: "repairs",
	property_id: "prop-1",
	unit_id: null,
	maintenance_request_id: "mr-1",
	recurrence_id: null,
	split_id: null,
	status: "active",
	created_at: "2026-07-11T00:00:00Z",
	property_name: "Maple Court",
	property_status: "active",
	unit_number: null,
	...overrides,
});

describe("buildExpensesCsv", () => {
	it("is the module's one export: the header is its own (cycle 2, F18)", () => {
		expect(Object.keys(expensesCsv)).toEqual(["buildExpensesCsv"]);
	});

	it("emits a header row", () => {
		const csv = buildExpensesCsv([row()]);
		expect(csv.split("\r\n")[0]).toBe(
			"Date,Description,Category,Payee,Property,Unit,Amount",
		);
	});

	// 66.4 S8: the category prints as its label, never the stored slug; a
	// row with no unit is on the whole property, a unit prints as the app
	// names it.
	it("writes the category label, the payee and the unit", () => {
		expect(buildExpensesCsv([row()]).split("\r\n")[1]).toBe(
			"2026-07-11,Plumbing repair,Repairs,Acme Plumbing,Maple Court,Whole property,1500.00",
		);
		expect(
			buildExpensesCsv([
				row({
					category: "mortgage_interest",
					unit_id: "unit-1",
					unit_number: "4B",
				}),
			]).split("\r\n")[1],
		).toBe(
			"2026-07-11,Plumbing repair,Mortgage interest,Acme Plumbing,Maple Court,Unit 4B,1500.00",
		);
		expect(
			buildExpensesCsv([
				row({ category: "hoa", unit_id: "unit-2", unit_number: "Main House" }),
			]).split("\r\n")[1],
		).toBe(
			"2026-07-11,Plumbing repair,HOA fees,Acme Plumbing,Maple Court,Main House,1500.00",
		);
	});

	// COMP-07 + money class: amount is dollars, written with 2 decimals (never
	// /100). expense_date is emitted raw, never round-tripped through new Date().
	it("emits the amount in dollars and the date raw", () => {
		const csv = buildExpensesCsv([row({ amount: 1500 })]);
		const dataLine = csv.split("\r\n")[1];
		expect(dataLine).toBe(
			"2026-07-11,Plumbing repair,Repairs,Acme Plumbing,Maple Court,Whole property,1500.00",
		);
		expect(buildExpensesCsv([row({ amount: 89.5 })]).split("\r\n")[1]).toBe(
			"2026-07-11,Plumbing repair,Repairs,Acme Plumbing,Maple Court,Whole property,89.50",
		);
	});

	// 66.2-39: a user-entered description, payee, property name or unit that
	// starts like a formula is neutralized; the amount, a number cell, never is.
	it("neutralizes formula-shaped text cells but not the amount", () => {
		const csv = buildExpensesCsv([
			row({
				description: '=HYPERLINK("http://x")',
				vendor_name: "@payee",
				property_name: "+1 Main",
				unit_id: "unit-1",
				unit_number: "-1",
				amount: -25,
			}),
		]);
		expect(csv.split("\r\n")[1]).toBe(
			'2026-07-11,"\'=HYPERLINK(""http://x"")",Repairs,\'@payee,\'+1 Main,\'-1,-25.00',
		);
	});

	// 66.4-22 review cycle 2, finding 7: an expense on a soft-deleted property
	// names it as every report does (`propertyReportName`).
	it("names a soft-deleted property as deleted", () => {
		expect(
			buildExpensesCsv([row({ property_status: "inactive" })]).split("\r\n")[1],
		).toBe(
			"2026-07-11,Plumbing repair,Repairs,Acme Plumbing,Maple Court (deleted),Whole property,1500.00",
		);
	});

	it("escapes commas and quotes in text fields", () => {
		const csv = buildExpensesCsv([
			row({ description: 'HVAC, "emergency"', vendor_name: "Bob, Inc" }),
		]);
		const dataLine = csv.split("\r\n")[1];
		expect(dataLine).toContain('"HVAC, ""emergency"""');
		expect(dataLine).toContain('"Bob, Inc"');
	});

	it("renders null text fields as empty cells", () => {
		const csv = buildExpensesCsv([
			row({ description: null, vendor_name: null, property_name: null }),
		]);
		expect(csv.split("\r\n")[1]).toBe(
			"2026-07-11,,Repairs,,,Whole property,1500.00",
		);
	});

	it("emits one line per row plus the header", () => {
		const csv = buildExpensesCsv([row(), row({ id: "exp-2" })]);
		expect(csv.split("\r\n")).toHaveLength(3);
	});
});
