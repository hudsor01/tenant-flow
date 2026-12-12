/**
 * 66.4 EXP-03, UI-SPEC S4 (UI-13, UI-14, UI-21): the Recurring tab's card.
 *
 * Pins the loading, error and empty states, each row's lines and columns,
 * the Stopped / Ended badges, that only a live rule has actions (a stopped
 * or ended rule adds no more entries for an edit to change), that a rule on a
 * soft-deleted property reads as stopped, and the stop confirmation:
 * destructive, sends the rule's id, and returns focus to the card heading.
 */
import {
	render as rtlRender,
	screen,
	waitFor,
	within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createQueryChain } from "#test/mocks/supabase-query-mock";
import { createTestWrapper, render } from "#test/utils/test-render";
import { RecurringExpensesCard } from "../recurring-expenses-card";

const PROPERTY = "00000000-0000-4000-8000-0000000000a1";
const UNIT = "00000000-0000-4000-8000-0000000000b1";
const ACTIVE_RULE = "00000000-0000-4000-8000-0000000000e1";
const STOPPED_RULE = "00000000-0000-4000-8000-0000000000e2";
const ENDED_RULE = "00000000-0000-4000-8000-0000000000e3";

const mocks = vi.hoisted(() => ({
	toastInfo: vi.fn(),
	from: vi.fn(),
	stop: vi.fn(),
	update: vi.fn(),
	stopPending: false,
}));

vi.mock("sonner", () => ({
	toast: { info: mocks.toastInfo, success: vi.fn(), error: vi.fn() },
}));

vi.mock("#lib/supabase/client", () => ({
	createClient: () => ({ from: mocks.from }),
}));

vi.mock("#hooks/api/use-expense-mutations", async () => ({
	// The hook's own predicate: the card closes on what the hook settles.
	isEditTargetGone: (
		await vi.importActual<typeof import("#hooks/api/use-expense-mutations")>(
			"#hooks/api/use-expense-mutations",
		)
	).isEditTargetGone,
	useStopExpenseRecurrenceMutation: () => ({
		mutateAsync: mocks.stop,
		isPending: mocks.stopPending,
	}),
	useUpdateExpenseRecurrenceMutation: () => ({ mutateAsync: mocks.update }),
}));

vi.mock("#hooks/use-local-today", () => ({
	useLocalToday: () => "2026-12-04",
}));

/** A rule as PostgREST returns it (the list's mapper reads this shape). */
function rawRule(overrides: Record<string, unknown> = {}) {
	return {
		id: ACTIVE_RULE,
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
		properties: { name: "Maple Court", status: "active" },
		units: null,
		...overrides,
	};
}

const RULES = [
	rawRule(),
	rawRule({
		id: STOPPED_RULE,
		unit_id: UNIT,
		units: { unit_number: "4B" },
		category: "hoa",
		description: "HOA dues",
		vendor_name: null,
		amount: 210,
		frequency: "quarterly",
		active: false,
		updated_at: "2026-11-20T00:00:00+00:00",
	}),
	rawRule({
		id: ENDED_RULE,
		category: "insurance",
		vendor_name: "Acme Insurance",
		amount: 900,
		frequency: "yearly",
		start_date: "2025-01-15",
		end_date: "2026-06-30",
		next_due_date: "2027-01-15",
		updated_at: "2026-10-01T00:00:00+00:00",
	}),
];

function serveRules(rows: unknown[]) {
	mocks.from.mockImplementation((table: string) =>
		table === "expense_recurrences"
			? createQueryChain({ data: rows })
			: createQueryChain({ data: [] }),
	);
}

beforeEach(() => {
	vi.clearAllMocks();
	mocks.stopPending = false;
	mocks.stop.mockResolvedValue(undefined);
	mocks.update.mockResolvedValue(undefined);
	serveRules(RULES);
});

function renderCard() {
	const onAddExpense = vi.fn();
	const view = render(<RecurringExpensesCard onAddExpense={onAddExpense} />);
	return { onAddExpense, ...view };
}

/** The body rows, once the rules have loaded. */
async function bodyRows() {
	const table = await screen.findByRole("table");
	return within(table).getAllByRole("row").slice(1);
}

