/**
 * @vitest-environment jsdom
 *
 * The bank statement import's page (phase 66.7, BANK-01): a known bank's file
 * goes straight to its transactions, any other asks which column is which,
 * and whatever can't be read is said. Saving (BANK-03) names the account,
 * marks what it already has, and remembers the columns.
 */

import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createQueryChain } from "#test/mocks/supabase-query-mock";
import { expectAvailable } from "#test/utils/availability";
import { expectConsole } from "#test/utils/expect-console";
import { createTestQueryClient } from "#test/utils/test-render";
import { BankImport } from "../bank-import";

const { rpc, from, toast } = vi.hoisted(() => ({
	rpc: vi.fn(),
	from: vi.fn(),
	toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));
vi.mock("#lib/supabase/client", () => ({
	createClient: () => ({ rpc, from }),
}));
vi.mock("sonner", () => ({ toast }));

const ID = "00000000-0000-4000-8000-00000000000a";
const FILE_ID = "00000000-0000-4000-8000-00000000000b";
let accounts: unknown[] = [];
let files: unknown[] = [];
let repeated: number[] = [];
const NOTHING_TO_REVIEW = {
	review_total: 0,
	review: [],
	reviewed: [],
	charges: [],
	receipts: [],
	leases: [],
	expenses: [],
	history: [],
};
/** Every call but the review lists', which have their own tests. */
const saves = () =>
	rpc.mock.calls.filter(
		([name]) => name !== "get_bank_deposits" && name !== "get_bank_withdrawals",
	);
const importsChain = () => createQueryChain({ data: files });

beforeEach(() => {
	vi.clearAllMocks();
	accounts = [];
	files = [];
	repeated = [];
	from.mockImplementation((table: string) =>
		table === "bank_accounts"
			? createQueryChain({ data: accounts })
			: importsChain(),
	);
	rpc.mockImplementation(async (name: string) => ({
		data:
			name === "get_bank_deposits" || name === "get_bank_withdrawals"
				? NOTHING_TO_REVIEW
				: name === "get_repeated_bank_lines"
					? repeated
					: { added: 2, repeated: 0 },
		error: null,
	}));
});

async function choose(text: string, name = "activity.csv") {
	const { container } = render(
		<QueryClientProvider client={createTestQueryClient()}>
			<BankImport />
		</QueryClientProvider>,
	);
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

	it("saves under a new account's name, with the columns, and starts over", async () => {
		await choose(CAPITAL_ONE);
		const save = await screen.findByRole("button", {
			name: "Save 2 transactions",
		});
		await userEvent.click(save);
		expect(
			screen.getByText("Name the account, such as Checking."),
		).toBeInTheDocument();
		await userEvent.type(screen.getByLabelText("Account name"), "123456789");
		await userEvent.click(save);
		expect(
			screen.getByText("Use a name, not the account number."),
		).toBeInTheDocument();
		expect(saves()).toEqual([]);
		await userEvent.clear(screen.getByLabelText("Account name"));
		await userEvent.type(screen.getByLabelText("Account name"), " Checking ");
		await userEvent.click(save);
		expect(
			await screen.findByText("Choose your bank's file"),
		).toBeInTheDocument();
		expect(saves()).toEqual([
			[
				"import_bank_transactions",
				{
					p_account_name: "Checking",
					p_file_name: "activity.csv",
					p_columns: {
						names: [
							"Account Number",
							"Transaction Description",
							"Transaction Date",
							"Transaction Type",
							"Transaction Amount",
							"Balance",
						],
						chosen: {
							date: 2,
							description: 1,
							amounts: { kind: "typed", amount: 4, type: 3 },
						},
					},
					p_rows: [
						{
							line: 2,
							date: "2026-12-03",
							amount: 1450,
							description: "Deposit from JAMIE EXAMPLE",
						},
						{
							line: 3,
							date: "2026-12-02",
							amount: -235.5,
							description: "Withdrawal from EXAMPLE PLUMBING",
						},
					],
				},
			],
		]);
		expect(toast.success).toHaveBeenCalledWith("2 transactions saved");
	});

	it("marks what the chosen account already has, and counts only the rest", async () => {
		accounts = [{ id: ID, name: "Checking", columns: {} }];
		repeated = [3];
		await choose(CAPITAL_ONE);
		await userEvent.click(
			await screen.findByRole("button", { name: "Save 2 transactions" }),
		);
		expect(
			screen.getByText("Choose the account this file is from."),
		).toBeInTheDocument();
		await userEvent.selectOptions(screen.getByLabelText("Account"), "Checking");
		expectAvailable(
			await screen.findByRole("button", { name: "Save 1 transaction" }),
		);
		expect(
			within(screen.getByRole("row", { name: /PLUMBING/ })).getByText(
				"Already saved",
			),
		).toBeInTheDocument();
		expect(screen.getAllByText("Already saved")).toHaveLength(1);
	});

	it("knows an old account typed as a new one, and has nothing to save twice", async () => {
		accounts = [{ id: ID, name: "Checking", columns: {} }];
		repeated = [2, 3];
		await choose(CAPITAL_ONE);
		await userEvent.selectOptions(
			await screen.findByLabelText("Account"),
			"A new account",
		);
		await userEvent.type(screen.getByLabelText("Account name"), "checking");
		expect(
			await screen.findByRole("button", { name: "Nothing new to save" }),
		).toBeDisabled();
	});

	it("uses the columns chosen last time for a file with the same ones", async () => {
		accounts = [
			{
				id: ID,
				name: "Checking",
				columns: {
					names: ["When", "What", "How much"],
					chosen: {
						date: 0,
						description: 1,
						amounts: { kind: "signed", amount: 2, flipped: true },
					},
				},
			},
		];
		await choose("When,What,How much\n12/01/2026,SHOP,5.00\n");
		expect(
			await screen.findByText(/the columns you chose last time/),
		).toBeInTheDocument();
		expect(rows()).toEqual([["Dec 1, 2026", "SHOP", "-$5.00"]]);
	});

	it("keeps the file open when saving fails", async () => {
		const logged = expectConsole("error");
		rpc.mockImplementation(async (name: string) =>
			name === "get_bank_deposits"
				? { data: NOTHING_TO_REVIEW, error: null }
				: {
						data: null,
						error: { code: "42501", message: "refused", details: "", hint: "" },
					},
		);
		await choose(CAPITAL_ONE);
		await userEvent.type(await screen.findByLabelText("Account name"), "Main");
		await userEvent.click(screen.getByRole("button", { name: /^Save 2/ }));
		await waitFor(() => expect(toast.error).toHaveBeenCalledOnce());
		expect(logged).toHaveBeenCalled();
		expect(screen.getByRole("table")).toBeInTheDocument();
	});

	it("lists imported files, and removes one after asking", async () => {
		files = [
			{
				id: FILE_ID,
				file_name: "dec.csv",
				added: 2,
				repeated: 1,
				created_at: "2026-12-25T18:00:00Z",
				bank_accounts: { name: "Checking" },
			},
		];
		const chain = importsChain();
		from.mockReturnValue(chain);
		render(
			<QueryClientProvider client={createTestQueryClient()}>
				<BankImport />
			</QueryClientProvider>,
		);
		expect(
			await screen.findByText(
				"Checking · Dec 25, 2026 · 2 saved · 1 already saved",
			),
		).toBeInTheDocument();
		await userEvent.click(
			screen.getByRole("button", { name: "Remove dec.csv" }),
		);
		expect(
			screen.getByText(/deletes the 2 transactions it added to Checking/),
		).toBeInTheDocument();
		expect(chain.delete).not.toHaveBeenCalled();
		await userEvent.click(screen.getByRole("button", { name: "Remove" }));
		await waitFor(() =>
			expect(toast.success).toHaveBeenCalledWith("Import removed"),
		);
		expect(chain.eq).toHaveBeenCalledWith("id", FILE_ID);
	});

	it("keeps a file whose deposits are matched, and says why", async () => {
		files = [
			{
				id: FILE_ID,
				file_name: "dec.csv",
				added: 2,
				repeated: 0,
				created_at: "2026-12-25T18:00:00Z",
				bank_accounts: { name: "Checking" },
			},
		];
		render(
			<QueryClientProvider client={createTestQueryClient()}>
				<BankImport />
			</QueryClientProvider>,
		);
		await userEvent.click(
			await screen.findByRole("button", { name: "Remove dec.csv" }),
		);
		const message = "Undo the deposits you matched from this file first.";
		from.mockReturnValue(
			createQueryChain({ data: null, error: { code: "22023", message } }),
		);
		await userEvent.click(screen.getByRole("button", { name: "Remove" }));
		await waitFor(() => expect(toast.error).toHaveBeenCalledWith(message));
		expect(toast.success).not.toHaveBeenCalled();
	});
});
