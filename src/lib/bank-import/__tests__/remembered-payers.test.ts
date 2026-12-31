/**
 * Who a deposit's payer is, read from what the bank wrote (REMEMBER-01): the
 * same next month whatever the reference numbers, and nobody when the bank
 * named nobody.
 */

import { describe, expect, it } from "vitest";
import { leasesPaidBefore, rememberPayers } from "../remembered-payers";

const matched = (id: string, leaseId: string, description: string) => ({
	id,
	leaseId,
	description,
});

/** The payer one deposit teaches. */
const payerOf = (description: string) =>
	rememberPayers([matched("1", "L1", description)])[0];

describe("the payer a deposit names", () => {
	it.each([
		["Zelle payment from PAT GUARDIAN Conf# x7k2m9", "Pat Guardian"],
		["ZELLE FROM PAT GUARDIAN ON 12/03 REF # PP0ABC1", "Pat Guardian"],
		["VENMO CASHOUT PPD ID: 5264681992 INDN:PAT GUARDIAN", "Pat Guardian"],
		["PAYPAL *PAT GUARDIAN DECEMBER RENT", "Pat Guardian"],
	])("reads %s", (description, name) => {
		expect(payerOf(description)).toMatchObject({ key: "pat guardian", name });
	});

	it("capitals both halves of a hyphenated name", () => {
		expect(payerOf("ZELLE FROM PAT SMITH-JONES 4471")?.name).toBe(
			"Pat Smith-Jones",
		);
	});

	it("keeps an agency's name whole", () => {
		expect(payerOf("ACH CREDIT SAMPLE HOUSING AUTHORITY 123456")?.name).toBe(
			"Sample Housing Authority",
		);
	});

	it.each([
		"MOBILE DEPOSIT",
		"ATM CASH DEPOSIT 0042",
		"PAYPAL TRANSFER PPD ID: 123",
		"Online transfer from CHK x4821",
		"Rent",
		"1020",
		"",
	])("names nobody in %j", (description) => {
		expect(payerOf(description)).toBeUndefined();
	});
});

describe("rememberPayers", () => {
	it("lists a payer once for each lease, with the deposits that taught it", () => {
		expect(
			rememberPayers([
				matched("3", "L1", "ZELLE FROM PAT GUARDIAN 77"),
				matched("2", "L1", "MOBILE DEPOSIT"),
				matched("1", "L1", "Zelle from Pat Guardian 12"),
				matched("1", "L2", "Zelle from Pat Guardian 12"),
				matched("0", "L2", "ALEX SAMPLE"),
			]),
		).toEqual([
			{
				key: "alex sample",
				name: "Alex Sample",
				leaseId: "L2",
				depositIds: ["0"],
			},
			{
				key: "pat guardian",
				name: "Pat Guardian",
				leaseId: "L1",
				depositIds: ["3", "1"],
			},
			{
				key: "pat guardian",
				name: "Pat Guardian",
				leaseId: "L2",
				depositIds: ["1"],
			},
		]);
	});
});

describe("leasesPaidBefore", () => {
	const payers = rememberPayers([matched("1", "L1", "FROM PAT GUARDIAN")]);
	it("needs the whole name, not part of it", () => {
		expect([...leasesPaidBefore("ZELLE PAT GUARDIAN 9", payers)]).toEqual([
			"L1",
		]);
		for (const other of ["PAT SAMPLE", "GUARDIAN INSURANCE", "MOBILE DEPOSIT"])
			expect(leasesPaidBefore(other, payers).size).toBe(0);
	});
});
