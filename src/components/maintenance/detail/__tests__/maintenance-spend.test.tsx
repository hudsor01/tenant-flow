/**
 * The maintenance request's header shows its spend to date from its expenses,
 * as get_maintenance_analytics counts total_cost (20261110123122), and never
 * `actual_cost`, which nothing writes (66.2-39 fix round 1, part N).
 *
 * Its Expenses card lists each expense as payee (or "No payee recorded"),
 * then "{category} · {date}", then the description (66.4 UI-SPEC S6).
 */
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { ExpenseCardRow } from "#hooks/api/query-keys/expense-keys";
import { ExpensesCard } from "../expenses-card";
import { MaintenanceHeaderCard } from "../maintenance-header-card";
import { expenseLines, expensesTotal, spendToDate } from "../maintenance-utils";

vi.mock("../schedule-dialog", () => ({
	ScheduleDialog: () => <button type="button">Schedule</button>,
}));
vi.mock("../status-select", () => ({ StatusSelect: () => null }));

describe("spendToDate", () => {
	it("sums the expenses dated through today, not one dated ahead", () => {
		expect(
			spendToDate(
				[
					{ amount: 200, expense_date: "2026-10-01" },
					{ amount: 50.5, expense_date: "2026-11-02" },
					{ amount: 77, expense_date: "2026-12-12" },
				],
				"2026-11-02",
			),
		).toBe(250.5);
	});

	// 66.4-22 review cycle 27: a page left open past midnight read the day it
	// rendered on (`new Date()` in render, which React Compiler may also
	// memoize); the owner's day rolls over (`useLocalToday`).
	it("is read against the owner's day, which rolls over at midnight", async () => {
		const { readFileSync } = await import("node:fs");
		const source = readFileSync(
			"src/components/maintenance/detail/maintenance-details.client.tsx",
			"utf8",
		);
		expect(source).toContain("const today = useLocalToday();");
		expect(source).toContain("spendToDate(expenses, today)");
		expect(source).not.toContain("new Date()");
	});
});

