/**
 * A-04: the Add Expense dialog shows its amount rules inline under the field
 * (it used to toast "Please enter a valid amount"), and still accepts cents
 * (`expenses.amount` is numeric(10,2) dollars).
 *
 * 66.4 D-23: it saves through the expense factory (`useCreateExpenseMutation`
 * -> `expenseMutations.create`), recording the cost on the request's property
 * and unit as a repair, never through a direct insert of its own; the
 * mutation's callbacks raise the one toast.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createQueryChain } from "#test/mocks/supabase-query-mock";
import { expectConsole } from "#test/utils/expect-console";
import { render } from "#test/utils/test-render";
import { AddExpenseDialog } from "../add-expense-dialog";

const REQUEST = "00000000-0000-4000-8000-0000000000b1";
const PROPERTY = "00000000-0000-4000-8000-0000000000c1";
const UNIT = "00000000-0000-4000-8000-0000000000d1";
const EXPENSE = "00000000-0000-4000-8000-0000000000e1";

const { OWNER, mockFrom, toastError, toastSuccess } = vi.hoisted(() => ({
	OWNER: "00000000-0000-4000-8000-0000000000a1",
	mockFrom: vi.fn(),
	toastError: vi.fn(),
	toastSuccess: vi.fn(),
}));

vi.mock("sonner", () => ({
	toast: { success: toastSuccess, error: toastError },
}));

vi.mock("#lib/supabase/client", () => ({
	createClient: () => ({ from: mockFrom }),
}));

vi.mock("#lib/supabase/get-cached-user", () => ({
	getCachedUser: async () => ({ id: OWNER }),
}));

let chain = createQueryChain({ data: { id: EXPENSE }, error: null });

beforeEach(() => {
	mockFrom.mockReset();
	chain = createQueryChain({ data: { id: EXPENSE }, error: null });
	mockFrom.mockReturnValue(chain);
	toastError.mockClear();
	toastSuccess.mockClear();
});

/** The rows the dialog's saves inserted, in order. */
function inserted(): unknown[] {
	return chain.insert?.mock.calls.map((call) => call[0]) ?? [];
}

async function openDialog(vendorName?: string) {
	const user = userEvent.setup();
	render(
		<AddExpenseDialog
			maintenanceId={REQUEST}
			propertyId={PROPERTY}
			unitId={UNIT}
			propertyName="Maple Court"
			unitNumber="4B"
			vendorName={vendorName}
		/>,
	);
	await user.click(screen.getByRole("button", { name: "Add Expense" }));
	const submit = screen
		.getAllByRole("button", { name: "Add Expense" })
		.find((b) => (b as HTMLButtonElement).type === "submit");
	if (!submit) throw new Error("no submit button");
	return { user, submit };
}

describe("AddExpenseDialog", () => {
	it("names the request's property and unit", async () => {
		await openDialog();
		expect(
			screen.getByText(
				"Record a cost for this maintenance request at Maple Court, Unit 4B.",
			),
		).toBeInTheDocument();
	});

	it("shows a missing amount inline, not as a toast", async () => {
		const { user, submit } = await openDialog();

		await user.click(submit);

		expect(await screen.findByText("Enter the amount")).toBeInTheDocument();
		expect(mockFrom).not.toHaveBeenCalled();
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
		expect(mockFrom).not.toHaveBeenCalled();
	});

	it("saves a repair with cents on the request's property and unit through the factory", async () => {
		const { user, submit } = await openDialog();

		await user.type(screen.getByLabelText("Amount *"), "12.34");
		await user.click(submit);

		await waitFor(() => expect(toastSuccess).toHaveBeenCalledOnce());
		expect(toastSuccess).toHaveBeenCalledWith("Expense saved");
		expect(mockFrom).toHaveBeenCalledWith("expenses");
		expect(inserted()).toEqual([
			expect.objectContaining({
				maintenance_request_id: REQUEST,
				property_id: PROPERTY,
				unit_id: UNIT,
				category: "repairs",
				owner_user_id: OWNER,
				status: "active",
				amount: 12.34,
				vendor_name: null,
				description: null,
			}),
		]);
		expect(toastError).not.toHaveBeenCalled();
		// The dialog closed on success.
		await waitFor(() =>
			expect(screen.queryByLabelText("Amount *")).not.toBeInTheDocument(),
		);
	});

	// QA 2026-11-29 F42: Vendor Name was blank even with a vendor assigned.
	it("prefills the assigned vendor, still editable", async () => {
		const { user, submit } = await openDialog("Ace Plumbing");
		const vendor = screen.getByLabelText("Vendor Name");
		expect(vendor).toHaveValue("Ace Plumbing");

		await user.clear(vendor);
		await user.type(vendor, "Ace Plumbing & Drain");
		await user.type(screen.getByLabelText("Amount *"), "40");
		await user.click(submit);

		await waitFor(() => expect(toastSuccess).toHaveBeenCalledOnce());
		expect(inserted()).toEqual([
			expect.objectContaining({ vendor_name: "Ace Plumbing & Drain" }),
		]);
	});

	it("leaves a refused save open, with the mutation's one sanitized toast", async () => {
		chain = createQueryChain({
			data: null,
			error: {
				code: "42501",
				message: "new row violates row-level security policy",
				details: null,
				hint: null,
			},
		});
		mockFrom.mockReturnValue(chain);
		const consoleError = expectConsole("error");
		const { user, submit } = await openDialog();

		await user.type(screen.getByLabelText("Amount *"), "25");
		await user.click(submit);

		await waitFor(() => expect(toastError).toHaveBeenCalledOnce());
		expect(toastError.mock.calls[0]?.[0]).toBe(
			"You don't have permission to perform this action.",
		);
		expect(toastSuccess).not.toHaveBeenCalled();
		expect(screen.getByLabelText("Amount *")).toBeInTheDocument();
		expect(consoleError).toHaveBeenCalledWith(
			"[mutation] Save expense failed",
			expect.anything(),
		);
	});
});

describe("AddExpenseDialog source", () => {
	const source = readFileSync(
		join(
			process.cwd(),
			"src/components/maintenance/detail/add-expense-dialog.tsx",
		),
		"utf8",
	);

	it("has no direct insert and no toast of its own", () => {
		expect(source).not.toMatch(/\.from\(/);
		expect(source).not.toMatch(/createClient/);
		expect(source).not.toMatch(/from "sonner"/);
		expect(source).toMatch(/useCreateExpenseMutation\(\)/);
	});
});
