/**
 * Whether enough of the month's leases have rent tracking on for the
 * Dashboard's collection rate to be graded (fix list P0-2).
 *
 * The rate is computed over tracked leases only, so with 1 of 6 leases
 * tracked a single tenant's payment would grade the whole portfolio
 * "Excellent" or "Poor". The tile grades only when at least 80% of the
 * month's leases (the Rent Roll's population for the month, counted by
 * get_rent_roll) are tracked, and says "Not enough data" otherwise.
 *
 * Integer math (`tracked * 5 >= leases * 4` is tracked / leases >= 80%):
 * the ledger paths take no hundredfold scaling (rent-ledger-money.test.ts).
 */
export function hasEnoughTrackedLeases(
	tracked: number,
	untracked: number,
): boolean {
	const leases = tracked + untracked;
	return leases > 0 && tracked * 5 >= leases * 4;
}
