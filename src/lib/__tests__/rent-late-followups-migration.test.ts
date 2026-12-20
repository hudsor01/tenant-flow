/**
 * Migration `*_rent_late_followups.sql`, the phase 66.5 follow-up to four
 * review findings on PR #1171, read as text, with its rollback.
 *
 * - queue_rent_late_alerts leaves out a charge that already has an alert row
 *   before its 10000-row batch cap (NOT EXISTS), keeping ON CONFLICT for a
 *   concurrent run, and its in-app text says the rent "has not been paid in
 *   full", as the send-rent-late-alerts email does, never "is unpaid".
 * - The rent_late_alerts.late_on comment calls it the last day the charge is
 *   not late (rent_charge_is_late: due + grace < the day).
 * - get_rent_roll passes the raw due_date to rent_charge_is_late and into the
 *   late date, as get_lease_ledger_summary does (D-05); the coalesced date
 *   still places the line in a month and in the D-28 bound.
 *
 * Both functions were live with the bodies of `*_rent_late_alerts.sql` and
 * `*_rent_roll.sql`, so each new body is pinned as that body with only these
 * changes, and the rollback as those files' statements byte for byte. Files
 * are found by suffix, not version: they are renamed to the production
 * version after the apply.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const MIGRATIONS = join(process.cwd(), "supabase/migrations");
const ROLLBACKS = join(MIGRATIONS, "rollbacks");

/**
 * The one file in `dir` named a version and then `suffix`: the version must
 * come right before it, or `*_schedule_rent_late_alerts.sql` would match too.
 */
function readBySuffix(dir: string, suffix: string): string {
	const files = readdirSync(dir).filter(
		(file) => /^\d{14}_/.test(file) && file.slice(14) === suffix,
	);
	expect(files, suffix).toHaveLength(1);
	return readFileSync(join(dir, files[0] ?? ""), "utf8");
}

/** The SQL without its `--` comments, its whitespace collapsed. */
function code(sql: string): string {
	return sql
		.replace(/--[^\n]*/g, "")
		.replace(/\s+/g, " ")
		.trim();
}

/** A function's CREATE statement, by name, up to the end of its body. */
function definition(sql: string, name: string): string {
	const start = sql.indexOf(`create or replace function public.${name}(`);
	expect(start, name).toBeGreaterThanOrEqual(0);
	const end = sql.indexOf("$function$;", sql.indexOf("$function$", start) + 1);
	expect(end, name).toBeGreaterThan(start);
	return sql.slice(start, end + "$function$;".length);
}

/** The statement starting at `start`, up to and including its `;`. */
function statement(sql: string, start: string): string {
	const at = sql.indexOf(start);
	expect(at, start).toBeGreaterThanOrEqual(0);
	return sql.slice(at, sql.indexOf("';", at) + 2);
}

/** Every grant or revoke on a function, in order. */
function functionAcl(sql: string): string[] {
	return sql.match(/\b(?:grant|revoke)\b[^;]*\bon function\b[^;]*;/gi) ?? [];
}

