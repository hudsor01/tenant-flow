/**
 * The expense refusals' readers (66.4-22 review cycle 7): each refusal is
 * matched by its machine-readable signal (the 23505's index name, or the
 * 22023's HINT from M10), never by its English message, and its copy is the
 * form's own words with the hinted date formatted here.
 */
import { describe, expect, it } from "vitest";
import {
	RECURRENCE_DATE_TAKEN_MESSAGE,
	RECURRENCE_FIRST_DATE_CAP_MESSAGE,
	recurrenceEntryAfterLastDateMessage,
	recurrenceEntryDateMessage,
	recurrenceLastDateBeforeEntryMessage,
} from "../expense-messages";
import {
	EXPENSE_REFUSAL_HINTS,
	expenseDateRefusal,
	isExpenseDateRefusal,
	isRecurrenceLastDateRefusal,
	recurrenceLastDateRefusal,
} from "../expense-refusals";

function pgError(code: string, hint: string, message = "any words") {
	return { code, message, details: "", hint };
}

const DATE_TAKEN = {
	code: "23505",
	message:
		'duplicate key value violates unique constraint "expenses_recurrence_date_key"',
	details: "",
	hint: "",
};

describe("expenseDateRefusal", () => {
	it("reads a taken day from the unique index's name", () => {
		expect(expenseDateRefusal(DATE_TAKEN)).toEqual({
			reason: "date_taken",
			copy: RECURRENCE_DATE_TAKEN_MESSAGE,
		});
		expect(
			expenseDateRefusal({
				...DATE_TAKEN,
				message:
					'duplicate key value violates unique constraint "expenses_pkey"',
			}),
		).toBeNull();
	});

	it("reads the first-date cap from its hint, whatever the message", () => {
		expect(
			expenseDateRefusal(
				pgError("22023", EXPENSE_REFUSAL_HINTS.firstDateCap, "reworded"),
			),
		).toEqual({
			reason: "first_date_cap",
			copy: RECURRENCE_FIRST_DATE_CAP_MESSAGE,
		});
	});

	it.each([
		[
			EXPENSE_REFUSAL_HINTS.entryNotBeforeNextEntry,
			"2026-12-01",
			recurrenceEntryDateMessage("Dec 1, 2026"),
		],
		[
			EXPENSE_REFUSAL_HINTS.entryAfterLastDate,
			"2026-06-30",
			recurrenceEntryAfterLastDateMessage("Jun 30, 2026"),
		],
	])("reads %s with its date into the field's copy", (token, day, copy) => {
		expect(expenseDateRefusal(pgError("22023", `${token}:${day}`))).toEqual({
			reason: "entry_date_bound",
			copy,
		});
	});

	it.each([
		[
			"the right words with no hint",
			pgError("22023", "", recurrenceEntryDateMessage("Dec 1, 2026")),
		],
		[
			"another code",
			pgError(
				"23514",
				`${EXPENSE_REFUSAL_HINTS.entryAfterLastDate}:2026-06-30`,
			),
		],
		[
			"a date token with no date",
			pgError("22023", EXPENSE_REFUSAL_HINTS.entryNotBeforeNextEntry),
		],
		[
			"a date that is not YYYY-MM-DD",
			pgError(
				"22023",
				`${EXPENSE_REFUSAL_HINTS.entryAfterLastDate}:Jun 30, 2026`,
			),
		],
		[
			"a date that is no day",
			pgError(
				"22023",
				`${EXPENSE_REFUSAL_HINTS.entryAfterLastDate}:2026-13-45`,
			),
		],
		[
			"the create's other 22023",
			pgError("22023", EXPENSE_REFUSAL_HINTS.lastDateOrder),
		],
		[
			"the rule check's refusal",
			pgError(
				"22023",
				`${EXPENSE_REFUSAL_HINTS.lastDateBeforeEntry}:2026-11-30`,
			),
		],
		["an unknown token", pgError("22023", "expense_something_else:2026-11-30")],
		["a non-string hint", { code: "22023", message: "x", hint: 1 }],
		["a plain string", "22023"],
		["null", null],
	])("is null for %s", (_name, error) => {
		expect(expenseDateRefusal(error)).toBeNull();
		expect(isExpenseDateRefusal(error)).toBe(false);
	});

	it("isExpenseDateRefusal is true exactly when there is copy", () => {
		expect(isExpenseDateRefusal(DATE_TAKEN)).toBe(true);
		expect(
			isExpenseDateRefusal(
				pgError("22023", EXPENSE_REFUSAL_HINTS.firstDateCap),
			),
		).toBe(true);
	});
});

describe("a taken day", () => {
	it.each([
		[
			"another unique index",
			{
				...DATE_TAKEN,
				message:
					'duplicate key value violates unique constraint "units_property_unit_number_key"',
			},
		],
		["the index's name under another code", { ...DATE_TAKEN, code: "23514" }],
		["a non-string message", { ...DATE_TAKEN, message: 1 }],
		["a 23505 with no message", { code: "23505" }],
		["an Error with the index's name", new Error(DATE_TAKEN.message)],
		["the code alone", "23505"],
	])("needs the 23505 code and the index's name: not %s", (_name, error) => {
		expect(expenseDateRefusal(error)).toBeNull();
		expect(isExpenseDateRefusal(error)).toBe(false);
	});
});

describe("recurrenceLastDateRefusal", () => {
	it("reads the rule check's refusal with its date into the field's copy", () => {
		const error = pgError(
			"22023",
			`${EXPENSE_REFUSAL_HINTS.lastDateBeforeEntry}:2026-11-30`,
		);
		expect(recurrenceLastDateRefusal(error)).toBe(
			recurrenceLastDateBeforeEntryMessage("Nov 30, 2026"),
		);
		expect(isRecurrenceLastDateRefusal(error)).toBe(true);
	});

	it.each([
		[
			"the right words with no hint",
			pgError(
				"22023",
				"",
				recurrenceLastDateBeforeEntryMessage("Nov 30, 2026"),
			),
		],
		[
			"the token with no date",
			pgError("22023", EXPENSE_REFUSAL_HINTS.lastDateBeforeEntry),
		],
		[
			"an entry check's refusal",
			pgError(
				"22023",
				`${EXPENSE_REFUSAL_HINTS.entryAfterLastDate}:2026-11-30`,
			),
		],
		[
			"another code",
			pgError(
				"42501",
				`${EXPENSE_REFUSAL_HINTS.lastDateBeforeEntry}:2026-11-30`,
			),
		],
		["null", null],
	])("is null for %s", (_name, error) => {
		expect(recurrenceLastDateRefusal(error)).toBeNull();
		expect(isRecurrenceLastDateRefusal(error)).toBe(false);
	});
});
