/**
 * get_collection_rate counts a tracked lease from the month its tracking
 * starts (migration *_collection_rate_tracking_month, dashboard visual QA
 * 2026-12-13).
 *
 * *_collection_rate_tracked_leases counted a month only when its due date
 * fell on or after ledger_start_date, so the month an owner started tracking
 * (rent due the 1st, tracking from the 12th: that rent sits in the opening
 * balance) read $0 due beside the receipts recorded against it, and the tile
 * told the owner to start tracking rent. The newest body must equal the one
 * it replaces with that filter line swapped for the tracking-month bound, so
 * the guard, the month bounds, `collected` and the rate formula cannot drift.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const MIGRATIONS = join(process.cwd(), "supabase/migrations");
const ROLLBACKS = join(MIGRATIONS, "rollbacks");

function readBySuffix(dir: string, suffix: string): string {
	const matches = readdirSync(dir).filter((f) => f.endsWith(suffix));
	expect(matches).toHaveLength(1);
	return readFileSync(join(dir, matches[0] ?? ""), "utf8");
}

function body(sql: string): string[] {
	const match =
		/function public\.get_collection_rate\([^)]*\)[\s\S]*?\$function\$([\s\S]*?)\$function\$/i.exec(
			sql,
		);
	expect(match).not.toBeNull();
	return (match?.[1] ?? "")
		.split("\n")
		.map((line) => line.trim())
		.filter((line) => line.length > 0 && !line.startsWith("--"));
}

function functionComment(sql: string): string {
	const match =
		/comment on function public\.get_collection_rate\(uuid, date, date\) is\s*'((?:[^']|'')*)';/.exec(
			sql,
		);
	expect(match).not.toBeNull();
	return match?.[1] ?? "";
}

/** The newest migration that creates get_collection_rate holds its live body. */
function newestDefinition(): string {
	const files = readdirSync(MIGRATIONS)
		.filter((f) => f.endsWith(".sql"))
		.sort()
		.filter((f) =>
			/create\s+or\s+replace\s+function\s+public\.get_collection_rate\(/i.test(
				readFileSync(join(MIGRATIONS, f), "utf8"),
			),
		);
	return files.at(-1) ?? "";
}

const BEFORE = "_collection_rate_tracked_leases.sql";
const AFTER = "_collection_rate_tracking_month.sql";

/** The due-date filter the replaced body ended `sched` with. */
const DUE_DATE_FILTER = [
	"and greatest(",
	"p_month + (",
	"least(",
	"l.payment_day,",
	"extract(day from (p_month + interval '1 month' - interval '1 day'))::int",
	") - 1",
	"),",
	"l.start_date",
	") >= l.ledger_start_date",
];
const TRACKING_MONTH_FILTER =
	"and l.ledger_start_date <= (p_month + interval '1 month' - interval '1 day')::date";

describe("get_collection_rate from the month tracking starts", () => {
	const before = body(readBySuffix(MIGRATIONS, BEFORE));
	const after = body(readBySuffix(MIGRATIONS, AFTER));

	it("is the newest definition", () => {
		expect(newestDefinition().endsWith(AFTER)).toBe(true);
	});

	it("swaps only the due-date filter for the tracking-month bound", () => {
		const at = before.indexOf(DUE_DATE_FILTER[0] ?? "");
		expect(before.slice(at, at + DUE_DATE_FILTER.length)).toEqual(
			DUE_DATE_FILTER,
		);
		expect(after).toEqual([
			...before.slice(0, at),
			TRACKING_MONTH_FILTER,
			...before.slice(at + DUE_DATE_FILTER.length),
		]);
	});

	it("still counts only leases that track rent, in scheduled alone", () => {
		const tracked = after.indexOf("and l.ledger_start_date is not null");
		const bound = after.indexOf(TRACKING_MONTH_FILTER);
		expect(tracked).toBeGreaterThan(after.indexOf("with sched as ("));
		expect(bound).toBe(tracked + 1);
		expect(bound).toBeLessThan(after.indexOf("coll as ("));
	});

	it("documents the tracking month and claims no 0-100 range", () => {
		const comment = functionComment(readBySuffix(MIGRATIONS, AFTER));
		expect(comment).toContain("ledger_start_date <= end of p_month");
		expect(comment).toContain("the month tracking starts counts");
		expect(comment).toContain("can exceed 100");
		expect(comment).not.toContain("0-100");
		expect(comment).not.toContain("due date >= ledger_start_date");
	});

	it("rolls back to the replaced body and its comment, verbatim", () => {
		const rollback = readBySuffix(
			ROLLBACKS,
			`${AFTER.slice(0, -4)}.rollback.sql`,
		);
		expect(body(rollback)).toEqual(before);
		expect(functionComment(rollback)).toBe(
			functionComment(readBySuffix(MIGRATIONS, BEFORE)),
		);
	});
});
