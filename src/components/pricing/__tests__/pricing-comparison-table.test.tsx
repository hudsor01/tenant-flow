/**
 * PricingComparisonTable: the Rent Tracking category. Every plan has the rent
 * ledger, the Rent Roll page with its exports and the in-app late-rent alert
 * (start_lease_ledger, get_rent_roll and queue_rent_late_alerts check no
 * plan); the alert email is Growth and Max only (the owner email gate reads
 * GROWTH_AND_MAX_PLANS with an active or trialing status). The category is
 * open on load, so its rows show without a click. The renewal reminder
 * follows the same rule (send-lease-reminders): in the app on every plan, by
 * email on Growth and Max. Every row with "email", "e-mail" or "inbox" in
 * it, closed categories too, is pinned by name: those two, the emailed late
 * notice (Growth and Max), the repair updates and the two support rows. The closed set needs no reminder words, so an email row added
 * in words of its own fails it.
 *
 * Also the right-edge fade on narrow screens: it is the scroll box's sibling,
 * so it stays at the box's edge while the table scrolls.
 *
 * @vitest-environment jsdom
 */

import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { namesEmail } from "#test/utils/reminder-email-matcher";
import { PricingComparisonTable } from "../pricing-comparison-table";

/** A category's collapsible, found by the trigger that names it. */
function category(name: string): HTMLElement {
	const root = screen
		.getByRole("button", { name })
		.closest<HTMLElement>("[data-slot=collapsible]");
	if (!root) throw new Error(`no "${name}" category`);
	return root;
}

/** A row's Free, Starter, Growth and Max cells, as a screen reader reads them. */
function rowCells(scope: HTMLElement, name: string): string[] {
	const row = within(scope).getByText(name).parentElement;
	if (!row) throw new Error(`no "${name}" row`);
	return [...row.children].slice(1).map((cell) => cell.textContent ?? "");
}

/** Every row's feature name, open categories and closed ones alike. */
function rowNames(container: HTMLElement): string[] {
	return [
		...container.querySelectorAll("[data-slot=collapsible-content] > div"),
	].map((row) => row.firstElementChild?.textContent ?? "");
}

const EVERY_PLAN = ["Included", "Included", "Included", "Included"];
const GROWTH_AND_MAX = ["Not included", "Not included", "Included", "Included"];

describe("PricingComparisonTable: Rent Tracking", () => {
	it("opens Rent Tracking and Property Management on load, and no other category", () => {
		render(<PricingComparisonTable />);
		expect(category("Rent Tracking")).toHaveAttribute("data-state", "open");
		expect(category("Property Management")).toHaveAttribute(
			"data-state",
			"open",
		);
		for (const closed of [
			"Document Vault",
			"Leases",
			"Maintenance",
			"Reporting & Analytics",
			"Support",
		]) {
			expect(category(closed)).toHaveAttribute("data-state", "closed");
		}
	});

	it.each([
		"Rent ledger for each lease",
		"Monthly rent roll (charged, received, owed per unit)",
		"Paid and late tags",
		"Rent roll CSV and PDF export",
		"In-app late-rent alerts",
	])("includes %s on every plan", (name) => {
		render(<PricingComparisonTable />);
		expect(rowCells(category("Rent Tracking"), name)).toEqual(EVERY_PLAN);
	});

	it("includes the late-rent alert email on Growth and Max, not Starter, and names email or an inbox only in the pinned rows", () => {
		const { container } = render(<PricingComparisonTable />);
		expect(
			rowCells(category("Rent Tracking"), "Late-rent alerts by email"),
		).toEqual(GROWTH_AND_MAX);
		expect(rowNames(container).filter(namesEmail)).toEqual([
			"Monthly summary by email",
			"Key date reminders by email",
			"Late-rent alerts by email",
			"Renewal reminders by email",
			"Late rent notices emailed to your tenant",
			"Email a tenant",
			"Repair updates by email",
			"Email support",
			"Priority email support",
		]);
	});

	it("includes renewal reminders in the app on every plan and by email on Growth and Max, and names renewal in no other row", () => {
		const { container } = render(<PricingComparisonTable />);
		const leases = category("Leases");
		expect(rowCells(leases, "In-app renewal reminders")).toEqual(EVERY_PLAN);
		expect(rowCells(leases, "Renewal reminders by email")).toEqual(
			GROWTH_AND_MAX,
		);
		expect(rowNames(container).filter((name) => /renewal/i.test(name))).toEqual(
			["In-app renewal reminders", "Renewal reminders by email"],
		);
	});

	it("heads the columns with every plan, Free first", () => {
		const { container } = render(<PricingComparisonTable />);
		const header = container.querySelector(".sticky");
		expect([...(header?.children ?? [])].map((c) => c.textContent)).toEqual([
			"Features",
			"Free$0",
			"Starter$15/mo",
			"Growth$49/mo",
			"Max$149/mo",
		]);
		expect(rowCells(category("Property Management"), "Units")).toEqual([
			"3",
			"25",
			"100",
			"Unlimited",
		]);
	});

	it("stretches every row's Growth cell to the row, so its band spans a wrapped feature name", () => {
		const { container } = render(<PricingComparisonTable />);
		const rows = container.querySelectorAll(
			"[data-slot=collapsible-content] > div",
		);
		expect(rows.length).toBeGreaterThan(0);
		for (const row of rows) {
			expect(row.children[3]).toHaveClass(
				"self-stretch",
				"flex",
				"items-center",
			);
		}
	});
});

describe("PricingComparisonTable: the right-edge fade", () => {
	it("sits beside the scroll box, not inside it, so it stays at the box's edge while the table scrolls", () => {
		const { container } = render(<PricingComparisonTable />);
		const scrollBox = container.querySelector(".overflow-x-auto");
		const fades = container.querySelectorAll(".bg-linear-to-l");
		expect(fades).toHaveLength(1);
		const fade = fades[0];
		if (!scrollBox || !fade) throw new Error("no scroll box or fade");
		expect(scrollBox.contains(fade)).toBe(false);
		expect(fade.parentElement).toBe(scrollBox.parentElement);
		// The shared parent is the positioned box that draws the border and
		// clips the fade to its rounded corners.
		expect(fade.parentElement).toHaveClass(
			"relative",
			"overflow-hidden",
			"rounded-xl",
			"border",
		);
		expect(fade).toHaveClass(
			"pointer-events-none",
			"absolute",
			"inset-y-0",
			"right-0",
			"z-20",
			"w-8",
			"from-card",
			"to-transparent",
			"md:hidden",
		);
		expect(fade).toHaveAttribute("aria-hidden", "true");
	});
});
