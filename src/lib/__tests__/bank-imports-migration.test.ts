/**
 * `*_bank_imports.sql` (66.7 BANK-03), read as text with its rollback: owners
 * read their own rows, write only through one function, and can remove an
 * import. The behaviour ran against a real Postgres before the apply; this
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
const sql = fileText(DIR, "_bank_imports\\.sql");
const rollback = fileText(
	join(DIR, "rollbacks"),
	"_bank_imports\\.rollback\\.sql",
);
const TABLES = ["bank_accounts", "bank_imports", "bank_transactions"];

describe("bank_imports migration", () => {
	it("keeps every table to its owner, with one direct write", () => {
		for (const table of TABLES) {
			expect(sql).toContain(
				`alter table public.${table} enable row level security`,
			);
			expect(sql).toContain(
				`on public.${table} for select to authenticated using (owner_user_id = (select auth.uid()))`,
			);
		}
		const all = TABLES.map((table) => `public.${table}`).join(", ");
		expect(sql).toContain(
			`revoke all on table ${all} from public, anon, authenticated`,
		);
		expect(sql.match(/grant [a-z, ]+ on table [^;]+/g)).toEqual([
			`grant select on table ${all} to authenticated`,
			"grant delete on table public.bank_imports to authenticated",
		]);
		expect(sql).toContain(
			"on public.bank_imports for delete to authenticated using (owner_user_id = (select auth.uid()))",
		);
		expect(sql.match(/create policy/g)).toHaveLength(4);
	});

	it("checks the plan first, and saves under the caller only", () => {
		const [, save = ""] = sql.split(
			"create function public.import_bank_transactions(",
		);
		expect(save).toMatch(
			/v_owner uuid := \(select auth\.uid\(\)\);.*begin perform public\.assert_owner_can_write\(\);/,
		);
		expect(save).toContain(
			"on conflict on constraint uq_bank_transactions_row do nothing",
		);
		expect(sql.match(/security definer/gi)).toHaveLength(2);
	});

	it("closes every new function to anonymous callers", () => {
		const names = [...sql.matchAll(/create function public\.(\w+)/g)].map(
			([, name]) => name,
		);
		expect(names).toHaveLength(3);
		for (const name of names)
			expect(sql).toMatch(
				new RegExp(
					`revoke all on function public\\.${name}\\([^)]*\\) from public, anon, authenticated`,
				),
			);
	});

	it("adds one delete to account deletion, and holds its newest body", () => {
		const body = (text: string) =>
			/function public\.anonymize_deleted_user\(.*?\$function\$;/i.exec(
				text,
			)?.[0] ?? "";
		const before = body(fileText(DIR, "_owner_feedback\\.sql"));
		const erase =
			" delete from public.bank_accounts where owner_user_id = p_user_id;";
		expect(before).not.toBe("");
		expect(body(sql)).toContain(erase);
		expect(body(sql).replace(erase, "")).toBe(before);
		expect(body(rollback)).toBe(before);
		expect(sql).toContain(
			"grant execute on function public.anonymize_deleted_user(uuid) to service_role;",
		);
		const newest = readdirSync(DIR)
			.filter((file) => file.endsWith(".sql"))
			.sort()
			.reverse()
			.find((file) =>
				/create\s+or\s+replace\s+function\s+public\.anonymize_deleted_user\s*\(/i.test(
					readFileSync(join(DIR, file), "utf8"),
				),
			);
		expect(newest).toMatch(/^\d{14}_bank_imports\.sql$/);
	});

	it("stays pure ASCII, as the MCP apply decodes escapes into glyphs", () => {
		expect(sql + rollback).toMatch(/^[\t\n\x20-\x7e]*$/);
	});

	it("rolls back everything it creates", () => {
		for (const [, kind, name] of sql.matchAll(
			/create (table|function) public\.(\w+)/g,
		))
			expect(rollback).toContain(`drop ${kind} if exists public.${name}`);
		expect(rollback).not.toContain("delete from public.bank_accounts");
	});
});
