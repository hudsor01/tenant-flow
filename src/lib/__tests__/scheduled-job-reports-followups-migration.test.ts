/**
 * The issue #1158 alert migration (`*_scheduled_job_reports_followups.sql`),
 * read as text: the stall report's real age, CRON_FAILURE forwarded once a
 * day per job, and log_user_error refusing the scheduled jobs' own codes.
 * Each function is its production body with only that change.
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

/** A function's body (between its $function$ or $$ quotes) by its name. */
function body(sql: string, name: string): string {
	const start = sql.search(new RegExp(`function public\\.${name}\\(`, "i"));
	expect(start).toBeGreaterThan(-1);
	const quote = /\$function\$|\$\$/.exec(sql.slice(start));
	expect(quote).not.toBeNull();
	const open = start + (quote?.index ?? 0) + (quote?.[0].length ?? 0);
	const close = sql.indexOf(quote?.[0] ?? "", open);
	return sql.slice(open, close).trim();
}

const M23 = code(migration("_scheduled_job_failures_alert.sql"));
const LOGGER = code(migration("_lease_error_rpc_auth_and_cleanup.sql"));
const FIX = code(migration("_scheduled_job_reports_followups.sql"));

const RESERVED =
	"IF p_error_code IN ('CRON_FAILURE', 'STORAGE_CLEANUP_STALLED', 'RECURRING_EXPENSE_FAILURE') THEN RAISE EXCEPTION 'error code % is reserved for scheduled jobs', p_error_code USING ERRCODE = '22023'; END IF;";
const CRON =
	" OR (NEW.user_id IS NULL AND NEW.error_code = 'CRON_FAILURE' AND NOT EXISTS ( SELECT 1 FROM public.user_errors ue WHERE ue.error_code = 'CRON_FAILURE' AND ue.user_id IS NULL AND ue.context ->> 'job' = NEW.context ->> 'job' AND ue.id <> NEW.id AND ue.created_at > NOW() - INTERVAL '24 hours'))";

describe("issue #1158: scheduled-job reports", () => {
	it("reports when the oldest stalled file was queued and the latest claim; otherwise M23's caller", () => {
		const fixed = body(FIX, "invoke_storage_cleanup");
		expect(fixed).toContain(
			"select count(*), min(q.enqueued_at), max(q.last_attempt_at) into v_stalled, v_oldest_queue, v_latest_claim",
		);
		const back = fixed
			.replace(
				"v_stalled integer; v_oldest_queue timestamptz; v_latest_claim timestamptz;",
				"v_stalled integer; v_oldest timestamptz;",
			)
			.replace(
				"select count(*), min(q.enqueued_at), max(q.last_attempt_at) into v_stalled, v_oldest_queue, v_latest_claim",
				"select count(*), min(coalesce(q.last_attempt_at, q.enqueued_at)) into v_stalled, v_oldest",
			)
			.replace(
				"jsonb_build_object( 'stalled_rows', v_stalled, 'oldest_queued', v_oldest_queue, 'latest_claim', v_latest_claim )",
				"jsonb_build_object('stalled_rows', v_stalled, 'oldest', v_oldest)",
			);
		expect(back).toBe(body(M23, "invoke_storage_cleanup"));
	});

	it("forwards a system CRON_FAILURE once a day per job; otherwise M23's notifier", () => {
		const fixed = body(FIX, "notify_critical_error");
		expect(fixed).toContain(CRON);
		expect(fixed.replace(CRON, "")).toBe(body(M23, "notify_critical_error"));
	});

	it("refuses the scheduled jobs' codes before anything else; otherwise production's log_user_error", () => {
		const fixed = body(FIX, "log_user_error");
		expect(fixed.indexOf(RESERVED)).toBe(fixed.indexOf("IF p_error_code"));
		expect(fixed.indexOf(RESERVED)).toBeLessThan(
			fixed.indexOf("SELECT count(*)"),
		);
		expect(fixed.replace(`${RESERVED} `, "")).toBe(
			body(LOGGER, "log_user_error"),
		);
	});

	it("changes no grant, table or job, and quotes each comment as one literal", () => {
		expect(FIX).not.toMatch(
			/\bgrant\b|create table|alter table|create index|cron\./i,
		);
		expect(FIX).toContain(
			"revoke all on function public.invoke_storage_cleanup() from public, anon, authenticated;",
		);
		const comments = FIX.match(/comment on function [^;]*? is '/g) ?? [];
		expect(
			FIX.match(/comment on function [^;]*? is '((?:[^']|'')*)';/g),
		).toHaveLength(comments.length);
	});

	it("reports M23's notifier as not forwarding CRON_FAILURE (planted negative)", () => {
		expect(body(M23, "notify_critical_error")).not.toContain("CRON_FAILURE");
	});
});
