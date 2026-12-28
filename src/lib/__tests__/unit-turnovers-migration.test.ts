/**
 * `*_unit_turnovers.sql` (phase 72), read as text with its rollback: who may
 * write, and that the two functions it replaces change by one block each. The
 * two-owner behaviour is in tests/integration/rls/unit-turnovers.rls.test.ts.
 */
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const DIR = join(process.cwd(), "supabase/migrations");

function fileText(dir: string, suffix: string): string {
	const files = readdirSync(dir).filter((file) => file.endsWith(suffix));
	expect(files, suffix).toHaveLength(1);
	return readFileSync(join(dir, files[0] ?? ""), "utf8");
}

const sql = fileText(DIR, "_unit_turnovers.sql");
const rollback = fileText(
	join(DIR, "rollbacks"),
	"_unit_turnovers.rollback.sql",
);

const REQUIRED = [
	"alter table public.unit_turnovers enable row level security;",
	"revoke all on table public.unit_turnovers from public, anon, authenticated;",
	"revoke all on function public.start_unit_turnover(uuid) from public, anon, authenticated;",
	"revoke all on function public.finish_unit_turnover(uuid) from public, anon, authenticated;",
	"revoke all on function public.maintenance_request_room_owner() from public, anon, authenticated;",
	"where l.id = p_lease_id and l.owner_user_id = (select auth.uid())",
];
const missing = (text: string) => REQUIRED.filter((c) => !text.includes(c));

function bodyMd5(text: string, name: string): string {
	const body = new RegExp(
		`function public\\.${name}\\(\\)[\\s\\S]*?\\$function\\$([\\s\\S]*?)\\$function\\$`,
	).exec(text)?.[1];
	return createHash("md5")
		.update(body ?? "")
		.digest("hex");
}

describe("unit_turnovers migration", () => {
	it("leaves every write to the two owner-checked functions", () => {
		expect(missing(sql)).toEqual([]);
		expect(sql).not.toMatch(
			/grant [^;]*(insert|update|delete|all)[^;]* on table public\.unit_turnovers/i,
		);
		for (const clause of REQUIRED)
			expect(missing(sql.replace(clause, ""))).toEqual([clause]);
	});

	it("rolls back to the live bodies of the functions it replaces", () => {
		const live = {
			sync_unit_status_from_lease: "515022283431af3bab71d240da055d50",
			notify_maintenance_email: "5dc7205d530b437b5982f5d114165287",
		};
		for (const [name, md5] of Object.entries(live)) {
			expect(bodyMd5(rollback, name)).toBe(md5);
			expect(bodyMd5(sql, name)).not.toBe(md5);
		}
	});
});
