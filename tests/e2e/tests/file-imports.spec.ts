import {
	type BrowserContext,
	expect,
	type Locator,
	type Page,
	test,
} from "@playwright/test";
import * as XLSX from "xlsx";
import { loginAsOwner } from "../auth-helpers";
import { blockWrites } from "../lib/reflow-states";

/**
 * The two pages that take a file, from choosing it to what the save sends
 * (v11.0): the portfolio spreadsheet on /import, as CSV and as Excel, and the
 * bank's CSV on /bank-import, through matching the deposit and the withdrawal.
 *
 * WRITES NOTHING. `blockWrites` rejects every write before it leaves the
 * browser; the calls named in `answer` are fulfilled here instead, with the
 * body they sent kept for the assertions. What the database does with that body
 * is `tests/integration/rls/{import-portfolio,bank-import}-isolation.rls.test.ts`.
 * The reads the pages depend on are answered here too, so nothing in owner A's
 * account changes the result.
 *
 * Listed in `owner-axe`'s testMatch (CI runs no other signed-in project) and in
 * `chromium`'s testIgnore, for the reasons `rent-roll.spec.ts` gives.
 */

type Answer = unknown | ((sent: unknown) => unknown);

/** Answers PostgREST paths such as `rpc/get_x` or `units`; returns the calls. */
async function answer(
	context: BrowserContext,
	answers: Record<string, Answer>,
): Promise<Array<{ path: string; sent: unknown }>> {
	const calls: Array<{ path: string; sent: unknown }> = [];
	await context.route("**/rest/v1/**", (route) => {
		const request = route.request();
		const path = new URL(request.url()).pathname.split("/rest/v1/")[1] ?? "";
		if (request.method() === "OPTIONS" || !(path in answers)) {
			return route.fallback();
		}
		const sent = request.postDataJSON() as unknown;
		calls.push({ path, sent });
		const reply = answers[path];
		return route.fulfill({
			json: typeof reply === "function" ? reply(sent) : reply,
			headers: { "access-control-allow-origin": "*" },
		});
	});
	return calls;
}

const sentTo = (calls: Array<{ path: string; sent: unknown }>, path: string) =>
	calls.filter((call) => call.path === path).map(({ sent }) => sent);

/**
 * Chooses `file` until the page has read it: a file set before React hydrates
 * the input fires a change nobody hears, so one attempt is a race.
 */
async function chooseFile(
	page: Page,
	label: string,
	file: { name: string; mimeType: string; buffer: Buffer },
	opened: Locator,
): Promise<void> {
	const input = page.getByLabel(label);
	await expect(async () => {
		if (await opened.isVisible()) return;
		await input.setInputFiles(file, { timeout: 2000 });
		await expect(opened).toBeVisible({ timeout: 3000 });
	}).toPass({ timeout: 20_000 });
}

const RENTALS = [
	[
		"Property",
		"Address",
		"City",
		"State",
		"Zip",
		"Type",
		"Unit",
		"Rent",
		"Tenant",
		"Lease Start",
	],
	[
		"Example Duplex",
		"1 Example St",
		"Denton",
		"TX",
		"76201",
		"Duplex",
		"A",
		"$1,311.00",
		"Avery Example",
		"12/01/2026",
	],
	["", "", "", "", "", "", "B", "$1,322.00", "Vacant (painting)", ""],
];

const csvOf = (rows: string[][]) =>
	Buffer.from(
		rows.map((row) => row.map((cell) => `"${cell}"`).join(",")).join("\n"),
	);

function excelOf(rows: string[][]): Buffer {
	const book = XLSX.utils.book_new();
	XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(rows), "Rentals");
	return XLSX.write(book, { type: "buffer", bookType: "xlsx" }) as Buffer;
}

for (const file of [
	{ name: "rentals.csv", mimeType: "text/csv", buffer: csvOf(RENTALS) },
	{
		name: "rentals.xlsx",
		mimeType:
			"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
		buffer: excelOf(RENTALS),
	},
]) {
	test(`${file.name} is read, previewed and saved in one call`, async ({
		page,
		context,
	}) => {
		await blockWrites(context);
		await loginAsOwner(page);
		const calls = await answer(context, {
			properties: [],
			units: [],
			tenants: [],
			leases: [],
			"rpc/import_portfolio": {
				properties: 1,
				units: 2,
				tenants: 1,
				leases: 1,
			},
		});
		await page.goto("/import");

		const main = page.locator("main#main-content");
		await chooseFile(
			page,
			"Upload your spreadsheet",
			file,
			main.getByText("Check what will be added"),
		);
		await expect(
			main.getByText(
				"This file adds 1 property, 2 units, 1 tenant and 1 lease. Nothing is saved yet.",
			),
		).toBeVisible();
		expect(sentTo(calls, "rpc/import_portfolio")).toEqual([]);

		await main.getByLabel("Start tracking rent").selectOption("next");
		await main.getByRole("button", { name: "Add to my account" }).click();
		await expect(
			main.getByRole("heading", { name: "Your spreadsheet is in TenantFlow" }),
		).toBeVisible();

		expect(sentTo(calls, "rpc/import_portfolio")).toEqual([
			{
				p_properties: [
					expect.objectContaining({
						name: "Example Duplex",
						address_line1: "1 Example St",
						city: "Denton",
						state: "TX",
						postal_code: "76201",
					}),
				],
				p_units: [
					expect.objectContaining({ unit_number: "A", rent_amount: 1311 }),
					expect.objectContaining({ unit_number: "B", rent_amount: 1322 }),
				],
				p_tenants: [
					expect.objectContaining({
						first_name: "Avery",
						last_name: "Example",
					}),
				],
				p_leases: [
					expect.objectContaining({
						start_date: "2026-12-01",
						rent_amount: 1311,
					}),
				],
				p_tracking_start: expect.stringMatching(/^\d{4}-\d{2}-01$/),
			},
		]);
	});
}

