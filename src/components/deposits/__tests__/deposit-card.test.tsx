/**
 * The lease's Security deposit card (66.6 DEP-01, DEP-02), over a faked Supabase
 * client: what it says is held, what it sends, and what it refuses to claim.
 */

import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { formatLocalYmd } from "#lib/formatters/date";
import { createQueryChain } from "#test/mocks/supabase-query-mock";
import { render } from "#test/utils/test-render";

const { fromMock, rpcMock, toastMock } = vi.hoisted(() => ({
	fromMock: vi.fn(),
	rpcMock: vi.fn(),
	toastMock: { success: vi.fn(), error: vi.fn(), warning: vi.fn() },
}));
vi.mock("#lib/supabase/client", () => ({
	createClient: () => ({ from: fromMock, rpc: rpcMock }),
}));
// The letter window has its own test.
vi.mock("../deposit-letter-dialog", () => ({
	DepositLetterDialog: ({ open }: { open: boolean }) =>
		open ? <p>Letter window</p> : null,
}));
vi.mock("sonner", () => ({ toast: toastMock }));

import { DepositCard } from "../deposit-card";

const LEASE_ID = "8c1d5f3a-2b64-4a9e-b7c3-1e5d9f0a2b48";
const FIRST = "3f9a1c2e-5b7d-4e21-9c8a-6d4f2b1e7a30";
const SECOND = "b2e4d6f8-1a3c-4b5d-8e9f-0a1b2c3d4e5f";
const REVERSAL = "c3e4d6f8-1a3c-4b5d-8e9f-0a1b2c3d4e5f";

const PROPERTY_ID = "d4e4d6f8-1a3c-4b5d-8e9f-0a1b2c3d4e5f";
const CHARGE = "e5e4d6f8-1a3c-4b5d-8e9f-0a1b2c3d4e5f";
const ROOM = "f6e4d6f8-1a3c-4b5d-8e9f-0a1b2c3d4e5f";
const EXPENSE = "a7e4d6f8-1a3c-4b5d-8e9f-0a1b2c3d4e5f";

const row = (id: string, amount: number, extra: object = {}) => ({
	id,
	kind: "received",
	amount,
	entry_date: "2026-12-01",
	held_where: null,
	reason: null,
	description: null,
	reverses_id: null,
	inspection_rooms: null,
	expenses: null,
	...extra,
});

const ledgerCharge = {
	id: CHARGE,
	kind: "charge",
	type: "rent",
	amount: "900.00",
	entry_date: "2026-11-01",
	due_date: "2026-11-01",
	late_after: "2026-11-06",
	description: "Monthly rent",
	method: null,
	reverses_id: null,
	charge_id: null,
	receipts_sum: "650.00",
	created_at: "2026-11-01T00:00:00Z",
};

interface Tables {
	leases?: unknown;
	inspection_rooms?: unknown[];
	expenses?: unknown[];
	state?: string;
}

function show(rows: unknown[], tables: Tables = {}) {
	const chain = createQueryChain({ data: rows });
	fromMock.mockImplementation((table: string) => {
		if (table === "deposit_entries") return chain;
		if (table === "leases")
			return createQueryChain({
				data: tables.leases ?? { deposit_settlements: null, tenants: null },
			});
		if (table === "inspection_rooms")
			return createQueryChain({ data: tables.inspection_rooms ?? [] });
		if (table === "expenses")
			return createQueryChain({ data: tables.expenses ?? [] });
		throw new Error(`unexpected table ${table}`);
	});
	render(
		<DepositCard
			leaseId={LEASE_ID}
			agreedDeposit={1500}
			propertyId={PROPERTY_ID}
			propertyState={tables.state ?? "TX"}
		/>,
	);
	return chain;
}

async function choose(
	user: ReturnType<typeof userEvent.setup>,
	field: string | RegExp,
	option: string | RegExp,
) {
	await user.click(await screen.findByRole("combobox", { name: field }));
	await user.click(await screen.findByRole("option", { name: option }));
}

async function openDialog(
	user: ReturnType<typeof userEvent.setup>,
	name: string,
) {
	await user.click(await screen.findByRole("button", { name }));
	return screen.findByRole("dialog");
}

