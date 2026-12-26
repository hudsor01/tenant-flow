/**
 * Reads a bank's CSV export into a table and works out which column is which
 * (phase 66.7, BANK-01). Nothing leaves the browser here.
 *
 * Banks do not agree on a layout: Bank of America puts a summary above the
 * table, Wells Fargo has no column names, Capital One keeps the direction in a
 * column of its own and Citi keeps money out and money in apart. So the table
 * starts below the row that names a date and a description, or, where no row
 * does, with the rows around the first one holding both a date and an amount.
 */

import Papa from "papaparse";
import { cleanDescription, readAmount, readBankDate } from "./bank-cells";

const BANK_FILE_MAX_ROWS = 1000;

/** One row of the file, with the line it starts on there. */
interface BankLine {
	line: number;
	cells: string[];
}

export interface BankTable {
	/** Each column's name, or "Column 3" where the file has none. */
	columns: string[];
	lines: BankLine[];
}

/** How the file says money came in or went out. */
export type AmountColumns =
	/** One column, money out below zero (above it when `flipped`). */
	| { kind: "signed"; amount: number; flipped: boolean }
	/** A column for each direction. */
	| { kind: "split"; moneyOut: number; moneyIn: number }
	/** An amount, and a column that reads Debit or Credit. */
	| { kind: "typed"; amount: number; type: number };

export interface BankColumns {
	date: number;
	description: number;
	amounts: AmountColumns;
}

interface BankFile {
	table: BankTable;
	/** The bank whose layout this is, when it is one we know. */
	bank: string | null;
	/** The file's columns, or null when the owner has to choose them. */
	columns: BankColumns | null;
}

const normal = (name: string) =>
	name.trim().toLowerCase().replace(/\s+/g, " ").replace(/\.$/, "");

/**
 * The first columns of the exports we have seen, by bank. Checked 2026-12-25
 * against sample files in public import tools.
 */
const LAYOUTS: ReadonlyArray<{ bank: string; starts: string }> = [
	{ bank: "Chase", starts: "details,posting date,description,amount,type" },
	{
		bank: "Chase",
		starts: "transaction date,post date,description,category,type,amount",
	},
	{ bank: "Bank of America", starts: "date,description,amount,running bal" },
	{
		bank: "Capital One",
		starts:
			"account number,transaction description,transaction date,transaction type,transaction amount",
	},
	{
		bank: "Capital One",
		starts:
			"transaction date,posted date,card no,description,category,debit,credit",
	},
	{ bank: "Citi", starts: "status,date,description,debit,credit" },
];

/** Names a column goes by, the best match first. */
const NAMES = {
	date: [
		"posting date",
		"posted date",
		"post date",
		"date",
		"transaction date",
		"trans. date",
		"trans date",
	],
	description: [
		"description",
		"transaction description",
		"payee",
		"name",
		"memo",
		"details",
	],
	amount: ["amount", "transaction amount", "amount (usd)", "amount usd"],
	type: [
		"transaction type",
		"credit debit indicator",
		"credit/debit",
		"debit/credit",
		"type",
	],
	moneyOut: [
		"debit",
		"debits",
		"debit amount",
		"withdrawal",
		"withdrawals",
		"withdrawal amount",
		"money out",
	],
	moneyIn: [
		"credit",
		"credits",
		"credit amount",
		"deposit",
		"deposits",
		"deposit amount",
		"money in",
	],
} as const;

const filled = (line: BankLine) =>
	line.cells.filter((cell) => cell.trim() !== "").length;
const hasDate = (line: BankLine) =>
	line.cells.some((cell) => readBankDate(cell) !== null);
const hasAmount = (line: BankLine) =>
	line.cells.some((cell) => readAmount(cell) !== null);

/** Every cell of a column, without the blanks. */
export function columnValues(table: BankTable, column: number): string[] {
	return table.lines
		.map((line) => (line.cells[column] ?? "").trim())
		.filter((cell) => cell !== "");
}

/** "Debit" or "Credit" as a direction, or null for any other text. */
export function readDirection(cell: string): "out" | "in" | null {
	const word = normal(cell);
	if (["debit", "dr", "withdrawal"].includes(word)) return "out";
	if (["credit", "cr", "deposit"].includes(word)) return "in";
	return null;
}

/** Where the best of these names is, or -1. */
function findName(names: string[], list: readonly string[]): number {
	const name = list.find((candidate) => names.includes(candidate));
	return name === undefined ? -1 : names.indexOf(name);
}

