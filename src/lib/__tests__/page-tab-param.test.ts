/**
 * The Overview / Insights `?tab=` parser (QA 2026-11-28 C-08): a fixed literal
 * set, Overview by default, written shallowly by nuqs.
 */
import { describe, expect, it } from "vitest";
import { pageTabParser, toPageTab } from "#lib/routes/page-tab-param";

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