// 66.4-22 review cycle 25: the Expenses card and the work order each summed
// the rows; both read this one total.
describe("expensesTotal", () => {
	it("sums every expense, a future-dated one included", () => {
		expect(
			expensesTotal([{ amount: 200 }, { amount: 50.5 }, { amount: 77 }]),
		).toBe(327.5);
		expect(expensesTotal([])).toBe(0);
	});

	it("is what the card and the work order total with", async () => {
		const { readFileSync } = await import("node:fs");
		const dir = "src/components/maintenance/detail/";
		for (const file of [
			"expenses-card.tsx",
			"maintenance-details.client.tsx",
		]) {
			const source = readFileSync(dir + file, "utf8");
			expect(source, file).toContain("const totalExpenses = expensesTotal(");
			expect(source, file).not.toMatch(/\.reduce\(/);
		}
	});
});

// 66.4-22 review cycles 29 and 32: one projection for both exports, each
// category by its label, not its slug.
describe("expenseLines", () => {
	it("lists each expense with its category label, payee and description", () => {
		expect(
			expenseLines([
				{
					id: "00000000-0000-4000-8000-0000000000e1",
					amount: 80,
					description: "Deep clean",
					expense_date: "2026-11-15",
					vendor_name: null,
					category: "cleaning_maintenance",
					maintenance_request_id: "00000000-0000-4000-8000-0000000000d1",
					status: "active",
					created_at: null,
				},
			]),
		).toEqual([
			{
				date: "2026-11-15",
				category: "Cleaning and maintenance",
				vendor: null,
				description: "Deep clean",
				amount: 80,
			},
		]);
	});
});

describe("MaintenanceHeaderCard", () => {
	it("shows the estimate and the spend to date, and no actual cost", () => {
		render(
			<MaintenanceHeaderCard
				request={{
					id: "r1",
					title: "Leak",
					description: "Kitchen leak",
					status: "open",
					priority: "normal",
					scheduled_date: null,
					estimated_cost: 300,
					propertyName: "Maple Court",
					unitNumber: "4B",
					unit_id: "unit-1",
					propertyId: "property-1",
					vendorName: null,
					completion_notes: null,
				}}
				spentToDate={250.5}
				onRefresh={() => undefined}
				onExport={() => undefined}
				exportDisabled={false}
			/>,
		);
		expect(screen.getByText("Estimated Cost")).toBeInTheDocument();
		expect(screen.getByText("$300.00")).toBeInTheDocument();
		expect(screen.getByText("Spent to Date")).toBeInTheDocument();
		expect(screen.getByText("$250.50")).toBeInTheDocument();
		expect(screen.queryByText("Actual Cost")).toBeNull();
		expect(screen.queryByText("Total Expenses")).toBeNull();
		expect(screen.queryByText(/over the estimate/)).toBeNull();
	});

	// 66.4-22 review cycle 13: before the expenses load, no spend and no export.
	it("shows no spend and disables Export until the expenses load", () => {
		render(
			<MaintenanceHeaderCard
				request={{
					id: "r1",
					title: "Leak",
					description: "Kitchen leak",
					status: "open",
					priority: "normal",
					scheduled_date: null,
					estimated_cost: 100,
					propertyName: "Maple Court",
					unitNumber: "4B",
					unit_id: "unit-1",
					propertyId: "property-1",
					vendorName: null,
					completion_notes: null,
				}}
				spentToDate={null}
				onRefresh={() => undefined}
				onExport={() => undefined}
				exportDisabled
			/>,
		);
		expect(
			screen.getByText("Spent to Date").nextElementSibling,
		).toHaveTextContent("-");
		expect(screen.queryByText(/over the estimate/)).toBeNull();
		expect(
			screen.getByRole("button", { name: "Export request" }),
		).toBeDisabled();
	});

	const header = (status: string, spentToDate: number) => (
		<MaintenanceHeaderCard
			request={{
				id: "r1",
				title: "Leak",
				description: "Kitchen leak",
				status,
				priority: "normal",
				scheduled_date: null,
				estimated_cost: 350,
				propertyName: "Maple Court",
				unitNumber: "4B",
				unit_id: "unit-1",
				propertyId: "property-1",
				vendorName: null,
				completion_notes: null,
			}}
			spentToDate={spentToDate}
			onRefresh={() => undefined}
			onExport={() => undefined}
			exportDisabled={false}
		/>
	);

	// QA 2026-11-29 F42: $412.37 spent against $350 estimated went unflagged.
	it("names spend past the estimate", () => {
		render(header("in_progress", 412.37));
		const overrun = screen.getByText("$62.37 over the estimate");
		expect(overrun).toHaveClass("text-destructive-text");
	});

	// QA 2026-11-29 F42: a completed request still offered Schedule.
	it.each([
		["open", true],
		["in_progress", true],
		["completed", false],
		["cancelled", false],
	])("offers scheduling on a %s request: %s", (status, offered) => {
		render(header(status, 0));
		expect(screen.queryByRole("button", { name: "Schedule" }) !== null).toBe(
			offered,
		);
	});
});

describe("ExpensesCard rows", () => {
	const expense = (overrides: Partial<ExpenseCardRow>): ExpenseCardRow => ({
		id: "e1",
		amount: 120,
		description: null,
		expense_date: "2026-11-02",
		vendor_name: null,
		category: "repairs",
		maintenance_request_id: "r1",
		status: "active",
		created_at: "2026-11-02T10:00:00Z",
		...overrides,
	});

	function renderRows(expenses: ExpenseCardRow[]) {
		render(
			<ExpensesCard
				maintenanceId="r1"
				propertyId={null}
				unitId="u1"
				propertyName="Maple Court"
				unitNumber="4B"
				vendorName={null}
				expenses={expenses}
				loadFailed={false}
				onRetry={() => undefined}
			/>,
		);
	}

	it("shows the payee, the category and date, then the description", () => {
		renderRows([
			expense({
				id: "e1",
				vendor_name: "Ace Plumbing",
				category: "supplies",
				description: "New shutoff valve",
			}),
			expense({ id: "e2", amount: 80.5, expense_date: "2026-11-20" }),
		]);

		const first = screen.getByText("Ace Plumbing");
		expect(first.nextElementSibling).toHaveTextContent(
			"Supplies · Nov 2, 2026",
		);
		expect(first.nextElementSibling?.nextElementSibling).toHaveTextContent(
			"New shutoff valve",
		);

		const second = screen.getByText("No payee recorded");
		expect(second.nextElementSibling).toHaveTextContent(
			"Repairs · Nov 20, 2026",
		);
		expect(second.nextElementSibling?.nextElementSibling).toBeNull();
		expect(screen.queryByText("Unknown Vendor")).toBeNull();
		expect(screen.getByText("$200.50")).toBeInTheDocument();
	});

	// 66.4-22 review cycle 13: unloaded expenses are not "none recorded".
	it("shows skeleton rows, not the empty state, until the expenses load", () => {
		render(
			<ExpensesCard
				maintenanceId="r1"
				propertyId={null}
				unitId="u1"
				propertyName="Maple Court"
				unitNumber="4B"
				vendorName={null}
				expenses={undefined}
				loadFailed={false}
				onRetry={() => undefined}
			/>,
		);
		expect(screen.queryByText("No expenses recorded yet")).toBeNull();
		expect(screen.queryByText("Total")).toBeNull();
		expect(document.querySelectorAll('[data-slot="skeleton"]').length).toBe(3);
	});

	it("says the expenses could not load, and Try again retries", async () => {
		const onRetry = vi.fn();
		render(
			<ExpensesCard
				maintenanceId="r1"
				propertyId={null}
				unitId="u1"
				propertyName="Maple Court"
				unitNumber="4B"
				vendorName={null}
				expenses={undefined}
				loadFailed
				onRetry={onRetry}
			/>,
		);
		expect(screen.getByText("Couldn't load expenses.")).toBeInTheDocument();
		expect(screen.queryByText("No expenses recorded yet")).toBeNull();
		await userEvent
			.setup()
			.click(screen.getByRole("button", { name: "Try again" }));
		expect(onRetry).toHaveBeenCalledTimes(1);
	});

	it("keeps its empty state", () => {
		renderRows([]);
		expect(
			screen
				.getByText("No expenses recorded yet")
				.closest('[data-slot="empty"]'),
		).not.toBeNull();
		expect(screen.getByText("Expenses")).toBeInTheDocument();
		expect(
			screen.getByText("Track costs associated with this request"),
		).toBeInTheDocument();
	});
});