function namedColumns(table: BankTable): BankColumns | null {
	const names = table.columns.map(normal);
	const find = (list: readonly string[]) => findName(names, list);
	const date = find(NAMES.date);
	const description = find(NAMES.description);
	if (date === -1 || description === -1) return null;

	const moneyOut = find(NAMES.moneyOut);
	const moneyIn = find(NAMES.moneyIn);
	if (moneyOut !== -1 && moneyIn !== -1) {
		return {
			date,
			description,
			amounts: { kind: "split", moneyOut, moneyIn },
		};
	}
	const amount = find(NAMES.amount);
	if (amount === -1) return null;

	// A type column decides the direction only when every row of it names one
	// and no amount carries a sign of its own.
	const type = find(NAMES.type);
	const types = type === -1 ? [] : columnValues(table, type);
	const signed = columnValues(table, amount).some(
		(cell) => (readAmount(cell) ?? 0) < 0,
	);
	const typed =
		!signed &&
		types.length > 0 &&
		types.every((cell) => readDirection(cell) !== null);
	return {
		date,
		description,
		amounts: typed
			? { kind: "typed", amount, type }
			: { kind: "signed", amount, flipped: false },
	};
}

/** Wells Fargo's export: date, amount, "*", check number, description. */
function isWellsFargo(table: BankTable): boolean {
	return (
		table.columns.length === 5 &&
		table.lines.every(
			({ cells }) =>
				cells[2]?.trim() === "*" &&
				readBankDate(cells[0] ?? "") !== null &&
				readAmount(cells[1] ?? "") !== null,
		)
	);
}

export function readBankFile(
	text: string,
): { ok: true; file: BankFile } | { ok: false; message: string } {
	const refuse = (message: string) => ({ ok: false, message }) as const;
	const { data, errors } = Papa.parse<string[]>(text.replace(/^\uFEFF/, ""), {
		delimitersToGuess: [",", "\t", ";"],
	});
	if (errors.some((error) => error.type === "Quotes")) {
		return refuse(
			"The file is damaged or incomplete. Download it from your bank again.",
		);
	}

	// A quoted cell can run over several lines, so lines are counted, not rows.
	let next = 1;
	const all: BankLine[] = [];
	for (const cells of data) {
		const line = { line: next, cells };
		next += 1 + cells.join("").split("\n").length - 1;
		if (filled(line) > 0) all.push(line);
	}

	const complete = all.findIndex((line) => hasDate(line) && hasAmount(line));
	if (complete === -1) {
		return refuse(
			"The file has no transactions the import can read. Choose the CSV file your bank gives you for one account.",
		);
	}
	const named = all
		.slice(0, complete)
		.findIndex(
			({ cells }) =>
				findName(cells.map(normal), NAMES.date) !== -1 &&
				findName(cells.map(normal), NAMES.description) !== -1,
		);
	let start = named + 1;
	if (named === -1) {
		// A row with only one of the two is kept, to be listed as unreadable.
		start = complete;
		for (let above = all[start - 1]; above; above = all[start - 1]) {
			if (!hasDate(above) && !hasAmount(above)) break;
			start -= 1;
		}
	}
	const lines = all.slice(start);
	if (lines.length > BANK_FILE_MAX_ROWS) {
		return refuse(
			"The file has more than 1,000 rows. Download a shorter period and import it in parts.",
		);
	}

	const above = all[start - 1];
	const header = above && filled(above) > 1 ? above.cells : null;
	const width = Math.max(
		...lines.map((line) => line.cells.length),
		header?.length ?? 0,
	);
	const table: BankTable = {
		columns: Array.from(
			{ length: width },
			// Masked too: the names are saved with the owner's column choice.
			(_, index) =>
				cleanDescription(header?.[index] ?? "") || `Column ${index + 1}`,
		),
		lines,
	};

	if (!header) {
		return {
			ok: true,
			file: isWellsFargo(table)
				? {
						table,
						bank: "Wells Fargo",
						columns: {
							date: 0,
							description: 4,
							amounts: { kind: "signed", amount: 1, flipped: false },
						},
					}
				: { table, bank: null, columns: null },
		};
	}
	const signature = header.map(normal).join(",");
	return {
		ok: true,
		file: {
			table,
			bank:
				LAYOUTS.find(({ starts }) => signature.startsWith(starts))?.bank ??
				null,
			columns: namedColumns(table),
		},
	};
}
