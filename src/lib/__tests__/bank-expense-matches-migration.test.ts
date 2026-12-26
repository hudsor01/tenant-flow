/**
 * `*_bank_expense_matches.sql` (66.7 BANK-02), read as text with its
 * rollback: owners read their own matches and write them only through two
 * functions. The behaviour ran against a real Postgres before the apply; this
 * guards the text a rebuild would replay.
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
	return readFileSync(join(dir, names[0] ?? ""), "utf8")
		.replace(/^\s*--.*$/gm, "")
		.replace(/\s+/g, " ");
}
const sql = fileText(DIR, "_bank_expense_matches\\.sql");
const before = fileText(DIR, "_bank_matches\\.sql");
const rollback = fileText(
	join(DIR, "rollbacks"),
	"_bank_expense_matches\\.rollback\\.sql",
);
const body = (text: string, name: string) =>
	text
		.split(new RegExp(`create (?:or replace )?function public\\.${name}\\(`))[1]
		?.split("$function$;")[0];

describe("bank_expense_matches migration", () => {
	it("lets owners read their matches and nothing else", () => {
		expect(sql).toContain(
			"alter table public.bank_expense_matches enable row level security",
		);
		expect(sql).toContain(
			"revoke all on table public.bank_expense_matches from public, anon, authenticated",
		);
		expect(sql.match(/grant [a-z, ()]+ on table [^;]+/g)).toEqual([
			"grant select on table public.bank_expense_matches to authenticated",
		]);
		expect(sql.match(/create policy/g)).toHaveLength(1);
		expect(sql).toContain(
			"for select to authenticated using (owner_user_id = (select auth.uid()))",
		);
	});

	it("matches the caller's own withdrawal, on an active plan, under a lock", () => {
		const match = body(sql, "match_bank_withdrawal");
		expect(match).toMatch(
			/begin perform public\.assert_owner_can_write\(\); select \* into v_withdrawal from public\.bank_transactions where id = p_transaction_id and owner_user_id = v_owner and amount < 0 for update;/,
		);
		expect(match).toContain("where id = v_expense and owner_user_id = v_owner");
		expect(match).toContain(
			"where id = p_property_id and owner_user_id = v_owner",
		);
		expect(body(sql, "undo_bank_match")).toContain(
			"where id = p_transaction_id and owner_user_id = v_owner for update",
		);
		expect(sql.match(/security definer/gi)).toHaveLength(2);
	});

	it("never copies the bank's description to the expense", () => {
		expect(body(sql, "match_bank_withdrawal")).not.toContain("description");
	});

	it("closes every new function to anonymous callers", () => {
		const names = [...sql.matchAll(/create function public\.(\w+)/g)].map(
			([, name]) => name,
		);
		expect(names).toEqual(["get_bank_withdrawals", "match_bank_withdrawal"]);
		for (const name of names)
			expect(sql).toMatch(
				new RegExp(
					`revoke all on function public\\.${name}\\([^)]*\\) from public, anon, authenticated`,
				),
			);
	});

	it("stays pure ASCII, as the MCP apply decodes escapes into glyphs", () => {
		expect(sql + rollback).toMatch(/^[\t\n\x20-\x7e]*$/);
	});

	it("rolls back what it creates, and what it replaced word for word", () => {
		for (const [, kind, name] of sql.matchAll(
			/create (table|function) public\.(\w+)/g,
		))
			expect(rollback).toContain(`drop ${kind} if exists public.${name}`);
		const replaced = [
			...sql.matchAll(/create or replace function public\.(\w+)/g),
		].map(([, name]) => name ?? "");
		expect(replaced).toHaveLength(3);
		for (const name of replaced) {
			expect(body(before, name)).toBeDefined();
			expect(body(rollback, name)).toBe(body(before, name));
			expect(body(sql, name)).not.toBe(body(before, name));
		}
	});
});
