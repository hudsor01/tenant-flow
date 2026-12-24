/**
 * `*_deposit_entries.sql` (66.6 DEP-01), read as text with its rollback: the
 * table is readable by its owner and written only by the two RPCs, and it
 * stays off the rent ledger. The behaviour ran against a real Postgres before
 * the apply; this guards the text a rebuild would replay.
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
const sql = fileText(DIR, "_deposit_entries\\.sql");
const rollback = fileText(
	join(DIR, "rollbacks"),
	"_deposit_entries\\.rollback\\.sql",
);

describe("deposit_entries migration", () => {
	it("grants owners a scoped read and no direct write", () => {
		expect(sql).toContain(
			"alter table public.deposit_entries enable row level security",
		);
		expect(sql).toContain("using (owner_user_id = (select auth.uid()))");
		expect(sql).toContain(
			"revoke all on table public.deposit_entries from public, anon, authenticated",
		);
		expect(sql.match(/create policy/g)).toHaveLength(1);
		expect(sql.match(/grant [a-z, ]+ on table/g)).toEqual([
			"grant select on table",
		]);
	});

	it("checks the plan before recording and the owner in both RPCs", () => {
		const [, record = "", reverse = ""] = sql.split(
			/create function public\.(?:record_deposit_received|reverse_deposit_entry)\(/,
		);
		expect(record).toContain("perform public.assert_owner_can_write()");
		expect(record).toContain("l.owner_user_id = v_owner for update");
		expect(reverse).toContain("owner_user_id = v_owner");
		expect(reverse).not.toContain("assert_owner_can_write");
	});

	it("never touches the rent ledger", () => {
		expect(sql).not.toMatch(/insert into public\.rent_(charges|receipts)/);
	});

	it("rolls back everything it creates", () => {
		for (const [, kind, name] of sql.matchAll(
			/create (table|function) public\.(\w+)/g,
		))
			expect(rollback).toContain(`drop ${kind} if exists public.${name}`);
	});
});
