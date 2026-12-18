/**
 * @vitest-environment jsdom
 * The ledger's MetricCard, extracted from the balance strip so the rent roll's
 * totals strip reuses the same tile (Phase 66.5 UI-25). The strip's own
 * markup is pinned by ledger-tab.test.tsx; this file pins the tile alone.
 */

import { screen } from "@testing-library/react";
import { Scale } from "lucide-react";
import { describe, expect, it } from "vitest";
import { MetricCard } from "#components/ledger/ledger-metric-card";
import { render } from "#test/utils/test-render";

describe("MetricCard", () => {
	it("renders its label, its figure and a decorative icon", () => {
		const { container } = render(
			<MetricCard
				icon={Scale}
				label="Balance"
				value="$1,250.50"
				valueClassName="text-destructive-text"
			/>,
		);
		expect(screen.getByText("Balance")).toBeInTheDocument();
		const figure = screen.getByText("$1,250.50");
		expect(figure.tagName).toBe("P");
		expect(figure.className.split(/\s+/)).toEqual(
			expect.arrayContaining([
				"text-xl",
				"font-semibold",
				"tabular-nums",
				"whitespace-nowrap",
				"text-destructive-text",
			]),
		);
		// lucide-react 1.x already hides an unlabelled icon; the tile's explicit
		// aria-hidden keeps it hidden should that default change.
		const icons = container.querySelectorAll("svg");
		expect(icons).toHaveLength(1);
		expect(icons[0]).toHaveAttribute("aria-hidden", "true");
	});

	it("shows a skeleton instead of a figure while the value is null", () => {
		const { container } = render(
			<MetricCard icon={Scale} label="Balance" value={null} />,
		);
		expect(screen.getByText("Balance")).toBeInTheDocument();
		expect(container.querySelector("p")).toBeNull();
		expect(container.querySelector("[data-slot=skeleton]")).not.toBeNull();
	});

	it("renders children beside the label and the tile's own classes", () => {
		const { container } = render(
			<MetricCard
				icon={Scale}
				label="Balance"
				value="$0.00"
				className="col-span-2"
			>
				<span>2 late</span>
			</MetricCard>,
		);
		expect(screen.getByText("2 late").parentElement).toBe(
			screen.getByText("Balance"),
		);
		expect(
			container.querySelector("[data-slot=card]")?.className.split(/\s+/),
		).toEqual(expect.arrayContaining(["py-4", "col-span-2"]));
	});
});