async function openActions(name: string) {
	const user = userEvent.setup();
	await user.click(
		await screen.findByRole("button", { name: `Actions for ${name}` }),
	);
	return { user, menu: await screen.findByRole("menu") };
}

describe("RecurringExpensesCard, states", () => {
	it("names the card and explains what stopping keeps", async () => {
		renderCard();
		expect(
			screen.getByRole("heading", { level: 2, name: "Recurring expenses" }),
		).toBeInTheDocument();
		expect(
			screen.getByText(
				"Each rule adds an entry on its due date. Stopping a rule keeps the entries already added.",
			),
		).toBeInTheDocument();
		await bodyRows();
	});

	it("shows three skeleton rows while the rules load", () => {
		mocks.from.mockImplementation(() => {
			const chain = createQueryChain({ data: [] });
			// The list's last call never settles: the query stays pending.
			chain["limit"] = vi.fn(() => new Promise(() => undefined));
			return chain;
		});
		renderCard();
		expect(document.querySelectorAll('[data-slot="skeleton"]')).toHaveLength(3);
		expect(screen.queryByRole("table")).toBeNull();
	});

	it("says the rules could not load and retries on Try again", async () => {
		const user = userEvent.setup();
		mocks.from.mockImplementation(() =>
			createQueryChain({
				data: null,
				error: { code: "PGRST301", message: "boom", details: null, hint: null },
			}),
		);
		renderCard();

		expect(
			await screen.findByText("Couldn't load your recurring expenses."),
		).toBeInTheDocument();
		expect(screen.queryByText("boom")).toBeNull();
		const calls = mocks.from.mock.calls.length;

		serveRules(RULES);
		await user.click(screen.getByRole("button", { name: "Try again" }));
		expect(mocks.from.mock.calls.length).toBeGreaterThan(calls);
		expect(await screen.findByRole("table")).toBeInTheDocument();
	});

	it("explains Repeat and offers Add expense when there are no rules", async () => {
		const user = userEvent.setup();
		serveRules([]);
		const { onAddExpense } = renderCard();

		expect(
			await screen.findByText("No recurring expenses"),
		).toBeInTheDocument();
		expect(
			screen.getByText(
				"Turn on Repeat when you add an expense, for costs like a mortgage, insurance or HOA fees.",
			),
		).toBeInTheDocument();
		expect(screen.queryByRole("table")).toBeNull();

		await user.click(screen.getByRole("button", { name: "Add expense" }));
		expect(onAddExpense).toHaveBeenCalledTimes(1);
	});

	// 66.4-22 review cycle 3: with no active property there is nothing to
	// record a rule against, so the empty state offers the property first.
	it("offers Add property instead of Add expense with no active property", async () => {
		serveRules([]);
		render(<RecurringExpensesCard onAddExpense={null} />);

		expect(
			await screen.findByText(
				"Add a property first: a recurring expense is recorded against one of your properties.",
			),
		).toBeInTheDocument();
		expect(screen.getByRole("link", { name: "Add property" })).toHaveAttribute(
			"href",
			"/properties/new",
		);
		expect(screen.queryByRole("button", { name: "Add expense" })).toBeNull();
	});
});

