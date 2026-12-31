/**
 * What a bank deposit is suggested to have paid (phase 66.7, BANK-02): a
 * recorded payment before an unpaid charge, a named tenant before an amount,
 * and nothing when two leases fit equally.
 */

import { describe, expect, it } from "vitest";
import { rememberPayers } from "../remembered-payers";
import type { BankReviewRow } from "../review-row";
import {
	type MatchChoices,
	type OpenCharge,
	suggestDeposit,
	type UnmatchedPayment,
} from "../suggest-deposit";

const deposit = (over: Partial<BankReviewRow> = {}): BankReviewRow => ({
	id: "d",
	postedOn: "2026-12-03",
	amount: 1450,
	description: "MOBILE DEPOSIT",
	account: "Checking",
	...over,
});
const lease = (id: string, ...tenants: string[]) => ({
	id,
	property: "Oak",
	unit: id,
	tenants,
});
const charge = (
	id: string,
	leaseId: string,
	owed: number,
	dueDate = "2026-12-01",
): OpenCharge => ({
	id,
	leaseId,
	owed,
	dueDate,
	type: "rent",
	description: null,
});
const payment = (
	id: string,
	leaseId: string,
	amount: number,
	receivedDate = "2026-12-01",
): UnmatchedPayment => ({ id, leaseId, amount, receivedDate });
const JAMIE = lease("1", "Jamie Example");
const ALEX = lease("2", "Alex Sample");
const given = (over: Partial<MatchChoices>): MatchChoices => ({
	leases: [JAMIE, ALEX],
	charges: [],
	payments: [],
	payers: [],
	...over,
});
const paid = (leaseId: string, ...charges: Array<[string, number]>) => ({
	leaseIds: [leaseId],
	paymentIds: [],
	charges: charges.map(([chargeId, amount]) => ({ chargeId, amount })),
});

