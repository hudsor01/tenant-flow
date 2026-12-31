/**
 * @vitest-environment jsdom
 *
 * Reviewing imported withdrawals (phase 66.7, BANK-02): the suggestion is
 * only recorded on a click, an expense can be added or linked by hand, and a
 * reviewed one can be sent back.
 */

import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { expenseKeys } from "#hooks/api/query-keys/expense-keys";
import { createQueryChain } from "#test/mocks/supabase-query-mock";
import { createTestQueryClient } from "#test/utils/test-render";
import { BankReview } from "../bank-review";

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
const [ROW, OAK, ELM, UNIT, SPENT] = [1, 2, 3, 4, 5].map(uid) as [
	string,
	string,
	string,
	string,
	string,
];

const row = (over = {}) => ({
	id: ROW,
	posted_on: "2026-12-03",
	amount: 80.12,
	description: "HOME DEPOT 1234",
	account: "Checking",
	...over,
});
const LAST = {
	said: null,
	vendor_name: "Home Depot",
	category: "supplies",
	property_id: OAK,
	property: "Oak",
	unit_id: UNIT,
	unit: "1",
};
const spent = (over = {}) => ({
	id: SPENT,
	amount: 80.12,
	expense_date: "2026-12-02",
	category: "repairs",
	vendor_name: null,
	property: "Elm",
	unit: null,
	...over,
});
const BASE = {
	review_total: 1,
	review: [row()] as unknown[],
	reviewed: [] as unknown[],
	expenses: [] as unknown[],
	history: [] as unknown[],
};
const DEPOSITS = {
	review_total: 0,
	review: [] as unknown[],
	reviewed: [],
	charges: [],
	receipts: [],
	remembered: [],
	leases: [],
};
let refusal: { code: string; message: string } | null;
let ignored: ReturnType<typeof createQueryChain>;
const property = (id: string, name: string) => ({
	id,
	name,
	address_line1: "1 Example St",
	city: "Austin",
	state: "TX",
});
let properties: unknown[];

beforeEach(() => {
	vi.clearAllMocks();
	refusal = null;
	properties = [property(OAK, "Oak"), property(ELM, "Elm")];
	ignored = createQueryChain({ data: null });
	from.mockImplementation((table: string) => {
		if (table === "properties") return createQueryChain({ data: properties });
		if (table === "units")
			return createQueryChain({ data: [{ id: UNIT, unit_number: "1" }] });
		return ignored;
	});
});

async function show(over: Partial<typeof BASE> = {}, deposits = DEPOSITS) {
	rpc.mockImplementation(async (name: string) =>
		name === "get_bank_withdrawals"
			? { data: { ...BASE, ...over }, error: null }
			: name === "get_bank_deposits"
				? { data: deposits, error: null }
				: { data: null, error: refusal },
	);
	const client = createTestQueryClient();
	const refreshed = vi.spyOn(client, "invalidateQueries");
	render(
		<QueryClientProvider client={client}>
			<BankReview />
		</QueryClientProvider>,
	);
	await waitFor(() => expect(screen.queryByRole("tablist")).toBeNull());
	return () => refreshed.mock.calls.map(([filters]) => filters?.queryKey);
}
const writes = () =>
	rpc.mock.calls.filter(([name]) => !String(name).startsWith("get_"));
const button = (name: RegExp) => screen.findByRole("button", { name });
const choose = async (box: string, option: string) => {
	await userEvent.click(screen.getByRole("combobox", { name: box }));
	await userEvent.click(await screen.findByRole("option", { name: option }));
};

