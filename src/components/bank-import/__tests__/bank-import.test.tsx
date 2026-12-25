/**
 * @vitest-environment jsdom
 *
 * The bank statement import's page (phase 66.7, BANK-01): a known bank's file
 * goes straight to its transactions, any other asks which column is which,
 * and whatever can't be read is said.
 */

import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { BankImport } from "../bank-import";

async function choose(text: string, name = "activity.csv") {
	const { container } = render(<BankImport />);
	const input = container.querySelector<HTMLInputElement>('input[type="file"]');
	if (!input) throw new Error("no file input");
	await userEvent.upload(input, new File([text], name, { type: "text/csv" }));
}
/** The table's rows as text, without the header. */
const rows = () =>
	within(screen.getByRole("table"))
		.getAllByRole("row")
		.slice(1)
		.map((row) =>
			within(row)
				.getAllByRole("cell")
				.map((cell) => cell.firstChild?.textContent),
		);
const figure = (label: string) =>
	screen.getByText(label, { selector: "dt" }).nextElementSibling?.textContent;

const CAPITAL_ONE = `Account Number,Transaction Description,Transaction Date,Transaction Type,Transaction Amount,Balance
0000,Deposit from JAMIE EXAMPLE,12/03/26,Credit,1450,2214.50
0000,Withdrawal from EXAMPLE PLUMBING,12/02/26,Debit,235.50,764.50
`;

describe("BankImport", () => {
	it("shows a known bank's transactions at once, and says nothing is saved", async () => {
		await choose(CAPITAL_ONE);
		expect(
			await screen.findByText(/looks like a Capital One file/),
		).toBeInTheDocument();
		expect(screen.getByText("Nothing is saved yet.")).toBeInTheDocument();
		expect(rows()).toEqual([
			["Dec 3, 2026", "Deposit from JAMIE EXAMPLE", "+$1,450.00"],
			["Dec 2, 2026", "Withdrawal from EXAMPLE PLUMBING", "-$235.50"],
		]);
		expect(figure("Money in")).toBe("$1,450.00");
		expect(figure("Money out")).toBe("$235.50");
		expect(figure("Dates")).toBe("Dec 2, 2026 to Dec 3, 2026");
	});

	it("asks for the columns of a file it does not know, then reads it", async () => {
		await choose(
			"When,What,Out,In\n12/01/2026,SHOP,5.00,\n12/02/2026,A,,9.00\n",
		);
		expect(
			await screen.findByText("Tell us which column is which."),
		).toBeInTheDocument();
		expect(screen.queryByRole("table")).toBeNull();
		const pick = (label: string, option: string | RegExp) =>
			userEvent.selectOptions(
				screen.getByLabelText(label),
				screen
					.getAllByRole("option", { name: option })[0]
					?.getAttribute("value") ?? "",
			);
		await userEvent.selectOptions(
			screen.getByLabelText("Money in and money out"),
			"A column for each",
		);
		await pick("Date", "When (12/01/2026)");
		await pick("Description", "What (SHOP)");
		await pick("Money in", "In (9.00)");
		expect(screen.queryByRole("table")).toBeNull();
		await pick("Money out", "Out (5.00)");
		expect(rows()).toEqual([
			["Dec 1, 2026", "SHOP", "-$5.00"],
			["Dec 2, 2026", "A", "+$9.00"],
		]);
	});

	it("turns money in and out round when the owner says so", async () => {
		await choose("Date,Description,Amount\n12/01/2026,SHOP,5.00\n");
		expect(await screen.findByRole("table")).toBeInTheDocument();
		expect(figure("Money in")).toBe("$5.00");
		await userEvent.click(screen.getByLabelText(/wrong way round/));
		expect(figure("Money in")).toBe("$0.00");
		expect(figure("Money out")).toBe("$5.00");
	});

	it("lists what it can't read by line, and what it left out", async () => {
		await choose(
			"Date,Description,Amount\n12/01/2026,Beginning balance,\n12/02/2026,A,five\n12/03/2026,B,1.00\n",
		);
		expect(await screen.findByText("1 row can't be read")).toBeInTheDocument();
		expect(
			screen.getByText('Line 3: "five" is not an amount.'),
		).toBeInTheDocument();
		expect(screen.getByText(/^1 row with no amount left out/)).toBeVisible();
		expect(rows()).toHaveLength(1);
	});

	it("shows 50 rows at a time", async () => {
		await choose(
			`Date,Description,Amount\n${"12/01/2026,A,1.00\n".repeat(60)}`,
		);
		const more = await screen.findByRole("button", {
			name: "Show 10 more of 10",
		});
		expect(rows()).toHaveLength(50);
		await userEvent.click(more);
		expect(rows()).toHaveLength(60);
		expect(screen.queryByRole("button", { name: /^Show/ })).toBeNull();
	});

	it("says why a file is refused, and starts again with another", async () => {
		await choose("hello\n");
		expect(await screen.findByRole("alert")).toHaveTextContent(
			/no transactions the import can read/,
		);
	});

	it("goes back to choosing a file", async () => {
		await choose(CAPITAL_ONE, "ACTIVITY.CSV");
		await userEvent.click(
			await screen.findByRole("button", { name: "Choose another file" }),
		);
		expect(screen.getByText("Choose your bank's file")).toBeInTheDocument();
	});
});
