/**
 * The maintenance request's header shows its spend to date from its expenses,
 * as get_maintenance_analytics counts total_cost (20261110123122), and never
 * `actual_cost`, which nothing writes (66.2-39 fix round 1, part N).
 *
 * Its Expenses card lists each expense as payee (or "No payee recorded"),
 * then "{category} · {date}", then the description (66.4 UI-SPEC S6).
 */
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { ExpenseCardRow } from "#hooks/api/query-keys/expense-keys";
import { ExpensesCard } from "../expenses-card";
import { MaintenanceHeaderCard } from "../maintenance-header-card";
import { spendToDate } from "../maintenance-utils";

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
					{ amount: 9, expense_date: null },
				],
				"2026-11-02",
			),
		).toBe(250.5);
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
				}}
				spentToDate={250.5}
				onRefresh={() => undefined}
				onExport={() => undefined}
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
			}}
			spentToDate={spentToDate}
			onRefresh={() => undefined}
			onExport={() => undefined}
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
