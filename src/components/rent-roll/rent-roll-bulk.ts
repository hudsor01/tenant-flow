/**
 * Which of the roll's leases the bulk actions act on (fix list P3 UX-2,
 * UX-3). No JSX: the page, the table and the bulk bar read the same rule.
 */
import type { LeaseMonthBalance } from "#hooks/api/query-keys/rent-ledger-bulk-mutation-options";
import type {
	RentRoll,
	RentRollRow,
	UpcomingLedger,
} from "#hooks/api/query-keys/rent-roll-keys";
import { CENT_TOLERANCE, toLedgerScale } from "#lib/ledger/ledger-math";

/**
 * What Mark paid would record for a row: its lease and month balance. Null
 * when it can't be marked paid: vacant, not tracked, no charge this month, or
 * nothing unpaid. An earlier balance alone does not make a row payable.
 */
export function payableLease(row: RentRollRow): LeaseMonthBalance | null {
	if (
		row.leaseId === null ||
		row.hasMonthCharge !== true ||
		row.monthBalance === null ||
		row.monthBalance <= CENT_TOLERANCE
	) {
		return null;
	}
	return { leaseId: row.leaseId, balance: row.monthBalance };
}

/** Every lease Mark paid can act on, in the roll's order. */
export function payableLeases(roll: RentRoll): LeaseMonthBalance[] {
	return roll.properties.flatMap((property) =>
		property.rows.flatMap((row) => payableLease(row) ?? []),
	);
}

/**
 * Every lease on the roll with no ledger at all. The roll also reads a lease
 * as untracked when its ledger starts after the month; those are in
 * `upcomingLedgers` and left out, as the owner already chose their start.
 */
export function untrackedLeaseIds(
	roll: RentRoll,
	upcomingLedgers: readonly UpcomingLedger[],
): string[] {
	const upcoming = new Set(upcomingLedgers.map(({ leaseId }) => leaseId));
	return roll.properties.flatMap((property) =>
		property.rows.flatMap((row) =>
			row.tracked === false &&
			row.leaseId !== null &&
			!upcoming.has(row.leaseId)
				? [row.leaseId]
				: [],
		),
	);
}

/** What the leases owe together, in dollars: the sum Mark paid would record. */
export function balanceTotal(leases: readonly LeaseMonthBalance[]): number {
	return toLedgerScale(leases.reduce((sum, lease) => sum + lease.balance, 0));
}
