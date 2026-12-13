/**
 * Migration M16 of phase 66.4 (`*_storage_cleanup_attempts_at_settle.sql`,
 * review cycle 22), read as text. M14's claim counted an attempt, so a run
 * that ended between its claim and its settle spent one on every row it never
 * tried, and M15's 150 s caller wait (its answer for one such path) held
 * pg_net's worker for the whole run. M16 moves the count to the settle (one
 * per recorded failure), orders the claim so a row whose run was lost moves
 * behind rows never claimed, and puts the invoker back on a 5 s timeout.
 *
 * The files are found by suffix, not version: each is renamed to its
 * production version after the apply.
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

/** A function's CREATE statement, up to the end of its body. */
function body(sql: string, name: string): string {
	const start = sql.search(
		new RegExp(`create (or replace )?function public\\.${name}\\(`),
	);
	expect(start).toBeGreaterThanOrEqual(0);
	const end = sql.indexOf("$function$;", start);
	expect(end).toBeGreaterThan(start);
	return sql.slice(start, end + "$function$;".length);
}

const M14 = code(migration("_storage_cleanup_parking.sql"));
const M15 = code(migration("_storage_cleanup_caller_waits.sql"));
const M16 = code(migration("_storage_cleanup_attempts_at_settle.sql"));
const RUN = readFileSync(
	join(process.cwd(), "supabase/functions/storage-cleanup/index.ts"),
	"utf8",
);

const M14_CLAIM_ORDER = "order by q.attempts, q.id";
const M14_CLAIM_SET = "set attempts = q.attempts + 1, last_attempt_at = now()";
const M16_CLAIM_ORDER =
	"order by q.attempts, q.last_attempt_at nulls first, q.id";
const M16_CLAIM_SET = "set last_attempt_at = now()";
const M14_SETTLE_SET =
	"set last_error = left(coalesce(nullif(btrim(p_error), ''), 'storage remove failed'), 500) where";
const M16_SETTLE_SET =
	"set last_error = left(coalesce(nullif(btrim(p_error), ''), 'storage remove failed'), 500), attempts = q.attempts + case when q.parked_at is null then 1 else 0 end where";

/** The claim with M16's two changes written back to M14's. */
function claimAsM14(claim: string): string {
	return claim
		.replace(/^create or replace function/, "create function")
		.replace(M16_CLAIM_ORDER, M14_CLAIM_ORDER)
		.replace(M16_CLAIM_SET, M14_CLAIM_SET);
}

/** The settle with M16's change written back to M14's. */
function settleAsM14(settle: string): string {
	return settle
		.replace(/^create or replace function/, "create function")
		.replace(M16_SETTLE_SET, M14_SETTLE_SET);
}

/** pg_net's timeout in a statement. */
function timeoutOf(text: string): number {
	const match = /timeout_milliseconds\s*:=\s*(\d+)/.exec(text);
	expect(match).not.toBeNull();
	return Number(match?.[1]);
}

describe("M16: a storage-cleanup attempt is a recorded failure", () => {
	it("replaces the claim, the settle and the invoker, and nothing else", () => {
		expect(
			[...M16.matchAll(/create (or replace )?function public\.(\w+)\(/g)].map(
				(m) => m[2],
			),
		).toEqual([
			"claim_storage_object_deletions",
			"settle_storage_object_deletions",
			"invoke_storage_cleanup",
		]);
		expect(M16).not.toMatch(
			/\b(create|alter|drop) (table|index|trigger|policy|function)\b|cron\.schedule/,
		);
		expect([...M16.matchAll(/\bgrant [^;]*;/g)].map((m) => m[0])).toEqual([
			"grant execute on function public.claim_storage_object_deletions(integer) to service_role;",
			"grant execute on function public.settle_storage_object_deletions(bigint[], bigint[], text) to service_role;",
		]);
		for (const signature of [
			"claim_storage_object_deletions\\(integer\\)",
			"settle_storage_object_deletions\\(bigint\\[\\], bigint\\[\\], text\\)",
			"invoke_storage_cleanup\\(\\)",
		]) {
			expect(M16).toMatch(
				new RegExp(
					`revoke all on function public\\.${signature} from public, anon, authenticated;`,
				),
			);
		}
	});

	it("claims without counting, and takes a row never claimed before one whose run was lost", () => {
		const claim = body(M16, "claim_storage_object_deletions");
		expect(claim).toContain(M16_CLAIM_SET);
		expect(claim).toContain(M16_CLAIM_ORDER);
		expect(claim).not.toMatch(/attempts\s*=/);
		expect(claimAsM14(claim)).toBe(body(M14, "claim_storage_object_deletions"));
	});

	it("counts one attempt per recorded failure of a row not parked, then parks at ten", () => {
		const settle = body(M16, "settle_storage_object_deletions");
		expect(settle).toContain(M16_SETTLE_SET);
		expect(settle).toContain(
			"set parked_at = now() where q.id = any(coalesce(p_failed, '{}'::bigint[])) and q.attempts >= 10 and q.parked_at is null;",
		);
		expect(settleAsM14(settle)).toBe(
			body(M14, "settle_storage_object_deletions"),
		);
	});

	it("puts the invoker back on M14's 5 s timeout, otherwise M15's body", () => {
		const invoker = body(M16, "invoke_storage_cleanup");
		expect(timeoutOf(invoker)).toBe(5000);
		const withoutTimeout = (text: string) =>
			text.replace(
				/timeout_milliseconds\s*:=\s*\d+/,
				"timeout_milliseconds := N",
			);
		expect(withoutTimeout(invoker)).toBe(
			withoutTimeout(body(M15, "invoke_storage_cleanup")),
		);
		expect(timeoutOf(body(M14, "invoke_storage_cleanup"))).toBe(5000);
	});

	it("the Edge Function's header says a claim counts nothing", () => {
		expect(RUN).toContain("*_storage_cleanup_attempts_at_settle");
		expect(RUN).toContain("parks\n// nothing and spends no attempt");
	});

	it("reports each defect it checks for (planted negatives)", () => {
		const claim = body(M16, "claim_storage_object_deletions");
		const counting = claim.replace(M16_CLAIM_SET, M14_CLAIM_SET);
		expect(counting).toMatch(/attempts\s*=/);
		const idOrder = claim.replace(M16_CLAIM_ORDER, M14_CLAIM_ORDER);
		expect(idOrder).not.toContain(M16_CLAIM_ORDER);

		const settle = body(M16, "settle_storage_object_deletions");
		const notCounting = settle.replace(M16_SETTLE_SET, M14_SETTLE_SET);
		expect(notCounting).not.toContain(M16_SETTLE_SET);
		const parkedCounted = settle.replace(
			"case when q.parked_at is null then 1 else 0 end",
			"1",
		);
		expect(settleAsM14(parkedCounted)).not.toBe(
			body(M14, "settle_storage_object_deletions"),
		);

		const long = body(M16, "invoke_storage_cleanup").replace("5000", "150000");
		expect(timeoutOf(long)).not.toBe(5000);
	});
});