describe("RecurringExpensesCard, rows", () => {
	it("heads the columns, with a named actions column", async () => {
		renderCard();
		await bodyRows();
		const headers = screen
			.getAllByRole("columnheader")
			.map((header) => header.textContent);
		expect(headers).toEqual([
			"Expense",
			"Property",
			"Repeats",
			"Next entry",
			"Amount",
			"Actions",
		]);
	});

	it("keeps the factory's order and shows each rule's lines, property, frequency, next entry and amount", async () => {
		renderCard();
		const [active, stopped, ended] = await bodyRows();
		if (!active || !stopped || !ended) throw new Error("three rows expected");

		const activeCells = within(active).getAllByRole("cell");
		// Line 1 is the category label when there is no description; line 2 the payee.
		expect(activeCells[0]).toHaveTextContent("Mortgage interest");
		expect(activeCells[0]).toHaveTextContent("First Bank");
		// Below sm, line 2 is the frequency and the status.
		expect(activeCells[0]).toHaveTextContent("Monthly · Next Dec 31, 2026");
		expect(activeCells[1]).toHaveTextContent("Maple Court");
		expect(activeCells[1]).toHaveTextContent("Whole property");
		expect(activeCells[2]).toHaveTextContent("Monthly");
		expect(activeCells[3]).toHaveTextContent("Dec 31, 2026");
		expect(activeCells[4]).toHaveTextContent("$1,450.00");

		const stoppedCells = within(stopped).getAllByRole("cell");
		expect(stoppedCells[0]).toHaveTextContent("HOA dues");
		expect(stoppedCells[0]).toHaveTextContent("Quarterly · Stopped");
		expect(stoppedCells[1]).toHaveTextContent("Unit 4B");
		expect(stoppedCells[2]).toHaveTextContent("Quarterly");
		expect(stoppedCells[3]).toHaveTextContent("Stopped");
		expect(stoppedCells[4]).toHaveTextContent("$210.00");

		const endedCells = within(ended).getAllByRole("cell");
		expect(endedCells[0]).toHaveTextContent("Insurance");
		expect(endedCells[0]).toHaveTextContent("Yearly · Ended Jun 30, 2026");
		expect(endedCells[3]).toHaveTextContent("Ended Jun 30, 2026");
		expect(endedCells[3]).not.toHaveTextContent("Jan 15, 2027");
	});

	it("hides Property below md and Repeats and Next entry below sm", async () => {
		renderCard();
		const [active] = await bodyRows();
		if (!active) throw new Error("a row expected");
		const cells = within(active).getAllByRole("cell");
		expect(cells[1]).toHaveClass("hidden", "md:table-cell");
		expect(cells[2]).toHaveClass("hidden", "sm:table-cell");
		expect(cells[3]).toHaveClass("hidden", "sm:table-cell");
		expect(cells[4]).toHaveClass("text-right", "tabular-nums");
	});

	// 66.4-22 (Chrome check at 1568px): Expense held `w-full` alone, so the
	// auto table layout squeezed Property to its longest word and "QA Maple
	// Court Apartments / Whole property" wrapped onto five lines. The two
	// columns now split the free width evenly (the Expenses tab's flex-1
	// pair) and truncate inside it.
	it("splits the free width evenly between Expense and Property from md", async () => {
		renderCard();
		const [active] = await bodyRows();
		if (!active) throw new Error("a row expected");
		const table = screen.getByRole("table", { name: "Recurring expenses" });
		const headers = within(table).getAllByRole("columnheader");
		const cells = within(active).getAllByRole("cell");
		for (const expense of [headers[0], cells[0]]) {
			expect(expense).toHaveClass("w-full", "md:w-1/2", "max-w-0");
		}
		for (const property of [headers[1], cells[1]]) {
			expect(property).toHaveClass("w-1/2", "max-w-0");
		}
		const propertyLines = cells[1]?.querySelectorAll(":scope > div");
		expect(propertyLines).toHaveLength(2);
		for (const line of propertyLines ?? []) {
			expect(line).toHaveClass("truncate");
		}
	});

	it("offers Edit and Stop on an active rule", async () => {
		renderCard();
		const { menu } = await openActions("Mortgage interest");
		expect(
			within(menu)
				.getAllByRole("menuitem")
				.map((item) => item.textContent),
		).toEqual(["Edit recurring expense", "Stop recurring expense"]);
		expect(
			within(menu).getByRole("menuitem", { name: "Stop recurring expense" }),
		).toHaveAttribute("data-variant", "destructive");
	});

	// 66.4-22 review cycle 2, finding 10: an edit changes the entries a rule
	// adds from then on, and a stopped rule adds none (it cannot restart).
	it("offers no action on a stopped rule", async () => {
		renderCard();
		const [, stopped] = await bodyRows();
		if (!stopped) throw new Error("three rows expected");
		expect(within(stopped).queryByRole("button")).toBeNull();
		expect(
			screen.queryByRole("button", { name: "Actions for HOA dues" }),
		).toBeNull();
		expect(within(stopped).getAllByRole("cell")).toHaveLength(6);
	});

	// An ended rule adds no more entries for an edit to change, and the
	// database refuses a later last date (`_expense_rule_safety.sql`).
	it("offers no action on an ended rule", async () => {
		renderCard();
		const [, , ended] = await bodyRows();
		if (!ended) throw new Error("three rows expected");
		expect(within(ended).queryByRole("button")).toBeNull();
		expect(
			screen.queryByRole("button", { name: "Actions for Insurance" }),
		).toBeNull();
		const cells = within(ended).getAllByRole("cell");
		expect(cells).toHaveLength(6);
	});

	// 66.4-22 review finding 6: soft deleting a property stops its rules
	// (`_expense_rule_safety.sql`); a rule whose property is soft-deleted
	// never shows as live, even before its `active` flag catches up.
	it("shows a rule on a soft-deleted property as stopped, with no action", async () => {
		serveRules([
			rawRule({
				description: "Duplex mortgage",
				properties: { name: "Old Duplex", status: "inactive" },
			}),
		]);
		renderCard();
		const [row] = await bodyRows();
		if (!row) throw new Error("a row expected");
		const cells = within(row).getAllByRole("cell");
		expect(cells[0]).toHaveTextContent("Monthly · Stopped");
		expect(cells[3]).toHaveTextContent("Stopped");
		expect(cells[3]).not.toHaveTextContent("Dec 31, 2026");
		// Named as every report names it (66.4-22 cycle 2, finding 7).
		expect(cells[1]).toHaveTextContent("Old Duplex (deleted)");
		expect(within(row).queryByRole("button")).toBeNull();
	});
});