/** Every function the SQL creates. */
function createdFunctions(sql: string): string[] {
	return [
		...sql.matchAll(/create or replace function public\.([a-z_]+)\(/gi),
	].map((match) => match[1] ?? "");
}

/** A function's header: everything before its body. */
function header(fn: string): string {
	return fn.slice(0, fn.indexOf("$function$"));
}

const SKIP_ALERTED =
	" and not exists (select 1 from public.rent_late_alerts a where a.charge_id = c.id)";
const OLD_MESSAGE =
	"'Rent of ' || to_char(v_amount, 'FM$999,999,990.00') || ' due ' || to_char(v_due, 'Mon FMDD, YYYY') || ' is unpaid' || coalesce(' for ' || v_tenant, '') || ' at ' || coalesce(v_property || ', ', '') || public.unit_display_label(v_unit_number) || '.'";
const NEW_MESSAGE =
	"'Rent of ' || to_char(v_amount, 'FM$999,999,990.00') || ' due ' || to_char(v_due, 'Mon FMDD, YYYY') || coalesce(' for ' || v_tenant, '') || ' at ' || coalesce(v_property || ', ', '') || public.unit_display_label(v_unit_number) || ' has not been paid in full.'";
const OLD_LATE_ON =
	"case when x.due <= v_end and public.rent_charge_is_late(x.type, x.voided, x.due, x.grace_period_days, x.amount, x.paid, v_today) then x.due + greatest(coalesce(x.grace_period_days, 0), 0) end as late_on";
const NEW_LATE_ON =
	"case when x.due <= v_end and public.rent_charge_is_late(x.type, x.voided, x.due_date, x.grace_period_days, x.amount, x.paid, v_today) then x.due_date + greatest(coalesce(x.grace_period_days, 0), 0) end as late_on";
const OLD_BASE =
	"ml.grace_period_days, coalesce(c.due_date, c.period_start, c.created_at::date) as due,";
const NEW_BASE =
	"ml.grace_period_days, c.due_date, coalesce(c.due_date, c.period_start, c.created_at::date) as due,";
const QUEUE_COMMENT_ADDED =
	", skipping a charge that already has an alert row before the 10000-row batch cap; ON CONFLICT (charge_id) DO NOTHING covers a concurrent run.";
const QUEUE_COMMENT_WAS = "; ON CONFLICT (charge_id) DO NOTHING.";
const ROLL_COMMENT_ADDED =
	"through rent_charge_is_late with the raw due_date, so a line with no due date is never late, as in get_lease_ledger_summary (D-03, D-05, D-28).";
const ROLL_COMMENT_WAS = "through rent_charge_is_late (D-03, D-28).";

/** The new queue with its two fixes written back to the live body. */
function queueAsLive(queue: string): string {
	return queue.replace(SKIP_ALERTED, "").replace(NEW_MESSAGE, OLD_MESSAGE);
}

/** The new roll with its fix written back to the live body. */
function rollAsLive(roll: string): string {
	return roll.replace(NEW_BASE, OLD_BASE).replace(NEW_LATE_ON, OLD_LATE_ON);
}

/* Finders: each returns the defects it sees; the negative controls plant one. */

/** What keeps a queue body from being the follow-up's. */
function queueDefects(queue: string): string[] {
	const defects: string[] = [];
	if (
		!queue.includes(
			`${SKIP_ALERTED} order by c.id limit 10000 on conflict (charge_id) do nothing`,
		)
	) {
		defects.push("alerted charges are left to ON CONFLICT");
	}
	if (!queue.includes(NEW_MESSAGE)) {
		defects.push("the text does not say has not been paid in full");
	}
	if (queue.includes("is unpaid")) defects.push("the text says is unpaid");
	if (queueAsLive(queue) !== LIVE_QUEUE) {
		defects.push("another change to the live body");
	}
	return defects;
}

/** What keeps a roll body from being the follow-up's. */
function rollDefects(roll: string): string[] {
	const defects: string[] = [];
	if (!roll.includes(NEW_BASE)) defects.push("the raw due_date is not carried");
	if (!roll.includes(NEW_LATE_ON)) {
		defects.push("lateness is not tested on the raw due_date");
	}
	if (rollAsLive(roll) !== LIVE_ROLL) {
		defects.push("another change to the live body");
	}
	return defects;
}

const RAW = readBySuffix(MIGRATIONS, "_rent_late_followups.sql");
const RAW_ROLLBACK = readBySuffix(
	ROLLBACKS,
	"_rent_late_followups.rollback.sql",
);
const SQL = code(RAW);
const ROLLBACK = code(RAW_ROLLBACK);
const RAW_ALERTS = readBySuffix(MIGRATIONS, "_rent_late_alerts.sql");
const RAW_ROLL = readBySuffix(MIGRATIONS, "_rent_roll.sql");
const ALERTS = code(RAW_ALERTS);
const ROLL_FILE = code(RAW_ROLL);

const QUEUE = definition(SQL, "queue_rent_late_alerts");
const ROLL = definition(SQL, "get_rent_roll");
const LIVE_QUEUE = definition(ALERTS, "queue_rent_late_alerts");
const LIVE_ROLL = definition(ROLL_FILE, "get_rent_roll");

const QUEUE_COMMENT_START =
	"comment on function public.queue_rent_late_alerts(uuid) is";
const ROLL_COMMENT_START =
	"comment on function public.get_rent_roll(date, date) is";
const LATE_ON_COMMENT_START =
	"comment on column public.rent_late_alerts.late_on is";
const QUEUE_GRANT =
	"grant execute on function public.queue_rent_late_alerts(uuid) to service_role;";

/** The raw text from `start` up to and including the first `end` after it. */
function through(raw: string, start: string, end: string): string {
	const at = raw.indexOf(start);
	expect(at, start).toBeGreaterThanOrEqual(0);
	const stop = raw.indexOf(end, at);
	expect(stop, end).toBeGreaterThan(at);
	return raw.slice(at, stop + end.length);
}

/** The live statements the follow-up replaces, as the live files hold them. */
const LIVE = [
	through(
		RAW_ALERTS,
		"create or replace function public.queue_rent_late_alerts(",
		QUEUE_GRANT,
	),
	through(RAW_ALERTS, LATE_ON_COMMENT_START, "';"),
	through(
		RAW_ROLL,
		"create or replace function public.get_rent_roll(",
		"authenticated-executable.';",
	),
];

describe("the follow-up replaces two live functions and one comment", () => {
	it("creates only queue_rent_late_alerts and get_rent_roll, and no schema object", () => {
		expect(createdFunctions(SQL)).toEqual([
			"queue_rent_late_alerts",
			"get_rent_roll",
		]);
		expect(SQL).not.toMatch(
			/\b(create|alter|drop) (table|index|trigger|policy|view|type)\b|\bcron\.\w+\s*\(/i,
		);
		expect(SQL.match(/\bcomment on\b/gi)).toHaveLength(3);
	});

	it("keeps each signature, SECURITY DEFINER and search_path", () => {
		expect(header(QUEUE)).toBe(header(LIVE_QUEUE));
		expect(header(ROLL)).toBe(header(LIVE_ROLL));
		expect(header(QUEUE)).toContain(
			"security definer set search_path = public",
		);
		expect(header(ROLL)).toContain(
			"stable security definer set search_path to 'public'",
		);
	});

	it("restates the live grants and revokes of both functions", () => {
		expect(functionAcl(SQL)).toEqual([
			...functionAcl(ALERTS).filter((line) =>
				line.includes("queue_rent_late_alerts"),
			),
			...functionAcl(ROLL_FILE),
		]);
		expect(functionAcl(SQL)).toEqual([
			"revoke all on function public.queue_rent_late_alerts(uuid) from public, anon, authenticated;",
			"grant execute on function public.queue_rent_late_alerts(uuid) to service_role;",
			"revoke all on function public.get_rent_roll(date, date) from public, anon, authenticated;",
			"grant execute on function public.get_rent_roll(date, date) to authenticated;",
		]);
	});
});

describe("queue_rent_late_alerts: alerted charges never fill the batch (D-11, D-12)", () => {
	it("leaves out an alerted charge before the cap and keeps ON CONFLICT", () => {
		expect(QUEUE).toContain(
			`between current_date - 3 and current_date - 1${SKIP_ALERTED} order by c.id limit 10000 on conflict (charge_id) do nothing returning charge_id, lease_id, owner_user_id`,
		);
	});

	it("says the rent has not been paid in full, as the drain email does (S9)", () => {
		expect(QUEUE).toContain(NEW_MESSAGE);
		expect(QUEUE).not.toContain("is unpaid");
		const email = readFileSync(
			join(process.cwd(), "supabase/functions/send-rent-late-alerts/index.ts"),
			"utf8",
		);
		expect(email).toContain("and has not been paid in full.`");
		expect(RAW.toLowerCase()).not.toMatch(/(paid|pay|record|collect) rent/);
	});

	it("is the live body with those two changes and nothing else", () => {
		expect(queueDefects(QUEUE)).toEqual([]);
		expect(queueAsLive(QUEUE)).toBe(LIVE_QUEUE);
	});

	it("restates the comment, changed only where it describes the skip", () => {
		const comment = statement(SQL, QUEUE_COMMENT_START);
		expect(comment).toContain(QUEUE_COMMENT_ADDED);
		expect(comment.replace(QUEUE_COMMENT_ADDED, QUEUE_COMMENT_WAS)).toBe(
			statement(ALERTS, QUEUE_COMMENT_START),
		);
	});
});

describe("rent_late_alerts.late_on: the last day the charge is not late", () => {
	it("says late_on is due + grace and the charge is late from the next day", () => {
		const comment = statement(SQL, LATE_ON_COMMENT_START);
		expect(comment).toContain("The last day the charge is not late");
		expect(comment).toContain(
			"due_date plus the lease grace period (null or negative = 0)",
		);
		expect(comment).toContain("late from the day after late_on");
		expect(comment).not.toContain("became late");
	});
});

describe("get_rent_roll: a line with no due date is never late (D-05)", () => {
	it("carries the raw due_date and tests lateness with it", () => {
		expect(ROLL).toContain(NEW_BASE);
		expect(ROLL).toContain(NEW_LATE_ON);
		expect(ROLL).not.toContain("rent_charge_is_late(x.type, x.voided, x.due,");
	});

	it("still places every line by the coalesced date", () => {
		expect(ROLL).toContain(
			"(not x.voided and x.type <> 'opening' and x.due between v_month and v_end) as month_line",
		);
		expect(ROLL).toContain(
			"(not x.voided and ((x.type = 'opening' and x.due <= v_end) or (x.type <> 'opening' and x.due < v_month))) as earlier_line",
		);
		expect(ROLL).toContain("case when x.due <= v_end and");
	});

	it("passes the same due date to the rule as get_lease_ledger_summary", () => {
		const summary = code(
			readBySuffix(MIGRATIONS, "_rent_ledger_late_rule.sql"),
		);
		expect(summary).toContain(
			"public.rent_charge_is_late( c.type, (c.reverses_id is not null or exists (select 1 from c v where v.reverses_id = c.id)), c.due_date, v_grace,",
		);
	});

	it("is the live body with that change and nothing else", () => {
		expect(rollDefects(ROLL)).toEqual([]);
		expect(rollAsLive(ROLL)).toBe(LIVE_ROLL);
	});

	it("restates the comment, changed only where it describes days late", () => {
		const comment = statement(SQL, ROLL_COMMENT_START);
		expect(comment).toContain(ROLL_COMMENT_ADDED);
		expect(comment.replace(ROLL_COMMENT_ADDED, ROLL_COMMENT_WAS)).toBe(
			statement(ROLL_FILE, ROLL_COMMENT_START),
		);
	});
});

describe("rollback: the live statements, byte for byte", () => {
	it("holds each live statement verbatim, comments in the bodies included", () => {
		for (const live of LIVE) {
			expect(live.length).toBeGreaterThan(100);
			expect(RAW_ROLLBACK).toContain(live);
		}
	});

	it("holds nothing else", () => {
		expect(ROLLBACK).toBe(code(LIVE.join("\n")));
	});
});

describe("file hygiene", () => {
	it("is pure ASCII, the migration and the rollback", () => {
		for (const text of [RAW, RAW_ROLLBACK]) {
			expect([...text].filter((char) => char.charCodeAt(0) > 127)).toEqual([]);
			expect(text).not.toMatch(/\\u[0-9a-f]{4}/i);
		}
	});
});

describe("negative controls: a planted defect is reported", () => {
	it("reports the live queue: alerted charges left to ON CONFLICT, and is unpaid", () => {
		expect(queueDefects(LIVE_QUEUE)).toEqual([
			"alerted charges are left to ON CONFLICT",
			"the text does not say has not been paid in full",
			"the text says is unpaid",
		]);
	});

	it("reports a queue that drops the skip alone", () => {
		expect(queueDefects(QUEUE.replace(SKIP_ALERTED, ""))).toEqual([
			"alerted charges are left to ON CONFLICT",
		]);
	});

	it("reports any other change to the queue", () => {
		expect(
			queueDefects(
				QUEUE.replace("between current_date - 3", "between current_date - 4"),
			),
		).toEqual(["another change to the live body"]);
	});

	it("reports the live roll: lateness on the coalesced date", () => {
		expect(rollDefects(LIVE_ROLL)).toEqual([
			"the raw due_date is not carried",
			"lateness is not tested on the raw due_date",
		]);
	});

	it("reports a roll that carries the raw due_date but tests the coalesced one", () => {
		expect(rollDefects(ROLL.replace(NEW_LATE_ON, OLD_LATE_ON))).toEqual([
			"lateness is not tested on the raw due_date",
		]);
	});

	it("reports a roll that bounds the month by the raw due_date", () => {
		expect(
			rollDefects(
				ROLL.replace(
					"case when x.due <= v_end and",
					"case when x.due_date <= v_end and",
				),
			),
		).toEqual([
			"lateness is not tested on the raw due_date",
			"another change to the live body",
		]);
	});

	it("reports a rollback missing the queue's grant", () => {
		expect(ROLLBACK.replace(QUEUE_GRANT, "")).not.toBe(code(LIVE.join("\n")));
	});

	it("reports a grant added to the follow-up", () => {
		expect(
			functionAcl(
				`${SQL} grant execute on function public.get_rent_roll(date, date) to anon;`,
			),
		).not.toEqual(functionAcl(SQL));
	});
});
