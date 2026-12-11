/**
 * Migration M15 of phase 66.4 (`*_storage_cleanup_caller_waits.sql`, review
 * cycle 15), read as text. invoke_storage_cleanup POSTed with a 5 s pg_net
 * timeout while a storage-cleanup run claims for up to TIME_BUDGET_MS and
 * finishes its round; a caller that hung up first could end the run between
 * a claim (which counts an attempt) and its settle. M15 replaces only the
 * invoker, with M14's body and a timeout past the run's budget.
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

/** The SQL without its `--` comments. */
function code(sql: string): string {
	return sql.replace(/--[^\n]*/g, "");
}

/** The invoker's CREATE statement, up to the end of its body. */
function invoker(sql: string): string {
	const start = sql.search(
		/create (or replace )?function public\.invoke_storage_cleanup\(/,
	);
	expect(start).toBeGreaterThanOrEqual(0);
	const end = sql.indexOf("$function$;", start);
	return sql.slice(start, end + "$function$;".length);
}

/** pg_net's timeout in a statement. */
function timeoutOf(text: string): number {
	const match = /timeout_milliseconds\s*:=\s*(\d+)/.exec(text);
	expect(match).not.toBeNull();
	return Number(match?.[1]);
}

const M14 = code(migration("_storage_cleanup_parking.sql"));
const M15 = code(migration("_storage_cleanup_caller_waits.sql"));
const RUN = readFileSync(
	join(process.cwd(), "supabase/functions/storage-cleanup/index.ts"),
	"utf8",
);

/** A TS constant's numeric value in the function's source. */
function constant(name: string): number {
	const match = new RegExp(`const ${name} = ([\\d_]+);`).exec(RUN);
	expect(match).not.toBeNull();
	return Number(match?.[1]?.replaceAll("_", ""));
}

describe("M15: the storage-cleanup caller waits for the run", () => {
	it("replaces the invoker and nothing else", () => {
		expect(
			[...M15.matchAll(/create (or replace )?function public\.(\w+)\(/g)].map(
				(m) => m[2],
			),
		).toEqual(["invoke_storage_cleanup"]);
		expect(M15).not.toMatch(
			/\b(create|alter|drop) (table|index|trigger|policy)\b|cron\.schedule|\bgrant\b/,
		);
		expect(M15).toMatch(
			/revoke all on function public\.invoke_storage_cleanup\(\) from public, anon, authenticated;/,
		);
	});

	it("keeps M14's body with only the timeout changed", () => {
		const withoutTimeout = (text: string) =>
			text
				.replace(/timeout_milliseconds\s*:=\s*\d+/, "timeout_milliseconds := N")
				.replace(/\s+/g, " ");
		expect(withoutTimeout(invoker(M15))).toBe(withoutTimeout(invoker(M14)));
		expect(timeoutOf(invoker(M14))).toBe(5000);
	});

	it("waits past the run's budget, so the caller never hangs up first", () => {
		const budget = constant("TIME_BUDGET_MS");
		expect(budget).toBe(60_000);
		expect(timeoutOf(invoker(M15))).toBeGreaterThan(budget);
		expect(timeoutOf(invoker(M15))).toBe(150_000);
	});

	it("reports each defect it checks for (planted negatives)", () => {
		const short = invoker(M15).replace("150000", "5000");
		expect(timeoutOf(short)).toBeLessThan(constant("TIME_BUDGET_MS"));
		const changed = invoker(M15).replace("parked_at is null", "true");
		expect(changed.replace(/\s+/g, " ")).not.toBe(
			invoker(M14).replace(/\s+/g, " "),
		);
	});
});
