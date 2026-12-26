/**
 * What a bank withdrawal most likely was (phase 66.7, BANK-02). A suggestion
 * only: the owner confirms it or chooses for themselves.
 *
 * - An expense already recorded comes first, so the same cost is not counted
 *   twice. Two that fit equally well are never chosen between.
 * - Then the category and property last used for the payee, known by what the
 *   bank said last time or by the payee's name in the description.
 * - A new payee starts blank.
 */

import type { ExpenseCategory } from "../../../supabase/functions/_shared/expense-categories";
import {
	type BankReviewRow,
	daysApart,
	RECORDED_WITHIN_DAYS,
	wordsOf,
} from "./review-row";

export interface RecordedExpense {
	id: string;
	amount: number;
	/** YYYY-MM-DD. */
	expenseDate: string;
	category: ExpenseCategory;
	payee: string | null;
	property: string;
	unit: string | null;
}

/** How a payee's last expense was recorded. */
export interface PayeeHistory {
	/** The bank's description of it, when it was matched to a withdrawal. */
	said: string | null;
	payee: string | null;
	category: ExpenseCategory;
	propertyId: string;
	property: string;
	unitId: string | null;
	unit: string | null;
}

export interface ExpenseChoices {
	expenses: readonly RecordedExpense[];
	/** The latest first. */
	history: readonly PayeeHistory[];
}

/** The expense to offer, or why there is none. */
export type WithdrawalSuggestion =
	| { kind: "recorded"; expense: RecordedExpense }
	| { kind: "payee"; last: PayeeHistory }
	| "several"
	| "none";

/** Words that say how money left the account, not who it went to. */
const HOW_IT_WAS_PAID = new Set(
	"ach atm bill card check checkcard cash credit debit ebill electronic external id online payment payments pmt pos ppd purchase recurring ref tel to transaction transfer visa web withdrawal withdrwl zelle venmo".split(
		" ",
	),
);
/** A payee named by less than this is too often part of something else. */
const SHORTEST_PAYEE = 3;

/** The parts of a description that name the payee: no numbers, no jargon. */
const payeeParts = (description: string) =>
	description.split(/\s+/).filter((part) => {
		const words = wordsOf(part);
		return (
			!/\d/.test(part) &&
			words.length > 0 &&
			!words.every(
				(word) => HOW_IT_WAS_PAID.has(word) || word.startsWith("autop"),
			)
		);
	});

const payeeKey = (description: string) =>
	wordsOf(payeeParts(description).join(" ")).join(" ");

/** A payee to start from: "HOME DEPOT #1234" is "Home Depot". */
export const payeeFrom = (description: string) =>
	payeeParts(description)
		.map((part) =>
			part.length > 3 && part === part.toUpperCase()
				? part.charAt(0) + part.slice(1).toLowerCase()
				: part,
		)
		.join(" ")
		.slice(0, 100)
		.trim();

/** Whether every word of the payee's name is in the description. */
function names(words: ReadonlySet<string>, payee: string | null): boolean {
	const name = wordsOf(payee ?? "");
	return (
		name.some((word) => word.length >= SHORTEST_PAYEE) &&
		name.every((word) => words.has(word))
	);
}

function alreadyRecorded(
	withdrawal: BankReviewRow,
	expenses: readonly RecordedExpense[],
	words: ReadonlySet<string>,
): RecordedExpense | "several" | null {
	const away = ({ expenseDate }: RecordedExpense) =>
		daysApart(expenseDate, withdrawal.postedOn);
	const fits = expenses.filter(
		(expense) =>
			expense.amount === withdrawal.amount &&
			away(expense) <= RECORDED_WITHIN_DAYS,
	);
	const named = fits.filter(({ payee }) => names(words, payee));
	const pool = named.length > 0 ? named : fits;
	const nearest = Math.min(...pool.map(away));
	const top = pool.filter((expense) => away(expense) === nearest);
	if (top.length > 1) return "several";
	return top[0] ?? null;
}

export function suggestWithdrawal(
	withdrawal: BankReviewRow,
	{ expenses, history }: ExpenseChoices,
): WithdrawalSuggestion {
	const words = new Set(wordsOf(withdrawal.description));
	const expense = alreadyRecorded(withdrawal, expenses, words);
	if (expense === "several") return "several";
	if (expense) return { kind: "recorded", expense };

	const key = payeeKey(withdrawal.description);
	if (key === "") return "none";
	const last =
		history.find(({ said }) => said !== null && payeeKey(said) === key) ??
		history
			.filter(({ payee }) => names(words, payee))
			// The fuller name, "Oak Street Plumbing" over "Oak". Ties keep the latest.
			.sort(
				(a, b) => wordsOf(b.payee ?? "").length - wordsOf(a.payee ?? "").length,
			)[0];
	return last ? { kind: "payee", last } : "none";
}
