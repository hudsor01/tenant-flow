/**
 * 66.4 EXP-02, EXP-06, UI-SPEC S8 (UI-19): the Expense Report.
 *
 * Pins the title and metadata, the Go to Expenses link before Export CSV,
 * the category breakdown, the Category column and the payee line, a search
 * that matches the category label, the CSV header, the empty state that
 * points to the Expenses page, and that the report offers no edit controls.
 */
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ExpenseRow } from "#hooks/api/query-keys/expense-keys";
import type { ExpenseSummaryData } from "#hooks/api/query-keys/financial-keys";
import { render } from "#test/utils/test-render";
import { metadata } from "../layout";
import ExpenseReportPage from "../page";

const mocks = vi.hoisted(() => {
	const summary: ExpenseSummaryData = {
		categories: [
			{ category: "Mortgage interest", amount: 1450, percentage: 87.3 },
			{ category: "HOA fees", amount: 210.5, percentage: 12.7 },
		],
		monthly_totals: [],
		total_amount: 1660.5,
		monthly_average: 138.38,
		yearOverYear: { status: "unavailable" },
	};
	return {
		expenses: [] as ExpenseRow[],
		summary,
		downloadBlob: vi.fn(),
	};
});

vi.mock("#hooks/api/use-expense-mutations", () => ({
	useExpenses: () => ({
		data: mocks.expenses,
		isLoading: false,
		error: null,
		refetch: vi.fn(),
	}),
}));

vi.mock("#hooks/api/use-financials", () => ({
	useExpenseSummary: () => ({ data: mocks.summary, isLoading: false }),
}));

vi.mock("#lib/reports/download-blob", () => ({
	downloadBlob: mocks.downloadBlob,
}));

function row(overrides: Partial<ExpenseRow> = {}): ExpenseRow {
	return {
		id: "exp-1",
		amount: 1450,
		description: "December mortgage",
		expense_date: "2026-12-01",
		vendor_name: "First Bank",
		category: "mortgage_interest",
		property_id: "prop-1",
		unit_id: null,
		maintenance_request_id: null,
		recurrence_id: null,
		split_id: null,
		status: "active",
		created_at: "2026-12-01T00:00:00Z",
		property_name: "Maple Court",
		property_status: "active",
		unit_number: null,
		...overrides,
	};
}

const ROWS: ExpenseRow[] = [
	row(),
	row({
		id: "exp-2",
		amount: 210.5,
		description: null,
		vendor_name: "Oak HOA",
		category: "hoa",
		expense_date: "2026-11-15",
		property_name: "Birch House",
		unit_id: "unit-1",
		unit_number: "4B",
	}),
	row({
		id: "exp-3",
		amount: 320,
		description: "Kitchen faucet",
		vendor_name: null,
		category: "repairs",
		expense_date: "2026-11-02",
		maintenance_request_id: "mr-1",
	}),
];

beforeEach(() => {
	vi.clearAllMocks();
	mocks.expenses = ROWS;
});

/** The table's body rows. */
function bodyRows() {
	return within(screen.getByRole("table")).getAllByRole("row").slice(1);
}

describe("Expense Report, header", () => {
	it("is titled Expense Report, in the page and the metadata", () => {
		render(<ExpenseReportPage />);
		expect(
			screen.getByRole("heading", { level: 1, name: "Expense Report" }),
		).toBeInTheDocument();
		expect(
			screen.getByText(
				"Every expense you've recorded, by category and property.",
			),
		).toBeInTheDocument();
		expect(metadata.title).toEqual({ absolute: "Expense Report | TenantFlow" });
	});

	it("links to the Expenses page before Export CSV", () => {
		render(<ExpenseReportPage />);
		const link = screen.getByRole("link", { name: "Go to Expenses" });
		expect(link).toHaveAttribute("href", "/expenses");
		const exportButton = screen.getByRole("button", { name: "Export CSV" });
		expect(
			link.compareDocumentPosition(exportButton) &
				Node.DOCUMENT_POSITION_FOLLOWING,
		).toBeTruthy();
	});
});

