/**
 * What a bank deposit most likely paid (phase 66.7, BANK-02). A suggestion
 * only: the owner confirms it or chooses for themselves.
 *
 * - The tenant whose first and last name are in the description comes before
 *   any amount; a last name alone only settles a tie.
 * - A payment already recorded comes before an unpaid charge, so the same
 *   money is not counted twice.
 * - Two leases that fit equally well are never chosen between.
 */

import { toLedgerScale } from "#lib/ledger/ledger-math";

export interface BankDeposit {
	id: string;
	/** YYYY-MM-DD. */
	postedOn: string;
	/** Dollars. */
	amount: number;
	description: string;
	account: string;
}

export interface MatchLease {
	id: string;
	property: string;
	unit: string | null;
	tenants: string[];
}

export interface OpenCharge {
	id: string;
	leaseId: string;
	type: string;
	description: string | null;
	/** YYYY-MM-DD. */
	dueDate: string;
	/** Dollars still unpaid. */
	owed: number;
}

export interface UnmatchedPayment {
	id: string;
	leaseId: string;
	amount: number;
	/** YYYY-MM-DD. */
	receivedDate: string;
}

export interface MatchChoices {
	leases: readonly MatchLease[];
	charges: readonly OpenCharge[];
	payments: readonly UnmatchedPayment[];
}

export interface DepositMatch {
	leaseIds: string[];
	paymentIds: string[];
	charges: Array<{ chargeId: string; amount: number }>;
}

/** The match to offer, or why there is none. */
export type Suggestion = DepositMatch | "several" | "none";

/** A payment is recorded on about the day the bank received it. */
const RECORDED_WITHIN_DAYS = 7;
/** A last name shorter than this is too often part of something else. */
const SHORTEST_LAST_NAME = 3;

const daysApart = (a: string, b: string) =>
	Math.abs(Date.parse(a) - Date.parse(b)) / 86_400_000;
const sum = (amounts: readonly number[]) =>
	toLedgerScale(amounts.reduce((total, amount) => total + amount, 0));
const wordsOf = (text: string) =>
	text
		.normalize("NFD")
		.replace(/\p{M}/gu, "")
		.toLowerCase()
		.split(/[^\p{L}]+/u)
		.filter((word) => word.length > 1);

/** 2: a tenant's first and last name are both there. 1: a last name is. */
function nameScore(words: ReadonlySet<string>, lease: MatchLease): number {
	const scores = lease.tenants.map((tenant) => {
		const name = wordsOf(tenant);
		const first = name[0];
		const last = name.at(-1);
		if (name.length < 2 || !first || !last || !words.has(last)) return 0;
		if (words.has(first)) return 2;
		return last.length >= SHORTEST_LAST_NAME ? 1 : 0;
	});
	return Math.max(0, ...scores);
}

/** The items nearest the deposit's day first. */
const nearest = <T>(
	items: readonly T[],
	day: string,
	of: (item: T) => string,
) => [...items].sort((a, b) => daysApart(of(a), day) - daysApart(of(b), day));

/** The lease's recorded payment, or one day's payments, of this amount. */
function recordedPayments(
	deposit: BankDeposit,
	payments: readonly UnmatchedPayment[],
): string[] | null {
	const close = nearest(
		payments,
		deposit.postedOn,
		(payment) => payment.receivedDate,
	).filter(
		({ receivedDate }) =>
			daysApart(receivedDate, deposit.postedOn) <= RECORDED_WITHIN_DAYS,
	);
	const single = close.find(({ amount }) => amount === deposit.amount);
	if (single) return [single.id];
	for (const { receivedDate } of close) {
		const day = close.filter((other) => other.receivedDate === receivedDate);
		if (sum(day.map(({ amount }) => amount)) === deposit.amount)
			return day.map(({ id }) => id);
	}
	return null;
}

/** The lease's charge, month of charges or whole balance of this amount. */
function chargesOwed(
	deposit: BankDeposit,
	charges: readonly OpenCharge[],
): readonly OpenCharge[] | null {
	const close = nearest(charges, deposit.postedOn, ({ dueDate }) => dueDate);
	const month = (charge: OpenCharge) => charge.dueDate.slice(0, 7);
	const sets = [
		...close.map((charge) => [charge]),
		...close.map((charge) =>
			charges.filter((other) => month(other) === month(charge)),
		),
		charges,
	];
	return (
		sets.find(
			(set) =>
				set.length > 0 && sum(set.map(({ owed }) => owed)) === deposit.amount,
		) ?? null
	);
}

/** Pays the oldest charges first, for as long as the deposit lasts. */
function oldestFirst(
	deposit: BankDeposit,
	charges: readonly OpenCharge[],
): DepositMatch["charges"] {
	let left = deposit.amount;
	const paid: DepositMatch["charges"] = [];
	for (const { id, owed } of [...charges].sort((a, b) =>
		a.dueDate.localeCompare(b.dueDate),
	)) {
		const amount = Math.min(owed, left);
		if (amount <= 0) break;
		paid.push({ chargeId: id, amount });
		left = toLedgerScale(left - amount);
	}
	return paid;
}

export function suggestDeposit(
	deposit: BankDeposit,
	{ leases, charges, payments }: MatchChoices,
): Suggestion {
	const words = new Set(wordsOf(deposit.description));
	const scored = leases.map((lease) => ({
		id: lease.id,
		score: nameScore(words, lease),
	}));
	const named = scored.filter(({ score }) => score === 2);
	const pool = named.length > 0 ? named : scored;

	/** The one lease that fits best, "several" when two do equally, or null. */
	const pick = (
		fit: (leaseId: string) => Omit<DepositMatch, "leaseIds"> | null,
	): Suggestion | null => {
		const fits = pool.flatMap(({ id, score }) => {
			const match = fit(id);
			return match ? [{ score, match: { leaseIds: [id], ...match } }] : [];
		});
		const best = Math.max(...fits.map(({ score }) => score));
		const top = fits.filter(({ score }) => score === best);
		if (top.length > 1) return "several";
		return top[0]?.match ?? null;
	};
	const owedBy = (leaseId: string) =>
		charges.filter((charge) => charge.leaseId === leaseId);

	return (
		pick((leaseId) => {
			const paymentIds = recordedPayments(
				deposit,
				payments.filter((payment) => payment.leaseId === leaseId),
			);
			return paymentIds && { paymentIds, charges: [] };
		}) ??
		pick((leaseId) => {
			const owed = chargesOwed(deposit, owedBy(leaseId));
			return (
				owed && {
					paymentIds: [],
					charges: owed.map((charge) => ({
						chargeId: charge.id,
						amount: charge.owed,
					})),
				}
			);
		}) ??
		(named.length > 0
			? pick((leaseId) => {
					const paid = oldestFirst(deposit, owedBy(leaseId));
					return paid.length > 0 ? { paymentIds: [], charges: paid } : null;
				})
			: null) ??
		"none"
	);
}
