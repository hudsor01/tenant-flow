/**
 * The month's settlement the rent roll's bulk Mark paid records (fix list P3
 * UX-2): the same month lines and balance as get_rent_roll, one receipt per
 * unpaid line, never more than a line owes.
 */
import { describe, expect, it } from "vitest";
import type { LedgerEntry } from "#lib/ledger/ledger-math";
import { settleMonth } from "#lib/ledger/month-receipts";

function charge(id: string, overrides: Partial<LedgerEntry> = {}): LedgerEntry {
	return {
		id,
		kind: "charge",
		type: "rent",
		amount: 1500,
		entryDate: "2026-12-01",
		dueDate: "2026-12-01",
		lateAfter: "2026-12-04",
		reversesId: null,
		chargeId: null,
		receiptsSum: 0,
		...overrides,
	};
}

describe("settleMonth", () => {
	it("settles the month's rent with one receipt for what is left on it", () => {
		expect(
			settleMonth([charge("rent", { receiptsSum: 400.5 })], "2026-12"),
		).toEqual({
			balance: 1099.5,
			receipts: [{ chargeId: "rent", amount: 1099.5 }],
		});
	});

	it("leaves out other months, the opening balance, voided pairs and receipts", () => {
		const entries = [
			charge("opening", { type: "opening", amount: 900 }),
			charge("november", { entryDate: "2026-11-01" }),
			charge("voided", { type: "late_fee", amount: 75 }),
			charge("void", { type: "late_fee", amount: -75, reversesId: "voided" }),
			charge("rent"),
			charge("paid-in", { kind: "receipt", type: "receipt", amount: 20 }),
		];
		expect(settleMonth(entries, "2026-12")).toEqual({
			balance: 1500,
			receipts: [{ chargeId: "rent", amount: 1500 }],
		});
	});

	it("pays an unpaid late fee on its own line, never as an overpaid rent", () => {
		const entries = [
			charge("rent"),
			charge("fee", { type: "late_fee", amount: 75, entryDate: "2026-12-06" }),
		];
		expect(settleMonth(entries, "2026-12")).toEqual({
			balance: 1575,
			receipts: [
				{ chargeId: "rent", amount: 1500 },
				{ chargeId: "fee", amount: 75 },
			],
		});
	});

	it("takes a credit off what is recorded, so the receipts add up to the balance", () => {
		const entries = [
			charge("rent"),
			charge("credit", { type: "credit", amount: -200 }),
		];
		expect(settleMonth(entries, "2026-12")).toEqual({
			balance: 1300,
			receipts: [{ chargeId: "rent", amount: 1300 }],
		});
	});

	it("has nothing to record for a paid or an uncharged month", () => {
		expect(
			settleMonth([charge("rent", { receiptsSum: 1500 })], "2026-12").receipts,
		).toEqual([]);
		expect(settleMonth([charge("rent")], "2026-10").receipts).toEqual([]);
	});
});
