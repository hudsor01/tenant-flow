/** One cell of a bank's CSV export, read exactly or not at all (BANK-01). */

import { formatLocalYmd } from "#lib/formatters/date";

const US_DATE = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4}|\d{2})$/;
const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
/** Whole or grouped dollars, with cents or without: 1250, 1,250.00, .75. */
const DOLLARS = /^(?:(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,2})?|\.\d{1,2})$/;
/** What `numeric(10,2)` holds. */
const MAX_AMOUNT = 99_999_999.99;

/** A US or ISO calendar date as `YYYY-MM-DD`; null for anything else. */
export function readBankDate(cell: string): string | null {
	const text = cell.trim();
	const us = US_DATE.exec(text);
	const iso = ISO_DATE.exec(text);
	const [year, month, day] = us
		? [us[3], us[1], us[2]]
		: iso
			? [iso[1], iso[2], iso[3]]
			: [];
	if (!year || !month || !day) return null;
	const fullYear = year.length === 2 ? 2000 + Number(year) : Number(year);
	const date = new Date(fullYear, Number(month) - 1, Number(day));
	// Feb 30 rolls over to March, so the parts are compared.
	return date.getMonth() === Number(month) - 1 && date.getDate() === Number(day)
		? formatLocalYmd(date)
		: null;
}

/**
 * Dollars with their sign; null for anything else. Money out is written as
 * -5.00, 5.00-, (5.00) or $-5.00, depending on the bank.
 */
export function readAmount(cell: string): number | null {
	let text = cell.trim().replace(/\u2212/g, "-");
	const bracketed = /^\((.*)\)$/.exec(text);
	if (bracketed) text = `-${bracketed[1]}`;
	const sign = /^([+-]?)\s*\$?\s*([+-]?)\s*([\d.,]+)\s*(-?)$/.exec(text);
	if (!sign) return null;
	const [, before = "", after = "", digits = "", trailing = ""] = sign;
	const marks = [before, after, trailing].filter((mark) => mark !== "");
	if (marks.length > 1 || !DOLLARS.test(digits)) return null;
	const amount = Number(digits.replace(/,/g, ""));
	if (amount > MAX_AMOUNT) return null;
	return marks[0] === "-" && amount !== 0 ? -amount : amount;
}

/**
 * A description as it is shown and later kept: single-spaced, with account
 * and card numbers cut to their last four digits.
 */
export function cleanDescription(cell: string): string {
	return cell
		.trim()
		.replace(/\s+/g, " ")
		.replace(/\d{4}(?:[ -]\d{4}){2}[ -](\d{4})\b/g, "x$1")
		.replace(/\d{4,}(\d{4})/g, "x$1");
}
