/**
 * `*_bank_remembered_payers.sql` (phase 76), read as text with its rollback.
 * The behaviour ran against a real Postgres before the apply; this guards the
 * text a rebuild would replay.
 */
import { createHash } from "node:crypto";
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
const sql = fileText(DIR, "_bank_remembered_payers\\.sql");
const rollback = fileText(
	join(DIR, "rollbacks"),
	"_bank_remembered_payers\\.rollback\\.sql",
);
const depositsBody = (text: string) =>
	text
		.split("function public.get_bank_deposits()")[1]
		?.split("$function$")[1] ?? "";

describe("bank_remembered_payers migration", () => {
	it("lets owners change the one new column of their own rows, and no more", () => {
		expect(sql.match(/^grant .+$/gm)).toEqual([
			"grant update (forgotten) on table public.bank_transactions to authenticated;",
			"grant execute on function public.forget_bank_payer(uuid[]) to authenticated;",
		]);
		expect(sql).toContain(
			"where id = any (p_transaction_ids) and owner_user_id = (select auth.uid());",
		);
		expect(sql).toContain(
			"revoke all on function public.forget_bank_payer(uuid[]) from public, anon, authenticated;",
		);
		expect(sql).not.toMatch(/security definer/i);
	});

	it("remembers only matches that still stand, on leases not deleted", () => {
		const remembered = depositsBody(sql)
			.split("remembered as (")[1]
			?.split("\n\t),")[0];
		expect(remembered).toContain("not t.forgotten");
		expect(remembered).toContain("l.lease_status <> 'inactive'");
		expect(remembered).toContain("v.reverses_id = r.id");
		expect(remembered).toContain("limit 1000");
	});

	it("rolls back to the function that was live, before dropping its column", () => {
		expect(createHash("md5").update(depositsBody(rollback)).digest("hex")).toBe(
			"5c4d7c88291f98ec14bed87605410309",
		);
		const at = (text: string) => rollback.indexOf(text);
		expect(at("get_bank_deposits()")).toBeLessThan(at("drop column"));
		expect(rollback).toContain(
			"drop function if exists public.forget_bank_payer(uuid[])",
		);
		expect(rollback).toContain("drop column if exists forgotten");
	});

	it("stays pure ASCII, as the MCP apply decodes escapes into glyphs", () => {
		expect(sql + rollback).toMatch(/^[\t\n\x20-\x7e]*$/);
	});
});
