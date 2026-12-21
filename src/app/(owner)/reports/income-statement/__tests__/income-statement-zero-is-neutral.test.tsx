/**
 * Fix list P2-5: the Income Statement drew "$0.00" of expenses in red. A zero
 * is neutral on its tile, in the breakdown's total and in the net summary;
 * real expenses keep the red.
 */
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { IncomeStatementPageBreakdowns } from "../income-statement-page-breakdowns";
import { IncomeStatementPageNetSummary } from "../income-statement-page-net-summary";
import { IncomeStatementPageStats } from "../income-statement-page-stats";

const RED = "text-destructive-text";

/** The figure beside a row's label: the label's next sibling. */
function figureBeside(label: string): Element {
	const figure = screen.getByText(label).nextElementSibling;
	if (figure === null) throw new Error(`${label} has no figure beside it`);
	return figure;
}

function renderStatement(totalExpenses: number) {
	const totalRevenue = 2000;
	const netIncome = totalRevenue - totalExpenses;
	return render(
		<>
			<IncomeStatementPageStats
				totalRevenue={totalRevenue}
				totalExpenses={totalExpenses}
				netIncome={netIncome}
				profitMargin="100.0"
			/>
			<IncomeStatementPageBreakdowns
				revenueItems={[]}
				expenseItems={[]}
				totalRevenue={totalRevenue}
				totalExpenses={totalExpenses}
			/>
			<IncomeStatementPageNetSummary
				totalRevenue={totalRevenue}
				totalExpenses={totalExpenses}
				netIncome={netIncome}
			/>
		</>,
	);
}

/** The Total Expenses tile's figure and its icon chip. */
function expensesTile() {
	const tile = screen
		.getAllByText("Total Expenses")
		.map((label) => label.closest("[data-slot=stat]"))
		.find((stat) => stat !== null);
	return {
		value: tile?.querySelector("[data-slot=stat-value]"),
		indicator: tile?.querySelector("[data-slot=stat-indicator]"),
	};
}

/** The breakdown's "Total Expenses" row: the one outside a stat tile. */
function breakdownTotal(): Element {
	const label = screen
		.getAllByText("Total Expenses")
		.find((node) => node.closest("[data-slot=stat]") === null);
	const figure = label?.nextElementSibling;
	if (!figure) throw new Error("no breakdown Total Expenses row");
	return figure;
}

describe("the Income Statement's expenses (fix list P2-5)", () => {
	it("draws $0.00 of expenses in the neutral colour everywhere", () => {
		renderStatement(0);
		const { value, indicator } = expensesTile();
		expect(value?.textContent).toBe("$0.00");
		expect(value).not.toHaveClass(RED);
		expect(indicator?.getAttribute("data-color")).toBe("default");
		expect(breakdownTotal().textContent).toBe("$0.00");
		expect(breakdownTotal()).not.toHaveClass(RED);
		const summary = figureBeside("Total Operating Expenses");
		expect(summary.textContent).toBe("$0.00");
		expect(summary).not.toHaveClass(RED);
	});

	it("keeps real expenses red, and to the cent", () => {
		renderStatement(450.25);
		const { value, indicator } = expensesTile();
		expect(value?.textContent).toBe("$450.25");
		expect(value).toHaveClass(RED);
		expect(indicator?.getAttribute("data-color")).toBe("destructive");
		expect(breakdownTotal()).toHaveClass(RED);
		const summary = figureBeside("Total Operating Expenses");
		expect(summary.textContent).toBe("-$450.25");
		expect(summary).toHaveClass(RED);
	});

	it("keeps a loss red on Net Income", () => {
		renderStatement(2500);
		const label = screen
			.getAllByText("Net Income")
			.find((node) => node.closest("[data-slot=stat]") === null);
		expect(label?.nextElementSibling?.textContent).toBe("-$500.00");
		expect(label?.nextElementSibling).toHaveClass(RED);
	});
});
