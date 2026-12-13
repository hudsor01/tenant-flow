/**
 * Migration M18 of phase 66.4 (`*_expense_recurrences_comment.sql`, review
 * cycle 24), read as text. expense_recurrences' comment said each entry is
 * created "never ahead", while generate_recurring_expenses generates through
 * the current UTC day on purpose (66.3.1 DATE-03). M18 restates the comment
 * and changes nothing else.
 *
 * The file is found by suffix, not version: it is renamed to its production
 * version after the apply.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const MIGRATIONS = join(process.cwd(), "supabase/migrations");

function migration(suffix: string): string {
	const files = readdirSync(MIGRATIONS).filter((file) => file.endsWith(suffix));
	expect(files).toHaveLength(1);
	return readFileSync(join(MIGRATIONS, files[0] ?? ""), "utf8");
}

/** The SQL without its `--` comments, its whitespace collapsed. */
function code(sql: string): string {
	return sql
		.replace(/--[^\n]*/g, "")
		.replace(/\s+/g, " ")
		.trim();
}

const M18 = code(migration("_expense_recurrences_comment.sql"));
const GENERATOR = code(migration("_expense_recurrences.sql"));

/** The table comment M18 sets. */
function tableComment(sql: string): string {
	const match =
		/comment on table public\.expense_recurrences is '((?:[^']|'')*)';/.exec(
			sql,
		);
	expect(match).not.toBeNull();
	return match?.[1] ?? "";
}

describe("M18: the recurring rules' table comment", () => {
	it("is one comment statement and nothing else", () => {
		expect(M18.match(/;/g)).toHaveLength(1);
		expect(M18).toMatch(/^comment on table public\.expense_recurrences is '/);
	});

	it("says the generator runs through the UTC day, as the cron and its body do", () => {
		const comment = tableComment(M18);
		expect(comment).not.toContain("never ahead:");
		expect(comment).toContain("through the current UTC day");
		expect(comment).toContain("05:15 UTC generate_recurring_expenses cron");
		// The schedule the comment names.
		expect(GENERATOR).toContain("'15 5 * * *'");
	});

	it("reports the old wording (planted negative)", () => {
		const old = tableComment(GENERATOR);
		expect(old).toContain("created when due and never ahead:");
		expect(old).not.toContain("through the current UTC day");
	});
});
