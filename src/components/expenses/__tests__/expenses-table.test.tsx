/**
 * 66.4 EXP-01, UI-SPEC S1 (UI-04, UI-20, UI-21): the /expenses table.
 *
 * Pins the virtualizer's settings, the table's roles and row count, the
 * column headers, each row's two lines, Recurring badge, property, category
 * and amount, the label-in-name of the row button and the actions menu, and
 * what each menu item does.
 */
import type { VirtualItem } from "@tanstack/react-virtual";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ExpenseRow } from "#hooks/api/query-keys/expense-keys";
import { ExpensesTable } from "../expenses-table";

const mocks = vi.hoisted(() => ({ virtualizerOptions: vi.fn() }));

vi.mock("@tanstack/react-virtual", () => ({
	useVirtualizer: (options: { count: number }) => {
		mocks.virtualizerOptions(options);
		return {
			getTotalSize: () => options.count * 64,
			getVirtualItems: (): VirtualItem[] =>
				Array.from({ length: options.count }, (_, index) => ({
					index,
					start: index * 64,
					size: 64,
					end: index * 64 + 64,
					key: index,
					lane: 0,
				})),
			measureElement: () => undefined,
		};
	},
}));

const PROPERTY = "00000000-0000-4000-8000-0000000000a1";
const UNIT = "00000000-0000-4000-8000-0000000000b1";
const REQUEST = "00000000-0000-4000-8000-0000000000d1";

function expense(overrides: Partial<ExpenseRow> = {}): ExpenseRow {
	return {
		id: "00000000-0000-4000-8000-0000000000c1",
		amount: 1450,
		description: "December mortgage",
		expense_date: "2026-12-01",
		vendor_name: "First Bank",
		category: "mortgage_interest",
		property_id: PROPERTY,
		unit_id: null,
		maintenance_request_id: null,
		recurrence_id: "00000000-0000-4000-8000-0000000000e1",
		split_id: null,
		status: "active",
		created_at: "2026-12-01T00:00:00+00:00",
		property_name: "Maple Court",
		property_status: "active",
		unit_number: null,
		...overrides,
	};
}

const REPAIR = expense({
	id: "00000000-0000-4000-8000-0000000000c2",
	amount: 210.5,
	description: null,
	expense_date: "2026-11-15",
	vendor_name: null,
	category: "repairs",
	unit_id: UNIT,
	unit_number: "4B",
	maintenance_request_id: REQUEST,
	recurrence_id: null,
	split_id: "00000000-0000-4000-8000-0000000000f9",
});

const onEdit = vi.fn();
const onDelete = vi.fn();

beforeEach(() => {
	vi.clearAllMocks();
});

function renderTable(expenses: ExpenseRow[] = [expense(), REPAIR]) {
	return render(
		<ExpensesTable expenses={expenses} onEdit={onEdit} onDelete={onDelete} />,
	);
}

describe("ExpensesTable, structure", () => {
	it("virtualizes the rows at 64px with an overscan of 5", () => {
		renderTable();
		expect(mocks.virtualizerOptions).toHaveBeenCalledWith(
			expect.objectContaining({ count: 2, overscan: 5 }),
		);
		const options = mocks.virtualizerOptions.mock.calls[0]![0] as {
			estimateSize: () => number;
		};
		expect(options.estimateSize()).toBe(64);
	});

	it("is a table whose row count includes the header row", () => {
		renderTable();
		const table = screen.getByRole("table");
		expect(table).toHaveAttribute("aria-rowcount", "3");
		expect(within(table).getAllByRole("row")).toHaveLength(3);
	});

	it("names its columns, the actions column visually hidden", () => {
		renderTable();
		const headers = screen
			.getAllByRole("columnheader")
			.map((header) => header.textContent);
		expect(headers).toEqual([
			"Date",
			"Expense",
			"Property",
			"Category",
			"Amount",
			"Actions",
		]);
		expect(screen.getByText("Actions")).toHaveClass("sr-only");
	});
});

