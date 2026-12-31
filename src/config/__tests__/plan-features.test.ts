/**
 * The feature list the pricing table and the features page share covers the
 * app: every page in the app's menu has a row, so a feature cannot ship and
 * go unnamed on the website (Bank Import and deposits both did, 2026-12-26).
 */

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { PLAN_FEATURES, planNote } from "../plan-features";

const rows = PLAN_FEATURES.flatMap((group) => group.features);
const names = rows.map((row) => row.name);

/** Each menu page, with the row that names it. */
const MENU_PAGES: Record<string, string> = {
	"/dashboard": "Portfolio dashboard",
	"/properties": "Properties",
	"/tenants": "Tenant records",
	"/leases": "Lease management",
	"/rent-roll": "Monthly rent roll (charged, received, owed per unit)",
	"/applications": "Rental applications by link",
	"/maintenance": "Work order tracking",
	"/inspections": "Move-in and move-out inspections",
	"/expenses": "Expense tracking",
	"/bank-import": "Bank statement import (CSV)",
	"/documents": "Global text search",
	"/analytics": "Occupancy analytics",
	"/analytics/overview": "Occupancy analytics",
	"/analytics/financial": "Financial analytics export",
	"/analytics/property-performance": "Occupancy analytics",
	"/reports": "PDF and Excel report builder",
	"/reports/income-statement": "Income statement, cash flow and balance sheet",
	"/reports/cash-flow": "Income statement, cash flow and balance sheet",
	"/reports/balance-sheet": "Income statement, cash flow and balance sheet",
	"/reports/expenses": "Expense and year-end reports",
	"/reports/tax-documents": "Year-end and tax-document PDFs",
	"/reports/schedule-e": "Schedule E report",
	"/reports/generate": "PDF and Excel report builder",
	"/reports/year-end": "Expense and year-end reports",
	"/settings": "Notification settings",
	"/help": "Email support",
	"/feedback": "Email support",
};

describe("PLAN_FEATURES", () => {
	it("has a row for every page in the app's menu", () => {
		const nav = readFileSync("src/components/shell/main-nav.tsx", "utf8");
		const pages = [...nav.matchAll(/href: "(\/[^"]*)"/g)].map(
			(match) => match[1],
		);
		expect(pages.length).toBeGreaterThan(20);
		expect(pages.filter((page) => !page || !(page in MENU_PAGES))).toEqual([]);
		expect(
			Object.values(MENU_PAGES).filter((name) => !names.includes(name)),
		).toEqual([]);
	});

	it("names each feature once, with a sentence on what it does", () => {
		expect(new Set(names).size).toBe(names.length);
		expect(rows.filter((row) => !row.detail.endsWith("."))).toEqual([]);
	});

	it("gives Free what every plan has, and none of what a plan is bought for", () => {
		expect(
			rows
				.filter((row) => row.free !== row.starter)
				.map((row) => [row.name, row.free]),
		).toEqual([
			["Properties", "3"],
			["Units", "3"],
			["E-sign leases", false],
			["Storage quota", "1GB"],
		]);
	});

	it("limits exactly the features the server limits to Growth and Max", () => {
		expect(
			rows.filter((row) => row.starter === false).map((row) => row.name),
		).toEqual([
			"Key date reminders by email",
			"Late-rent alerts by email",
			"Renewal reminders by email",
			"Late rent notices emailed to your tenant",
			"Email a tenant",
			"Year-end and tax-document PDFs",
			"Financial analytics export",
			"Priority email support",
		]);
	});
});

describe("planNote", () => {
	const row = (name: string) => {
		const found = rows.find((candidate) => candidate.name === name);
		if (!found) throw new Error(`no "${name}" row`);
		return planNote(found);
	};

	it("is empty when every plan has the feature alike", () => {
		expect(row("Expense tracking")).toBeNull();
		expect(row("Tenant records")).toBeNull();
	});

	it("names the plans, or each plan's own limit", () => {
		expect(row("Late-rent alerts by email")).toBe("Growth and Max");
		expect(row("E-sign leases")).toBe(
			"Starter 5 / mo, Growth 25 / mo, Max Unlimited",
		);
		expect(row("Properties")).toBe(
			"Free 3, Starter 10, Growth 20, Max Unlimited",
		);
	});
});
