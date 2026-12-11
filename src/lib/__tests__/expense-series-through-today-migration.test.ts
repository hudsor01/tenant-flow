/**
 * Migration M17 of phase 66.4 (`*_expense_series_through_today.sql`, review
 * cycle 22), read as text. get_expense_summary's monthly series and
 * calculate_monthly_metrics read this month whole, so an expense dated later
 * this month counted in the series while the year to date total beside it
 * left it out. M17 bounds both at the owner's day (v_today), as
 * get_maintenance_analytics's series already is, and changes nothing else.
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
		new RegExp(`CREATE OR REPLACE FUNCTION public\\.${name}\\(`),
	);
	expect(start).toBeGreaterThanOrEqual(0);
	const end = sql.indexOf("$function$;", start);
	expect(end).toBeGreaterThan(start);
	return sql.slice(start, end + "$function$;".length);
}

const M4 = code(migration("_expense_readers.sql"));
const M17 = code(migration("_expense_series_through_today.sql"));

const SUMMARY_BOUND =
	"and e.expense_date >= date_trunc('month', v_today) - interval '11 months' and e.expense_date <= v_today group by";
const SUMMARY_BEFORE =
	"and e.expense_date >= date_trunc('month', v_today) - interval '11 months' group by";
const METRICS_BOUND =
	"AND date_trunc('month', e.expense_date) = months.month_date AND e.expense_date <= v_today ) exp ON true;";
const METRICS_BEFORE =
	"AND date_trunc('month', e.expense_date) = months.month_date ) exp ON true;";

describe("M17: the monthly expense series ends today", () => {
	it("replaces the two readers and nothing else", () => {
		expect(
			[...M17.matchAll(/CREATE OR REPLACE FUNCTION public\.(\w+)\(/g)].map(
				(m) => m[1],
			),
		).toEqual(["get_expense_summary", "calculate_monthly_metrics"]);
		expect(M17).not.toMatch(
			/\b(create|alter|drop) (table|index|trigger|policy)\b|\bgrant\b|\brevoke\b|cron\.schedule/i,
		);
	});

	it("bounds get_expense_summary's series at today, otherwise M4's body", () => {
		const summary = body(M17, "get_expense_summary");
		expect(summary).toContain(SUMMARY_BOUND);
		expect(summary.replace(SUMMARY_BOUND, SUMMARY_BEFORE)).toBe(
			body(M4, "get_expense_summary"),
		);
	});

	it("bounds calculate_monthly_metrics at today, otherwise M4's body", () => {
		const metrics = body(M17, "calculate_monthly_metrics");
		expect(metrics).toContain(METRICS_BOUND);
		expect(metrics.replace(METRICS_BOUND, METRICS_BEFORE)).toBe(
			body(M4, "calculate_monthly_metrics"),
		);
	});

	it("reports each defect it checks for (planted negatives)", () => {
		const unbounded = body(M17, "get_expense_summary").replace(
			SUMMARY_BOUND,
			SUMMARY_BEFORE,
		);
		expect(unbounded).not.toContain(SUMMARY_BOUND);
		const metricsUnbounded = body(M17, "calculate_monthly_metrics").replace(
			METRICS_BOUND,
			METRICS_BEFORE,
		);
		expect(metricsUnbounded).not.toContain(METRICS_BOUND);
		const changed = body(M17, "get_expense_summary").replace(
			"e.status <> 'inactive'",
			"true",
		);
		expect(changed.replace(SUMMARY_BOUND, SUMMARY_BEFORE)).not.toBe(
			body(M4, "get_expense_summary"),
		);
	});
});