describe("BankWithdrawals", () => {
	it("records the payee's usual expense only when clicked", async () => {
		const refreshed = await show({ history: [LAST] });
		expect(
			await screen.findByText(
				"Same as last time: Home Depot, Supplies, Oak Unit 1.",
			),
		).toBeInTheDocument();
		expect(writes()).toEqual([]);
		await userEvent.click(await button(/^Record expense: \$80\.12, HOME/));
		await waitFor(() =>
			expect(toast.success).toHaveBeenCalledWith("Expense saved"),
		);
		expect(writes()).toEqual([
			[
				"match_bank_withdrawal",
				{
					p_transaction_id: ROW,
					p_property_id: OAK,
					p_unit_id: UNIT,
					p_category: "supplies",
					p_vendor_name: "Home Depot",
				},
			],
		]);
		expect(refreshed()).toContainEqual(expenseKeys.all);
	});

	it("links an expense already recorded instead of adding one", async () => {
		await show({ expenses: [spent()], history: [LAST] });
		expect(
			await screen.findByText("Already recorded: Repairs, Elm, Dec 2, 2026."),
		).toBeInTheDocument();
		await userEvent.click(await button(/^Match:/));
		await waitFor(() =>
			expect(toast.success).toHaveBeenCalledWith("Withdrawal matched"),
		);
		expect(writes()).toEqual([
			["match_bank_withdrawal", { p_transaction_id: ROW, p_expense_id: SPENT }],
		]);
	});

	it("offers nothing to record when it can't tell, and says how many wait", async () => {
		await show({
			review_total: 140,
			review: [row(), row({ id: uid(9), description: "", amount: 5 })],
			expenses: [spent(), spent({ id: uid(6), expense_date: "2026-12-04" })],
		});
		expect(
			await screen.findByText(
				"More than one expense you recorded fits. Choose which.",
			),
		).toBeInTheDocument();
		expect(screen.getByText("No match found.")).toBeInTheDocument();
		expect(screen.getByText(/^The newest 2 of 140\./)).toBeInTheDocument();
		expect(
			screen.queryByRole("button", { name: /^(Record|Match)/ }),
		).toBeNull();
	});

	it("adds an expense by hand, once it has a property and category", async () => {
		await show();
		await userEvent.click(await button(/^Choose:/));
		const dialog = within(await screen.findByRole("dialog"));
		expect(dialog.queryByLabelText("Did you already record it?")).toBeNull();
		const payee = dialog.getByLabelText("Payee (optional)");
		expect(payee).toHaveValue("Home Depot");
		const save = dialog.getByRole("button", { name: "Save expense" });
		await userEvent.click(save);
		expect(
			await dialog.findByText("Choose a property", {
				selector: "[role=alert] *, [role=alert]",
			}),
		).toBeVisible();
		expect(writes()).toEqual([]);
		await waitFor(() =>
			expect(dialog.getByRole("combobox", { name: "Property" })).toBeEnabled(),
		);
		await choose("Property", "Oak");
		await waitFor(() =>
			expect(dialog.getByRole("combobox", { name: "Unit" })).toBeEnabled(),
		);
		await choose("Unit", "Unit 1");
		// Another property's units are not this one's.
		await choose("Property", "Elm");
		expect(dialog.getByRole("combobox", { name: "Unit" })).toHaveTextContent(
			"Whole property",
		);
		await choose("Category", "Supplies");
		await userEvent.click(save);
		await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
		expect(writes()[0]?.[1]).toEqual({
			p_transaction_id: ROW,
			p_property_id: ELM,
			p_category: "supplies",
			p_vendor_name: "Home Depot",
		});
	});

	it("starts from the only property, and from the payee's last expense", async () => {
		properties = [property(ELM, "Elm")];
		await show();
		await userEvent.click(await button(/^Choose:/));
		await waitFor(() =>
			expect(
				screen.getByRole("combobox", { name: "Property" }),
			).toHaveTextContent("Elm"),
		);
	});

	it("fills the form from the payee's last expense", async () => {
		await show({ history: [LAST] });
		await userEvent.click(await button(/^Choose:/));
		await waitFor(() =>
			expect(
				screen.getByRole("combobox", { name: "Property" }),
			).toHaveTextContent("Oak"),
		);
		expect(
			screen.getByRole("combobox", { name: "Category" }),
		).toHaveTextContent("Supplies");
		await waitFor(() =>
			expect(screen.getByRole("combobox", { name: "Unit" })).toHaveTextContent(
				"Unit 1",
			),
		);
	});

	it("links one of any amount by hand, the likeliest listed first", async () => {
		const other = spent({ id: uid(7), amount: 50, expense_date: "2026-12-03" });
		const later = spent({ id: uid(8), expense_date: "2026-12-20" });
		await show({ expenses: [other, later, spent()] });
		await userEvent.click(await button(/^Choose:/));
		const list = screen.getByLabelText("Did you already record it?");
		expect(
			within(list)
				.getAllByRole("option")
				.map((option) => option.getAttribute("value")),
		).toEqual(["", SPENT, uid(8), uid(7)]);
		await userEvent.selectOptions(list, uid(7));
		expect(screen.queryByRole("combobox", { name: "Property" })).toBeNull();
		await userEvent.click(screen.getByRole("button", { name: "Save match" }));
		await waitFor(() =>
			expect(writes()).toEqual([
				[
					"match_bank_withdrawal",
					{ p_transaction_id: ROW, p_expense_id: uid(7) },
				],
			]),
		);
	});

	it("keeps the dialog when the database refuses, says why and reads again", async () => {
		refusal = {
			code: "22023",
			message: "That expense can no longer be matched.",
		};
		await show({ expenses: [spent()] });
		await userEvent.click(await button(/^Choose:/));
		await userEvent.selectOptions(
			screen.getByLabelText("Did you already record it?"),
			SPENT,
		);
		const reads = () =>
			rpc.mock.calls.filter(([name]) => name === "get_bank_withdrawals").length;
		const before = reads();
		await userEvent.click(screen.getByRole("button", { name: "Save match" }));
		await waitFor(() => expect(toast.error).toHaveBeenCalledOnce());
		expect(JSON.stringify(toast.error.mock.calls[0])).toContain(
			"can no longer be matched",
		);
		expect(captureException).not.toHaveBeenCalled();
		await waitFor(() => expect(reads()).toBe(before + 1));
		expect(screen.getByRole("dialog")).toBeInTheDocument();
	});

	it("sets a withdrawal aside as not an expense", async () => {
		await show();
		await userEvent.click(await button(/^Not an expense:/));
		await waitFor(() =>
			expect(toast.success).toHaveBeenCalledWith("Marked as not an expense"),
		);
		expect(from).toHaveBeenCalledWith("bank_transactions");
		expect(ignored.update).toHaveBeenCalledWith({ ignored: true });
		expect(ignored.eq).toHaveBeenCalledWith("id", ROW);
	});

	it("asks before deleting an expense it recorded, and not otherwise", async () => {
		const { id: _id, expense_date: _date, ...cost } = spent();
		const refreshed = await show({
			review_total: 0,
			review: [],
			reviewed: [
				row({ expense: { ...cost, recorded: true } }),
				row({
					id: uid(8),
					description: "LINKED",
					expense: { ...cost, recorded: false },
				}),
				row({ id: uid(9), description: "GIFT", expense: null }),
			],
		});
		expect(await screen.findAllByText("Repairs, Elm: $80.12")).toHaveLength(2);
		expect(screen.getByText("Not an expense")).toBeInTheDocument();
		expect(screen.queryByText("Withdrawals to review")).toBeNull();
		await userEvent.click(await button(/^Undo: .*HOME/));
		expect(screen.getByText(/deletes the expense/)).toBeInTheDocument();
		expect(writes()).toEqual([]);
		await userEvent.click(screen.getByRole("button", { name: "Undo" }));
		await waitFor(() => expect(writes()).toHaveLength(1));
		expect(writes()[0]).toMatchObject([
			"undo_bank_match",
			{ p_transaction_id: ROW },
		]);
		await waitFor(() => expect(refreshed()).toContainEqual(expenseKeys.all));
		await userEvent.click(await button(/^Undo: .*LINKED/));
		await waitFor(() => expect(writes()).toHaveLength(2));
	});

	it("says when the withdrawals can't load", async () => {
		rpc.mockImplementation(async (name: string) =>
			name === "get_bank_deposits"
				? { data: DEPOSITS, error: null }
				: {
						data: null,
						error: { code: "57014", message: "timeout", details: "", hint: "" },
					},
		);
		render(
			<QueryClientProvider client={createTestQueryClient()}>
				<BankReview />
			</QueryClientProvider>,
		);
		expect(
			await screen.findByText("Couldn't load your withdrawals."),
		).toBeInTheDocument();
	});
});