describe("Expense Report, breakdown and table", () => {
	it("heads the breakdown by category and lists each category's share", () => {
		render(<ExpenseReportPage />);
		const heading = screen.getByRole("heading", {
			level: 2,
			name: "Expenses by Category, Year to Date",
		});
		const breakdown = heading.parentElement;
		expect(breakdown).not.toBeNull();
		if (!breakdown) return;
		expect(breakdown).toHaveTextContent("Mortgage interest");
		expect(breakdown).toHaveTextContent("$1,450.00 (87.3%)");
		expect(breakdown).toHaveTextContent("HOA fees");
		expect(breakdown).not.toHaveTextContent(/vendor/i);
	});

	it("adds a Category column from md and moves Property to lg", () => {
		render(<ExpenseReportPage />);
		const headers = within(screen.getByRole("table")).getAllByRole(
			"columnheader",
		);
		expect(headers.map((h) => h.textContent)).toEqual([
			"Date",
			"Description",
			"Category",
			"Property",
			"Amount",
		]);
		expect(headers[2]).toHaveClass("hidden", "md:table-cell");
		expect(headers[3]).toHaveClass("hidden", "lg:table-cell");
	});

	it("shows each row's category label and the payee under the description", () => {
		render(<ExpenseReportPage />);
		const [mortgage, hoa, repair] = bodyRows();
		if (!mortgage || !hoa || !repair) throw new Error("expected three rows");

		const cells = within(mortgage).getAllByRole("cell");
		const description = cells[1];
		if (!description) throw new Error("expected a description cell");
		expect(description).toHaveTextContent("December mortgage");
		expect(within(description).getByText("First Bank")).toHaveClass(
			"text-xs",
			"text-muted-foreground",
		);
		expect(cells[2]).toHaveTextContent("Mortgage interest");
		expect(cells[3]).toHaveTextContent("Maple Court");
		expect(cells[4]).toHaveTextContent("$1,450.00");

		// No description: the category names the expense.
		const hoaCells = within(hoa).getAllByRole("cell");
		expect(hoaCells[1]).toHaveTextContent("HOA fees");
		expect(hoaCells[1]).toHaveTextContent("Oak HOA");
		expect(hoaCells[2]).toHaveTextContent("HOA fees");

		// No payee: no second line.
		const repairCells = within(repair).getAllByRole("cell");
		expect(repairCells[1]?.querySelectorAll("p")).toHaveLength(1);
		expect(repairCells[2]).toHaveTextContent("Repairs");
	});

	it("offers no edit controls: editing stays on the Expenses page", () => {
		render(<ExpenseReportPage />);
		expect(screen.queryByRole("button", { name: /edit|delete/i })).toBeNull();
		expect(screen.queryByRole("button", { name: /^Actions for/ })).toBeNull();
		expect(screen.queryByRole("button", { name: /add expense/i })).toBeNull();
	});
});

describe("Expense Report, search", () => {
	it("matches the category label", async () => {
		const user = userEvent.setup();
		render(<ExpenseReportPage />);
		await user.type(
			screen.getByRole("textbox", { name: "Search expenses" }),
			"mortgage int",
		);
		// "December mortgage" alone would also match "mortgage"; "int" is only
		// in the label.
		expect(bodyRows()).toHaveLength(1);
		expect(bodyRows()[0]).toHaveTextContent("December mortgage");

		await user.clear(screen.getByRole("textbox", { name: "Search expenses" }));
		await user.type(
			screen.getByRole("textbox", { name: "Search expenses" }),
			"repairs",
		);
		expect(bodyRows()).toHaveLength(1);
		expect(bodyRows()[0]).toHaveTextContent("Kitchen faucet");
	});

	it("still matches the description, payee and property", async () => {
		const user = userEvent.setup();
		render(<ExpenseReportPage />);
		const search = screen.getByRole("textbox", { name: "Search expenses" });

		await user.type(search, "faucet");
		expect(bodyRows()).toHaveLength(1);
		await user.clear(search);
		await user.type(search, "oak hoa");
		expect(bodyRows()).toHaveLength(1);
		await user.clear(search);
		await user.type(search, "birch");
		expect(bodyRows()).toHaveLength(1);
		expect(bodyRows()[0]).toHaveTextContent("Oak HOA");
	});
});

// 66.4-22 review cycle 2, finding 7: an expense on a soft-deleted property
// names it as every report does, "Name (deleted)", and the search matches
// what the table shows.
describe("Expense Report, a soft-deleted property", () => {
	it("shows the property as deleted and finds it by that name", async () => {
		mocks.expenses = [
			row({ property_name: "Old Duplex", property_status: "inactive" }),
			row({ id: "exp-2", description: "Gutter cleaning" }),
		];
		const user = userEvent.setup();
		render(<ExpenseReportPage />);
		const [deleted] = bodyRows();
		if (!deleted) throw new Error("expected a row");
		expect(within(deleted).getAllByRole("cell")[3]).toHaveTextContent(
			"Old Duplex (deleted)",
		);

		await user.type(
			screen.getByRole("textbox", { name: "Search expenses" }),
			"(deleted)",
		);
		expect(bodyRows()).toHaveLength(1);
		expect(bodyRows()[0]).toHaveTextContent("Old Duplex (deleted)");
	});
});

describe("Expense Report, CSV", () => {
	it("exports the rows with the category, payee and unit columns", async () => {
		const user = userEvent.setup();
		render(<ExpenseReportPage />);
		await user.click(screen.getByRole("button", { name: "Export CSV" }));

		expect(mocks.downloadBlob).toHaveBeenCalledTimes(1);
		const [blob, filename] = mocks.downloadBlob.mock.calls[0] ?? [];
		expect(filename).toMatch(/^expenses-\d{4}-\d{2}-\d{2}\.csv$/);
		const lines = (await (blob as Blob).text()).split("\r\n");
		expect(lines[0]).toBe(
			"Date,Description,Category,Payee,Property,Unit,Amount",
		);
		expect(lines[2]).toBe(
			"2026-11-15,,HOA fees,Oak HOA,Birch House,Unit 4B,210.50",
		);
	});
});

describe("Expense Report, empty", () => {
	it("points to the Expenses page when there are no expenses", () => {
		mocks.expenses = [];
		render(<ExpenseReportPage />);
		expect(screen.getByText("No expenses yet")).toBeInTheDocument();
		expect(
			screen.getByText("Expenses you add on the Expenses page appear here."),
		).toBeInTheDocument();
		const links = screen.getAllByRole("link", { name: "Go to Expenses" });
		// The header's and the empty state's.
		expect(links).toHaveLength(2);
		for (const link of links) {
			expect(link).toHaveAttribute("href", "/expenses");
		}
	});
});
