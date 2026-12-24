/**
 * The lease's Security deposit card (66.6 DEP-01), over a faked Supabase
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
vi.mock("sonner", () => ({ toast: toastMock }));

import { DepositCard } from "../deposit-card";

const LEASE_ID = "8c1d5f3a-2b64-4a9e-b7c3-1e5d9f0a2b48";
const FIRST = "3f9a1c2e-5b7d-4e21-9c8a-6d4f2b1e7a30";
const SECOND = "b2e4d6f8-1a3c-4b5d-8e9f-0a1b2c3d4e5f";
const REVERSAL = "c3e4d6f8-1a3c-4b5d-8e9f-0a1b2c3d4e5f";

const row = (id: string, amount: number, extra: object = {}) => ({
	id,
	amount,
	entry_date: "2026-12-01",
	held_where: null,
	reverses_id: null,
	...extra,
});

function show(rows: unknown[], agreedDeposit = 1500) {
	const chain = createQueryChain({ data: rows });
	fromMock.mockReturnValue(chain);
	render(<DepositCard leaseId={LEASE_ID} agreedDeposit={agreedDeposit} />);
	return chain;
}

describe("DepositCard", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		rpcMock.mockResolvedValue({ data: null, error: null });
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
		expect(screen.getByText("Dec 1, 2026, Chase")).toBeInTheDocument();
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
				name: "Reverse entry: $200.00, Dec 1, 2026",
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
		expect(fromMock).toHaveBeenCalledTimes(2);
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
		render(<DepositCard leaseId={LEASE_ID} agreedDeposit={1500} />);
		expect(
			await screen.findByText("We couldn't load this lease's deposits."),
		).toBeInTheDocument();
		expect(screen.queryByText("Held")).toBeNull();
	});
});
