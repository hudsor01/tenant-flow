/**
 * Bank CSV exports read to dated, signed transactions (phase 66.7, BANK-01).
 * The five samples copy each bank's real layout, with made-up transactions.
 */

import { describe, expect, it } from "vitest";
import { cleanDescription, readAmount, readBankDate } from "../bank-cells";
import { readBankFile } from "../read-bank-file";
import { readTransactions } from "../read-transactions";

const read = (text: string) => {
	const result = readBankFile(text);
	if (!result.ok) throw new Error(result.message);
	return result.file;
};
const transactions = (text: string) => {
	const { table, columns } = read(text);
	if (!columns) throw new Error("no columns");
	return readTransactions(table, columns);
};

const CHASE = `Details,Posting Date,Description,Amount,Type,Balance,Check or Slip #
CREDIT,12/03/2026,"ZELLE PAYMENT FROM JAMIE EXAMPLE",1450.00,QUICKPAY_CREDIT,3250.10,,
DEBIT,12/02/2026,"EXAMPLE PLUMBING",-235.50,DEBIT_CARD,1800.10,,
`;
const BANK_OF_AMERICA = `Description,,Summary Amt.
Beginning balance as of 12/01/2026,,"1,000.00"
Total credits,,"1,450.00"
Total debits,,"-235.50"
Ending balance as of 12/31/2026,,"2,214.50"

Date,Description,Amount,Running Bal.
12/01/2026,Beginning balance as of 12/01/2026,,"1,000.00"
12/02/2026,"EXAMPLE PLUMBING","-235.50","764.50"
12/03/2026,"JAMIE EXAMPLE RENT","1,450.00","2,214.50"
`;
const WELLS_FARGO = `"12/03/2026","1450.00","*","","JAMIE EXAMPLE RENT"
"12/02/2026","-235.50","*","1041","CHECK # 1041"
`;
const CAPITAL_ONE = `Account Number,Transaction Description,Transaction Date,Transaction Type,Transaction Amount,Balance
0000,Deposit from JAMIE EXAMPLE,12/03/26,Credit,1450,2214.50
0000,Withdrawal from EXAMPLE PLUMBING,12/02/26,Debit,235.50,764.50
`;
const CITI = `Status,Date,Description,Debit,Credit
Cleared,12/03/2026,"JAMIE EXAMPLE RENT",,-1450.00
Cleared,12/02/2026,"EXAMPLE PLUMBING",235.50,
`;

describe("each bank's own layout", () => {
	it.each([
		["Chase", CHASE],
		["Bank of America", BANK_OF_AMERICA],
		["Wells Fargo", WELLS_FARGO],
		["Capital One", CAPITAL_ONE],
		["Citi", CITI],
	])(
		"%s: recognized, with money in and out the right way round",
		(bank, text) => {
			expect(read(text).bank).toBe(bank);
			const result = transactions(text);
			expect(result.unreadable).toEqual([]);
			expect(
				result.transactions
					.map(({ date, amount }) => [date, amount])
					.sort(([a = ""], [b = ""]) => String(a).localeCompare(String(b))),
			).toEqual([
				["2026-12-02", -235.5],
				["2026-12-03", 1450],
			]);
			expect(result).toMatchObject({
				moneyIn: 1450,
				moneyOut: 235.5,
				from: "2026-12-02",
				to: "2026-12-03",
			});
		},
	);

	it("keeps the line each row has in the file, below a summary", () => {
		const result = transactions(BANK_OF_AMERICA);
		expect(result.transactions.map((row) => row.line)).toEqual([9, 10]);
		expect(result.noAmount).toBe(1);
	});

	it("counts the lines inside a quoted description", () => {
		const result = transactions(
			'Date,Description,Amount\n12/01/2026,"ONE\nTWO",5.00\n12/02/2026,THREE,6.00\n',
		);
		expect(result.transactions).toMatchObject([
			{ line: 2, description: "ONE TWO" },
			{ line: 4, description: "THREE" },
		]);
	});
});

describe("a file from another bank", () => {
	it("is read by its column names, with a byte order mark and semicolons", () => {
		const file = read(
			"\uFEFFTransaction Date;Payee;Withdrawals;Deposits\n12/01/2026;SHOP;5.00;\n",
		);
		expect(file).toMatchObject({
			bank: null,
			columns: {
				date: 0,
				description: 1,
				amounts: { kind: "split", moneyOut: 2, moneyIn: 3 },
			},
		});
	});

	it("leaves the columns to the owner when names say nothing", () => {
		const { table, columns } = read(
			"When,What,How much\n12/01/2026,SHOP,-5.00\n",
		);
		expect(columns).toBeNull();
		expect(table.columns).toEqual(["When", "What", "How much"]);
	});

	it("masks an account number in a column's name", () => {
		const { table } = read(
			"Date,Description,Amount 000123456789\n12/01/2026,SHOP,-5.00\n",
		);
		expect(table.columns[2]).toBe("Amount x6789");
	});

	it("numbers the columns when the file has no names", () => {
		const { table, columns } = read("12/01/2026,SHOP,-5.00\n");
		expect(columns).toBeNull();
		expect(table.columns).toEqual(["Column 1", "Column 2", "Column 3"]);
		expect(table.lines).toHaveLength(1);
	});

	it("does not take every five-column file without names for Wells Fargo's", () => {
		expect(read(WELLS_FARGO.replaceAll('"*"', '"POS"'))).toMatchObject({
			bank: null,
			columns: null,
		});
	});

	it("does not take a type column over signed amounts", () => {
		const { columns } = read(
			"Date,Description,Amount,Type\n12/01/2026,A,-5.00,Credit\n12/02/2026,B,6.00,Debit\n",
		);
		expect(columns?.amounts).toEqual({
			kind: "signed",
			amount: 2,
			flipped: false,
		});
	});

	it("turns every amount round when told money out is above zero", () => {
		const { table } = read("Date,Description,Amount\n12/01/2026,A,5.00\n");
		const flipped = readTransactions(table, {
			date: 0,
			description: 1,
			amounts: { kind: "signed", amount: 2, flipped: true },
		});
		expect(flipped).toMatchObject({ moneyIn: 0, moneyOut: 5 });
	});
});

