import { describe, expect, it } from "vitest";
import {
	EXPENSE_FREQUENCY_LABELS,
	EXPENSE_FREQUENCY_OPTIONS,
} from "#components/expenses/expense-frequency-options";
import { expenseRecurrenceFrequencySchema } from "#lib/validation/expenses";
import {
	expenseName,
	expensePropertyName,
	mapExpenseCardRow,
	mapExpenseMonthlyTotals,
	mapExpenseRecurrenceRow,
	mapExpenseRow,
	mapExpenseSummaryTotals,
} from "./expense-mappers";

describe("expenseName (66.4-22 review cycle 3: one name for every surface)", () => {
	it("is the description when there is one", () => {
		expect(
			expenseName({ description: "Roof repair", category: "repairs" }),
		).toBe("Roof repair");
	});

	it("is the category's label with no description", () => {
		expect(expenseName({ description: null, category: "property_tax" })).toBe(
			"Property tax",
		);
	});

	it("reads a blank description as none", () => {
		expect(expenseName({ description: "", category: "insurance" })).toBe(
			"Insurance",
		);
		expect(expenseName({ description: "   ", category: "insurance" })).toBe(
			"Insurance",
		);
	});
});

describe("expensePropertyName", () => {
	it("names a soft-deleted property as every report does", () => {
		expect(
			expensePropertyName({
				property_name: "Gamma Flats",
				property_status: "inactive",
			}),
		).toBe("Gamma Flats (deleted)");
	});

	it("is null with no property embed", () => {
		expect(
			expensePropertyName({ property_name: null, property_status: null }),
		).toBeNull();
	});
});

describe("expense frequency labels (one map)", () => {
	it("labels every frequency the database allows, in the schema's order", () => {
		expect(EXPENSE_FREQUENCY_OPTIONS.map((option) => option.value)).toEqual(
			expenseRecurrenceFrequencySchema.options,
		);
		expect(EXPENSE_FREQUENCY_OPTIONS.map((option) => option.label)).toEqual([
			"Monthly",
			"Quarterly",
			"Yearly",
		]);
		expect(Object.keys(EXPENSE_FREQUENCY_LABELS).sort()).toEqual(
			[...expenseRecurrenceFrequencySchema.options].sort(),
		);
	});
});

// 66.4-22 review cycle 5: the tax documents (and every get_expense_summary
// reader) narrow the RPC's Json with #lib/rpc-shape instead of casting it.
describe("mapExpenseSummaryTotals", () => {
	it("reads the total and labels each category", () => {
		expect(
			mapExpenseSummaryTotals({
				total_amount: 1250.5,
				categories: [
					{ category: "repairs", amount: 1000.5, percentage: 80 },
					{ category: "insurance", amount: "250", percentage: 20 },
				],
			}),
		).toEqual({
			total_amount: 1250.5,
			categories: [
				{ category: "Repairs", amount: 1000.5, percentage: 80 },
				{ category: "Insurance", amount: 250, percentage: 20 },
			],
		});
	});

	it("reads a null return or missing figures as an empty period", () => {
		expect(mapExpenseSummaryTotals(null)).toEqual({
			total_amount: 0,
			categories: [],
		});
		expect(mapExpenseSummaryTotals({})).toEqual({
			total_amount: 0,
			categories: [],
		});
	});

	it("throws on a return that is not an object, or categories that are not objects", () => {
		expect(() => mapExpenseSummaryTotals([])).toThrow(
			"Expected JSON object from RPC return; got array",
		);
		expect(() => mapExpenseSummaryTotals({ categories: {} })).toThrow(
			"Expected JSON array",
		);
		expect(() => mapExpenseSummaryTotals({ categories: ["repairs"] })).toThrow(
			"Expected JSON object",
		);
	});
});

// 66.4-22 review cycle 17: the dashboard, the financial analytics charts and
// the expense summary read the monthly series through this one mapper.
describe("mapExpenseMonthlyTotals", () => {
	it("reads each month as text and each amount as a number", () => {
		expect(
			mapExpenseMonthlyTotals({
				monthly_totals: [
					{ month: "2026-11", amount: "120.5" },
					{ month: "2026-12" },
				],
			}),
		).toEqual([
			{ month: "2026-11", amount: 120.5 },
			{ month: "2026-12", amount: 0 },
		]);
	});

	it("reads a null return or a missing series as none", () => {
		expect(mapExpenseMonthlyTotals(null)).toEqual([]);
		expect(mapExpenseMonthlyTotals(undefined)).toEqual([]);
		expect(mapExpenseMonthlyTotals({})).toEqual([]);
	});

	it("throws on a return that is not an object, or months that are not objects", () => {
		expect(() => mapExpenseMonthlyTotals([])).toThrow(
			"Expected JSON object from RPC return; got array",
		);
		expect(() => mapExpenseMonthlyTotals({ monthly_totals: {} })).toThrow(
			"Expected JSON array",
		);
		expect(() =>
			mapExpenseMonthlyTotals({ monthly_totals: ["2026-11"] }),
		).toThrow("Expected JSON object");
	});
});

// 66.4-22 review cycle 8: the amount is read by the shared `requireNumeric`
// (#lib/row-shape), which refuses a blank string; `Number("")` is 0, so a
// blank amount once mapped to $0.00.
describe("the expense mappers' amount", () => {
	const EXPENSE = {
		id: "00000000-0000-4000-8000-000000000001",
		description: null,
		expense_date: "2026-11-15",
		vendor_name: null,
		category: "repairs",
		property_id: "00000000-0000-4000-8000-000000000002",
		unit_id: null,
		maintenance_request_id: null,
		recurrence_id: null,
		split_id: null,
		status: "active",
		created_at: null,
		properties: { name: "Maple Court", status: "active" },
		units: null,
	};
	const RULE = {
		id: "00000000-0000-4000-8000-000000000003",
		property_id: "00000000-0000-4000-8000-000000000002",
		unit_id: null,
		category: "repairs",
		vendor_name: null,
		description: null,
		frequency: "monthly",
		start_date: "2026-11-01",
		end_date: null,
		next_due_date: "2026-12-01",
		active: true,
		created_at: "2026-11-01T00:00:00Z",
		updated_at: "2026-11-01T00:00:00Z",
		properties: { name: "Maple Court", status: "active" },
		units: null,
	};
	const MAPPERS = [
		[
			"mapExpenseRow",
			(amount: unknown) => mapExpenseRow({ ...EXPENSE, amount }).amount,
		],
		[
			"mapExpenseCardRow",
			(amount: unknown) => mapExpenseCardRow({ ...EXPENSE, amount }).amount,
		],
		[
			"mapExpenseRecurrenceRow",
			(amount: unknown) => mapExpenseRecurrenceRow({ ...RULE, amount }).amount,
		],
	] as const;

	it.each(MAPPERS)("%s reads a number or a numeric string", (_name, read) => {
		expect(read(1250.5)).toBe(1250.5);
		expect(read("89.50")).toBe(89.5);
	});

	it.each(MAPPERS)(
		"%s throws on a blank, whitespace, missing or non-numeric amount",
		(name, read) => {
			for (const amount of ["", "   ", null, undefined, "abc", Number.NaN]) {
				expect(() => read(amount)).toThrow(name);
			}
		},
	);
});
