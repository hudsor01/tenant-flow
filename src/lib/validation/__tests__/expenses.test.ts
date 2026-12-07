import { describe, expect, it } from "vitest";
import type { z } from "zod";
import {
	type ExpenseRecurrenceFormValues,
	type ExpenseRecurrenceUpdateValues,
	expenseFormSchema,
	expenseRecurrenceUpdateSchema,
	makeExpenseRecurrenceFormSchema,
	makeExpenseRecurrenceUpdateFormSchema,
	optionalText,
	recurrenceEntryDateBound,
} from "../expenses";

const PROPERTY_ID = "550e8400-e29b-41d4-a716-446655440000";
const UNIT_ID = "660e8400-e29b-41d4-a716-446655440000";

const VALID: z.input<typeof expenseFormSchema> = {
	amount: "1500.00",
	expense_date: "2026-12-01",
	property_id: PROPERTY_ID,
	unit_id: null,
	category: "mortgage_interest",
	vendor_name: "",
	description: "",
};

/** The messages a parse reports for one field path. */
function messagesAt(
	result: {
		success: boolean;
		error?: { issues: { path: PropertyKey[]; message: string }[] };
	},
	field: string,
): string[] {
	return (result.error?.issues ?? [])
		.filter((issue) => issue.path.join(".") === field)
		.map((issue) => issue.message);
}

describe("expenseFormSchema", () => {
	it("accepts a complete expense with the optional fields empty", () => {
		const result = expenseFormSchema.safeParse(VALID);
		expect(result.success).toBe(true);
		expect(result.data?.category).toBe("mortgage_interest");
	});

	it("accepts a unit, a payee and a description", () => {
		expect(
			expenseFormSchema.safeParse({
				...VALID,
				unit_id: UNIT_ID,
				vendor_name: "  Gate Co  ",
				description: "Monthly payment",
			}).data,
		).toMatchObject({ unit_id: UNIT_ID, vendor_name: "Gate Co" });
	});

	it.each([
		["", "Enter the amount"],
		["0", "Enter an amount greater than $0"],
		["12.345", "Enter dollars and cents, like 12.34"],
	])("rejects the amount %j with %j", (amount, message) => {
		expect(
			messagesAt(expenseFormSchema.safeParse({ ...VALID, amount }), "amount"),
		).toEqual([message]);
	});

	it("rejects a missing or malformed date", () => {
		for (const expense_date of ["", "2026-13-40", "12/01/2026"]) {
			expect(
				messagesAt(
					expenseFormSchema.safeParse({ ...VALID, expense_date }),
					"expense_date",
				),
			).toEqual(["Select the date of the expense"]);
		}
	});

	it("rejects a missing property", () => {
		expect(
			messagesAt(
				expenseFormSchema.safeParse({ ...VALID, property_id: "" }),
				"property_id",
			),
		).toEqual(["Choose a property"]);
	});

	it("rejects a category outside the list", () => {
		for (const category of ["mortgage", ""]) {
			expect(
				messagesAt(
					expenseFormSchema.safeParse({ ...VALID, category }),
					"category",
				),
			).toEqual(["Choose a category"]);
		}
	});

	it("rejects a payee over 100 and a description over 500 characters", () => {
		expect(
			messagesAt(
				expenseFormSchema.safeParse({ ...VALID, vendor_name: "a".repeat(101) }),
				"vendor_name",
			),
		).toEqual(["Keep the payee under 100 characters"]);
		expect(
			messagesAt(
				expenseFormSchema.safeParse({
					...VALID,
					description: "a".repeat(501),
				}),
				"description",
			),
		).toEqual(["Keep the description under 500 characters"]);
		expect(
			expenseFormSchema.safeParse({
				...VALID,
				vendor_name: "a".repeat(100),
				description: "a".repeat(500),
			}).success,
		).toBe(true);
	});
});

describe("optionalText", () => {
	it("maps an empty or blank value to null and trims the rest", () => {
		expect(optionalText("")).toBeNull();
		expect(optionalText("   ")).toBeNull();
		expect(optionalText("  Gate Co ")).toBe("Gate Co");
	});
});

