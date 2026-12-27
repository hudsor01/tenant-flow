/**
 * `*_property_key_dates.sql` (phase 69), read as text with its rollback: what
 * an owner may write, and that account deletion gains one delete and changes
 * nothing else. The two-owner behaviour is in
 * tests/integration/rls/property-key-dates.rls.test.ts.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const DIR = join(process.cwd(), "supabase/migrations");

function fileText(dir: string, suffix: string): string {
	const files = readdirSync(dir).filter((file) => file.endsWith(suffix));
	expect(files, suffix).toHaveLength(1);
	return readFileSync(join(dir, files[0] ?? ""), "utf8")
		.replace(/^\s*--.*$/gm, "")
		.replace(/\s+/g, " ")
		.trim();
}

const sql = fileText(DIR, "_property_key_dates.sql");
const rollback = fileText(
	join(DIR, "rollbacks"),
	"_property_key_dates.rollback.sql",
);

const deletionJob = (text: string) =>
	/function public\.anonymize_deleted_user\(.*?\$function\$;/i.exec(
		text,
	)?.[0] ?? "";

function rightsProblems(text: string): string[] {
	const required = {
		"row level security":
			"alter table public.property_key_dates enable row level security;",
		"default rights removed":
			"revoke all on table public.property_key_dates from anon, authenticated;",
		"insert columns":
			"grant insert (owner_user_id, property_id, kind, label, due_date, repeat_months, notes, document_id) on table public.property_key_dates to authenticated;",
		"update columns":
			"grant update (kind, label, due_date, repeat_months, notes, document_id) on table public.property_key_dates to authenticated;",
		"active plan":
			"as restrictive for insert to authenticated with check ((select public.assert_owner_can_write()));",
		"done checks the caller": "and k.owner_user_id = (select auth.uid())",
		"done is not public":
			"revoke all on function public.complete_property_key_date(uuid, date, date) from public, anon, authenticated;",
	};
	return Object.entries(required)
		.filter(([, clause]) => !text.includes(clause))
		.map(([name]) => name);
}

describe("property_key_dates migration", () => {
	it("limits an owner to their own rows and the form's columns", () => {
		expect(rightsProblems(sql)).toEqual([]);
		expect(
			rightsProblems(
				sql
					.replace("and k.owner_user_id = (select auth.uid())", "")
					.replace("grant update (kind,", "grant update (completed_on, kind,"),
			),
		).toEqual(["update columns", "done checks the caller"]);
	});

	it("adds one delete to account deletion, and holds its newest body", () => {
		const before = deletionJob(fileText(DIR, "_tenant_communications.sql"));
		const erase =
			" delete from public.property_key_dates where owner_user_id = p_user_id;";
		expect(before).not.toBe("");
		expect(deletionJob(sql)).toContain(erase);
		expect(deletionJob(sql).replace(erase, "")).toBe(before);
		expect(deletionJob(rollback)).toBe(before);
	});

	it("stays pure ASCII, as the MCP apply decodes escapes into glyphs", () => {
		expect(sql + rollback).toMatch(/^[\t\n\x20-\x7e]*$/);
	});
});
