/**
 * Migration M23 of phase 66.4 (`*_scheduled_job_failures_alert.sql`, review
 * cycle 34), read as text. M22 forwarded the storage-cleanup stall report to
 * the admins but not RECURRING_EXPENSE_FAILURE, and its stall check missed
 * rows a run claims and never settles (each claim refreshes
 * last_attempt_at). M23 forwards both system codes and counts a row queued
 * over three hours ago as a stall, and changes nothing else.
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

const M22 = code(migration("_storage_cleanup_stall_report_system_only.sql"));
const M23 = code(migration("_scheduled_job_failures_alert.sql"));

const STALL =
	"(coalesce(q.last_attempt_at, q.enqueued_at) < now() - interval '1 hour' or q.enqueued_at < now() - interval '3 hours')";
const M22_STALL =
	"coalesce(q.last_attempt_at, q.enqueued_at) < now() - interval '1 hour'";
const FORWARD =
	"OR (NEW.user_id IS NULL AND NEW.error_code IN ('STORAGE_CLEANUP_STALLED', 'RECURRING_EXPENSE_FAILURE')) THEN";
const M22_FORWARD =
	"OR (NEW.error_code = 'STORAGE_CLEANUP_STALLED' AND NEW.user_id IS NULL) THEN";

describe("M23: every scheduled-job failure of this phase alerts", () => {
	it("counts a row queued over three hours ago as a stall, in the check and the count", () => {
		const invoker = definition(M23, "invoke_storage_cleanup");
		expect(invoker.split(STALL)).toHaveLength(3);
		expect(invoker).toContain("'Storage cleanup is not clearing its queue'");
	});

	it("forwards both system failure codes, never an owner's row", () => {
		expect(definition(M23, "notify_critical_error")).toContain(FORWARD);
	});

	it("is otherwise M22's two bodies", () => {
		expect(
			definition(M23, "invoke_storage_cleanup")
				.replaceAll(STALL, M22_STALL)
				.replace(
					"'Storage cleanup is not clearing its queue'",
					"'Storage cleanup has not claimed a queued file in over an hour'",
				),
		).toBe(definition(M22, "invoke_storage_cleanup"));
		expect(
			definition(M23, "notify_critical_error").replace(FORWARD, M22_FORWARD),
		).toBe(definition(M22, "notify_critical_error"));
		expect(M23).toContain(
			"revoke all on function public.invoke_storage_cleanup() from public, anon, authenticated;",
		);
		expect(M23).not.toMatch(
			/\bgrant\b|create table|alter table|create index|cron\./i,
		);
	});

	it("generate_recurring_expenses writes its failure as a system row", () => {
		const lifecycle = code(migration("_expense_lifecycle_safety.sql"));
		expect(lifecycle).toContain(
			"insert into public.user_errors (error_type, error_code, error_message, context) values ( 'application', 'RECURRING_EXPENSE_FAILURE',",
		);
	});

	it("reports M22's notifier as forwarding the stall code only (planted negative)", () => {
		expect(definition(M22, "notify_critical_error")).not.toContain(
			"RECURRING_EXPENSE_FAILURE",
		);
	});
});