// The earliest first date is `today` minus 12 months with the day clamped to
// the target month's last day, as Postgres's `date - interval '12 months'`
// (create_expense_recurrence's own cap) computes it.
describe("the recurring expense schema's 12-month bound", () => {
	const ruleOn = (expense_date: string) => ({
		...VALID,
		expense_date,
		frequency: "monthly",
		end_date: "",
	});

	it.each([
		["2028-02-29", "2027-02-28", "2027-02-27"],
		["2026-03-31", "2025-03-31", "2025-03-30"],
		["2026-12-03", "2025-12-03", "2025-12-02"],
		["2026-01-15", "2025-01-15", "2025-01-14"],
		["2024-02-29", "2023-02-28", "2023-02-27"],
	])("on %s the earliest first date is %s", (today, earliest, dayBefore) => {
		const schema = makeExpenseRecurrenceFormSchema(today);
		expect(schema.safeParse(ruleOn(earliest)).success).toBe(true);
		expect(
			messagesAt(schema.safeParse(ruleOn(dayBefore)), "expense_date"),
		).toEqual(["The first date can be at most 12 months ago."]);
	});

	it("refuses a malformed day", () => {
		expect(() => makeExpenseRecurrenceFormSchema("2026-02-30")).toThrow(
			RangeError,
		);
		expect(() => makeExpenseRecurrenceFormSchema("12/03/2026")).toThrow(
			RangeError,
		);
	});
});

describe("makeExpenseRecurrenceFormSchema", () => {
	const schema = makeExpenseRecurrenceFormSchema("2026-12-03");
	const RULE: ExpenseRecurrenceFormValues = {
		...VALID,
		expense_date: "2025-12-03",
		frequency: "monthly",
		end_date: "",
	};

	it("accepts a first date exactly 12 months ago and a future first date", () => {
		expect(schema.safeParse(RULE).success).toBe(true);
		expect(
			schema.safeParse({ ...RULE, expense_date: "2027-01-15" }).success,
		).toBe(true);
	});

	it("rejects a first date more than 12 months ago", () => {
		expect(
			messagesAt(
				schema.safeParse({ ...RULE, expense_date: "2025-12-02" }),
				"expense_date",
			),
		).toEqual(["The first date can be at most 12 months ago."]);
	});

	it("bounds a leap day by Postgres month arithmetic", () => {
		const leap = makeExpenseRecurrenceFormSchema("2028-02-29");
		expect(
			leap.safeParse({ ...RULE, expense_date: "2027-02-28" }).success,
		).toBe(true);
		expect(
			messagesAt(
				leap.safeParse({ ...RULE, expense_date: "2027-02-27" }),
				"expense_date",
			),
		).toEqual(["The first date can be at most 12 months ago."]);
	});

	it("requires a frequency of monthly, quarterly or yearly", () => {
		for (const frequency of ["monthly", "quarterly", "yearly"]) {
			expect(schema.safeParse({ ...RULE, frequency }).success).toBe(true);
		}
		for (const frequency of ["weekly", ""]) {
			expect(
				messagesAt(schema.safeParse({ ...RULE, frequency }), "frequency"),
			).toEqual(["Choose how often it repeats"]);
		}
	});

	it("accepts no last date, or one on or after the first date", () => {
		expect(schema.safeParse({ ...RULE, end_date: "2025-12-03" }).success).toBe(
			true,
		);
		expect(schema.safeParse({ ...RULE, end_date: "2027-06-30" }).success).toBe(
			true,
		);
	});

	it("rejects a last date before the first date, on the last date", () => {
		expect(
			messagesAt(
				schema.safeParse({ ...RULE, end_date: "2025-12-02" }),
				"end_date",
			),
		).toEqual(["The last date must be on or after the first date."]);
	});

	it("reports the date order while another field is still invalid", () => {
		const result = schema.safeParse({
			...RULE,
			category: "mortgage",
			expense_date: "2026-01-10",
			end_date: "2026-01-01",
		});
		expect(messagesAt(result, "category")).toEqual(["Choose a category"]);
		expect(messagesAt(result, "end_date")).toEqual([
			"The last date must be on or after the first date.",
		]);
	});

	it("rejects a malformed last date", () => {
		expect(
			messagesAt(
				schema.safeParse({ ...RULE, end_date: "2026-02-30" }),
				"end_date",
			),
		).toEqual(["Select the last date or leave it empty"]);
	});
});

describe("expenseRecurrenceUpdateSchema", () => {
	const UPDATE: ExpenseRecurrenceUpdateValues = {
		amount: "1600.00",
		category: "insurance",
		unit_id: null,
		vendor_name: "",
		description: "",
		end_date: "",
	};

	it("validates the editable columns only", () => {
		expect(Object.keys(expenseRecurrenceUpdateSchema.shape).sort()).toEqual([
			"amount",
			"category",
			"description",
			"end_date",
			"unit_id",
			"vendor_name",
		]);
		expect(expenseRecurrenceUpdateSchema.safeParse(UPDATE).success).toBe(true);
	});

	it("drops the fixed columns and applies the form's rules", () => {
		const parsed = expenseRecurrenceUpdateSchema.safeParse({
			...UPDATE,
			frequency: "weekly",
			expense_date: "",
		});
		expect(parsed.data).toEqual(UPDATE);
		expect(
			messagesAt(
				expenseRecurrenceUpdateSchema.safeParse({ ...UPDATE, amount: "0" }),
				"amount",
			),
		).toEqual(["Enter an amount greater than $0"]);
		expect(
			messagesAt(
				expenseRecurrenceUpdateSchema.safeParse({
					...UPDATE,
					category: "rent",
				}),
				"category",
			),
		).toEqual(["Choose a category"]);
	});
});