const id = (n: number) =>
	`8e0e0000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const DEPOSIT = id(1);
const WITHDRAWAL = id(2);
const LEASE = id(3);
const CHARGE = id(4);
const EXPENSE = id(5);

test("a bank file is read, saved and matched to rent and an expense", async ({
	page,
	context,
}) => {
	await blockWrites(context);
	await loginAsOwner(page);
	let saved = false;
	const matched = new Set<string>();
	const deposit = {
		id: DEPOSIT,
		posted_on: "2026-12-02",
		amount: 1311,
		description: "ZELLE FROM AVERY EXAMPLE 4471",
		account: "Checking",
	};
	const withdrawal = {
		id: WITHDRAWAL,
		posted_on: "2026-12-03",
		amount: 300.17,
		description: "EXAMPLE HARDWARE DENTON TX",
		account: "Checking",
	};
	const waiting = <T extends { id: string }>(row: T) =>
		saved && !matched.has(row.id) ? [row] : [];
	const calls = await answer(context, {
		bank_accounts: [],
		bank_imports: [],
		"rpc/import_bank_transactions": () => {
			saved = true;
			return { added: 2, repeated: 0 };
		},
		"rpc/get_bank_deposits": () => ({
			review_total: waiting(deposit).length,
			review: waiting(deposit),
			reviewed: matched.has(deposit.id)
				? [
						{
							...deposit,
							payments: [{ lease_id: LEASE, amount: 1311, recorded: true }],
						},
					]
				: [],
			remembered: [],
			leases: [
				{
					id: LEASE,
					property: "Example Duplex",
					unit: "A",
					tenants: ["Avery Example"],
				},
			],
			charges: matched.has(deposit.id)
				? []
				: [
						{
							id: CHARGE,
							lease_id: LEASE,
							type: "rent",
							description: "Rent for December 2026",
							due_date: "2026-12-01",
							owed: 1311,
						},
					],
			receipts: [],
		}),
		"rpc/match_bank_deposit": () => {
			matched.add(deposit.id);
			return null;
		},
		"rpc/get_bank_withdrawals": () => ({
			review_total: waiting(withdrawal).length,
			review: waiting(withdrawal),
			reviewed: [],
			// One receipt split between two properties: one line, the full amount.
			expenses: [
				{
					id: EXPENSE,
					amount: 300.17,
					expense_date: "2026-12-02",
					category: "supplies",
					vendor_name: "Example Hardware",
					property: "Example Duplex, Example House",
					unit: null,
				},
			],
			history: [],
		}),
		"rpc/match_bank_withdrawal": () => {
			matched.add(withdrawal.id);
			return null;
		},
	});
	await page.goto("/bank-import");

	const main = page.locator("main#main-content");
	await chooseFile(
		page,
		"Upload your bank's CSV file",
		{
			name: "checking.csv",
			mimeType: "text/csv",
			buffer: csvOf([
				["Date", "Description", "Amount"],
				["12/02/2026", deposit.description, "1311.00"],
				["12/03/2026", withdrawal.description, "-300.17"],
			]),
		},
		main.getByText("Nothing is saved yet."),
	);
	await main.getByLabel("Account name").fill("Checking");
	await main.getByRole("button", { name: "Save 2 transactions" }).click();

	await main
		.getByRole("button", { name: /^Record payment: \$1,311\.00/ })
		.click();
	await expect(main.getByText("Reviewed deposits")).toBeVisible();
	await main.getByRole("tab", { name: "Withdrawals (1)" }).click();
	await expect(
		main.getByText(/^Already recorded: Example Hardware/),
	).toBeVisible();
	await main.getByRole("button", { name: /^Match: \$300\.17/ }).click();
	await expect(main.getByRole("tab", { name: "Withdrawals (1)" })).toHaveCount(
		0,
	);

	expect(sentTo(calls, "rpc/import_bank_transactions")).toEqual([
		expect.objectContaining({
			p_account_name: "Checking",
			p_file_name: "checking.csv",
			p_rows: [
				expect.objectContaining({
					date: "2026-12-02",
					amount: 1311,
					description: deposit.description,
				}),
				expect.objectContaining({
					date: "2026-12-03",
					amount: -300.17,
					description: withdrawal.description,
				}),
			],
		}),
	]);
	expect(sentTo(calls, "rpc/match_bank_deposit")).toEqual([
		{
			p_transaction_id: DEPOSIT,
			p_receipt_ids: [],
			p_charges: [{ charge_id: CHARGE, amount: 1311 }],
		},
	]);
	expect(sentTo(calls, "rpc/match_bank_withdrawal")).toEqual([
		{ p_transaction_id: WITHDRAWAL, p_expense_id: EXPENSE },
	]);
});