describe("suggestDeposit", () => {
	it("finds the one lease that owes the amount", () => {
		const charges = [charge("a", "1", 1450), charge("b", "2", 900)];
		expect(suggestDeposit(deposit(), given({ charges }))).toEqual(
			paid("1", ["a", 1450]),
		);
		expect(suggestDeposit(deposit({ amount: 901 }), given({ charges }))).toBe(
			"none",
		);
	});

	it("never chooses between two leases that owe the same", () => {
		const charges = [charge("a", "1", 1450), charge("b", "2", 1450)];
		expect(suggestDeposit(deposit(), given({ charges }))).toBe("several");
		for (const description of ["ZELLE FROM ALEX SAMPLE", "SAMPLE A ONLINE"])
			expect(
				suggestDeposit(deposit({ description }), given({ charges })),
			).toEqual(paid("2", ["b", 1450]));
	});

	it("takes a payment already recorded before an unpaid charge", () => {
		const charges = [charge("a", "2", 1450)];
		const at = (day: string) =>
			suggestDeposit(
				deposit(),
				given({ charges, payments: [payment("p", "1", 1450, day)] }),
			);
		const recorded = { leaseIds: ["1"], paymentIds: ["p"], charges: [] };
		expect(at("2026-11-26")).toEqual(recorded);
		expect(at("2026-12-10")).toEqual(recorded);
		expect(at("2026-11-25")).toEqual(paid("2", ["a", 1450]));
	});

	it("adds up one day's payments", () => {
		const payments = [
			payment("p", "1", 1400),
			payment("q", "1", 50),
			payment("r", "1", 50, "2026-12-02"),
		];
		expect(suggestDeposit(deposit(), given({ payments }))).toEqual({
			leaseIds: ["1"],
			paymentIds: ["p", "q"],
			charges: [],
		});
	});

	it("takes the one payment of the amount before a day that adds up to it", () => {
		const payments = [
			payment("p", "1", 1000, "2026-12-03"),
			payment("q", "1", 450, "2026-12-03"),
			payment("r", "1", 1450, "2026-12-01"),
		];
		expect(suggestDeposit(deposit(), given({ payments }))).toMatchObject({
			paymentIds: ["r"],
		});
	});

	it("puts a named tenant before another's matching amount", () => {
		const charges = [
			charge("new", "1", 1500),
			charge("old", "1", 100, "2026-11-01"),
			charge("b", "2", 1450),
		];
		const named = deposit({ description: "Zelle from JAMIE R. ÉXAMPLE" });
		expect(suggestDeposit(named, given({ charges }))).toEqual(
			paid("1", ["old", 100], ["new", 1350]),
		);
		// A last name alone is not enough to ignore the amount.
		expect(
			suggestDeposit(
				deposit({ description: "EXAMPLE CO" }),
				given({ charges }),
			),
		).toEqual(paid("2", ["b", 1450]));
		// Named, and nothing owed: not somebody else's rent.
		expect(suggestDeposit(named, given({ charges: charges.slice(2) }))).toBe(
			"none",
		);
	});

	it("leaves out what is more than the tenant owes", () => {
		expect(
			suggestDeposit(
				deposit({ amount: 2900, description: "JAMIE EXAMPLE" }),
				given({ charges: [charge("a", "1", 1450)] }),
			),
		).toEqual(paid("1", ["a", 1450]));
	});

	it("picks the month nearest the deposit, then a month's total, then all", () => {
		const two = [
			charge("nov", "1", 1450, "2026-11-01"),
			charge("dec", "1", 1450),
		];
		expect(suggestDeposit(deposit(), given({ charges: two }))).toEqual(
			paid("1", ["dec", 1450]),
		);
		expect(
			suggestDeposit(
				deposit({ postedOn: "2026-11-03" }),
				given({ charges: two }),
			),
		).toEqual(paid("1", ["nov", 1450]));
		expect(
			suggestDeposit(deposit({ amount: 2900 }), given({ charges: two })),
		).toEqual(paid("1", ["nov", 1450], ["dec", 1450]));
		const fee = [...two, charge("fee", "1", 50.1, "2026-12-07")];
		expect(
			suggestDeposit(deposit({ amount: 1500.1 }), given({ charges: fee })),
		).toEqual(paid("1", ["dec", 1450], ["fee", 50.1]));
	});

	it("needs two leases to disagree: the same tenant twice is still two", () => {
		const leases = [lease("1", "Jamie Example"), lease("2", "Jamie Example")];
		const description = "JAMIE EXAMPLE";
		const both = [charge("a", "1", 1000), charge("b", "2", 1000)];
		expect(
			suggestDeposit(deposit({ description }), {
				leases,
				charges: both,
				payments: [],
				payers: [],
			}),
		).toBe("several");
	});

	it("never gives an old deposit to rent that wasn't due yet", () => {
		const january = [charge("jan", "1", 1450, "2027-01-01")];
		const on = (postedOn: string, charges = january) =>
			suggestDeposit(deposit({ postedOn }), given({ charges }));
		expect(on("2026-11-03")).toBe("none");
		expect(on("2026-12-21")).toBe("none");
		// Paid a few days early, or late, it is that rent.
		expect(on("2026-12-22")).toEqual(paid("1", ["jan", 1450]));
		expect(on("2027-02-20")).toEqual(paid("1", ["jan", 1450]));
		// A named tenant's old deposit isn't part of it either.
		expect(
			suggestDeposit(
				deposit({
					postedOn: "2026-11-03",
					amount: 700,
					description: "JAMIE EXAMPLE",
				}),
				given({ charges: january }),
			),
		).toBe("none");
		// An opening balance already counts what came before its day.
		const opening = [{ ...january[0], type: "opening" } as OpenCharge];
		expect(on("2026-12-31", opening)).toBe("none");
		expect(on("2027-01-01", opening)).toEqual(paid("1", ["jan", 1450]));
	});

	describe("a payer matched before", () => {
		const PAT = "Zelle payment from PAT GUARDIAN Conf# x7k2m9";
		const learned = (...leaseIds: string[]) =>
			rememberPayers(
				leaseIds.map((leaseId) => ({
					id: `was-${leaseId}`,
					leaseId,
					description: "ZELLE FROM PAT GUARDIAN CONF# A1B2C3",
				})),
			);
		const suggest = (over: Partial<MatchChoices>, amount = 1450) =>
			suggestDeposit(deposit({ description: PAT, amount }), given(over));
		const same = [charge("a", "1", 1450), charge("b", "2", 1450)];

		it("settles which of two equal rents it was", () => {
			expect(suggest({ charges: same })).toBe("several");
			expect(suggest({ charges: same, payers: learned("2") })).toEqual(
				paid("2", ["b", 1450]),
			);
		});

		it("is suggested for part of the rent too", () => {
			expect(suggest({ charges: same }, 700)).toBe("none");
			expect(suggest({ charges: same, payers: learned("2") }, 700)).toEqual(
				paid("2", ["b", 700]),
			);
		});

		it("is not given somebody else's rent when their lease owes nothing", () => {
			const charges = same.slice(0, 1);
			expect(suggest({ charges })).toEqual(paid("1", ["a", 1450]));
			expect(suggest({ charges, payers: learned("2") })).toBe("none");
		});

		it("who pays for two leases is told apart by the amount", () => {
			const charges = [charge("a", "1", 1450), charge("b", "2", 900)];
			const payers = learned("1", "2");
			expect(suggest({ charges, payers }, 900)).toEqual(paid("2", ["b", 900]));
			expect(suggest({ charges: same, payers })).toBe("several");
		});

		it("leaves the choice when another lease owes exactly the deposit", () => {
			const charges = [charge("a", "1", 1450), charge("b", "2", 900)];
			const payers = learned("1");
			expect(suggest({ charges, payers }, 900)).toBe("several");
			expect(suggest({ charges, payers }, 800)).toEqual(paid("1", ["a", 800]));
			// The tenant's own name on the deposit says whose part it is.
			const leases = [lease("1", "Pat Guardian"), ALEX];
			expect(suggest({ leases, charges, payers }, 900)).toEqual(
				paid("1", ["a", 900]),
			);
		});

		it("leaves a tenant's exact rent on their new lease before the rest of an old one", () => {
			const leases = [lease("1", "Pat Guardian"), lease("2", "Pat Guardian")];
			const charges = [
				charge("old", "1", 50, "2026-06-01"),
				charge("new", "2", 1450),
			];
			expect(suggest({ leases, charges, payers: learned("1") })).toEqual(
				paid("2", ["new", 1450]),
			);
		});
	});
});