describe("makeExpenseRecurrenceUpdateFormSchema", () => {
	// A rule that has added no entry yet: its next date is its first.
	const schema = makeExpenseRecurrenceUpdateFormSchema({
		start_date: "2026-01-31",
		next_due_date: "2026-01-31",
		frequency: "monthly",
	});
	const UPDATE: ExpenseRecurrenceUpdateValues = {
		amount: "1450.00",
		category: "mortgage_interest",
		unit_id: null,
		vendor_name: "First Bank",
		description: "",
		end_date: "",
	};

	it("accepts no last date, or one on or after the rule's first date", () => {
		expect(schema.safeParse(UPDATE).success).toBe(true);
		expect(
			schema.safeParse({ ...UPDATE, end_date: "2026-01-31" }).success,
		).toBe(true);
		expect(
			schema.safeParse({ ...UPDATE, end_date: "2027-12-31" }).success,
		).toBe(true);
	});

	it("puts a last date before the first date on the last date", () => {
		expect(
			messagesAt(
				schema.safeParse({ ...UPDATE, end_date: "2026-01-30" }),
				"end_date",
			),
		).toEqual(["The last date must be on or after the first date."]);
	});

	it("still checks the last date while another field is invalid", () => {
		const result = schema.safeParse({
			...UPDATE,
			category: "",
			end_date: "2025-12-31",
		});
		expect(messagesAt(result, "category")).toEqual(["Choose a category"]);
		expect(messagesAt(result, "end_date")).toEqual([
			"The last date must be on or after the first date.",
		]);
	});

	it("reports a malformed last date once, as the update schema does", () => {
		expect(
			messagesAt(
				schema.safeParse({ ...UPDATE, end_date: "2026-02-30" }),
				"end_date",
			),
		).toEqual(["Select the last date or leave it empty"]);
	});
});

/**
 * 66.4-22 review cycle 3: an edit's last date before an entry the rule
 * already added left that entry counted past the rule's own last date.
 */
describe("the latest entry a rule has added (the edit's last-date floor)", () => {
	/** The edit schema's message for a last date long before any entry. */
	function floorMessage(
		rule: Parameters<typeof makeExpenseRecurrenceUpdateFormSchema>[0],
	): string[] {
		return messagesAt(
			makeExpenseRecurrenceUpdateFormSchema(rule).safeParse({
				amount: "10.00",
				category: "insurance",
				unit_id: null,
				vendor_name: "",
				description: "",
				end_date: "2000-01-01",
			}),
			"end_date",
		);
	}
	const after = (date: string) => [
		`The last date must be on or after ${date}, the date of the last entry already added.`,
	];

	it("is the first date while the rule has added nothing", () => {
		expect(
			floorMessage({
				start_date: "2026-03-15",
				next_due_date: "2026-03-15",
				frequency: "monthly",
			}),
		).toEqual(["The last date must be on or after the first date."]);
	});

	it("is the occurrence before the next date, clamped to the month's end", () => {
		expect(
			floorMessage({
				start_date: "2026-01-31",
				next_due_date: "2026-03-31",
				frequency: "monthly",
			}),
		).toEqual(after("Feb 28, 2026"));
		expect(
			floorMessage({
				start_date: "2026-01-31",
				next_due_date: "2026-12-31",
				frequency: "monthly",
			}),
		).toEqual(after("Nov 30, 2026"));
	});

	it("steps by the frequency, from the first date every time", () => {
		expect(
			floorMessage({
				start_date: "2025-11-30",
				next_due_date: "2026-05-30",
				frequency: "quarterly",
			}),
		).toEqual(after("Feb 28, 2026"));
		expect(
			floorMessage({
				start_date: "2024-02-29",
				next_due_date: "2026-02-28",
				frequency: "yearly",
			}),
		).toEqual(after("Feb 28, 2025"));
	});
});

