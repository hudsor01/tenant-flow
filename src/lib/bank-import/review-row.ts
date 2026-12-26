/** A saved bank row to review, and how the suggestions read it (phase 66.7). */

export interface BankReviewRow {
	id: string;
	/** YYYY-MM-DD. */
	postedOn: string;
	/** Dollars, positive for money in and for money out. */
	amount: number;
	description: string;
	account: string;
}

/** A payment or expense is recorded on about the day the bank had it. */
export const RECORDED_WITHIN_DAYS = 7;

export const daysApart = (a: string, b: string) =>
	Math.abs(Date.parse(a) - Date.parse(b)) / 86_400_000;

export const wordsOf = (text: string) =>
	text
		.normalize("NFD")
		.replace(/\p{M}/gu, "")
		.toLowerCase()
		.split(/[^\p{L}]+/u)
		.filter((word) => word.length > 1);
