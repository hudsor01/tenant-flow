/**
 * What a month still owes on a lease's ledger, and the receipts that settle
 * it (fix list P3 UX-2): the rent roll's bulk "Mark paid".
 *
 * The month's lines are `get_rent_roll`'s own (`month_line`): every charge due
 * in the month that is not an opening balance and not half of a voided pair.
 * Their amounts less their receipts are the roll's month balance, so the two
 * agree to the cent on the same ledger.
 *
 * A receipt always names one charge (D-02). The usual month has one line, its
 * rent, and takes one receipt. A month that also carries an unpaid late fee
 * takes one receipt per unpaid line, oldest first: put against the rent alone,
 * the payment would overpay it and leave the fee unpaid and late. A credit in
 * the month lowers what is owed, so the receipts add up to the balance and
 * never pay a line beyond what it owes.
 */

import {
	CENT_TOLERANCE,
	type LedgerEntry,
	toLedgerScale,
	voidedEntryIds,
} from "./ledger-math";

export interface MonthSettlement {
	/** What the month's lines still owe, in dollars; the roll's month balance. */
	balance: number;
	/** The receipts that settle `balance`; empty when nothing is owed. */
	receipts: ReadonlyArray<{ chargeId: string; amount: number }>;
}

/** The settlement of `month` (`YYYY-MM`) on one lease's ledger entries. */
export function settleMonth(
	entries: readonly LedgerEntry[],
	month: string,
): MonthSettlement {
	const voided = voidedEntryIds(entries);
	const lines = entries.filter(
		(entry) =>
			entry.kind === "charge" &&
			entry.type !== "opening" &&
			!voided.has(entry.id) &&
			entry.entryDate.slice(0, 7) === month,
	);
	const balance = toLedgerScale(
		lines.reduce((sum, line) => sum + line.amount - line.receiptsSum, 0),
	);

	const receipts: Array<{ chargeId: string; amount: number }> = [];
	let left = balance;
	for (const line of lines) {
		const owed = toLedgerScale(line.amount - line.receiptsSum);
		const amount = Math.min(owed, left);
		if (amount <= CENT_TOLERANCE) continue;
		receipts.push({ chargeId: line.id, amount });
		left = toLedgerScale(left - amount);
	}
	return { balance, receipts };
}
