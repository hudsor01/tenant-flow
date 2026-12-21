/**
 * The two questions the start-tracking dialog asks, as the database decides
 * them (pre-campaign fix list P1-2 and P1-10).
 *
 * `start_lease_ledger`
 * (20261221180000_ledger_first_charge_and_tracking_month.sql) is the
 * authority: it refuses what these rules refuse. This module mirrors it so
 * the dialog asks a question only when the answer can be recorded, and
 * `tracking-start.test.ts` runs the cases the SQL was exercised with.
 *
 * THE CHARGE RULE both questions come from: a month's rent is due on its
 * payment-day date (the month's last day when the month is shorter), and
 * `generate_lease_rent_charges` charges the month only when that date is on
 * or after both the tracking date and the lease start.
 *
 * - `trackingMonthRent` (P1-10): the tracking month's rent fell due before
 *   the tracking date, so it is never charged and an unpaid one sits in the
 *   balance the owner enters. Answering yes records it as that month's rent
 *   charge and takes it out of the opening balance.
 * - `proratedFirstMonth` (P1-2): the lease starts after its start month's
 *   payment-day date, so that month is never charged. The owner may add a
 *   prorated amount for it, due the day the lease starts.
 *
 * At most one applies to a lease and tracking date: the first needs the
 * month's payment-day date on or after the lease start, the second before it.
 *
 * Dates are `YYYY-MM-DD` calendar days and compare as text. MONEY: dollars;
 * the suggested amount is rounded to the cent with `toFixed`, never scaled.
 */

import type { Lease } from "#types/core";

/** The lease terms the charge rule reads. */
export type LedgerLeaseTerms = Pick<
	Lease,
	"start_date" | "end_date" | "rent_amount" | "payment_day" | "lease_status"
>;

/** The lease statuses `generate_lease_rent_charges` charges. */
const CHARGED_STATUSES: ReadonlySet<string> = new Set([
	"active",
	"ended",
	"expired",
	"terminated",
]);

const YMD = /^(\d{4})-(\d{2})-(\d{2})$/;

interface YearMonthDay {
	year: number;
	month: number;
	day: number;
}

function parseYmd(value: string): YearMonthDay | null {
	const match = YMD.exec(value);
	if (!match) return null;
	const year = Number(match[1]);
	const month = Number(match[2]);
	const day = Number(match[3]);
	if (month < 1 || month > 12 || day < 1) return null;
	if (day > daysInMonth(year, month)) return null;
	return { year, month, day };
}

function daysInMonth(year: number, month: number): number {
	return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function toYmd(year: number, month: number, day: number): string {
	const pad = (n: number) => String(n).padStart(2, "0");
	return `${String(year).padStart(4, "0")}-${pad(month)}-${pad(day)}`;
}

/** The month's rent due date: the payment day, or the last day if shorter. */
function paymentDayDate(
	year: number,
	month: number,
	paymentDay: number,
): string {
	return toYmd(year, month, Math.min(paymentDay, daysInMonth(year, month)));
}

function hasUsableTerms(lease: LedgerLeaseTerms): boolean {
	return (
		Number.isInteger(lease.payment_day) &&
		lease.payment_day >= 1 &&
		lease.rent_amount > 0 &&
		CHARGED_STATUSES.has(lease.lease_status)
	);
}

/** The tracking month's rent that can be moved out of the opening balance. */
export interface TrackingMonthRent {
	/** First day of the tracking month. */
	monthStart: string;
	/** The month's payment-day date: before the tracking date. */
	dueDate: string;
	rentAmount: number;
}

/**
 * The tracking month's rent, when it fell due before `trackingDate` and so
 * is never charged (P1-10); null when the month is charged on its own, or
 * the lease owes no rent for it.
 */
export function trackingMonthRent(
	lease: LedgerLeaseTerms,
	trackingDate: string,
): TrackingMonthRent | null {
	const tracking = parseYmd(trackingDate);
	if (!tracking || !parseYmd(lease.start_date) || !hasUsableTerms(lease)) {
		return null;
	}
	const monthStart = toYmd(tracking.year, tracking.month, 1);
	const dueDate = paymentDayDate(
		tracking.year,
		tracking.month,
		lease.payment_day,
	);
	// Due on or after the tracking date: the ledger charges it.
	if (!(dueDate < trackingDate)) return null;
	// Due before the lease began: there is no full month's rent to record.
	if (!(dueDate >= lease.start_date)) return null;
	if (lease.end_date !== null && !(lease.end_date >= monthStart)) return null;
	return { monthStart, dueDate, rentAmount: lease.rent_amount };
}

/**
 * Whether a balance can hold the month's rent. A smaller balance means part
 * of the month was paid before tracking began, and the ledger has no receipt
 * to hold that part.
 */
export function balanceCoversRent(
	openingBalance: number,
	rentAmount: number,
): boolean {
	return openingBalance >= rentAmount;
}

/** The lease's uncharged first month, and what a prorated charge would be. */
export interface ProratedFirstMonth {
	/** First day of the lease's start month. */
	monthStart: string;
	/** The day the lease starts: the prorated charge's due date. */
	dueDate: string;
	/** The month's last day. */
	monthEnd: string;
	/** Days from the lease start through the month's last day. */
	daysCharged: number;
	daysInMonth: number;
	/** `rent * daysCharged / daysInMonth`, to the cent. */
	suggestedAmount: number;
}

/**
 * First day of the lease's start month, when the ledger will never charge
 * that month: the lease starts on or after `trackingDate` and after the
 * month's payment-day date. Null when the month is charged in full, or when
 * the lease began before the tracking date (rent due then belongs in the
 * opening balance).
 */
export function unchargedFirstMonthStart(
	lease: LedgerLeaseTerms,
	trackingDate: string,
): string | null {
	const start = parseYmd(lease.start_date);
	if (!parseYmd(trackingDate) || !start || !hasUsableTerms(lease)) return null;
	if (!(lease.start_date >= trackingDate)) return null;
	const paymentDate = paymentDayDate(
		start.year,
		start.month,
		lease.payment_day,
	);
	// Due on or after the lease start: the ledger charges the month in full.
	if (!(paymentDate < lease.start_date)) return null;
	return toYmd(start.year, start.month, 1);
}

/**
 * The lease's uncharged first month (`unchargedFirstMonthStart`), when
 * tracking starts in that same month, so a prorated charge for it can be
 * added now (P1-2); null otherwise.
 */
export function proratedFirstMonth(
	lease: LedgerLeaseTerms,
	trackingDate: string,
): ProratedFirstMonth | null {
	const tracking = parseYmd(trackingDate);
	const start = parseYmd(lease.start_date);
	if (!tracking || !start) return null;
	if (unchargedFirstMonthStart(lease, trackingDate) === null) return null;
	if (tracking.year !== start.year || tracking.month !== start.month) {
		return null;
	}

	const monthDays = daysInMonth(start.year, start.month);
	const daysCharged = monthDays - start.day + 1;
	return {
		monthStart: toYmd(start.year, start.month, 1),
		dueDate: lease.start_date,
		monthEnd: toYmd(start.year, start.month, monthDays),
		daysCharged,
		daysInMonth: monthDays,
		suggestedAmount: Number(
			((lease.rent_amount * daysCharged) / monthDays).toFixed(2),
		),
	};
}

/** A prorated first-month amount the database accepts: above $0, at most the rent. */
export function isAllowedFirstMonthRent(
	amount: number,
	rentAmount: number,
): boolean {
	const cents = Number(amount.toFixed(2));
	return cents > 0 && cents <= rentAmount;
}
