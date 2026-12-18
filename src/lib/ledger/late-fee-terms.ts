import { formatLeaseMoney } from "#lib/utils/currency";

/**
 * A lease's late fee in words (66.5 D-27): "$50 after a 3-day grace period",
 * or "$50, no grace period". The fee applies once `grace_period_days` ends,
 * as the lease text and the ledger's late status have it; the legacy
 * `late_fee_days`, which nothing sets, is never read. The lease Terms tab and
 * the late rent notice share this wording.
 */
export function lateFeeTerms(amount: number, graceDays: number): string {
	const fee = formatLeaseMoney(amount);
	return graceDays > 0
		? `${fee} after a ${graceDays}-day grace period`
		: `${fee}, no grace period`;
}
