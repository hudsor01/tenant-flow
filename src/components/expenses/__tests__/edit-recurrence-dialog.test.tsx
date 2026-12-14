/**
 * 66.4 EXP-03, UI-SPEC S4 "Edit recurring expense" (UI-15, C-8): the rule
 * edit dialog offers exactly the columns the owner may change, shows the
 * frequency and first date as read-only text, sends only the six editable
 * values, and toasts nothing itself (the hook owns the one toast).
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ExpenseRecurrenceRow } from "#hooks/api/query-keys/expense-recurrence-keys";
import { createQueryChain } from "#test/mocks/supabase-query-mock";
import { render } from "#test/utils/test-render";
import { EditRecurrenceDialog } from "../edit-recurrence-dialog";

const PROPERTY = "00000000-0000-4000-8000-0000000000a1";
const UNIT = "00000000-0000-4000-8000-0000000000b1";
const GONE_UNIT = "00000000-0000-4000-8000-0000000000b9";
const RULE = "00000000-0000-4000-8000-0000000000e1";

const mocks = vi.hoisted(() => ({
	from: vi.fn(),
	update: vi.fn(),
	logError: vi.fn(),
	logInfo: vi.fn(),
	/**
	 * The rule's latest entry date as get_expense_recurrence_bounds returns
	 * it (the later of the last occurrence added and any entry), or none.
	 */
	latestEntryDate: null as string | null,
	rpc: vi.fn(),
}));

vi.mock("#lib/frontend-logger", () => ({
	createLogger: () => ({
		debug: vi.fn(),
		info: mocks.logInfo,
		warn: vi.fn(),
		error: mocks.logError,
	}),
}));

vi.mock("#lib/supabase/client", () => ({
	createClient: () => ({ from: mocks.from, rpc: mocks.rpc }),
}));

vi.mock("#hooks/api/use-expense-mutations", async () => ({
	// The hook's own predicate: the dialog closes on what the hook settles.
	isEditTargetGone: (
		await vi.importActual<typeof import("#hooks/api/use-expense-mutations")>(
			"#hooks/api/use-expense-mutations",
		)
	).isEditTargetGone,
	useUpdateExpenseRecurrenceMutation: () => ({ mutateAsync: mocks.update }),
}));

function rule(
	overrides: Partial<ExpenseRecurrenceRow> = {},
): ExpenseRecurrenceRow {
	return {
		id: RULE,
		property_id: PROPERTY,
		unit_id: null,
		category: "mortgage_interest",
		vendor_name: "First Bank",
		amount: 1450,
		description: null,
		frequency: "monthly",
		start_date: "2026-01-31",
		end_date: null,
		next_due_date: "2026-12-31",
		active: true,
		created_at: "2026-11-01T00:00:00+00:00",
		updated_at: "2026-11-01T00:00:00+00:00",
		property_name: "Maple Court",
		property_status: "active",
		unit_number: null,
		...overrides,
	};
}

beforeEach(() => {
	vi.clearAllMocks();
	mocks.update.mockResolvedValue(undefined);
	// The fixture rule (monthly from Jan 31, next Dec 31) has added Nov 30.
	mocks.latestEntryDate = "2026-11-30";
	mocks.rpc.mockImplementation(async () => ({
		data: {
			entry_latest_date: null,
			entry_bound: null,
			entry_bound_date: null,
			latest_entry_date: mocks.latestEntryDate,
		},
		error: null,
	}));
	mocks.from.mockImplementation(() => {
		const chain = createQueryChain({ data: [] });
		chain["eq"] = vi.fn((_column: string, propertyId: string) =>
			createQueryChain({
				data:
					propertyId === PROPERTY
						? [{ id: UNIT, property_id: PROPERTY, unit_number: "4B" }]
						: [],
			}),
		);
		return chain;
	});
});

function renderDialog(row: ExpenseRecurrenceRow = rule()) {
	const onOpenChange = vi.fn();
	const view = render(
		<EditRecurrenceDialog rule={row} open onOpenChange={onOpenChange} />,
	);
	return { onOpenChange, ...view };
}

async function unitsLoaded() {
	await waitFor(() =>
		expect(screen.getByRole("combobox", { name: "Unit" })).toBeEnabled(),
	);
}

