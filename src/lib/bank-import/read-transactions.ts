/**
 * A bank file's transactions, once its columns are known (BANK-01). A row is
 * read exactly or listed with what is wrong with it; none is dropped unsaid.
 */

import { cleanDescription, readAmount, readBankDate } from "./bank-cells";
import {
	type AmountColumns,
	type BankColumns,
	type BankTable,
	readDirection,
} from "./read-bank-file";

interface BankTransaction {
	/** The line of the file it came from. */
	line: number;
	/** `YYYY-MM-DD`. */
	date: string;
	description: string;
	/** Dollars: above zero for money in, below it for money out. */
	amount: number;
}

interface UnreadableRow {
	line: number;
	reason: string;
}

export interface BankTransactions {
	transactions: BankTransaction[];
	unreadable: UnreadableRow[];
	/** Rows that move no money, such as "Beginning balance". */
	noAmount: number;
	/** Totals in dollars, both above zero. */
	moneyIn: number;
	moneyOut: number;
	/** The first and last day, `YYYY-MM-DD`; null with no transactions. */
	from: string | null;
	to: string | null;
}

/** The row's amount, `none` when it moves no money, or what is wrong. */
function rowAmount(
	cells: readonly string[],
	columns: AmountColumns,
): number | "none" | { reason: string } {
	const cell = (index: number) => (cells[index] ?? "").trim();
	const unread = (index: number) => ({
		reason: `"${cell(index)}" is not an amount.`,
	});

	if (columns.kind === "split") {
		const out = cell(columns.moneyOut);
		const into = cell(columns.moneyIn);
		const outAmount = out === "" ? 0 : readAmount(out);
		const inAmount = into === "" ? 0 : readAmount(into);
		if (outAmount === null) return unread(columns.moneyOut);
		if (inAmount === null) return unread(columns.moneyIn);
		if (outAmount !== 0 && inAmount !== 0) {
			return { reason: "It has both money in and money out." };
		}
		// The column says the direction. Some banks sign it as well.
		if (outAmount !== 0) return -Math.abs(outAmount);
		return inAmount === 0 ? "none" : Math.abs(inAmount);
	}

	if (cell(columns.amount) === "") return "none";
	const amount = readAmount(cell(columns.amount));
	if (amount === null) return unread(columns.amount);
	if (amount === 0) return "none";
	if (columns.kind === "signed") return columns.flipped ? -amount : amount;
	const direction = readDirection(cell(columns.type));
	if (direction === null) {
		return { reason: `"${cell(columns.type)}" is not Debit or Credit.` };
	}
	return direction === "out" ? -Math.abs(amount) : Math.abs(amount);
}

export function readTransactions(
	table: BankTable,
	columns: BankColumns,
): BankTransactions {
	const transactions: BankTransaction[] = [];
	const unreadable: UnreadableRow[] = [];
	let noAmount = 0;
	// Cents, so a thousand rows add up exactly.
	let centsIn = 0;
	let centsOut = 0;

	for (const { line, cells } of table.lines) {
		const amount = rowAmount(cells, columns.amounts);
		if (amount === "none") {
			noAmount += 1;
			continue;
		}
		if (typeof amount === "object") {
			unreadable.push({ line, reason: amount.reason });
			continue;
		}
		const dateCell = (cells[columns.date] ?? "").trim();
		const date = readBankDate(dateCell);
		if (date === null) {
			unreadable.push({
				line,
				reason: dateCell
					? `"${dateCell}" is not a date.`
					: "It has an amount and no date.",
			});
			continue;
		}
		const cents = Math.round(amount * 100);
		if (cents > 0) centsIn += cents;
		else centsOut -= cents;
		transactions.push({
			line,
			date,
			description: cleanDescription(cells[columns.description] ?? ""),
			amount,
		});
	}

	const days = transactions.map((row) => row.date).sort();
	return {
		transactions,
		unreadable,
		noAmount,
		moneyIn: centsIn / 100,
		moneyOut: centsOut / 100,
		from: days[0] ?? null,
		to: days.at(-1) ?? null,
	};
}
