/**
 * `*_tenant_communications.sql` (phase 67), read as text with its rollback:
 * who can write what, the history view's own rules, and that account deletion
 * gains one delete and changes nothing else. The two-owner behaviour is in
 * tests/integration/rls/tenant-communications.rls.test.ts.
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

const sql = fileText(DIR, "_tenant_communications.sql");
const rollback = fileText(
	join(DIR, "rollbacks"),
	"_tenant_communications.rollback.sql",
);

const deletionJob = (text: string) =>
	/function public\.anonymize_deleted_user\(.*?\$function\$;/i.exec(
		text,
	)?.[0] ?? "";

/** What is wrong with the owner's rights on the table and the view. */
function rightsProblems(text: string): string[] {
	const problems: string[] = [];
	const required = {
		"row level security":
			"alter table public.tenant_communications enable row level security;",
		"default rights removed":
			"revoke all on table public.tenant_communications from anon, authenticated;",
		"insert columns":
			"grant insert (owner_user_id, tenant_id, channel, occurred_at, body) on table public.tenant_communications to authenticated;",
		"view follows the reader": "with (security_invoker = true)",
		"view rights removed":
			"revoke all on table public.tenant_communication_history from anon, authenticated;",
		"active plan":
			"as restrictive for insert to authenticated with check ((select public.assert_owner_can_write()));",
	};
	for (const [name, clause] of Object.entries(required)) {
		if (!text.includes(clause)) problems.push(name);
	}
	if (/for update|grant [^;]*\bupdate\b/i.test(text)) problems.push("edits");
	return problems;
}

describe("tenant_communications migration", () => {
	it("lets an owner add an entry, never edit one or claim a send", () => {
		expect(rightsProblems(sql)).toEqual([]);
		expect(
			rightsProblems(
				`${sql.replace("with (security_invoker = true)", "")} grant update on table public.tenant_communications to authenticated;`,
			),
		).toEqual(["view follows the reader", "edits"]);
	});

	it("adds one delete to account deletion, and holds its newest body", () => {
		const before = deletionJob(fileText(DIR, "_bank_imports.sql"));
		const erase =
			" delete from public.tenant_communications where owner_user_id = p_user_id;";
		expect(before).not.toBe("");
		expect(deletionJob(sql)).toContain(erase);
		expect(deletionJob(sql).replace(erase, "")).toBe(before);
		expect(deletionJob(rollback)).toBe(before);
		const newest = readdirSync(DIR)
			.filter((file) => file.endsWith(".sql"))
			.sort()
			.reverse()
			.find((file) =>
				/create\s+or\s+replace\s+function\s+public\.anonymize_deleted_user\s*\(/i.test(
					// The path is this repository's own file, never input.
					// nosemgrep: AIK_ts_generic_path_traversal
					readFileSync(join(DIR, file), "utf8"),
				),
			);
		expect(newest).toMatch(/^\d{14}_free_plan\.sql$/);
	});

	it("stays pure ASCII, as the MCP apply decodes escapes into glyphs", () => {
		expect(sql + rollback).toMatch(/^[\t\n\x20-\x7e]*$/);
	});
});