describe("DepositCard", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		rpcMock.mockImplementation((name: string) =>
			Promise.resolve({
				data: name === "get_lease_ledger" ? [ledgerCharge] : null,
				error: null,
			}),
		);
	});

	it("shows the agreed amount as not recorded, never as held", async () => {
		const chain = show([]);
		expect(await screen.findByText("$0.00")).toBeInTheDocument();
		expect(
			screen.getByText("$1,500.00 in the lease, $1,500.00 not yet recorded"),
		).toBeInTheDocument();
		expect(fromMock).toHaveBeenCalledWith("deposit_entries");
		expect(chain.eq).toHaveBeenCalledWith("lease_id", LEASE_ID);
	});

	it("adds up parts to the cent and says nothing once they match", async () => {
		show([row(FIRST, 1000.1), row(SECOND, 499.9, { held_where: "Chase" })]);
		expect(await screen.findByText("$1,500.00")).toBeInTheDocument();
		expect(screen.getByText("$1,500.00 in the lease")).toBeInTheDocument();
		expect(screen.getAllByText("Received, Dec 1, 2026")).toHaveLength(2);
		expect(screen.getByText("Chase")).toBeInTheDocument();
	});

	it("says when more is held than the lease agrees", async () => {
		show([row(FIRST, 1600)]);
		expect(
			await screen.findByText(
				"$1,500.00 in the lease, $100.00 more than the lease",
			),
		).toBeInTheDocument();
	});

	it("nets a reversed entry to zero and lists it once, with no second reversal", async () => {
		show([
			row(REVERSAL, -1500, { reverses_id: FIRST }),
			row(FIRST, 1500),
			row(SECOND, 200),
		]);
		const items = await screen.findAllByRole("listitem");
		expect(items).toHaveLength(2);
		expect(within(items[0] as HTMLElement).getByText("Reversed")).toBeVisible();
		expect(within(items[0] as HTMLElement).queryByRole("button")).toBeNull();
		expect(
			within(items[1] as HTMLElement).getByRole("button", {
				name: "Reverse entry: Received, $200.00, Dec 1, 2026",
			}),
		).toBeInTheDocument();
		expect(
			screen.getByText("$1,500.00 in the lease, $1,300.00 not yet recorded"),
		).toBeInTheDocument();
	});

	it("records dollars unscaled, filled from what is still missing", async () => {
		const user = userEvent.setup();
		show([row(FIRST, 1000)]);
		await user.click(
			await screen.findByRole("button", { name: "Record deposit" }),
		);
		const dialog = await screen.findByRole("dialog");
		expect(within(dialog).getByLabelText("Amount received")).toHaveValue(500);
		await user.type(
			within(dialog).getByLabelText("Where it's held (optional)"),
			" Chase savings ",
		);
		await user.click(
			within(dialog).getByRole("button", { name: "Record deposit" }),
		);
		await waitFor(() =>
			expect(rpcMock).toHaveBeenCalledWith("record_deposit_received", {
				p_lease_id: LEASE_ID,
				p_amount: 500,
				p_received_date: formatLocalYmd(new Date()),
				p_held_where: "Chase savings",
			}),
		);
		await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
		expect(toastMock.success).toHaveBeenCalledTimes(1);
		expect(
			fromMock.mock.calls.filter(([table]) => table === "deposit_entries"),
		).toHaveLength(2);
	});

	it("records nothing without an amount", async () => {
		const user = userEvent.setup();
		show([row(FIRST, 1500)]);
		await user.click(
			await screen.findByRole("button", { name: "Record deposit" }),
		);
		const dialog = await screen.findByRole("dialog");
		await user.click(
			within(dialog).getByRole("button", { name: "Record deposit" }),
		);
		expect(
			await within(dialog).findByText("Enter an amount greater than $0."),
		).toBeInTheDocument();
		expect(rpcMock).not.toHaveBeenCalled();
	});

	it("reverses only after the owner confirms", async () => {
		const user = userEvent.setup();
		show([row(FIRST, 1500)]);
		await user.click(
			await screen.findByRole("button", { name: /^Reverse entry: / }),
		);
		expect(rpcMock).not.toHaveBeenCalled();
		await user.click(
			await screen.findByRole("button", { name: "Reverse entry" }),
		);
		await waitFor(() =>
			expect(rpcMock).toHaveBeenCalledWith("reverse_deposit_entry", {
				p_entry_id: FIRST,
				p_today: formatLocalYmd(new Date()),
			}),
		);
	});

	it("shows no amount held when the read fails", async () => {
		fromMock.mockReturnValue(
			createQueryChain({ error: { code: "42501", message: "denied" } }),
		);
		render(
			<DepositCard
				leaseId={LEASE_ID}
				agreedDeposit={1500}
				propertyId={null}
				propertyState={null}
			/>,
		);
		expect(
			await screen.findByText("We couldn't load this lease's deposits."),
		).toBeInTheDocument();
		expect(screen.queryByText("Held")).toBeNull();
	});

	it("holds what is left after deductions and returns, and still compares the received total", async () => {
		show([
			row(FIRST, 1500),
			row(SECOND, -200, {
				kind: "deduction",
				reason: "cleaning",
				description: "Oven",
				inspection_rooms: { room_name: "Kitchen" },
				expenses: { vendor_name: "Example Cleaners", description: "Clean" },
			}),
			row(REVERSAL, -1000, { kind: "returned", description: "Check 12" }),
		]);
		expect(await screen.findByText("$300.00")).toBeInTheDocument();
		expect(screen.getByText("$1,500.00 in the lease")).toBeInTheDocument();
		expect(
			screen.getByText(
				"$1,500.00 received, $200.00 deducted, $1,000.00 returned",
			),
		).toBeInTheDocument();
		for (const text of [
			"Cleaning, Dec 1, 2026",
			"Oven",
			"Room: Kitchen",
			"Expense: Example Cleaners",
			"Returned, Dec 1, 2026",
			"Check 12",
		])
			expect(screen.getByText(text)).toBeInTheDocument();
	});

	it("leaves a fully reversed return out of the totals line", async () => {
		show([
			row(FIRST, 1500),
			row(SECOND, -200, { kind: "deduction", reason: "damage" }),
			row(REVERSAL, -400, { kind: "returned" }),
			row(ROOM, 400, { kind: "returned", reverses_id: REVERSAL }),
		]);
		expect(
			await screen.findByText("$1,500.00 received, $200.00 deducted"),
		).toBeInTheDocument();
	});

	it("offers a deduction or return only while something is held", async () => {
		show([row(FIRST, 500), row(SECOND, -500, { kind: "returned" })]);
		await screen.findByText("$0.00");
		expect(screen.queryByRole("button", { name: "Add deduction" })).toBeNull();
		expect(screen.queryByRole("button", { name: "Record return" })).toBeNull();
	});

	it("pays a rent charge from the deposit, filled with what is still owed", async () => {
		const user = userEvent.setup();
		show([row(FIRST, 1500)]);
		const dialog = await openDialog(user, "Add deduction");
		await choose(user, "Reason", "Rent or charges owed");
		await choose(user, "Charge it pays", "Rent November 2026 · $250.00 due");
		expect(within(dialog).getByLabelText("Amount kept")).toHaveValue(250);
		await user.click(
			within(dialog).getByRole("button", { name: "Add deduction" }),
		);
		await waitFor(() =>
			expect(rpcMock).toHaveBeenCalledWith("record_deposit_deduction", {
				p_lease_id: LEASE_ID,
				p_amount: 250,
				p_deducted_on: formatLocalYmd(new Date()),
				p_reason: "unpaid_rent",
				p_description: "Rent November 2026",
				p_charge_id: CHARGE,
			}),
		);
		await waitFor(() =>
			expect(toastMock.success).toHaveBeenCalledWith("Deduction recorded"),
		);
		// The payment changed the rent ledger too, so it is read a second time.
		await waitFor(() =>
			expect(
				rpcMock.mock.calls.filter(([name]) => name === "get_lease_ledger"),
			).toHaveLength(2),
		);
	});

	it("refuses rent owed with no charge chosen", async () => {
		const user = userEvent.setup();
		show([row(FIRST, 1500)]);
		const dialog = await openDialog(user, "Add deduction");
		await choose(user, "Reason", "Rent or charges owed");
		await user.type(within(dialog).getByLabelText("Amount kept"), "10");
		await user.type(within(dialog).getByLabelText("Description"), "Rent");
		await user.click(
			within(dialog).getByRole("button", { name: "Add deduction" }),
		);
		expect(
			await within(dialog).findByText(
				"Choose which charge this deduction pays.",
			),
		).toBeInTheDocument();
		expect(rpcMock).not.toHaveBeenCalledWith(
			"record_deposit_deduction",
			expect.anything(),
		);
	});

	it("links a room and an expense, and never keeps more than is held", async () => {
		const user = userEvent.setup();
		show([row(FIRST, 100)], {
			inspection_rooms: [{ id: ROOM, room_name: "Kitchen", inspections: {} }],
			expenses: [
				{
					id: EXPENSE,
					amount: 235,
					description: "Deep clean",
					expense_date: "2026-12-02",
					vendor_name: "Example Cleaners",
					category: "cleaning_maintenance",
					property_id: PROPERTY_ID,
					unit_id: null,
					maintenance_request_id: null,
					recurrence_id: null,
					status: "active",
					created_at: "2026-12-02T00:00:00Z",
					properties: null,
					units: null,
				},
			],
		});
		const dialog = await openDialog(user, "Add deduction");
		await choose(user, "Reason", "Cleaning");
		await choose(user, "Move-out inspection room (optional)", "Kitchen");
		await choose(user, "Expense (optional)", /Example Cleaners/);
		const amount = within(dialog).getByLabelText("Amount kept");
		expect(amount).toHaveValue(100);
		await user.clear(amount);
		await user.type(amount, "100.01");
		const submit = within(dialog).getByRole("button", {
			name: "Add deduction",
		});
		await user.click(submit);
		expect(
			await within(dialog).findByText("You hold $100.00 for this lease."),
		).toBeInTheDocument();
		expect(rpcMock).not.toHaveBeenCalledWith(
			"record_deposit_deduction",
			expect.anything(),
		);
		await user.clear(amount);
		await user.type(amount, "80");
		await user.click(submit);
		await waitFor(() =>
			expect(rpcMock).toHaveBeenCalledWith("record_deposit_deduction", {
				p_lease_id: LEASE_ID,
				p_amount: 80,
				p_deducted_on: formatLocalYmd(new Date()),
				p_reason: "cleaning",
				p_description: "Deep clean",
				p_inspection_room_id: ROOM,
				p_expense_id: EXPENSE,
			}),
		);
	});

	it("records a return of what is held, with the tenant's move-out day", async () => {
		const user = userEvent.setup();
		show([row(FIRST, 700)], {
			leases: {
				deposit_settlements: null,
				tenants: { move_out_date: "2026-11-30" },
			},
		});
		expect(await screen.findByText("Not recorded")).toBeInTheDocument();
		const dialog = await openDialog(user, "Record return");
		expect(within(dialog).getByLabelText("Amount returned")).toHaveValue(700);
		await user.click(
			within(dialog).getByRole("button", { name: "Record return" }),
		);
		await waitFor(() =>
			expect(rpcMock).toHaveBeenCalledWith("record_deposit_returned", {
				p_lease_id: LEASE_ID,
				p_amount: 700,
				p_returned_on: formatLocalYmd(new Date()),
				p_moved_out_on: "2026-11-30",
			}),
		);
	});

	it("does not take a move-out still to come as the day, and asks for one", async () => {
		const user = userEvent.setup();
		show([row(FIRST, 700)], {
			leases: {
				deposit_settlements: null,
				tenants: { move_out_date: "2099-01-31" },
			},
		});
		await screen.findByText("Not recorded");
		const dialog = await openDialog(user, "Record return");
		await user.click(
			within(dialog).getByRole("button", { name: "Record return" }),
		);
		expect(
			await within(dialog).findByText("Choose the day the tenant moved out."),
		).toBeInTheDocument();
		expect(rpcMock).not.toHaveBeenCalledWith(
			"record_deposit_returned",
			expect.anything(),
		);
	});

	it("changes a saved move-out day", async () => {
		const user = userEvent.setup();
		show([row(FIRST, 700)], {
			leases: {
				deposit_settlements: { moved_out_on: "2026-11-29" },
				tenants: { move_out_date: "2026-11-30" },
			},
		});
		expect(await screen.findByText("Nov 29, 2026")).toBeInTheDocument();
		const dialog = await openDialog(user, "Change move-out day");
		await user.click(within(dialog).getByRole("button", { name: "Save day" }));
		await waitFor(() =>
			expect(rpcMock).toHaveBeenCalledWith("set_deposit_moved_out", {
				p_lease_id: LEASE_ID,
				p_moved_out_on: "2026-11-29",
			}),
		);
	});

	it("says a rent deduction's reversal also reverses the payment", async () => {
		const user = userEvent.setup();
		show([
			row(FIRST, 1500),
			row(SECOND, -200, {
				kind: "deduction",
				reason: "unpaid_rent",
				description: "Rent",
			}),
		]);
		await user.click(
			await screen.findByRole("button", {
				name: /^Reverse entry: Rent or charges owed/,
			}),
		);
		expect(
			await screen.findByText(
				/\$200\.00 goes back to the amount held\. The payment it recorded on the rent ledger is reversed too\./,
			),
		).toBeInTheDocument();
	});

	const movedOut = (day: string) => ({
		leases: { deposit_settlements: { moved_out_on: day }, tenants: null },
	});

	it("counts the due date from move-out and warns once it has passed", async () => {
		show([row(FIRST, 1500)], movedOut("2020-01-31"));
		expect(
			await screen.findByText("Texas return deadline"),
		).toBeInTheDocument();
		expect(
			screen.getByText("Was due by Mar 1, 2020, counted from move-out"),
		).toHaveClass("text-warning-text");
		expect(
			screen.getByRole("link", { name: /Tex\. Prop\. Code/ }),
		).toHaveAttribute(
			"href",
			"https://statutes.capitol.texas.gov/Docs/PR/htm/PR.92.htm",
		);
	});

	it("does not warn once nothing is held", async () => {
		show(
			[row(FIRST, 1500), row(SECOND, -1500, { kind: "returned" })],
			movedOut("2020-01-31"),
		);
		expect(
			await screen.findByText("Due by Mar 1, 2020, counted from move-out"),
		).not.toHaveClass("text-warning-text");
	});

	it("asks for the move-out day before it shows a date", async () => {
		show([row(FIRST, 1500)]);
		expect(
			await screen.findByText("Set the move-out day to see the date."),
		).toBeInTheDocument();
	});

	it("shows Pennsylvania's rule with no date, and says interest is not worked out", async () => {
		show([row(FIRST, 1500)], { ...movedOut("2026-12-01"), state: "PA" });
		expect(
			await screen.findByText("Pennsylvania return deadline"),
		).toBeInTheDocument();
		expect(
			screen.getByText(/No date shown: the count here can depend/),
		).toBeInTheDocument();
		expect(screen.queryByText(/ue by/)).toBeNull();
		expect(screen.getByText(/Interest can be owed here/)).toBeInTheDocument();
	});

	it("shows no rule for a state it does not hold", async () => {
		show([row(FIRST, 1500)], { state: "SY" });
		expect(await screen.findByText("Not recorded")).toBeInTheDocument();
		expect(screen.queryByText(/return deadline/)).toBeNull();
	});

	it("offers the letter once something was kept or returned", async () => {
		const user = userEvent.setup();
		show([
			row(FIRST, 1500),
			row(SECOND, -200, { kind: "deduction", reason: "cleaning" }),
		]);
		await user.click(
			await screen.findByRole("button", { name: "Deposit letter" }),
		);
		expect(screen.getByText("Letter window")).toBeInTheDocument();
	});

	it("offers no letter while only a deposit is recorded", async () => {
		show([row(FIRST, 1500)]);
		expect(
			await screen.findByRole("button", { name: "Add deduction" }),
		).toBeInTheDocument();
		expect(screen.queryByRole("button", { name: "Deposit letter" })).toBeNull();
	});
});
