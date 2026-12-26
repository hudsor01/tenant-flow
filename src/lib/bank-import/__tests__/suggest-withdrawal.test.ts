/**
 * What a bank withdrawal is suggested to have been (phase 66.7, BANK-02): a
 * recorded expense before a new one, the payee's last category and property,
 * and nothing for a payee never seen.
 */

import { describe, expect, it } from "vitest";
import type { BankReviewRow } from "../review-row";
import {
	type PayeeHistory,
	payeeFrom,
	type RecordedExpense,
	suggestWithdrawal,
} from "../suggest-withdrawal";

const withdrawal = (description: string, amount = 60): BankReviewRow => ({
	id: "w",
	postedOn: "2026-12-10",
	amount,
	description,
	account: "Checking",
});
const expense = (
	id: string,
	expenseDate: string,
	payee: string | null = null,
	amount = 60,
): RecordedExpense => ({
	id,
	expenseDate,
	payee,
	amount,
	category: "repairs",
	property: "Oak",
	unit: null,
});
const last = (
	payee: string | null,
	said: string | null = null,
	propertyId = "oak",
): PayeeHistory => ({
	said,
	payee,
	propertyId,
	category: "supplies",
	property: propertyId,
	unitId: null,
	unit: null,
});
const suggest = (
	row: BankReviewRow,
	expenses: RecordedExpense[],
	history: PayeeHistory[] = [],
) => suggestWithdrawal(row, { expenses, history });

describe("suggestWithdrawal", () => {
	it("offers an expense already recorded before a new one", () => {
		const found = expense("a", "2026-12-03");
		expect(
			suggest(withdrawal("HOME DEPOT"), [found], [last("Home Depot")]),
		).toEqual({ kind: "recorded", expense: found });
	});

	it("needs the same amount within a week", () => {
		const row = withdrawal("SHOP");
		expect(suggest(row, [expense("a", "2026-12-02")])).toBe("none");
		expect(suggest(row, [expense("a", "2026-12-18")])).toBe("none");
		expect(suggest(row, [expense("a", "2026-12-10", null, 60.01)])).toBe(
			"none",
		);
	});

	it("takes the named payee, then the nearest day, and never guesses a tie", () => {
		const near = expense("near", "2026-12-09", "City Water");
		const far = expense("far", "2026-12-05", "Home Depot");
		expect(suggest(withdrawal("HOME DEPOT 12"), [near, far])).toMatchObject({
			expense: { id: "far" },
		});
		expect(suggest(withdrawal("SHOP"), [far, near])).toMatchObject({
			expense: { id: "near" },
		});
		expect(
			suggest(withdrawal("SHOP"), [near, expense("b", "2026-12-11")]),
		).toBe("several");
	});

	it("repeats the last time the bank said the same, whatever the numbers", () => {
		const history = [
			last("Water Co", "ACH DEBIT CITY WATER 0091", "elm"),
			last("Water Co", "CITY WATER 0088", "oak"),
		];
		expect(
			suggest(withdrawal("City Water 0112 POS"), [], history),
		).toMatchObject({ kind: "payee", last: { propertyId: "elm" } });
	});

	it("knows a payee by name, the fuller name first, then the latest", () => {
		const row = withdrawal("CHECKCARD ACE OAK HARDWARE AUSTIN");
		expect(
			suggest(row, [], [last("Ace"), last("Ace Hardware", null, "elm")]),
		).toMatchObject({ last: { payee: "Ace Hardware" } });
		expect(
			suggest(
				row,
				[],
				[last("Ace Hardware", null, "elm"), last("ACE hardware")],
			),
		).toMatchObject({ last: { propertyId: "elm" } });
		expect(suggest(row, [], [last("Ace Plumbing")])).toBe("none");
		expect(suggest(withdrawal("AB CD"), [], [last("AB")])).toBe("none");
		expect(suggest(row, [], [last(null)])).toBe("none");
	});

	it("never takes one check or transfer for another", () => {
		for (const said of ["CHECK 1041", "ONLINE TRANSFER 5", "ATM WITHDRAWAL"])
			expect(suggest(withdrawal(said), [], [last("Roofer", said)])).toBe(
				"none",
			);
		expect(
			suggest(
				withdrawal("ZELLE TO ALEX SAMPLE"),
				[],
				[last("Jamie", "ZELLE TO JAMIE EXAMPLE")],
			),
		).toBe("none");
	});
});

describe("payeeFrom", () => {
	it.each([
		["POS PURCHASE HOME DEPOT #1234 TX", "Home Depot TX"],
		["ABC Plumbing LLC", "ABC Plumbing LLC"],
		["CITY WATER AUTOPMT", "City Water"],
		["CITY WATER WEB98QXZ", "City Water"],
		["CHECK 1041", ""],
		["", ""],
		["X".repeat(150), `X${"x".repeat(99)}`],
	])("reads %j as %j", (said, payee) => {
		expect(payeeFrom(said)).toBe(payee);
	});
});
