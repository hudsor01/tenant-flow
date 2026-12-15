/**
 * The Overview / Insights `?tab=` parser (QA 2026-11-28 C-08): a fixed literal
 * set, Overview by default, written shallowly by nuqs.
 */
import { describe, expect, it } from "vitest";
import {
	expensesTabParser,
	leaseDetailTabParser,
	pageTabParser,
	rentRollMonthParser,
	toExpensesTab,
	toLeaseDetailTab,
	toPageTab,
} from "#lib/routes/page-tab-param";

describe("pageTabParser", () => {
	it("reads the two tabs and nothing else", () => {
		expect(pageTabParser.parse("insights")).toBe("insights");
		expect(pageTabParser.parse("overview")).toBe("overview");
		expect(pageTabParser.parse("Your account is locked")).toBeNull();
	});

	it("defaults to Overview and keeps the scroll position", () => {
		expect(pageTabParser.defaultValue).toBe("overview");
		expect(pageTabParser.scroll).toBe(false);
		expect(pageTabParser.shallow).not.toBe(false);
	});

	it("narrows a Tabs value, an unknown one to Overview", () => {
		expect(toPageTab("insights")).toBe("insights");
		expect(toPageTab("overview")).toBe("overview");
		expect(toPageTab("other")).toBe("overview");
	});
});

describe("expensesTabParser (66.4 UI-02)", () => {
	it("reads the two tabs and nothing else", () => {
		expect(expensesTabParser.parse("recurring")).toBe("recurring");
		expect(expensesTabParser.parse("expenses")).toBe("expenses");
		expect(expensesTabParser.parse("insights")).toBeNull();
	});

	it("defaults to Expenses and keeps the scroll position", () => {
		expect(expensesTabParser.defaultValue).toBe("expenses");
		expect(expensesTabParser.scroll).toBe(false);
		expect(expensesTabParser.shallow).not.toBe(false);
	});

	it("narrows a Tabs value, an unknown one to Expenses", () => {
		expect(toExpensesTab("recurring")).toBe("recurring");
		expect(toExpensesTab("expenses")).toBe("expenses");
		expect(toExpensesTab("other")).toBe("expenses");
	});
});

describe("leaseDetailTabParser (66.5 D-10a)", () => {
	it("reads the four tabs and nothing else", () => {
		expect(leaseDetailTabParser.parse("details")).toBe("details");
		expect(leaseDetailTabParser.parse("ledger")).toBe("ledger");
		expect(leaseDetailTabParser.parse("timeline")).toBe("timeline");
		expect(leaseDetailTabParser.parse("terms")).toBe("terms");
		expect(leaseDetailTabParser.parse("bogus")).toBeNull();
		expect(leaseDetailTabParser.parse("Ledger")).toBeNull();
	});

	it("writes a tab back as itself", () => {
		expect(leaseDetailTabParser.serialize("terms")).toBe("terms");
		expect(leaseDetailTabParser.serialize("ledger")).toBe("ledger");
	});

	it("defaults to Details and keeps the scroll position", () => {
		expect(leaseDetailTabParser.defaultValue).toBe("details");
		expect(leaseDetailTabParser.scroll).toBe(false);
		expect(leaseDetailTabParser.shallow).not.toBe(false);
	});

	it("narrows a Tabs value, an unknown one to Details", () => {
		expect(toLeaseDetailTab("ledger")).toBe("ledger");
		expect(toLeaseDetailTab("timeline")).toBe("timeline");
		expect(toLeaseDetailTab("terms")).toBe("terms");
		expect(toLeaseDetailTab("details")).toBe("details");
		expect(toLeaseDetailTab("x")).toBe("details");
	});
});

describe("rentRollMonthParser (66.5 D-06, UI-02)", () => {
	it("pushes each month pick onto history, keeping the scroll position", () => {
		expect(rentRollMonthParser.history).toBe("push");
		expect(rentRollMonthParser.scroll).toBe(false);
		expect(rentRollMonthParser.shallow).not.toBe(false);
	});

	it("reads the raw text: the page validates the month (UI-02)", () => {
		expect(rentRollMonthParser.parse("2026-11")).toBe("2026-11");
		expect(rentRollMonthParser.serialize("2026-11")).toBe("2026-11");
	});
});
