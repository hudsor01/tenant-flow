/**
 * `*_expense_receipt_split.sql` (phase 77), read as text with its rollback. The
 * behaviour ran against a real Postgres before the apply; this guards the text
 * a rebuild would replay.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const DIR = join(process.cwd(), "supabase/migrations");
function fileText(dir: string, suffix: string): string {
	const names = readdirSync(dir).filter((name) =>
		new RegExp(`^\\d{14}${suffix}$`).test(name),
	);
	expect(names).toHaveLength(1);
	// The path is this repository's own file, never input.
	// nosemgrep: AIK_ts_generic_path_traversal
	return readFileSync(join(dir, names[0] ?? ""), "utf8");
}
const sql = fileText(DIR, "_expense_receipt_split\\.sql");
const rollback = fileText(
	join(DIR, "rollbacks"),
	"_expense_receipt_split\\.rollback\\.sql",
);

describe("expense_receipt_split migration", () => {
	it("adds one nullable column, so every saved expense stays as it is", () => {
		expect(sql).toContain(
			"alter table public.expenses add column split_id uuid;",
		);
	});

	it("keeps a part off recurring expenses and maintenance requests, whose deletes would take the receipt", () => {
		expect(sql).toContain(
			"split_id is null or (recurrence_id is null and maintenance_request_id is null)",
		);
	});

	it("rolls back by dropping the column, and no expense", () => {
		const statements = rollback.replace(/^--.*$/gm, "").trim();
		expect(statements).toBe(
			"alter table public.expenses drop column split_id;",
		);
	});

	it("stays pure ASCII, as the MCP apply decodes escapes into glyphs", () => {
		expect(sql + rollback).toMatch(/^[\t\n\x20-\x7e]*$/);
	});
});