describe("what cannot be read is said", () => {
	it.each([
		["12/40/2026,A,5.00", '"12/40/2026" is not a date.'],
		[",A,5.00", "It has an amount and no date."],
		["12/02/2026,A,five", '"five" is not an amount.'],
		["12/02/2026,A,1.250,00", '"1.250" is not an amount.'],
	])("%s", (row, reason) => {
		const result = transactions(
			`Date,Description,Amount\n12/01/2026,OK,1.00\n${row}\n`,
		);
		expect(result.transactions).toHaveLength(1);
		expect(result.unreadable).toEqual([{ line: 3, reason }]);
	});

	it("lists a bad row at the top of the table, with column names or without", () => {
		expect(
			transactions(
				"Date,Description,Amount\n12/40/2026,A,5.00\n12/02/2026,B,five\n12/03/2026,C,1.00\n",
			).unreadable.map((row) => row.line),
		).toEqual([2, 3]);
		const { table } = read(
			"My account\n12/40/2026,A,5.00\n12/02/2026,B,five\n12/03/2026,C,1.00\n",
		);
		expect(table.columns).toEqual(["Column 1", "Column 2", "Column 3"]);
		expect(table.lines.map((row) => row.line)).toEqual([2, 3, 4]);
	});

	it("names a row with both directions, and an unknown direction", () => {
		expect(
			transactions(
				"Date,Description,Debit,Credit\n12/01/2026,A,5.00,\n12/02/2026,B,5.00,6.00\n",
			).unreadable,
		).toEqual([{ line: 3, reason: "It has both money in and money out." }]);
		const { table } = read(CAPITAL_ONE.replace("Debit,", "Hold,"));
		expect(
			readTransactions(table, {
				date: 2,
				description: 1,
				amounts: { kind: "typed", amount: 4, type: 3 },
			}).unreadable,
		).toEqual([{ line: 3, reason: '"Hold" is not Debit or Credit.' }]);
	});

	it.each([
		["", /no transactions/],
		["Date,Description,Amount\n", /no transactions/],
		['Date,Description,Amount\n12/01/2026,"A,5.00\n', /damaged/],
		[
			`Date,Description,Amount\n${"12/01/2026,A,5.00\n".repeat(1001)}`,
			/more than 1,000 rows/,
		],
	])("refuses a file it cannot use", (text, message) => {
		const result = readBankFile(text);
		expect(result.ok ? "read" : result.message).toMatch(message);
	});

	it("reads exactly 1,000 rows, and adds cents without drift", () => {
		const result = transactions(
			`Date,Description,Amount\n${"12/01/2026,A,0.10\n".repeat(1000)}`,
		);
		expect(result.transactions).toHaveLength(1000);
		expect(result.moneyIn).toBe(100);
	});
});

describe("cells", () => {
	it.each([
		["1,250.00", 1250],
		["$1,250", 1250],
		["-$5.00", -5],
		["$-5.00", -5],
		["(5.00)", -5],
		["5.00-", -5],
		["\u22125.00", -5],
		["+5", 5],
		[".75", 0.75],
		["-0.00", 0],
		["99999999.99", 99999999.99],
		["100000000.00", null],
		["1,25.00", null],
		["5.005", null],
		["--5", null],
		["", null],
		["*", null],
	])("amount %s", (cell, amount) => {
		expect(readAmount(cell)).toBe(amount);
	});

	it.each([
		["1/2/2026", "2026-01-02"],
		["01-02-26", "2026-01-02"],
		["2026-01-02", "2026-01-02"],
		["02/29/2028", "2028-02-29"],
		["02/29/2026", null],
		["25/12/2026", null],
		["2026", null],
	])("date %s", (cell, date) => {
		expect(readBankDate(cell)).toBe(date);
	});

	it.each([
		["TRANSFER  TO 000123456789", "TRANSFER TO x6789"],
		["CARD 4111 1111 1111 1234 SHOP", "CARD x1234 SHOP"],
		["CHECK # 1041 12/01/2026", "CHECK # 1041 12/01/2026"],
	])("description %s", (cell, shown) => {
		expect(cleanDescription(cell)).toBe(shown);
	});
});
