/**
 * A-04: the Add Expense dialog shows its amount rules inline under the field
 * (it used to toast "Please enter a valid amount"), and still accepts cents
 * (`expenses.amount` is numeric(10,2) dollars).
 */
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render } from "#test/utils/test-render";
import { AddExpenseDialog } from "../add-expense-dialog";

const { inserts, toastError } = vi.hoisted(() => ({
	inserts: [] as unknown[],
	toastError: vi.fn(),
}));

vi.mock("sonner", () => ({
	toast: { success: vi.fn(), error: toastError },
}));

vi.mock("#lib/supabase/client", () => ({
	createClient: () => ({
		from: () => ({
			insert: async (row: unknown) => {
				inserts.push(row);
				return { error: null };
			},
		}),
	}),
}));

beforeEach(() => {
	inserts.length = 0;
	toastError.mockClear();
});

async function openDialog(vendorName?: string) {
	const user = userEvent.setup();
	const onSuccess = vi.fn();
	render(
		<AddExpenseDialog
			maintenanceId="req-1"
			vendorName={vendorName}
			onSuccess={onSuccess}
		/>,
	);
	await user.click(screen.getByRole("button", { name: "Add Expense" }));
	const submit = screen
		.getAllByRole("button", { name: "Add Expense" })
		.find((b) => (b as HTMLButtonElement).type === "submit");
	if (!submit) throw new Error("no submit button");
	return { user, submit, onSuccess };
}

describe("AddExpenseDialog", () => {
	it("shows a missing amount inline, not as a toast", async () => {
		const { user, submit } = await openDialog();

		await user.click(submit);

		expect(await screen.findByText("Enter the amount")).toBeInTheDocument();
		expect(inserts).toHaveLength(0);
		expect(toastError).not.toHaveBeenCalled();
	});

	it("rejects $0 and sub-cent amounts inline", async () => {
		const { user, submit } = await openDialog();
		const amount = screen.getByLabelText("Amount *");

		await user.type(amount, "0");
		await user.click(submit);
		expect(
			await screen.findByText("Enter an amount greater than $0"),
		).toBeInTheDocument();

		await user.clear(amount);
		await user.type(amount, "12.345");
		expect(
			await screen.findByText("Enter dollars and cents, like 12.34"),
		).toBeInTheDocument();
		expect(inserts).toHaveLength(0);
	});

	it("saves an amount with cents", async () => {
		const { user, submit, onSuccess } = await openDialog();

		await user.type(screen.getByLabelText("Amount *"), "12.34");
		await user.click(submit);

		await waitFor(() => expect(onSuccess).toHaveBeenCalled());
		expect(inserts).toEqual([
			expect.objectContaining({
				maintenance_request_id: "req-1",
				amount: 12.34,
				vendor_name: null,
				description: null,
			}),
		]);
	});

	// QA 2026-11-29 F42: Vendor Name was blank even with a vendor assigned.
	it("prefills the assigned vendor, still editable", async () => {
		const { user, submit, onSuccess } = await openDialog("Ace Plumbing");
		const vendor = screen.getByLabelText("Vendor Name");
		expect(vendor).toHaveValue("Ace Plumbing");

		await user.clear(vendor);
		await user.type(vendor, "Ace Plumbing & Drain");
		await user.type(screen.getByLabelText("Amount *"), "40");
		await user.click(submit);

		await waitFor(() => expect(onSuccess).toHaveBeenCalled());
		expect(inserts).toEqual([
			expect.objectContaining({ vendor_name: "Ace Plumbing & Drain" }),
		]);
	});
});
