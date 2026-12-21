/**
 * BreakdownList tests
 *
 * DASH-13: the "View details" link renders only when a real `detailsHref` is
 * supplied — no dead `href="#"` affordance.
 *
 * @vitest-environment jsdom
 */

import { render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import { BreakdownList } from "./breakdown-list";

vi.mock("next/link", () => ({
	default: ({ href, children }: { href: string; children: ReactNode }) => (
		<a href={href}>{children}</a>
	),
}));

describe("BreakdownList", () => {
	it("renders the View details link when detailsHref is provided", () => {
		render(
			<BreakdownList
				title="Revenue Sources"
				rows={[]}
				detailsHref="/reports/income-statement"
			/>,
		);
		expect(screen.getByRole("link", { name: "View details" })).toHaveAttribute(
			"href",
			"/reports/income-statement",
		);
	});

	it("omits the View details link when no detailsHref is provided", () => {
		render(<BreakdownList title="Expense Categories" rows={[]} />);
		expect(screen.queryByText("View details")).not.toBeInTheDocument();
	});
});

/**
 * Fix list P1-6: the list showed the first five categories only, so
 * Supplies ($132) and Advertising ($49) were missing and the rows summed to
 * $6,997 against a $7,178 total. The rest are summed in one more row.
 */
describe("BreakdownList's rows add up to the total (fix list P1-6)", () => {
	/** The roll-up row's label, written out: the list's own words. */
	const REST_ROW_LABEL = "All other categories";
	const SEVEN = [
		{ label: "Insurance", value: 3420 },
		{ label: "Repairs", value: 1685 },
		{ label: "HOA fees", value: 840 },
		{ label: "Cleaning and maintenance", value: 610 },
		{ label: "Utilities", value: 442 },
		{ label: "Supplies", value: 132 },
		{ label: "Advertising", value: 49 },
	];

	/** Each rendered row as [label, amount]. */
	function renderedRows(): Array<[string, string]> {
		return [...document.querySelectorAll(".space-y-3 > div")].map((row) => [
			row.querySelector("span")?.textContent ?? "",
			row.querySelector("div")?.textContent ?? "",
		]);
	}

	it("keeps the first five and sums the rest in one row: $181", () => {
		render(<BreakdownList title="Categories" rows={SEVEN} />);
		expect(renderedRows()).toEqual([
			["Insurance", "$3,420.00"],
			["Repairs", "$1,685.00"],
			["HOA fees", "$840.00"],
			["Cleaning and maintenance", "$610.00"],
			["Utilities", "$442.00"],
			[REST_ROW_LABEL, "$181.00"],
		]);
		// The rows add up to the total: $7,178 (they summed to $6,997).
		const cents = renderedRows().reduce(
			(sum, [, amount]) => sum + Number(amount.replace(/[$,.]/g, "")),
			0,
		);
		expect(cents).toBe(717800);
	});

	it("adds no row for five categories or fewer", () => {
		const five = SEVEN.slice(0, 5);
		render(<BreakdownList title="Categories" rows={five} />);
		expect(renderedRows().map(([label]) => label)).toEqual(
			five.map((row) => row.label),
		);
		expect(screen.queryByText(REST_ROW_LABEL)).not.toBeInTheDocument();
	});

	// "Other" is an expense category of its own, so the roll-up cannot share
	// its name: the two would read as one category listed twice.
	it("names the roll-up apart from the Other category", () => {
		const rows = [{ label: "Other", value: 900 }, ...SEVEN];
		render(<BreakdownList title="Categories" rows={rows} />);
		const labels = renderedRows().map(([label]) => label);
		expect(labels).toHaveLength(6);
		expect(new Set(labels).size).toBe(6);
		expect(labels[0]).toBe("Other");
		expect(labels[5]).toBe(REST_ROW_LABEL);
		// Utilities, Supplies and Advertising: 442 + 132 + 49.
		expect(renderedRows()[5]?.[1]).toBe("$623.00");
	});
});
