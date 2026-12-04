/**
 * The one expense category list (66.4 C-3): its 15 slugs in Schedule E line
 * order (D-15), one label each, and the label every surface prints. The
 * module is an import-free `_shared` leaf, so this file imports it from
 * Vitest exactly as `src/` and the Edge report builders do.
 */
import { describe, expect, it } from "vitest";
import {
	EXPENSE_CATEGORIES,
	EXPENSE_CATEGORY_LABELS,
	EXPENSE_CATEGORY_SLUGS,
	type ExpenseCategory,
	expenseCategoryLabel,
	isExpenseCategory,
} from "../_shared/expense-categories";

const D15_ORDER = [
	"advertising",
	"travel",
	"cleaning_maintenance",
	"commissions",
	"insurance",
	"legal_professional",
	"management_fees",
	"mortgage_interest",
	"other_interest",
	"repairs",
	"supplies",
	"property_tax",
	"utilities",
	"hoa",
	"other",
];

describe("EXPENSE_CATEGORY_SLUGS", () => {
	it("lists the 15 slugs in D-15 order", () => {
		expect([...EXPENSE_CATEGORY_SLUGS]).toEqual(D15_ORDER);
	});

	it("holds no duplicate and only lowercase snake_case slugs", () => {
		expect(new Set(EXPENSE_CATEGORY_SLUGS).size).toBe(
			EXPENSE_CATEGORY_SLUGS.length,
		);
		for (const slug of EXPENSE_CATEGORY_SLUGS) {
			expect(slug).toMatch(/^[a-z_]+$/);
		}
	});
});

describe("EXPENSE_CATEGORY_LABELS", () => {
	it("gives every slug a non-empty label and no two slugs the same one", () => {
		const labels = EXPENSE_CATEGORY_SLUGS.map(
			(slug) => EXPENSE_CATEGORY_LABELS[slug],
		);
		for (const label of labels) {
			expect(label.trim()).not.toBe("");
		}
		expect(new Set(labels).size).toBe(labels.length);
		expect(Object.keys(EXPENSE_CATEGORY_LABELS).sort()).toEqual(
			[...D15_ORDER].sort(),
		);
	});

	it("gives the label Other to the other slug only", () => {
		const others = EXPENSE_CATEGORY_SLUGS.filter(
			(slug) => EXPENSE_CATEGORY_LABELS[slug] === "Other",
		);
		expect(others).toEqual(["other"]);
	});
});

describe("EXPENSE_CATEGORIES", () => {
	it("pairs each slug with its label, in slug order", () => {
		expect(EXPENSE_CATEGORIES.map(([slug]) => slug)).toEqual(D15_ORDER);
		for (const [slug, label] of EXPENSE_CATEGORIES) {
			expect(label).toBe(EXPENSE_CATEGORY_LABELS[slug]);
		}
	});
});

describe("expenseCategoryLabel", () => {
	it("labels a known slug", () => {
		expect(expenseCategoryLabel("mortgage_interest")).toBe(
			"Mortgage interest",
		);
		expect(expenseCategoryLabel("hoa")).toBe("HOA fees");
		expect(expenseCategoryLabel("other")).toBe("Other");
	});

	it.each([
		["null", null],
		["undefined", undefined],
		["an empty string", ""],
		["a vendor name", "Gate Co"],
		["a number", 42],
		["a slug in the wrong case", "REPAIRS"],
	])("labels %s as Other, never as the raw value", (_name, value) => {
		expect(expenseCategoryLabel(value)).toBe("Other");
	});
});

describe("isExpenseCategory", () => {
	it("accepts the exact slugs and nothing else", () => {
		const slug: unknown = "repairs";
		expect(isExpenseCategory(slug)).toBe(true);
		if (isExpenseCategory(slug)) {
			const narrowed: ExpenseCategory = slug;
			expect(narrowed).toBe("repairs");
		}
		for (const value of [null, undefined, "", " repairs", "Repairs", 7]) {
			expect(isExpenseCategory(value)).toBe(false);
		}
	});
});
