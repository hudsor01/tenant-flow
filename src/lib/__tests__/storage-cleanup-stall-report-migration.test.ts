/**
 * Migration M21 of phase 66.4 (`*_storage_cleanup_stall_report.sql`, review
 * cycle 32), read as text. With the function's caller check on its own
 * secret, a mismatch (401) or an unset secret (500) leaves every queued row
 * unclaimed and unreported. invoke_storage_cleanup now reports a stall (an
 * unparked row untouched for an hour) to user_errors at most once a day,
 * before it checks its url and secret, and is otherwise M16's body.
 *
 * The file is found by suffix, not version: it is renamed to its production
 * version after the apply.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const MIGRATIONS = join(process.cwd(), "supabase/migrations");

function migration(suffix: string): string {
	const files = readdirSync(MIGRATIONS).filter((file) => file.endsWith(suffix));
	expect(files).toHaveLength(1);
	return readFileSync(join(MIGRATIONS, files[0] ?? ""), "utf8");
}

/** The SQL without its `--` comments, its whitespace collapsed. */
function code(sql: string): string {
	return sql
		.replace(/--[^\n]*/g, "")
		.replace(/\s+/g, " ")
		.trim();
}

/** The invoke_storage_cleanup definition a migration creates. */
function invoker(sql: string): string {
	const match =
		/create or replace function public\.invoke_storage_cleanup\(\) .*? \$function\$;/.exec(
			sql,
		);
	expect(match).not.toBeNull();
	return match?.[0] ?? "";
}

const M16 = code(migration("_storage_cleanup_attempts_at_settle.sql"));
const M21 = code(migration("_storage_cleanup_stall_report.sql"));

const STALL_CHECK =
	"select count(*), min(coalesce(q.last_attempt_at, q.enqueued_at)) into v_stalled, v_oldest from public.storage_object_deletions q where q.parked_at is null and coalesce(q.last_attempt_at, q.enqueued_at) < now() - interval '1 hour'; if v_stalled > 0 and not exists ( select 1 from public.user_errors ue where ue.error_code = 'STORAGE_CLEANUP_STALLED' and ue.created_at > now() - interval '24 hours' ) then insert into public.user_errors (error_type, error_code, error_message, context) values ( 'application', 'STORAGE_CLEANUP_STALLED', 'Storage cleanup has not claimed a queued file in over an hour', jsonb_build_object('stalled_rows', v_stalled, 'oldest', v_oldest) ); end if; ";

describe("M21: a stalled storage cleanup is reported", () => {
	it("reports an unparked row untouched for an hour, once a day, before the url and secret checks", () => {
		const body = invoker(M21);
		const stall = body.indexOf(STALL_CHECK);
		expect(stall).toBeGreaterThan(-1);
		expect(stall).toBeLessThan(
			body.indexOf("select value into v_url from public.app_config"),
		);
		// Counts and times only: no path leaves the queue.
		expect(STALL_CHECK).not.toMatch(/object_path|bucket_id|object_owner/);
	});

	it("is otherwise M16's body, with the same grants", () => {
		const before = invoker(M16).replace(
			"v_url text; v_secret text; begin ",
			"v_url text; v_secret text; v_stalled integer; v_oldest timestamptz; begin ",
		);
		expect(invoker(M21).replace(STALL_CHECK, "")).toBe(before);
		expect(M21).toContain(
			"revoke all on function public.invoke_storage_cleanup() from public, anon, authenticated;",
		);
		expect(M21).not.toMatch(/\bgrant\b|create table|alter table|cron\./);
	});

	it("reports with an error_type the table accepts, as check_cron_health does", () => {
		expect(STALL_CHECK).toContain("'application', 'STORAGE_CLEANUP_STALLED'");
	});

	it("reports M16's body without the check (planted negative)", () => {
		expect(invoker(M16)).not.toContain("STORAGE_CLEANUP_STALLED");
	});
});