describe("RecurringExpensesCard, stop", () => {
	it("confirms, stops the rule by id and returns focus to the card heading", async () => {
		renderCard();
		const { user, menu } = await openActions("Mortgage interest");
		await user.click(
			within(menu).getByRole("menuitem", { name: "Stop recurring expense" }),
		);

		const dialog = await screen.findByRole("alertdialog");
		expect(
			within(dialog).getByRole("heading", {
				name: "Stop this recurring expense?",
			}),
		).toBeInTheDocument();
		expect(
			within(dialog).getByText(
				"No more entries will be added for Mortgage interest. Entries already added stay in your expenses. To start again, add a new recurring expense.",
			),
		).toBeInTheDocument();

		await user.click(
			within(dialog).getByRole("button", { name: "Stop recurring expense" }),
		);
		expect(mocks.stop).toHaveBeenCalledExactlyOnceWith(ACTIVE_RULE);
		await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
		await waitFor(() =>
			expect(
				screen.getByRole("heading", { level: 2, name: "Recurring expenses" }),
			).toHaveFocus(),
		);
	});

	it("stops nothing when the confirmation is cancelled", async () => {
		renderCard();
		const { user, menu } = await openActions("Mortgage interest");
		await user.click(
			within(menu).getByRole("menuitem", { name: "Stop recurring expense" }),
		);
		const dialog = await screen.findByRole("alertdialog");
		await user.click(within(dialog).getByRole("button", { name: "Cancel" }));

		await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
		expect(mocks.stop).not.toHaveBeenCalled();
	});

	it("keeps the confirmation open when the stop fails (the hook raised the toast)", async () => {
		mocks.stop.mockRejectedValue(new Error("refused"));
		renderCard();
		const { user, menu } = await openActions("Mortgage interest");
		await user.click(
			within(menu).getByRole("menuitem", { name: "Stop recurring expense" }),
		);
		const dialog = await screen.findByRole("alertdialog");
		await user.click(
			within(dialog).getByRole("button", { name: "Stop recurring expense" }),
		);

		expect(mocks.stop).toHaveBeenCalledTimes(1);
		expect(screen.getByRole("alertdialog")).toBeInTheDocument();
	});

	// 66.4-22 review cycle 28: stopped meanwhile (another tab); the hook said
	// so, and nothing is left to stop.
	it("closes the confirmation when the rule was already stopped", async () => {
		mocks.stop.mockRejectedValue({
			code: "PGRST116",
			message: "JSON object requested, multiple (or no) rows returned",
			details: "The result contains 0 rows",
			hint: null,
		});
		renderCard();
		const { user, menu } = await openActions("Mortgage interest");
		await user.click(
			within(menu).getByRole("menuitem", { name: "Stop recurring expense" }),
		);
		const dialog = await screen.findByRole("alertdialog");
		await user.click(
			within(dialog).getByRole("button", { name: "Stop recurring expense" }),
		);

		expect(mocks.stop).toHaveBeenCalledTimes(1);
		await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
	});
});