describe("makeExpenseRecurrenceUpdateFormSchema, entries already added", () => {
	// Monthly from Jan 31; the next entry is Dec 31, so Nov 30 was the last.
	const schema = makeExpenseRecurrenceUpdateFormSchema({
		start_date: "2026-01-31",
		next_due_date: "2026-12-31",
		frequency: "monthly",
	});
	const UPDATE: ExpenseRecurrenceUpdateValues = {
		amount: "1450.00",
		category: "mortgage_interest",
		unit_id: null,
		vendor_name: "",
		description: "",
		end_date: "",
	};
	const MESSAGE =
		"The last date must be on or after Nov 30, 2026, the date of the last entry already added.";

	it("refuses a last date before the latest entry, on the last date", () => {
		expect(
			messagesAt(
				schema.safeParse({ ...UPDATE, end_date: "2026-11-29" }),
				"end_date",
			),
		).toEqual([MESSAGE]);
		expect(
			messagesAt(
				schema.safeParse({ ...UPDATE, end_date: "2026-01-31" }),
				"end_date",
			),
		).toEqual([MESSAGE]);
	});

	it("allows the latest entry's own date, today and later days", () => {
		for (const end_date of ["2026-11-30", "2026-12-05", "2026-12-31", ""]) {
			expect(schema.safeParse({ ...UPDATE, end_date }).success, end_date).toBe(
				true,
			);
		}
	});
});

// 66.4-22 review cycle 5 (M8): a rule's last date may not fall before the
// latest date of any of its entries either, a deleted or moved one included.
describe("makeExpenseRecurrenceUpdateFormSchema, the latest entry's date", () => {
	const RULE = {
		start_date: "2026-01-31",
		next_due_date: "2026-12-31",
		frequency: "monthly" as const,
	};
	const UPDATE: ExpenseRecurrenceUpdateValues = {
		amount: "1450.00",
		category: "mortgage_interest",
		unit_id: null,
		vendor_name: "",
		description: "",
		end_date: "2026-12-01",
	};
	const after = (date: string) => [
		`The last date must be on or after ${date}, the date of the last entry already added.`,
	];

	it("bounds the last date by an entry dated after the last occurrence added", () => {
		const schema = makeExpenseRecurrenceUpdateFormSchema(RULE, "2026-12-10");
		expect(messagesAt(schema.safeParse(UPDATE), "end_date")).toEqual(
			after("Dec 10, 2026"),
		);
		expect(
			schema.safeParse({ ...UPDATE, end_date: "2026-12-10" }).success,
		).toBe(true);
	});

	it("keeps the last occurrence added when the entries are all earlier", () => {
		const schema = makeExpenseRecurrenceUpdateFormSchema(RULE, "2026-06-30");
		expect(
			messagesAt(
				schema.safeParse({ ...UPDATE, end_date: "2026-11-29" }),
				"end_date",
			),
		).toEqual(after("Nov 30, 2026"));
	});

	it("bounds a rule that has added no occurrence by its entry", () => {
		const schema = makeExpenseRecurrenceUpdateFormSchema(
			{ ...RULE, next_due_date: RULE.start_date },
			"2026-02-10",
		);
		expect(
			messagesAt(
				schema.safeParse({ ...UPDATE, end_date: "2026-02-01" }),
				"end_date",
			),
		).toEqual(after("Feb 10, 2026"));
	});
});

// 66.4-22 review cycle 5 (M8): an entry of a recurring expense moved to
// another date stays before its running rule's next date, and on or before
// any rule's last date (_expense_entry_date_guard.sql).
describe("recurrenceEntryDateBound", () => {
	it("is the day before a running rule's next date", () => {
		expect(
			recurrenceEntryDateBound({
				active: true,
				end_date: null,
				next_due_date: "2026-12-15",
			}),
		).toEqual({
			latest: "2026-12-14",
			message:
				"The date must be before Dec 15, 2026, the date of the next entry this recurring expense adds.",
		});
		// Still running on its last date: the next date bounds it.
		expect(
			recurrenceEntryDateBound({
				active: true,
				end_date: "2027-01-31",
				next_due_date: "2027-01-01",
			})?.latest,
		).toBe("2026-12-31");
	});

	it("is the last date of a stopped or ended rule", () => {
		const message =
			"The date must be on or before Jun 30, 2026, the last date of this recurring expense.";
		expect(
			recurrenceEntryDateBound({
				active: false,
				end_date: "2026-06-30",
				next_due_date: "2026-05-15",
			}),
		).toEqual({ latest: "2026-06-30", message });
		expect(
			recurrenceEntryDateBound({
				active: true,
				end_date: "2026-06-30",
				next_due_date: "2026-07-15",
			}),
		).toEqual({ latest: "2026-06-30", message });
	});

	it("bounds nothing for a stopped rule with no last date", () => {
		expect(
			recurrenceEntryDateBound({
				active: false,
				end_date: null,
				next_due_date: "2026-05-15",
			}),
		).toBeNull();
	});
});
