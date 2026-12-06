import { describe, expect, it } from "vitest";
import {
	EXPENSE_FREQUENCY_LABELS,
	EXPENSE_FREQUENCY_OPTIONS,
} from "#components/expenses/expense-frequency-options";
import { expenseRecurrenceFrequencySchema } from "#lib/validation/expenses";
import { expenseName, expensePropertyName } from "./expense-mappers";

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