describe("EditRecurrenceDialog", () => {
	it("names the rule's property, frequency and first date, and focuses Amount", async () => {
		renderDialog(rule({ frequency: "quarterly" }));

		expect(
			screen.getByRole("heading", { name: "Edit recurring expense" }),
		).toBeInTheDocument();
		expect(
			screen.getByText("Maple Court. Repeats quarterly from Jan 31, 2026."),
		).toBeInTheDocument();
		expect(screen.getByLabelText("Amount")).toHaveFocus();
		expect(screen.getByLabelText("Amount")).toHaveValue(1450);
		await unitsLoaded();
	});

	it("offers only the editable fields, in order, with the read-only note", async () => {
		renderDialog();

		const labels = Array.from(document.querySelectorAll("label")).map(
			(label) => label.textContent,
		);
		expect(labels).toEqual([
			"Amount",
			"Category",
			"Unit",
			"Payee (optional)",
			"Description (optional)",
			"Last date (optional)",
		]);
		expect(screen.queryByRole("combobox", { name: "Repeats" })).toBeNull();
		expect(screen.queryByLabelText(/first date/i)).toBeNull();
		expect(
			screen.getByText(
				"Changes apply to entries added from now on; entries already added keep their details. To change how often it repeats or its first date, stop it and add a new recurring expense.",
			),
		).toHaveClass("text-xs", "text-muted-foreground");
		expect(
			screen.getByRole("button", { name: "Save changes" }),
		).toBeInTheDocument();
		await unitsLoaded();
	});

	it("lists Whole property first, then the property's units", async () => {
		const user = userEvent.setup();
		renderDialog();
		await unitsLoaded();
		const unit = screen.getByRole("combobox", { name: "Unit" });
		expect(unit).toHaveTextContent("Whole property");

		await user.click(unit);
		const options = await screen.findAllByRole("option");
		expect(options.map((option) => option.textContent)).toEqual([
			"Whole property",
			"Unit 4B",
		]);
	});

	it("keeps a unit the property no longer lists selectable", async () => {
		renderDialog(rule({ unit_id: GONE_UNIT, unit_number: "9" }));
		await unitsLoaded();
		expect(screen.getByRole("combobox", { name: "Unit" })).toHaveTextContent(
			"Unit 9",
		);
	});

	it("sends only the six editable values and closes on success", async () => {
		const user = userEvent.setup();
		const { onOpenChange } = renderDialog(
			rule({ unit_id: UNIT, unit_number: "4B", end_date: "2027-06-30" }),
		);
		await unitsLoaded();

		const amount = screen.getByLabelText("Amount");
		await user.clear(amount);
		await user.type(amount, "1500.25");
		await user.click(screen.getByRole("combobox", { name: "Unit" }));
		await user.click(
			await screen.findByRole("option", { name: "Whole property" }),
		);
		await user.clear(screen.getByLabelText("Payee (optional)"));
		await user.type(
			screen.getByLabelText("Description (optional)"),
			"Monthly mortgage",
		);
		fireEvent.change(screen.getByLabelText("Last date (optional)"), {
			target: { value: "" },
		});
		await user.click(screen.getByRole("button", { name: "Save changes" }));

		await waitFor(() => expect(mocks.update).toHaveBeenCalledTimes(1));
		expect(mocks.update).toHaveBeenCalledWith({
			id: RULE,
			amount: "1500.25",
			category: "mortgage_interest",
			unit_id: null,
			vendor_name: "",
			description: "Monthly mortgage",
			end_date: "",
		});
		await waitFor(() =>
			expect(onOpenChange).toHaveBeenCalledExactlyOnceWith(false),
		);
	});

	it("shows a last date before the first date inline and saves nothing", async () => {
		const user = userEvent.setup();
		// A rule that has added nothing yet: no latest entry date.
		mocks.latestEntryDate = null;
		const { onOpenChange } = renderDialog(
			rule({ start_date: "2027-01-31", next_due_date: "2027-01-31" }),
		);
		await unitsLoaded();

		fireEvent.change(screen.getByLabelText("Last date (optional)"), {
			target: { value: "2026-12-31" },
		});
		await user.click(screen.getByRole("button", { name: "Save changes" }));

		expect(
			await screen.findByText(
				"The last date must be on or after the first date.",
			),
		).toBeInTheDocument();
		expect(mocks.update).not.toHaveBeenCalled();
		expect(onOpenChange).not.toHaveBeenCalled();
	});

	// 66.4-22 review cycle 3: the rule (monthly from Jan 31, next Dec 31)
	// already added Nov 30; an earlier last date would leave that entry
	// counted past the rule's own last date.
	it("refuses a last date before the latest entry already added", async () => {
		const user = userEvent.setup();
		const { onOpenChange } = renderDialog();
		await unitsLoaded();

		fireEvent.change(screen.getByLabelText("Last date (optional)"), {
			target: { value: "2026-11-29" },
		});
		await user.click(screen.getByRole("button", { name: "Save changes" }));

		expect(
			await screen.findByText(
				"The last date must be on or after Nov 30, 2026, the date of the last entry already added.",
			),
		).toBeInTheDocument();
		expect(mocks.update).not.toHaveBeenCalled();
		expect(onOpenChange).not.toHaveBeenCalled();
	});

	it("saves a last date on the latest entry already added", async () => {
		const user = userEvent.setup();
		const { onOpenChange } = renderDialog();
		await unitsLoaded();

		fireEvent.change(screen.getByLabelText("Last date (optional)"), {
			target: { value: "2026-11-30" },
		});
		await user.click(screen.getByRole("button", { name: "Save changes" }));

		await waitFor(() =>
			expect(mocks.update).toHaveBeenCalledWith(
				expect.objectContaining({ id: RULE, end_date: "2026-11-30" }),
			),
		);
		await waitFor(() =>
			expect(onOpenChange).toHaveBeenCalledExactlyOnceWith(false),
		);
	});

	// 66.4-22 review cycle 5 (M8): an entry the owner moved after the last
	// occurrence added (or deleted there) bounds the last date too.
	it("refuses a last date before the rule's latest entry, moved or deleted", async () => {
		const user = userEvent.setup();
		mocks.latestEntryDate = "2026-12-10";
		renderDialog();
		await unitsLoaded();
		await waitFor(() =>
			expect(mocks.rpc).toHaveBeenCalledWith("get_expense_recurrence_bounds", {
				p_recurrence_id: RULE,
			}),
		);

		fireEvent.change(screen.getByLabelText("Last date (optional)"), {
			target: { value: "2026-12-05" },
		});
		await user.click(screen.getByRole("button", { name: "Save changes" }));

		expect(
			await screen.findByText(
				"The last date must be on or after Dec 10, 2026, the date of the last entry already added.",
			),
		).toBeInTheDocument();
		expect(mocks.update).not.toHaveBeenCalled();
	});

	it("says Saving... while the save runs", async () => {
		const user = userEvent.setup();
		mocks.update.mockReturnValue(new Promise(() => undefined));
		renderDialog();
		await unitsLoaded();

		await user.click(screen.getByRole("button", { name: "Save changes" }));
		const pending = await screen.findByRole("button", { name: "Saving..." });
		expect(pending).toBeDisabled();
		expect(screen.getByRole("button", { name: "Cancel" })).toBeDisabled();
	});

	// 66.4-22 review cycle 25: a rule stopped meanwhile (another tab, or its
	// property deleted) matches no running rule; the hook said so in its
	// toast, and the dialog closes, reporting no failure.
	it("closes when the rule was stopped meanwhile, reporting no failure", async () => {
		const user = userEvent.setup();
		mocks.update.mockRejectedValue({
			code: "PGRST116",
			message: "JSON object requested, multiple (or no) rows returned",
			details: "The result contains 0 rows",
			hint: null,
		});
		const { onOpenChange } = renderDialog();
		await unitsLoaded();

		await user.click(screen.getByRole("button", { name: "Save changes" }));

		await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
		expect(mocks.logError).not.toHaveBeenCalled();
		expect(mocks.logInfo).not.toHaveBeenCalled();
	});

	it("stays open when the save fails (the hook raised the toast)", async () => {
		const user = userEvent.setup();
		mocks.update.mockRejectedValue(new Error("refused"));
		const { onOpenChange } = renderDialog();
		await unitsLoaded();

		await user.click(screen.getByRole("button", { name: "Save changes" }));
		await waitFor(() => expect(mocks.update).toHaveBeenCalledTimes(1));
		await waitFor(() =>
			expect(
				screen.getByRole("button", { name: "Save changes" }),
			).toBeEnabled(),
		);
		expect(onOpenChange).not.toHaveBeenCalled();
	});

	// 66.4-22 review cycle 4: the dialog re-parsed values its validator had
	// passed and returned silently when that parse failed. The values now go
	// to the mutation as typed (its parse is the write boundary), and a value
	// it refuses is logged at error (the hook raises the toast).
	it("hands the values to the mutation as typed and logs its refusal of them at error", async () => {
		const user = userEvent.setup();
		mocks.update.mockRejectedValue(new Error("Enter the amount"));
		const { onOpenChange } = renderDialog();
		await unitsLoaded();

		await user.type(screen.getByLabelText("Payee (optional)"), "  ");
		await user.click(screen.getByRole("button", { name: "Save changes" }));

		await waitFor(() => expect(mocks.update).toHaveBeenCalledTimes(1));
		expect(mocks.update).toHaveBeenCalledWith(
			expect.objectContaining({ id: RULE, vendor_name: "First Bank  " }),
		);
		await waitFor(() =>
			expect(mocks.logError).toHaveBeenCalledWith(
				"Update recurring expense failed",
				{ error: "Enter the amount" },
			),
		);
		expect(onOpenChange).not.toHaveBeenCalled();
	});

	// 20261206174533 (M7): the database refuses a last date before the
	// latest entry the rule has added. The form's own rule misses it when the
	// rule added an entry after the list loaded; the refusal shows on the last
	// date (no toast, no Sentry issue), clears on the next change, and the
	// reloaded list moves the form's bound to the rule's current next date.
	it("shows the server's last-date refusal inline, clears it on change, and reloads the rule", async () => {
		const user = userEvent.setup();
		const refusal =
			"The last date must be on or after Dec 31, 2026, the date of the last entry already added.";
		mocks.update.mockRejectedValue({
			code: "22023",
			message: "reworded: the dialog reads the hint, not these words",
			hint: "expense_recurrence_last_date_before_entry:2026-12-31",
		});
		const { onOpenChange } = renderDialog();
		await unitsLoaded();
		await waitFor(() => expect(mocks.rpc).toHaveBeenCalled());
		const boundsReads = () => mocks.rpc.mock.calls.length;
		const readsBefore = boundsReads();
		// Since the limits loaded, the rule added its Dec 31 entry.
		mocks.latestEntryDate = "2026-12-31";

		fireEvent.change(screen.getByLabelText("Last date (optional)"), {
			target: { value: "2026-12-15" },
		});
		await user.click(screen.getByRole("button", { name: "Save changes" }));

		expect(await screen.findByText(refusal)).toBeInTheDocument();
		expect(mocks.logError).not.toHaveBeenCalled();
		expect(mocks.logInfo).toHaveBeenCalledWith(
			"Update recurring expense refused on its last date",
			{ reason: "last_date_before_entry" },
		);
		expect(onOpenChange).not.toHaveBeenCalled();
		await waitFor(() => expect(boundsReads()).toBeGreaterThan(readsBefore));

		// A new date clears the server's message.
		fireEvent.change(screen.getByLabelText("Last date (optional)"), {
			target: { value: "2027-01-15" },
		});
		await waitFor(() => expect(screen.queryByText(refusal)).toBeNull());
		// The form's own bound now reads the reloaded limit: Dec 30 passed the
		// stale one (Nov 30) and is refused before any save.
		fireEvent.change(screen.getByLabelText("Last date (optional)"), {
			target: { value: "2026-12-30" },
		});
		expect(await screen.findByText(refusal)).toBeInTheDocument();
		fireEvent.change(screen.getByLabelText("Last date (optional)"), {
			target: { value: "2026-12-31" },
		});
		await waitFor(() => expect(screen.queryByText(refusal)).toBeNull());
		expect(mocks.update).toHaveBeenCalledTimes(1);
	});

	it("closes on Cancel without saving", async () => {
		const user = userEvent.setup();
		const { onOpenChange } = renderDialog();
		await unitsLoaded();

		await user.click(screen.getByRole("button", { name: "Cancel" }));
		expect(onOpenChange).toHaveBeenCalledWith(false);
		expect(mocks.update).not.toHaveBeenCalled();
	});

	it("has no frequency field and raises no toast of its own", () => {
		const source = readFileSync(
			join(__dirname, "..", "edit-recurrence-dialog.tsx"),
			"utf8",
		);
		expect(source).not.toMatch(/name="frequency"/);
		expect(source).not.toMatch(/name="start_date"/);
		expect(source).not.toMatch(/toast\./);
		expect(source).not.toMatch(/from "sonner"/);
	});
});
