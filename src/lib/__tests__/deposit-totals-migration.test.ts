/**
 * `*_deposit_totals.sql` (66.6 DEP-04), read as text with its rollback. The
 * behaviour ran against a real Postgres before the apply; this guards what a
 * rebuild would replay: whose entries it adds, from which leases, and who may
 * call it.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const DIR = join(process.cwd(), "supabase/migrations");
function fileText(dir: string, ending: string): string {
	const names = readdirSync(dir).filter((name) => name.endsWith(ending));
	expect(names).toHaveLength(1);
	return readFileSync(join(dir, names[0] ?? ""), "utf8")
		.replace(/^\s*--.*$/gm, "")
		.replace(/\s+/g, " ");
}
const sql = fileText(DIR, "_deposit_totals.sql");
const rollback = fileText(
	join(DIR, "rollbacks"),
	"_deposit_totals.rollback.sql",
);

describe("deposit totals migration", () => {
	it("adds the caller's entries through the date, on leases the ledger counts", () => {
		expect(sql).toContain(
			"where e.owner_user_id = (select auth.uid()) and l.owner_user_id = (select auth.uid()) and l.lease_status <> 'inactive' and e.entry_date <= p_as_of",
		);
		expect(sql).not.toMatch(/security definer/i);
		expect(sql).toContain("set search_path to ''");
	});

	it("keeps rent paid from a deposit apart from the money kept", () => {
		expect(sql).toContain(
			"where e.kind = 'deduction' and e.reason <> 'unpaid_rent'",
		);
		expect(sql).toContain("where e.reason = 'unpaid_rent'");
	});

	it("is for signed-in owners only, and rolls back", () => {
		expect(sql).toContain(
			"revoke all on function public.get_deposit_totals(date) from public, anon, authenticated",
		);
		expect([...sql.matchAll(/grant [^;]+;/g)].map(([text]) => text)).toEqual([
			"grant execute on function public.get_deposit_totals(date) to authenticated;",
		]);
		expect(rollback.trim()).toBe(
			"drop function if exists public.get_deposit_totals(date);",
		);
	});
});
