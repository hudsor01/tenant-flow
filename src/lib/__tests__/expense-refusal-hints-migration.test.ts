/**
 * Migration M10 of phase 66.4 (`*_expense_refusal_hints.sql`, review cycle
 * 7), read as text, against the applied bodies it replaces:
 * create_expense_recurrence from M2 (`*_expense_recurrences.sql`) and the
 * two triggers expenses_check_recurrence_owner and expense_recurrences_check
 * from M9 (`*_expense_recurrence_bounds.sql`).
 *
 * The SQL runs only in Postgres (the replay gate and the owner-gated apply),
 * so this pins what would do harm if it drifted:
 * - Each body is its base body with only a HINT added to the five date
 *   refusals: with the HINT clauses taken out, the bodies are identical, so
 *   no message, SQLSTATE, detail, condition or order moved.
 * - Each HINT is the token `expense-refusals.ts` reads
 *   (EXPENSE_REFUSAL_HINTS), on the refusal it names, and a dated one carries
 *   the same variable as its message, as to_char(..., 'YYYY-MM-DD').
 * - The file drops, revokes and grants nothing, writes no row, controls no
 *   transaction and is pure ASCII.
 * Planted negatives prove each check reports its defect.
 *
 * The files are found by suffix, not version: M10 is renamed to its
 * production version after the apply.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { EXPENSE_REFUSAL_HINTS } from "#lib/validation/expense-refusals";

const MIGRATIONS = join(process.cwd(), "supabase/migrations");

function migration(suffix: string): string {
	const files = readdirSync(MIGRATIONS).filter((file) => file.endsWith(suffix));
	expect(files).toHaveLength(1);
	return readFileSync(join(MIGRATIONS, files[0] ?? ""), "utf8");
}

const M10 = migration("_expense_refusal_hints.sql");
const M2 = migration("_expense_recurrences.sql");
const M9 = migration("_expense_recurrence_bounds.sql");

/**
 * The text of `name`'s CREATE statement in `sql`, from `create` to the
 * closing `$function$;`, normalised to CREATE OR REPLACE.
 */
function functionText(sql: string, name: string): string {
	const start = sql.search(
		new RegExp(`create (?:or replace )?function public\\.${name}\\(`),
	);
	expect(start).toBeGreaterThanOrEqual(0);
	const end = sql.indexOf("$function$;", start);
	expect(end).toBeGreaterThan(start);
	return sql
		.slice(start, end + "$function$;".length)
		.replace(/^create function/, "create or replace function");
}

/**
 * The body with each `hint = ...` clause taken out, and the comma before it
 * turned back into the statement's end when the hint was its last option.
 */
function withoutHints(text: string): string {
	return text.replace(/,\n\s+hint = [^;]+;/g, ";");
}

/** The HINT clauses of a body, in order, as written. */
function hints(text: string): string[] {
	return [...text.matchAll(/hint = ([^;]+);/g)].map((m) => m[1] ?? "");
}

const CREATE = "create_expense_recurrence";
const OWNER_CHECK = "expenses_check_recurrence_owner";
const RULE_CHECK = "expense_recurrences_check";

describe("M10: only a HINT is added to each date refusal", () => {
	it.each([
		[CREATE, M2],
		[OWNER_CHECK, M9],
		[RULE_CHECK, M9],
	])("%s is its base body plus the hints", (name, base) => {
		expect(withoutHints(functionText(M10, name))).toBe(
			functionText(base, name),
		);
	});

	it("the base bodies carry no hint of their own", () => {
		for (const [name, base] of [
			[CREATE, M2],
			[OWNER_CHECK, M9],
			[RULE_CHECK, M9],
		] as const) {
			expect(hints(functionText(base, name))).toEqual([]);
		}
	});

	it("reports a body that changed anything beside the hints", () => {
		const planted = functionText(M10, CREATE).replace(
			"'The first date can be at most 12 months ago.'",
			"'The first date can be at most a year ago.'",
		);
		expect(withoutHints(planted)).not.toBe(functionText(M2, CREATE));
	});
});

describe("M10: each HINT names its refusal with the token the app reads", () => {
	it("create_expense_recurrence: the cap and the order, no date", () => {
		expect(hints(functionText(M10, CREATE))).toEqual([
			`'${EXPENSE_REFUSAL_HINTS.firstDateCap}'`,
			`'${EXPENSE_REFUSAL_HINTS.lastDateOrder}'`,
		]);
	});

	it("the entry check: the next entry and the last date, each with its date", () => {
		expect(hints(functionText(M10, OWNER_CHECK))).toEqual([
			`'${EXPENSE_REFUSAL_HINTS.entryNotBeforeNextEntry}:' || to_char(v_rule_next, 'YYYY-MM-DD')`,
			`'${EXPENSE_REFUSAL_HINTS.entryAfterLastDate}:' || to_char(v_rule_end, 'YYYY-MM-DD')`,
		]);
	});

	it("the rule check: the last date before an entry, with that entry's date", () => {
		expect(hints(functionText(M10, RULE_CHECK))).toEqual([
			`'${EXPENSE_REFUSAL_HINTS.lastDateBeforeEntry}:' || to_char(v_last_added, 'YYYY-MM-DD')`,
		]);
	});

	it("each dated hint carries the variable its message prints", () => {
		const text = functionText(M10, OWNER_CHECK) + functionText(M10, RULE_CHECK);
		const raises = [
			...text.matchAll(
				/to_char\((\w+), 'Mon FMDD, YYYY'\)[^;]*?hint = '[a-z_]+:' \|\| to_char\((\w+), 'YYYY-MM-DD'\);/g,
			),
		];
		expect(raises).toHaveLength(3);
		for (const [, printed, hinted] of raises) {
			expect(hinted).toBe(printed);
		}
	});

	it("reports a hint whose token the app does not read", () => {
		const planted = functionText(M10, CREATE).replace(
			EXPENSE_REFUSAL_HINTS.firstDateCap,
			"expense_first_date_cap",
		);
		expect(hints(planted)).not.toEqual([
			`'${EXPENSE_REFUSAL_HINTS.firstDateCap}'`,
			`'${EXPENSE_REFUSAL_HINTS.lastDateOrder}'`,
		]);
	});
});

describe("M10: the file's shape", () => {
	/** The SQL outside comments and function bodies. */
	const statements = M10.replace(/--[^\n]*/g, "").replace(
		/\$function\$[\s\S]*?\$function\$/g,
		"",
	);

	it("replaces exactly the three functions", () => {
		expect(
			[
				...statements.matchAll(/create or replace function public\.(\w+)\(/g),
			].map((m) => m[1]),
		).toEqual([CREATE, OWNER_CHECK, RULE_CHECK]);
	});

	it("drops, revokes, grants, writes and commits nothing", () => {
		expect(statements).not.toMatch(
			/\b(drop|revoke|grant|insert|update|delete|begin|commit|alter)\b/i,
		);
	});

	it("is pure ASCII", () => {
		expect([...M10].filter((c) => c.charCodeAt(0) > 0x7f)).toEqual([]);
	});
});
