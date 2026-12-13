/**
 * get_collection_rate counts only the rent the ledger charges (migration
 * *_collection_rate_tracked_leases, dashboard audit 2026-12-12).
 *
 * The change is one filter on `scheduled`: the newest body must equal the
 * one it replaces (20261203010229, *_owner_local_dates_ledger_and_jobs) with
 * exactly the filter lines added, so the guard, the month bounds, `collected`
 * and the rate formula cannot drift with it. The filter must apply
 * generate_lease_rent_charges's charge rule (a month is charged only when its
 * due date is on or after ledger_start_date), so `scheduled` and the charges
 * the ledger writes describe the same months.
 *
 * Superseded in production by *_collection_rate_tracking_month (2026-12-13):
 * that rule left the month tracking starts at $0 due. This file pins the
 * applied migration's content, which never changes.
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

function migration(suffix: string): string {
	return readBySuffix(MIGRATIONS, suffix);
}

function rawBody(sql: string, name: string): string {
	const match = new RegExp(
		`function public\\.${name}\\([^)]*\\)[\\s\\S]*?\\$function\\$([\\s\\S]*?)\\$function\\$`,
		"i",
	).exec(sql);
	expect(match).not.toBeNull();
	return match?.[1] ?? "";
}

function body(sql: string): string[] {
	return rawBody(sql, "get_collection_rate")
		.split("\n")
		.map((line) => line.trim())
		.filter((line) => line.length > 0 && !line.startsWith("--"));
}

/** The literal of the file's COMMENT ON FUNCTION get_collection_rate. */
function functionComment(sql: string): string {
	const match =
		/comment on function public\.get_collection_rate\(uuid, date, date\) is\s*'((?:[^']|'')*)';/.exec(
			sql,
		);
	expect(match).not.toBeNull();
	return match?.[1] ?? "";
}

/** The newest migration that creates a function holds its live body. */
function latestDefinition(name: string): string {
	const creates = new RegExp(
		`create\\s+(or\\s+replace\\s+)?function\\s+public\\.${name}\\(`,
		"i",
	);
	const files = readdirSync(MIGRATIONS)
		.filter((f) => f.endsWith(".sql"))
		.sort()
		.filter((f) => creates.test(readFileSync(join(MIGRATIONS, f), "utf8")));
	expect(files.length).toBeGreaterThan(0);
	return readFileSync(join(MIGRATIONS, files.at(-1) ?? ""), "utf8");
}

/** One-line form of a SQL expression: single spaces, none inside parens. */
function squash(sql: string): string {
	return sql
		.replace(/\s+/g, " ")
		.replace(/\(\s+/g, "(")
		.replace(/\s+\)/g, ")")
		.trim();
}

const ADDED = [
	"and l.ledger_start_date is not null",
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

const BEFORE = "_owner_local_dates_ledger_and_jobs.sql";
const AFTER = "_collection_rate_tracked_leases.sql";

describe("get_collection_rate over the rent the ledger charges", () => {
	const before = body(migration(BEFORE));
	const after = body(migration(AFTER));

	it("adds only the charge-rule filter to the body it replaces", () => {
		const schedEnd = after.indexOf("coll as (") - 1;
		const added = after.slice(schedEnd - ADDED.length, schedEnd);
		expect(added).toEqual(ADDED);
		expect([
			...after.slice(0, schedEnd - ADDED.length),
			...after.slice(schedEnd),
		]).toEqual(before);
	});

	it("filters scheduled, never collected", () => {
		const schedStart = after.indexOf("with sched as (");
		const collStart = after.indexOf("coll as (");
		const at = after.indexOf(ADDED[0] ?? "");
		expect(at).toBeGreaterThan(schedStart);
		expect(at + ADDED.length).toBeLessThan(collStart);
	});

	it("charges a month by generate_lease_rent_charges's due-date rule", () => {
		const generator = rawBody(
			latestDefinition("generate_lease_rent_charges"),
			"generate_lease_rent_charges",
		);
		const dueDate = /(greatest\([\s\S]*?\))\s+as due_date/.exec(generator)?.[1];
		expect(dueDate).toBeTruthy();
		expect(squash(generator)).toContain("where due_date >= ledger_start_date");

		const filter = /and (greatest\([\s\S]*?\)) >= l\.ledger_start_date/.exec(
			rawBody(migration(AFTER), "get_collection_rate"),
		)?.[1];
		expect(filter).toBeTruthy();
		// The generator's period `gs` is p_month here.
		expect(squash(filter ?? "")).toBe(
			squash(
				(dueDate ?? "")
					.replace(/\bgs::date\b/g, "p_month")
					.replace(/\bgs\b/g, "p_month"),
			),
		);
	});

	it("keeps the signature, so CREATE OR REPLACE keeps its grants", () => {
		const sql = migration(AFTER);
		expect(sql).toContain(
			"create or replace function public.get_collection_rate(p_user_id uuid, p_month date default null, p_today date default current_date)",
		);
		expect(sql).toContain(
			"returns TABLE(scheduled numeric, collected numeric, rate numeric)",
		);
		expect(sql).not.toMatch(/drop function/i);
	});

	it("documents the charge rule and claims no 0-100 range", () => {
		const comment = functionComment(migration(AFTER));
		expect(comment).toContain("due date >= ledger_start_date");
		expect(comment).toContain("can exceed 100");
		expect(comment).not.toContain("0-100");
	});

	it("rolls back to the replaced body and its comment, verbatim", () => {
		const rollback = readBySuffix(
			ROLLBACKS,
			`${AFTER.slice(0, -4)}.rollback.sql`,
		);
		expect(body(rollback)).toEqual(before);
		expect(functionComment(rollback)).toBe(functionComment(migration(BEFORE)));
	});
});
