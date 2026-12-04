/**
 * The Overview / Insights `?tab=` parser (QA 2026-11-28 C-08): a fixed literal
 * set, Overview by default, written shallowly by nuqs.
 */
import { describe, expect, it } from "vitest";
import {
	expensesTabParser,
	pageTabParser,
	toExpensesTab,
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
