/**
 * `*_deposit_deductions_and_return.sql` (66.6 DEP-02), read as text with its
 * rollback. The behaviour ran against a real Postgres before the apply; this
 * guards what a rebuild would replay: every entry point locks the lease and
 * checks what is held, the helpers stay private, and rent paid from a deposit
 * is tied to its deduction both ways.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const DIR = join(process.cwd(), "supabase/migrations");
const NAME = "_deposit_deductions_and_return";
function fileText(dir: string, ending: string): string {
	const names = readdirSync(dir).filter((name) => name.endsWith(ending));
	expect(names).toHaveLength(1);
	return readFileSync(join(dir, names[0] ?? ""), "utf8")
		.replace(/^\s*--.*$/gm, "")
		.replace(/\s+/g, " ");
}
const sql = fileText(DIR, `${NAME}.sql`);
const rollback = fileText(join(DIR, "rollbacks"), `${NAME}.rollback.sql`);

function body(name: string): string {
	const [, rest = ""] = sql.split(`function public.${name}(`);
	return rest.split("$function$")[1] ?? "";
}

describe("deposit deductions and return migration", () => {
	it("checks what is held, under the lease lock, before money goes out", () => {
		expect(body("deposit_lock_lease")).toContain(
			"l.owner_user_id = (select auth.uid()) for update",
		);
		expect(body("deposit_lock_lease")).toContain("assert_owner_can_write()");
		for (const name of ["record_deposit_deduction", "record_deposit_returned"])
			expect(body(name)).toMatch(
				/v_held numeric := public\.deposit_lock_lease\(p_lease_id\); v_amount numeric := public\.deposit_checked_outflow\(p_amount, v_held,/,
			);
		expect(body("set_deposit_moved_out")).toContain("deposit_lock_lease(");
	});

	it("keeps a rent deduction and its receipt together both ways", () => {
		expect(body("record_deposit_deduction")).toContain(
			"insert into public.rent_receipts",
		);
		expect(body("reverse_deposit_entry")).toContain(
			"perform public.reverse_receipt(v_entry.rent_receipt_id, p_today)",
		);
		expect(sql).toContain(
			"after insert on public.rent_receipts for each row when (new.reverses_id is not null)",
		);
	});

	it("grants owners the three entry points and nothing else to write with", () => {
		expect(
			[...sql.matchAll(/grant execute on function public\.(\w+)/g)].map(
				([, name]) => name,
			),
		).toEqual([
			"record_deposit_deduction",
			"set_deposit_moved_out",
			"record_deposit_returned",
		]);
		for (const [, name] of sql.matchAll(/create function public\.(\w+)/g))
			expect(sql).toContain(`revoke all on function public.${name}(`);
		expect(sql.match(/grant [a-z, ]+ on table/g)).toEqual([
			"grant select on table",
		]);
	});

	it("rolls back everything it creates", () => {
		for (const [, kind, name] of sql.matchAll(
			/create (table|function) public\.(\w+)/g,
		))
			expect(rollback).toContain(`drop ${kind} if exists public.${name}`);
		for (const [, column] of sql.matchAll(/add column (\w+)/g))
			expect(rollback).toContain(`drop column ${column}`);
	});
});