describe("ExpensesTable, a row", () => {
	it("shows the date, description, payee, property, unit, category and amount", () => {
		renderTable();
		const row = screen.getAllByRole("row")[1]!;
		const cells = within(row).getAllByRole("cell");
		expect(cells[0]).toHaveTextContent("Dec 1, 2026");
		expect(
			within(cells[1]!).getByRole("button", { name: /^December mortgage/ }),
		).toHaveTextContent("December mortgage");
		expect(cells[2]).toHaveTextContent("Maple Court");
		expect(cells[2]).toHaveTextContent("Whole property");
		expect(cells[3]).toHaveTextContent("Mortgage interest");
		expect(cells[4]).toHaveTextContent("$1,450.00");
	});

	it("names the row button with its visible text first, then the date and amount", () => {
		renderTable();
		expect(
			screen.getByRole("button", {
				name: "December mortgage, Dec 1, 2026, $1,450.00",
			}),
		).toBeInTheDocument();
	});

	it("labels a row with no description by its category, and its unit", () => {
		renderTable();
		const row = screen.getAllByRole("row")[2]!;
		expect(
			within(row).getByRole("button", {
				name: "Repairs, Nov 15, 2026, $210.50",
			}),
		).toHaveTextContent("Repairs");
		expect(within(row).getAllByRole("cell")[2]).toHaveTextContent("Unit 4B");
	});

	it("marks a recurring entry, and only a recurring entry", () => {
		renderTable();
		const [, recurring, oneOff] = screen.getAllByRole("row");
		expect(within(recurring!).getByText("Recurring")).toBeInTheDocument();
		expect(within(oneOff!).queryByText("Recurring")).not.toBeInTheDocument();
		expect(within(oneOff!).getByText("Split")).toBeInTheDocument();
		expect(within(recurring!).queryByText("Split")).not.toBeInTheDocument();
	});

	it("writes line 2 for each breakpoint: date first below sm, property below lg", () => {
		renderTable();
		const [, first, second] = screen.getAllByRole("row");
		const firstLine2 = within(first!).getAllByRole("cell")[1]!;
		expect(
			within(firstLine2).getByText("Dec 1, 2026 · First Bank"),
		).toHaveClass("sm:hidden");
		expect(
			within(firstLine2).getByText("First Bank · Maple Court"),
		).toHaveClass("hidden", "sm:inline", "lg:hidden");
		expect(within(firstLine2).getByText("First Bank")).toHaveClass(
			"hidden",
			"lg:inline",
		);
		// No payee: the property stands in below sm and alone below lg.
		const secondLine2 = within(second!).getAllByRole("cell")[1]!;
		expect(
			within(secondLine2).getByText("Nov 15, 2026 · Maple Court"),
		).toHaveClass("sm:hidden");
		expect(within(secondLine2).getByText("Maple Court")).toHaveClass(
			"sm:inline",
		);
	});

	// 66.4-22 review cycle 2, finding 7: as every report names it.
	it("names a soft-deleted property as deleted, in the column and line 2", () => {
		renderTable([
			expense({ property_name: "Old Duplex", property_status: "inactive" }),
		]);
		const row = screen.getAllByRole("row")[1]!;
		const cells = within(row).getAllByRole("cell");
		expect(cells[2]).toHaveTextContent("Old Duplex (deleted)");
		expect(
			within(cells[1]!).getByText("First Bank · Old Duplex (deleted)"),
		).toHaveClass("lg:hidden");
	});

	it("opens the edit dialog from the row button", async () => {
		const user = userEvent.setup();
		renderTable();
		await user.click(
			screen.getByRole("button", {
				name: "December mortgage, Dec 1, 2026, $1,450.00",
			}),
		);
		expect(onEdit).toHaveBeenCalledWith(expense());
	});
});

describe("ExpensesTable, the actions menu", () => {
	it("is named for its row and offers Edit and Delete, without a request link when unlinked", async () => {
		const user = userEvent.setup();
		renderTable();
		await user.click(
			screen.getByRole("button", {
				name: "Actions for December mortgage, Dec 1, 2026",
			}),
		);
		const menu = screen.getByRole("menu");
		expect(
			within(menu)
				.getAllByRole("menuitem")
				.map((item) => item.textContent),
		).toEqual(["Edit expense", "Delete expense"]);
		await user.click(
			within(menu).getByRole("menuitem", { name: "Edit expense" }),
		);
		expect(onEdit).toHaveBeenCalledWith(expense());
	});

	it("links a maintenance expense to its request", async () => {
		const user = userEvent.setup();
		renderTable();
		await user.click(
			screen.getByRole("button", { name: "Actions for Repairs, Nov 15, 2026" }),
		);
		const link = screen.getByRole("menuitem", {
			name: "View maintenance request",
		});
		expect(link).toHaveAttribute("href", `/maintenance/${REQUEST}`);
	});

	it("hands Delete expense to the page, which confirms it", async () => {
		const user = userEvent.setup();
		renderTable();
		await user.click(
			screen.getByRole("button", { name: "Actions for Repairs, Nov 15, 2026" }),
		);
		await user.click(screen.getByRole("menuitem", { name: "Delete expense" }));
		expect(onDelete).toHaveBeenCalledWith(REPAIR);
		expect(onEdit).not.toHaveBeenCalled();
	});
});