describe("RecurringExpensesCard, edit", () => {
	it("opens the edit dialog for a live rule", async () => {
		renderCard();
		const { user, menu } = await openActions("Mortgage interest");
		await user.click(
			within(menu).getByRole("menuitem", { name: "Edit recurring expense" }),
		);

		const dialog = await screen.findByRole("dialog");
		expect(
			within(dialog).getByRole("heading", { name: "Edit recurring expense" }),
		).toBeInTheDocument();
		expect(
			within(dialog).getByText(
				"Maple Court. Repeats monthly from Jan 31, 2026.",
			),
		).toBeInTheDocument();
	});

	// 66.4-22 review cycle 12: the dialog reads the refetched rule, as the
	// expenses page reads its refetched row; a rule stopped meanwhile has no
	// Edit, so its dialog closes.
	it("reads the refetched rule, and closes saying why once the rule is stopped", async () => {
		const { Wrapper, queryClient } = createTestWrapper();
		rtlRender(<RecurringExpensesCard onAddExpense={vi.fn()} />, {
			wrapper: Wrapper,
		});
		const { user, menu } = await openActions("Mortgage interest");
		await user.click(
			within(menu).getByRole("menuitem", { name: "Edit recurring expense" }),
		);
		const dialog = await screen.findByRole("dialog");

		serveRules([rawRule({ start_date: "2026-02-28" })]);
		await queryClient.refetchQueries();
		expect(
			await within(dialog).findByText(
				"Maple Court. Repeats monthly from Feb 28, 2026.",
			),
		).toBeInTheDocument();

		serveRules([rawRule({ active: false })]);
		await queryClient.refetchQueries();
		await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
		expect(mocks.toastInfo).toHaveBeenCalledWith(
			"This recurring expense was stopped, so it can't be edited.",
		);
	});

	// 66.4-22 review cycle 15: an ended rule has no Edit either.
	it("closes saying why once the rule ends", async () => {
		const { Wrapper, queryClient } = createTestWrapper();
		rtlRender(<RecurringExpensesCard onAddExpense={vi.fn()} />, {
			wrapper: Wrapper,
		});
		const { user, menu } = await openActions("Mortgage interest");
		await user.click(
			within(menu).getByRole("menuitem", { name: "Edit recurring expense" }),
		);
		await screen.findByRole("dialog");

		serveRules([
			rawRule({ end_date: "2026-11-30", next_due_date: "2026-12-31" }),
		]);
		await queryClient.refetchQueries();
		await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
		expect(mocks.toastInfo).toHaveBeenCalledExactlyOnceWith(
			"This recurring expense ended, so it can't be edited.",
		);
	});

	it("saves the edit through the update hook and closes", async () => {
		renderCard();
		const { user, menu } = await openActions("Mortgage interest");
		await user.click(
			within(menu).getByRole("menuitem", { name: "Edit recurring expense" }),
		);
		const dialog = await screen.findByRole("dialog");
		await waitFor(() =>
			expect(
				within(dialog).getByRole("combobox", { name: "Unit" }),
			).toBeEnabled(),
		);
		await user.click(
			within(dialog).getByRole("button", { name: "Save changes" }),
		);

		await waitFor(() =>
			expect(mocks.update).toHaveBeenCalledExactlyOnceWith({
				id: ACTIVE_RULE,
				amount: "1450.00",
				category: "mortgage_interest",
				unit_id: null,
				vendor_name: "First Bank",
				description: "",
				end_date: "",
			}),
		);
		await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
	});
});
