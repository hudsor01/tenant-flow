/**
 * @vitest-environment jsdom
 *
 * Reviewing imported deposits (phase 66.7, BANK-02): the suggestion is only
 * recorded on a click, a deposit can be split by hand, and a reviewed one can
 * be sent back.
 */

import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ownerDashboardKeys } from "#hooks/api/query-keys/owner-dashboard-keys";
import { rentLedgerKeys } from "#hooks/api/query-keys/rent-ledger-keys";
import { formatLocalYmd } from "#lib/formatters/date";
import { createQueryChain } from "#test/mocks/supabase-query-mock";
import { createTestQueryClient } from "#test/utils/test-render";
import { BankDeposits } from "../bank-deposits";

const { rpc, from, toast, captureException } = vi.hoisted(() => ({
	rpc: vi.fn(),
	from: vi.fn(),
	toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
	captureException: vi.fn(),
}));
vi.mock("#lib/sentry-lazy", async (original) => ({
	...(await original<typeof import("#lib/sentry-lazy")>()),
	captureException,
}));
vi.mock("#lib/supabase/client", () => ({
	createClient: () => ({ rpc, from }),
}));
vi.mock("sonner", () => ({ toast }));

const uid = (n: number) =>
	`00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const [DEPOSIT, JAMIE, ALEX, RENT, FEE, ALEX_RENT, PAID] = [
	1, 2, 3, 4, 5, 6, 7,
].map(uid) as [string, string, string, string, string, string, string];

const row = (over = {}) => ({
	id: DEPOSIT,
	posted_on: "2026-12-03",
	amount: 1450,
	description: "JAMIE EXAMPLE",
	account: "Checking",
	...over,
});
const charge = (id: string, lease_id: string, owed: number, over = {}) => ({
	id,
	lease_id,
	owed,
	type: "rent",
	description: null,
	due_date: "2026-12-01",
	...over,
});
const BASE = {
	review_total: 1,
	review: [row()],
	reviewed: [] as unknown[],
	charges: [
		charge(RENT, JAMIE, 1450),
		charge(FEE, JAMIE, 50, { type: "late_fee", due_date: "2026-12-07" }),
		charge(ALEX_RENT, ALEX, 900),
	],
	receipts: [] as unknown[],
	remembered: [] as unknown[],
	leases: [
		{ id: JAMIE, property: "Oak", unit: "1", tenants: ["Jamie Example"] },
		{ id: ALEX, property: "Elm", unit: null, tenants: ["Alex Sample"] },
	],
};
let refusal: { code: string; message: string } | null;

beforeEach(() => {
	vi.clearAllMocks();
	refusal = null;
});

async function show(over: Partial<typeof BASE> = {}) {
	rpc.mockImplementation(async (name: string) =>
		name === "get_bank_deposits"
			? { data: { ...BASE, ...over }, error: null }
			: { data: null, error: refusal },
	);
	const client = createTestQueryClient();
	const refreshed = vi.spyOn(client, "invalidateQueries");
	render(
		<QueryClientProvider client={client}>
			<BankDeposits />
		</QueryClientProvider>,
	);
	await waitFor(() => expect(rpc).toHaveBeenCalledWith("get_bank_deposits"));
	return () => refreshed.mock.calls.map(([filters]) => filters?.queryKey);
}
const writes = () =>
	rpc.mock.calls.filter(([name]) => name !== "get_bank_deposits");
const button = (name: RegExp) => screen.findByRole("button", { name });

describe("BankDeposits", () => {
	it("records the suggested rent only when clicked, and refreshes the ledger", async () => {
		const refreshed = await show();
		expect(
			await screen.findByText(
				"Looks like Jamie Example, Oak Unit 1: Rent December 2026 ($1,450.00).",
			),
		).toBeInTheDocument();
		expect(writes()).toEqual([]);
		await userEvent.click(await button(/^Record payment/));
		await waitFor(() =>
			expect(toast.success).toHaveBeenCalledWith("Deposit matched"),
		);
		expect(writes()).toEqual([
			[
				"match_bank_deposit",
				{
					p_transaction_id: DEPOSIT,
					p_receipt_ids: [],
					p_charges: [{ charge_id: RENT, amount: 1450 }],
				},
			],
		]);
		expect(refreshed()).toContainEqual(rentLedgerKeys.forLease(JAMIE));
		expect(refreshed()).toContainEqual(ownerDashboardKeys.all);
		expect(refreshed()).not.toContainEqual(rentLedgerKeys.forLease(ALEX));
	});

	it("links a payment already recorded instead of adding one", async () => {
		await show({
			receipts: [
				{
					id: PAID,
					lease_id: JAMIE,
					amount: 1450,
					received_date: "2026-12-02",
				},
			],
		});
		expect(
			await screen.findByText(
				"Already recorded: Jamie Example, Oak Unit 1, Dec 2, 2026.",
			),
		).toBeInTheDocument();
		await userEvent.click(await button(/^Match:/));
		await waitFor(() => expect(writes()).toHaveLength(1));
		expect(writes()[0]?.[1]).toMatchObject({
			p_receipt_ids: [PAID],
			p_charges: [],
		});
	});

	it("suggests a payer's next deposit for the lease they paid before", async () => {
		await show({
			review: [row({ description: "ZELLE FROM PAT GUARDIAN 88", amount: 700 })],
			remembered: [
				{ id: PAID, lease_id: ALEX, description: "ZELLE FROM PAT GUARDIAN 12" },
			],
		});
		expect(
			await screen.findByText(
				/^Looks like Alex Sample, Elm: .*\. You matched this payer to this lease before\./,
			),
		).toBeInTheDocument();
		// Only a suggestion: nothing is recorded until the owner confirms.
		expect(writes()).toEqual([]);
		const payers = within(
			(await screen.findByText("Pat Guardian")).closest("li") ?? document.body,
		);
		expect(payers.getByText("Alex Sample, Elm")).toBeInTheDocument();
		const remove = payers.getByRole("button", {
			name: "Remove: Pat Guardian, Alex Sample, Elm",
		});
		await userEvent.click(remove);
		await waitFor(() =>
			expect(toast.success).toHaveBeenCalledWith("Payer removed"),
		);
		expect(writes()).toEqual([
			["forget_bank_payer", { p_transaction_ids: [PAID], p_lease_id: ALEX }],
		]);
	});

	it("shows no list, and claims no earlier match, before anything is learned", async () => {
		await show();
		await screen.findByText(/^Looks like Jamie Example/);
		expect(screen.queryByText("Payers remembered")).toBeNull();
		expect(screen.queryByText(/matched this payer/)).toBeNull();
	});

	it("says how much of a larger deposit won't be recorded", async () => {
		await show({ review: [row({ amount: 2000 })] });
		expect(
			await screen.findByText(/The other \$500\.00 won't be recorded\.$/),
		).toBeInTheDocument();
	});

	it("offers no payment when it can't tell, and says how many wait", async () => {
		await show({
			review_total: 140,
			review: [
				row({ description: "", amount: 77 }),
				row({ id: uid(9), description: "ATM", amount: 88 }),
			],
		});
		expect(await screen.findAllByText("No match found.")).toHaveLength(2);
		expect(screen.getByText(/^The newest 2 of 140\./)).toBeInTheDocument();
		expect(screen.queryByRole("button", { name: /^Record/ })).toBeNull();
	});

	it("splits a deposit across leases, up to its amount and what is owed", async () => {
		await show({ review: [row({ description: "BRANCH", amount: 2300 })] });
		await userEvent.click(await button(/^Choose:/));
		const dialog = within(await screen.findByRole("dialog"));
		const save = dialog.getByRole("button", { name: "Save match" });
		await userEvent.click(save);
		expect(dialog.getByText("Tick what this deposit paid.")).toBeVisible();

		await userEvent.selectOptions(dialog.getByLabelText("Lease"), JAMIE);
		await userEvent.click(dialog.getByLabelText(/^Rent December 2026/));
		await userEvent.selectOptions(dialog.getByLabelText("Lease"), ALEX);
		await userEvent.click(dialog.getByLabelText(/Alex Sample/));
		// Jamie's stays listed, and Alex's is filled with what is left.
		const [jamie, alex] = dialog.getAllByLabelText(
			"Amount for Rent December 2026",
		);
		if (!jamie || !alex) throw new Error("two amounts expected");
		expect(jamie).toHaveValue("1450.00");
		expect(alex).toHaveValue("850.00");
		expect(dialog.getByText("$2,300.00 of $2,300.00 matched.")).toBeVisible();

		await userEvent.clear(alex);
		await userEvent.type(alex, "901");
		await userEvent.click(save);
		expect(
			dialog.getByText("Rent December 2026 only owes $900.00."),
		).toBeVisible();
		expect(alex).toBeInvalid();
		expect(jamie).toBeValid();
		await userEvent.clear(alex);
		await userEvent.type(alex, "850.5");
		await userEvent.click(save);
		expect(
			dialog.getByText("That is $0.50 more than the deposit."),
		).toBeVisible();
		await userEvent.clear(alex);
		await userEvent.type(alex, "$800");
		expect(
			dialog.getByText(/The other \$50\.00 isn't recorded as rent/),
		).toBeVisible();
		expect(writes()).toEqual([]);
		await userEvent.click(save);
		await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
		expect(writes()[0]?.[1]).toMatchObject({
			p_charges: [
				{ charge_id: RENT, amount: 1450 },
				{ charge_id: ALEX_RENT, amount: 800 },
			],
		});
	});

	it("keeps a ticked payment listed when another lease is chosen", async () => {
		const receipts = [
			{ id: PAID, lease_id: JAMIE, amount: 700, received_date: "2026-12-02" },
		];
		await show({ receipts });
		await userEvent.click(await button(/^Choose:/));
		await userEvent.selectOptions(screen.getByLabelText("Lease"), JAMIE);
		await userEvent.click(screen.getByLabelText(/^\$700\.00 on Dec 2/));
		await userEvent.selectOptions(screen.getByLabelText("Lease"), ALEX);
		expect(screen.getByLabelText(/^\$700\.00 on Dec 2/)).toBeChecked();
		await userEvent.click(screen.getByRole("button", { name: "Save match" }));
		await waitFor(() => expect(writes()).toHaveLength(1));
		expect(writes()[0]?.[1]).toMatchObject({
			p_receipt_ids: [PAID],
			p_charges: [],
		});
	});

	it("keeps the choices when the database refuses, and says why", async () => {
		refusal = {
			code: "22023",
			message: "That is more than is still owed on a charge.",
		};
		await show();
		await userEvent.click(await button(/^Choose:/));
		await userEvent.selectOptions(screen.getByLabelText("Lease"), JAMIE);
		await userEvent.click(screen.getByLabelText(/^Rent December/));
		await userEvent.click(screen.getByRole("button", { name: "Save match" }));
		await waitFor(() => expect(toast.error).toHaveBeenCalledOnce());
		expect(JSON.stringify(toast.error.mock.calls[0])).toContain(
			"more than is still owed",
		);
		expect(captureException).not.toHaveBeenCalled();
		// Read again: what the deposit could be has changed.
		await waitFor(() =>
			expect(
				rpc.mock.calls.filter(([name]) => name === "get_bank_deposits"),
			).toHaveLength(2),
		);
		expect(screen.getByLabelText(/^Rent December/)).toBeChecked();
	});

	it("points to rent tracking when no lease owes anything", async () => {
		// A lease here only for a payer it remembers has nothing to tick.
		await show({ charges: [], leases: BASE.leases.slice(0, 1) });
		await userEvent.click(await button(/^Choose:/));
		expect(screen.getByRole("link", { name: "rent roll" })).toHaveAttribute(
			"href",
			"/rent-roll",
		);
		expect(screen.getByRole("button", { name: "Save match" })).toBeDisabled();
	});

	it("lists only leases with something to tick, not every remembered one", async () => {
		await show({ charges: BASE.charges.slice(0, 1) });
		await userEvent.click(await button(/^Choose:/));
		const options = within(screen.getByLabelText("Lease"))
			.getAllByRole("option")
			.map((option) => option.getAttribute("value"));
		expect(options).toEqual(["", JAMIE]);
	});

	it("marks a deposit as not rent", async () => {
		const chain = createQueryChain({ data: null });
		from.mockReturnValue(chain);
		await show();
		await userEvent.click(await button(/^Not rent:/));
		await waitFor(() =>
			expect(toast.success).toHaveBeenCalledWith("Marked as not rent"),
		);
		expect(from).toHaveBeenCalledWith("bank_transactions");
		expect(chain.update).toHaveBeenCalledWith({ ignored: true });
		expect(chain.eq).toHaveBeenCalledWith("id", DEPOSIT);
	});

	it("asks before undoing a payment it recorded, and not otherwise", async () => {
		const paid = (recorded: boolean) => ({
			lease_id: JAMIE,
			amount: 1450,
			recorded,
		});
		const refreshed = await show({
			review_total: 0,
			review: [],
			reviewed: [
				row({ payments: [paid(true)] }),
				row({ id: uid(8), description: "GIFT", payments: [] }),
			],
		});
		expect(
			await screen.findByText("Jamie Example, Oak Unit 1: $1,450.00"),
		).toBeInTheDocument();
		expect(screen.getByText("Not rent")).toBeInTheDocument();
		expect(screen.queryByText("Deposits to review")).toBeNull();
		await userEvent.click(await button(/^Undo: .*JAMIE/));
		expect(screen.getByText(/reverses the payment/)).toBeInTheDocument();
		expect(writes()).toEqual([]);
		await userEvent.click(screen.getByRole("button", { name: "Undo" }));
		await waitFor(() =>
			expect(writes()).toEqual([
				[
					"undo_bank_match",
					{
						p_transaction_id: DEPOSIT,
						p_today: formatLocalYmd(new Date()),
					},
				],
			]),
		);
		await waitFor(() =>
			expect(refreshed()).toContainEqual(rentLedgerKeys.forLease(JAMIE)),
		);
		await userEvent.click(await button(/^Undo: .*GIFT/));
		await waitFor(() => expect(writes()).toHaveLength(2));
	});

	it("shows nothing with no deposits", async () => {
		await show({ review_total: 0, review: [], charges: [], leases: [] });
		await waitFor(() =>
			expect(screen.queryByText("Deposits to review")).toBeNull(),
		);
	});

	it("says when the deposits can't load", async () => {
		rpc.mockResolvedValue({
			data: null,
			error: { code: "57014", message: "timeout", details: "", hint: "" },
		});
		render(
			<QueryClientProvider client={createTestQueryClient()}>
				<BankDeposits />
			</QueryClientProvider>,
		);
		expect(
			await screen.findByText("Couldn't load your deposits."),
		).toBeInTheDocument();
	});
});
