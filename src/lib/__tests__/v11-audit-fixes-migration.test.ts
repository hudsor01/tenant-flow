/**
 * `*_v11_audit_fixes.sql`, read as text with its rollback. The behaviour ran
 * against a real Postgres before the apply; this guards the text a rebuild
 * would replay.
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
const sql = fileText(DIR, "_v11_audit_fixes\\.sql");
const rollback = fileText(
	join(DIR, "rollbacks"),
	"_v11_audit_fixes\\.rollback\\.sql",
);
const definition = (text: string, name: string) =>
	text
		.split(new RegExp(`create (?:or replace )?function public\\.${name}\\(`))[1]
		?.split("$function$") ?? [];
const body = (text: string, name: string) => definition(text, name)[1] ?? "";

describe("v11 audit fixes migration", () => {
	it("lets a withdrawal cover several expenses, each matched once", () => {
		expect(sql).toContain(
			"alter table public.bank_expense_matches add primary key (expense_id);",
		);
		const match = body(sql, "match_bank_withdrawal");
		expect(match).toContain(
			"where x.split_id = v_split and x.owner_user_id = v_owner and x.status <> 'inactive'",
		);
		expect(match).toContain("on conflict (expense_id) do nothing");
		const list = body(sql, "get_bank_withdrawals");
		expect(list).toContain("group by coalesce(c.split_id, c.id)");
		expect(list).toContain("c.split_id is null");
	});

	it("forgets a payer for one lease, on the caller's own matches", () => {
		expect(sql.match(/^grant .+$/gm)).toEqual([
			"grant update (forgotten) on table public.bank_matches to authenticated;",
			"grant execute on function public.forget_bank_payer(uuid[], uuid) to authenticated;",
		]);
		const forget = body(sql, "forget_bank_payer");
		expect(forget).toContain("m.owner_user_id = (select auth.uid())");
		expect(forget).toContain("p_lease_id is null or r.lease_id = p_lease_id");
		expect(definition(sql, "forget_bank_payer")[0]).not.toMatch(/definer/i);
		expect(sql).toContain(
			"revoke all on function public.forget_bank_payer(uuid[], uuid) from public, anon, authenticated;",
		);
		expect(body(sql, "get_bank_deposits")).toContain("not m.forgotten");
	});

	it("moves only a start still to come, earlier, and no paid opening line", () => {
		const start = body(sql, "start_lease_ledger");
		const at = (text: string) => start.indexOf(text);
		expect(start).toContain(
			"if p_start_date < v_lease.ledger_start_date\n     and v_lease.ledger_start_date >= current_date then",
		);
		expect(start).toContain(
			"not exists (select 1 from public.rent_receipts r where r.charge_id = c.id)",
		);
		// The owner is checked, and the lease locked, before anything is reversed.
		expect(at("Access denied")).toBeGreaterThan(0);
		expect(at("Access denied")).toBeLessThan(at("reverse_charge"));
	});

	it("rolls back to the functions that were live", () => {
		const live = {
			get_bank_deposits: "888448a8d5c60d0538bc46495d73f94b",
			get_bank_withdrawals: "3ca6d16bcb2e871c3784685525ea2d62",
			match_bank_withdrawal: "14c97ed283b4e2c4ec42c1b482742c96",
			start_lease_ledger: "50343334198b2f045933cc131a88df03",
			forget_bank_payer: "5be8ca64ea646892e284e26a96ac706f",
		};
		for (const [name, md5] of Object.entries(live))
			expect(
				createHash("md5").update(body(rollback, name)).digest("hex"),
				name,
			).toBe(md5);
		for (const text of [sql, rollback])
			expect(definition(text, "start_lease_ledger")[0]).toContain(
				"set search_path to public, pg_temp",
			);
	});

	it("stays pure ASCII, as the MCP apply decodes escapes into glyphs", () => {
		expect(sql + rollback).toMatch(/^[\t\n\x20-\x7e]*$/);
	});
});
