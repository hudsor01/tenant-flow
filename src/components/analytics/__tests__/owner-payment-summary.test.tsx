/**
 * OwnerPaymentSummary renders DOLLAR amounts as dollars.
 *
 * `lateFeeTotal` and `unpaidTotal` come from `get_billing_insights`, whose money
 * is dollars like every other amount in the app. The cards formatted them with
 * `formatCents`, which divides by 100 first, so $1,250.00 of late fees rendered
 * as $12.50.
 */

import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { OwnerPaymentSummary } from "../owner-payment-summary";

describe("OwnerPaymentSummary", () => {
	it("formats late fees and unpaid totals as dollars, not cents", () => {
		render(
			<OwnerPaymentSummary
				summary={{
					lateFeeTotal: 1250,
					unpaidTotal: 3400.5,
					unpaidCount: 3,
					tenantCount: 7,
				}}
			/>,
		);
		// Whole dollars, the policy for cards (fix list P2-9).
		expect(screen.getByText("$1,250")).toBeInTheDocument();
		expect(screen.getByText("$3,401")).toBeInTheDocument();
		expect(screen.queryByText("$13")).not.toBeInTheDocument();
		expect(document.body.textContent).not.toMatch(/\.\d{2}\b/);
	});

	// Fix list P2-5: $0 of late fees rendered red.
	it("shows no late fees in the neutral colour, and charged ones in red", () => {
		const figure = (lateFeeTotal: number) => {
			const { unmount } = render(
				<OwnerPaymentSummary
					summary={{
						lateFeeTotal,
						unpaidTotal: 0,
						unpaidCount: 0,
						tenantCount: 7,
					}}
				/>,
			);
			const title = screen
				.getByText("Late fees charged")
				.closest('[data-slot="card-header"]')
				?.querySelector('[data-slot="card-title"]');
			const result = {
				text: title?.textContent,
				red: title?.classList.contains("text-destructive-text"),
			};
			unmount();
			return result;
		};
		expect(figure(0)).toEqual({ text: "$0", red: false });
		expect(figure(115)).toEqual({ text: "$115", red: true });
	});

	it("names the figures in the rent ledger's terms, not invoices", () => {
		const { container } = render(
			<OwnerPaymentSummary
				summary={{
					lateFeeTotal: 1250,
					unpaidTotal: 3400.5,
					unpaidCount: 3,
					tenantCount: 7,
				}}
			/>,
		);
		const labels = Array.from(
			container.querySelectorAll('[data-slot="card-description"]'),
			(node) => node.textContent,
		);
		expect(labels).toEqual([
			"Late fees charged",
			"Unpaid balance",
			"Unpaid charges",
			"Active tenants",
		]);
		expect(container.textContent).not.toMatch(/invoice/i);
		expect(container.textContent).not.toMatch(/monitored/i);
	});

	it("renders a skeleton per figure while the summary loads, not zeros", () => {
		const { container } = render(<OwnerPaymentSummary summary={undefined} />);
		expect(
			container.querySelectorAll(
				'[data-slot="card-title"] [data-slot="skeleton"]',
			),
		).toHaveLength(4);
		expect(screen.queryByText(/^\$0/)).not.toBeInTheDocument();
		expect(screen.queryByText("0")).not.toBeInTheDocument();
	});

	it("says the read failed instead of rendering zeros as figures", () => {
		render(<OwnerPaymentSummary summary={undefined} isError />);
		expect(
			screen.getByText("Couldn't load the payment summary."),
		).toBeInTheDocument();
		expect(screen.queryByText(/^\$0/)).not.toBeInTheDocument();
		expect(screen.queryByText("Late fees charged")).not.toBeInTheDocument();
	});

	it("keeps the figures it has when a later refetch fails", () => {
		render(
			<OwnerPaymentSummary
				summary={{
					lateFeeTotal: 115,
					unpaidTotal: 1185.5,
					unpaidCount: 4,
					tenantCount: 2,
				}}
				isError
			/>,
		);
		expect(screen.getByText("$1,186")).toBeInTheDocument();
		expect(screen.getByText("4")).toBeInTheDocument();
	});
});
