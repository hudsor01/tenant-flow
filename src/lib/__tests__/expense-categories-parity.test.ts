/**
 * Drift guard for the expense categories (66.4 D-16 via C-3, V-02).
 *
 * The 15 category slugs live once in TypeScript, in the import-free leaf
 * supabase/functions/_shared/expense-categories.ts, and again in each
 * migration's category CHECK. Postgres cannot import the leaf, so this test
 * reads each CHECK out of its migration and fails when its slugs and the
 * leaf's differ in any member or in length.
 *
 * Migrations are found by suffix, never by version: plan 13 renames each file
 * to the version production assigns. A later migration that redefines one of
 * these CHECKs must repoint its suffix here (the banlist-parity rule in
 * CLAUDE.md), or this test keeps reading the superseded definition.
 *
 * The in-memory negative controls prove the comparison reports a missing and
 * an extra slug, and that a file defining the CHECK twice fails rather than
 * reading either copy.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { EXPENSE_CATEGORY_SLUGS } from "../../../supabase/functions/_shared/expense-categories";

const MIGRATIONS = join(process.cwd(), "supabase/migrations");

/**
 * One row per category CHECK in the migrations: the expenses table (M1) and
 * the recurring rules that generate expenses (M2, plan 66.4-03), each its own
 * comparison.
 */
const CATEGORY_CHECKS: ReadonlyArray<{ suffix: string; constraint: string }> = [
	{
		suffix: "_expenses_any_property_cost.sql",
		constraint: "expenses_category_check",
	},
	{
		suffix: "_expense_recurrences.sql",
		constraint: "expense_recurrences_category_check",
	},
];

/** The one migration whose name ends with `suffix`, as text. */
function migrationBySuffix(suffix: string): string {
	const matches = readdirSync(MIGRATIONS).filter((f) => f.endsWith(suffix));
	if (matches.length !== 1) {
		throw new Error(
			`expected one migration ending ${suffix}, found ${matches.length}`,
		);
	}
	return readFileSync(join(MIGRATIONS, matches[0] as string), "utf8");
}

/** The SQL with every whole-line `--` comment removed. */
function withoutComments(sql: string): string {
	return sql
		.split("\n")
		.filter((line) => !line.trimStart().startsWith("--"))
		.join("\n");
}

/**
 * The quoted slugs of the one `constraint <name> check (category in (...))`
 * in `sql`. Throws unless exactly one definition exists.
 */
function extractOne(sql: string, constraint: string): string[] {
	const pattern = new RegExp(
		`constraint\\s+${constraint}\\s+check\\s*\\(\\s*category\\s+in\\s*\\(([^)]*)\\)\\s*\\)`,
		"gi",
	);
	const matches = [...withoutComments(sql).matchAll(pattern)];
	if (matches.length !== 1) {
		throw new Error(
			`expected one ${constraint} definition, found ${matches.length}`,
		);
	}
	const list = (matches[0] as RegExpMatchArray)[1] as string;
	return [...list.matchAll(/'([^']*)'/g)].map((m) => m[1] as string);
}

/** How a CHECK's slugs differ from the leaf's; all empty when they agree. */
function slugDifference(
	check: readonly string[],
	leaf: readonly string[],
): { missing: string[]; extra: string[]; duplicated: string[] } {
	return {
		missing: leaf.filter((slug) => !check.includes(slug)),
		extra: check.filter((slug) => !leaf.includes(slug)),
		duplicated: check.filter((slug, i) => check.indexOf(slug) !== i),
	};
}

const LEAF = [...EXPENSE_CATEGORY_SLUGS];
const NO_DIFFERENCE = { missing: [], extra: [], duplicated: [] };

function checkSql(slugs: readonly string[]): string {
	const list = slugs.map((slug) => `'${slug}'`).join(", ");
	return `alter table public.expenses\n  add constraint expenses_category_check check (category in (${list}));`;
}

describe("expense category CHECKs match the shared leaf", () => {
	it.each(CATEGORY_CHECKS)(
		"$constraint lists exactly the leaf's 15 slugs",
		({ suffix, constraint }) => {
			const slugs = extractOne(migrationBySuffix(suffix), constraint);
			expect(LEAF).toHaveLength(15);
			expect(slugs).toHaveLength(LEAF.length);
			expect(new Set(slugs)).toEqual(new Set(LEAF));
			expect(slugDifference(slugs, LEAF)).toEqual(NO_DIFFERENCE);
		},
	);
});

describe("the comparison reports drift (negative controls)", () => {
	it("reads the planted CHECK back as the leaf", () => {
		const slugs = extractOne(checkSql(LEAF), "expenses_category_check");
		expect(slugDifference(slugs, LEAF)).toEqual(NO_DIFFERENCE);
	});

	it("reports a CHECK missing hoa", () => {
		const slugs = extractOne(
			checkSql(LEAF.filter((slug) => slug !== "hoa")),
			"expenses_category_check",
		);
		expect(slugs).toHaveLength(LEAF.length - 1);
		expect(slugDifference(slugs, LEAF)).toEqual({
			missing: ["hoa"],
			extra: [],
			duplicated: [],
		});
	});

	it("reports a CHECK with an extra mortgage slug", () => {
		const slugs = extractOne(
			checkSql([...LEAF, "mortgage"]),
			"expenses_category_check",
		);
		expect(slugs).toHaveLength(LEAF.length + 1);
		expect(slugDifference(slugs, LEAF)).toEqual({
			missing: [],
			extra: ["mortgage"],
			duplicated: [],
		});
	});

	it("throws on two CHECK definitions instead of reading either", () => {
		const twice = `${checkSql(LEAF)}\n${checkSql(LEAF)}`;
		expect(() => extractOne(twice, "expenses_category_check")).toThrow(
			"expected one expenses_category_check definition, found 2",
		);
	});

	it("ignores a commented-out copy of the CHECK", () => {
		const commented = `-- ${checkSql(["mortgage"]).replaceAll("\n", "\n-- ")}\n${checkSql(LEAF)}`;
		expect(
			slugDifference(extractOne(commented, "expenses_category_check"), LEAF),
		).toEqual(NO_DIFFERENCE);
	});
});
