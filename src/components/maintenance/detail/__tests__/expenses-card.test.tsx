/**
 * The maintenance request's Expenses card records repair costs through the
 * shared expense dialog (66.4 D-23, UI-17), with the request's property and
 * unit locked, category Repairs and the assigned vendor as the payee.
 *
 * Carried over from the retired maintenance-only dialog's test:
 * A-04: amount rules show inline under the field (never "Please enter a
 * valid amount" as a toast), and cents are accepted (`expenses.amount` is
 * numeric(10,2) dollars). QA 2026-11-29 F42: the assigned vendor prefills
 * the payee, still editable. The save goes through the expense factory
 * (`useCreateExpenseMutation` -> `expenseMutations.create`), never a direct
 * insert of the card's own, and the mutation's callbacks raise the one toast.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createQueryChain } from "#test/mocks/supabase-query-mock";
import { expectConsole } from "#test/utils/expect-console";
import { render } from "#test/utils/test-render";
import { ExpensesCard } from "../expenses-card";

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

vi.mock("#components/documents/documents-section", () => ({
	DocumentsSection: (props: { entityId: string; title?: string }) => (
		<section aria-label={props.title} data-entity-id={props.entityId}>
			<button type="button">Upload</button>
		</section>
	),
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

function renderCard(vendorName: string | null = null) {
	render(
		<ExpensesCard
			maintenanceId={REQUEST}
			propertyId={PROPERTY}
			unitId={UNIT}
			propertyName="Maple Court"
			unitNumber="4B"
			vendorName={vendorName}
			expenses={[]}
			loadFailed={false}
			onRetry={() => undefined}
		/>,
	);
}

async function openDialog(vendorName: string | null = null) {
	const user = userEvent.setup();
	renderCard(vendorName);
	await user.click(screen.getByRole("button", { name: "Add expense" }));
	return { user, submit: screen.getByRole("button", { name: "Save expense" }) };
}

describe("ExpensesCard: Add expense", () => {
	it("offers nothing to add while the request's property is unknown", () => {
		render(
			<ExpensesCard
				maintenanceId={REQUEST}
				propertyId={null}
				unitId={UNIT}
				propertyName={null}
				unitNumber={null}
				vendorName={null}
				expenses={[]}
				loadFailed={false}
				onRetry={() => undefined}
			/>,
		);
		expect(screen.queryByRole("button", { name: "Add expense" })).toBeNull();
	});

	it("opens the shared dialog in maintenance mode for the request's property and unit", async () => {
		await openDialog();

		expect(
			screen.getByRole("heading", { name: "Add expense" }),
		).toBeInTheDocument();
		expect(
			screen.getByText(
				"Record a cost for this maintenance request at Maple Court, Unit 4B.",
			),
		).toBeInTheDocument();
		expect(screen.queryByRole("combobox", { name: "Property" })).toBeNull();
		expect(screen.queryByRole("combobox", { name: "Unit" })).toBeNull();
		expect(screen.queryByRole("switch")).toBeNull();
		expect(
			screen.getByRole("combobox", { name: "Category" }),
		).toHaveTextContent("Repairs");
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
		const amount = screen.getByLabelText("Amount");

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

	// The property and unit are the request's: the insert sends neither and
	// the derive trigger takes them from it (66.4-22 review cycle 4).
	it("saves a repair with cents on the request, leaving its property and unit to the request", async () => {
		const { user, submit } = await openDialog();

		await user.type(screen.getByLabelText("Amount"), "12.34");
		await user.click(submit);

		await waitFor(() => expect(toastSuccess).toHaveBeenCalledOnce());
		expect(toastSuccess).toHaveBeenCalledWith("Expense saved");
		expect(mockFrom).toHaveBeenCalledWith("expenses");
		expect(inserted()).toEqual([
			expect.objectContaining({
				maintenance_request_id: REQUEST,
				category: "repairs",
				owner_user_id: OWNER,
				status: "active",
				amount: 12.34,
			}),
		]);
		// Empty payee and description are left out of the INSERT, not NULL.
		expect(inserted()[0]).not.toHaveProperty("vendor_name");
		expect(inserted()[0]).not.toHaveProperty("description");
		expect(inserted()[0]).not.toHaveProperty("property_id");
		expect(inserted()[0]).not.toHaveProperty("unit_id");
		expect(toastError).not.toHaveBeenCalled();
		// No receipt chosen, so there is nothing left to do (UX-11).
		await waitFor(() =>
			expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
		);
	});

	it("offers receipts in the form here too", async () => {
		await openDialog();
		expect(screen.getByLabelText("Receipts (optional)")).toHaveAttribute(
			"type",
			"file",
		);
	});

	// QA 2026-11-29 F42: the payee was blank even with a vendor assigned.
	it("prefills the assigned vendor as the payee, still editable", async () => {
		const { user, submit } = await openDialog("Ace Plumbing");
		const payee = screen.getByLabelText("Payee (optional)");
		expect(payee).toHaveValue("Ace Plumbing");

		await user.clear(payee);
		await user.type(payee, "Ace Plumbing & Drain");
		await user.type(screen.getByLabelText("Amount"), "40");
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

		await user.type(screen.getByLabelText("Amount"), "25");
		await user.click(submit);

		await waitFor(() => expect(toastError).toHaveBeenCalledOnce());
		expect(toastError.mock.calls[0]?.[0]).toBe(
			"You don't have permission to perform this action.",
		);
		expect(toastSuccess).not.toHaveBeenCalled();
		expect(screen.getByLabelText("Amount")).toBeInTheDocument();
		expect(consoleError).toHaveBeenCalledWith(
			"[mutation] Save expense failed",
			expect.anything(),
		);
	});
});

describe("ExpensesCard source", () => {
	const dir = join(process.cwd(), "src/components/maintenance/detail");

	it("records through the shared dialog, with no insert or toast of its own", () => {
		const source = readFileSync(join(dir, "expenses-card.tsx"), "utf8");
		expect(source).not.toMatch(/\.from\(/);
		expect(source).not.toMatch(/createClient/);
		expect(source).not.toMatch(/from "sonner"/);
		expect(source).toMatch(/<ExpenseDialog\b/);
		expect(source).toMatch(/mode="maintenance"/);
	});
});
