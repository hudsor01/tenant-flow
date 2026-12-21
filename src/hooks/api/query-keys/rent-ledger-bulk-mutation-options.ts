/**
 * The rent roll's bulk ledger writes (fix list P3 UX-2, UX-3): one receipt
 * run over the selected leases, and one start of every untracked lease.
 *
 * Each run is the single action's own write (`recordReceipt`,
 * `startTracking`), one lease at a time: a lease that fails is counted and
 * the rest go on, and the caller reports both counts.
 *
 * MONEY (D-00): dollars. APPEND-ONLY (D-06): receipts and charges are only
 * ever added.
 */

import { mutationOptions } from "@tanstack/react-query";
import { createLogger } from "#lib/frontend-logger";
import { CENT_TOLERANCE } from "#lib/ledger/ledger-math";
import { settleMonth } from "#lib/ledger/month-receipts";
import { mutationKeys } from "../mutation-keys";
import { fetchLedgerEntries } from "./rent-ledger-keys";
import { recordReceipt, startTracking } from "./rent-ledger-mutation-options";

const logger = createLogger({ component: "RentLedgerBulk" });

/** A lease and the month balance the owner was shown, in dollars. */
export interface LeaseMonthBalance {
	leaseId: string;
	balance: number;
}

export interface MarkMonthPaidInput {
	/** The roll's month, `YYYY-MM`. */
	month: string;
	leases: readonly LeaseMonthBalance[];
	/** `YYYY-MM-DD`. */
	receivedDate: string;
	method: string;
}

export interface StartTrackingBulkInput {
	leaseIds: readonly string[];
	/** `YYYY-MM-DD`. */
	startDate: string;
}

/** How many leases a bulk run changed, and how many it could not. */
export interface BulkLedgerResult {
	done: number;
	failed: number;
}

/** Runs `write` for each item in turn, counting instead of stopping. */
async function runInTurn<T>(
	items: readonly T[],
	write: (item: T) => Promise<boolean>,
): Promise<BulkLedgerResult> {
	const result: BulkLedgerResult = { done: 0, failed: 0 };
	for (const item of items) {
		let done = false;
		try {
			done = await write(item);
		} catch (error) {
			logger.warn("One lease of a bulk ledger run failed", {
				error: error instanceof Error ? error.message : String(error),
			});
		}
		if (done) result.done += 1;
		else result.failed += 1;
	}
	return result;
}

export const rentLedgerBulkMutations = {
	/**
	 * Records what each lease still owes for the month. The receipts name
	 * charges, which the roll does not carry, so each lease's ledger is read
	 * just before its write; one whose balance is no longer the amount the
	 * owner confirmed (paid in another tab) is left alone and counted as not
	 * done, never paid twice.
	 */
	markMonthPaid: () =>
		mutationOptions<BulkLedgerResult, Error, MarkMonthPaidInput>({
			mutationKey: mutationKeys.rentLedger.markMonthPaidBulk,
			mutationFn: ({ month, leases, receivedDate, method }) =>
				runInTurn(leases, async ({ leaseId, balance }) => {
					const due = settleMonth(await fetchLedgerEntries(leaseId), month);
					if (
						due.receipts.length === 0 ||
						Math.abs(due.balance - balance) > CENT_TOLERANCE
					) {
						return false;
					}
					for (const { chargeId, amount } of due.receipts) {
						await recordReceipt({
							leaseId,
							chargeId,
							amount,
							method,
							receivedDate,
						});
					}
					return true;
				}),
		}),

	/**
	 * Starts each lease's ledger from one date with an opening balance of $0
	 * and neither of the per-lease dialog's two questions answered.
	 */
	startTracking: () =>
		mutationOptions<BulkLedgerResult, Error, StartTrackingBulkInput>({
			mutationKey: mutationKeys.rentLedger.startTrackingBulk,
			mutationFn: ({ leaseIds, startDate }) =>
				runInTurn(leaseIds, async (leaseId) => {
					await startTracking({ leaseId, startDate, openingBalance: 0 });
					return true;
				}),
		}),
};
