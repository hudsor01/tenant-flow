/**
 * Migration M22 of phase 66.4 (`*_storage_cleanup_stall_report_system_only.sql`,
 * review cycle 33), read as text. M21's stall report could be silenced by an
 * owner's log_user_error row with its code, could abort the cleanup call when
 * it failed, reached nobody (notify_critical_error forwarded only
 * 'authorization' rows and bursts), and scanned without an index. M22 counts
 * only the system's rows, guards the report, forwards the system's report to
 * the admins and indexes the daily check.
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

/** A function definition a migration creates, by name. */
function definition(sql: string, name: string): string {
	const match = new RegExp(
		`create or replace function public\\.${name}\\(\\) .*? \\$function\\$;`,
		"i",
	).exec(sql);
	expect(match).not.toBeNull();
	return match?.[0] ?? "";
}

const M21 = code(migration("_storage_cleanup_stall_report.sql"));
const M22 = code(migration("_storage_cleanup_stall_report_system_only.sql"));
const INVOKER = definition(M22, "invoke_storage_cleanup");
const NOTIFY = definition(M22, "notify_critical_error");

describe("M22: the stall report counts the system's rows, never stops the call, and reaches the admins", () => {
	it("counts only rows with no user in the once-a-day check, through a partial index", () => {
		expect(INVOKER).toContain(
			"where ue.error_code = 'STORAGE_CLEANUP_STALLED' and ue.user_id is null and ue.created_at > now() - interval '24 hours'",
		);
		expect(M22).toContain(
			"create index user_errors_storage_cleanup_stalled_idx on public.user_errors (created_at desc) where error_code = 'STORAGE_CLEANUP_STALLED' and user_id is null;",
		);
	});

	it("finds a stall with EXISTS and reports it in its own block, before the request", () => {
		const exists = INVOKER.indexOf(
			"if exists ( select 1 from public.storage_object_deletions q where q.parked_at is null and coalesce(q.last_attempt_at, q.enqueued_at) < now() - interval '1 hour' )",
		);
		const guard = INVOKER.indexOf(
			"exception when others then raise warning 'invoke_storage_cleanup: the stall report failed (%)', sqlstate; end;",
		);
		const insert = INVOKER.indexOf("insert into public.user_errors");
		expect(exists).toBeGreaterThan(-1);
		expect(insert).toBeGreaterThan(exists);
		expect(guard).toBeGreaterThan(insert);
		expect(guard).toBeLessThan(INVOKER.indexOf("perform net.http_post("));
	});

	it("keeps M21's request unchanged", () => {
		const tail = (body: string) =>
			body.slice(body.indexOf("select value into v_url"));
		expect(tail(INVOKER)).toBe(tail(definition(M21, "invoke_storage_cleanup")));
		expect(M22).toContain(
			"revoke all on function public.invoke_storage_cleanup() from public, anon, authenticated;",
		);
		expect(M22).not.toMatch(/\bgrant\b|create table|alter table|cron\./i);
	});

	it("forwards the system's stall report to the admins, and not an owner's", () => {
		expect(NOTIFY).toContain(
			"IF NEW.error_type = 'authorization' OR recent_count > 10 OR (NEW.error_code = 'STORAGE_CLEANUP_STALLED' AND NEW.user_id IS NULL) THEN",
		);
		// Production's body otherwise: the admins' fan-out is kept.
		expect(NOTIFY).toContain(
			"'admin_emails', COALESCE(v_admin_emails, ARRAY[]::text[]),",
		);
		expect(NOTIFY).toContain(
			"PERFORM pg_notify('critical_error', v_payload::text);",
		);
	});

	it("an owner's row always carries the owner: log_user_error sets auth.uid()", () => {
		const logger = code(migration("_lease_error_rpc_auth_and_cleanup.sql"));
		expect(logger).toMatch(
			/insert into public\.user_errors \( user_id, error_type, error_code,.*?\) values \( auth\.uid\(\),/i,
		);
	});

	it("reports M21's check as counting owner rows (planted negative)", () => {
		expect(definition(M21, "invoke_storage_cleanup")).not.toContain(
			"ue.user_id is null",
		);
	});
});