describe("BankReview", () => {
	const deposits = {
		...DEPOSITS,
		review_total: 3,
		review: [row({ id: uid(9) })],
	};
	const open = (withdrawals: unknown, given: unknown) => {
		rpc.mockImplementation(async (name: string) => ({
			data: name === "get_bank_deposits" ? given : withdrawals,
			error: null,
		}));
		render(
			<QueryClientProvider client={createTestQueryClient()}>
				<BankReview />
			</QueryClientProvider>,
		);
	};

	it("puts deposits and withdrawals in tabs, with how many wait", async () => {
		open(BASE, deposits);
		await screen.findByRole("tab", { name: "Deposits (3)" });
		expect(await screen.findByText("Deposits to review")).toBeInTheDocument();
		expect(screen.queryByText("Withdrawals to review")).toBeNull();
		await userEvent.click(
			await screen.findByRole("tab", { name: "Withdrawals (1)" }),
		);
		expect(screen.getByText("Withdrawals to review")).toBeInTheDocument();
	});

	it("shows deposits alone, with no tabs, when nothing was withdrawn", async () => {
		open({ ...BASE, review_total: 0, review: [] }, deposits);
		await waitFor(() => expect(screen.queryByRole("tablist")).toBeNull());
		expect(await screen.findByText("Deposits to review")).toBeInTheDocument();
	});

	it("shows nothing before a file is saved", async () => {
		open({ ...BASE, review_total: 0, review: [] }, DEPOSITS);
		await waitFor(() => expect(screen.queryByText(/to review/)).toBeNull());
	});
});
