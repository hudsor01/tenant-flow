/**
 * Migration `*_rent_late_overflow_guard.sql`, the phase 66.5 follow-up to
 * review cycle 5 of PR #1171, read as text, with its rollback.
 *
 * - leases_grace_period_days_check bounds grace_period_days to 0..30 (null
 *   passes), the app's zod bound, validated at once: no NOT VALID, no repair
 *   UPDATE, no trigger disabled.
 * - rent_charges_due_date_finite refuses an infinite due date (null passes):
 *   an owed rent, late_fee or manual_charge line due -infinity is late with
 *   a late date of -infinity, and get_rent_roll's days late
 *   (v_today - min(late_on)) raises 22008.
 * - leases_ledger_start_date_check holds ledger_start_date to a four-digit
 *   year (null passes), the app's ledger date field's form: get_rent_roll
 *   truncates the earliest one to its month as a timestamptz, which raises
 *   22008 outside timestamptz's range.
 * - rent_charge_is_late tests p_due_date < p_today - grace, and
 *   queue_rent_late_alerts' window is c.due_date between current_date - 3 -
 *   grace and current_date - 1 - grace, so neither adds the grace to an
 *   owner's due date: a sum past the last day a date can hold raises 22008,
 *   which would abort the global queue or claim for every owner.
 * - claim_rent_late_alerts' step-2 comment and the rent_late_alerts
 *   .delivery_status comment describe the drain as it is.
 * - The tenant_notices table comment names both notices a row records, a
 *   late rent or an unpaid balance notice, both kind late_rent (D-33).
 *
 * Each function was live with the body of the file that last created it, so
 * each new body is pinned as that body with only the targeted change, and
 * the rollback as those files' statements byte for byte. Files are found by
 * suffix, not version: they are renamed to the production version after the
 * apply.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = process.cwd();
const MIGRATIONS = join(ROOT, "supabase/migrations");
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

/** `create or replace function public.<name>(`, in either case. */
function creates(name: string): RegExp {
	return new RegExp(`create or replace function public\\.${name}\\(`, "i");
}

/** The raw text of the newest migration whose code creates function `name`. */
function newestCreating(name: string): string {
	const texts = readdirSync(MIGRATIONS)
		.filter((file) => file.endsWith(".sql"))
		.sort()
		.map((file) => readFileSync(join(MIGRATIONS, file), "utf8"))
		.filter((text) => creates(name).test(code(text)));
	expect(texts.length, name).toBeGreaterThan(0);
	return texts.at(-1) ?? "";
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
	const start = sql.search(creates(name));
	expect(start, name).toBeGreaterThanOrEqual(0);
	const end = sql.indexOf("$function$;", sql.indexOf("$function$", start) + 1);
	expect(end, name).toBeGreaterThan(start);
	return sql.slice(start, end + "$function$;".length);
}

/** The statement starting at `start`, up to and including its closing `';`. */
function statement(sql: string, start: string): string {
	const at = sql.indexOf(start);
	expect(at, start).toBeGreaterThanOrEqual(0);
	return sql.slice(at, sql.indexOf("';", at) + 2);
}

/** The raw text from `start` up to and including the first `end` after it. */
function through(raw: string, start: string, end: string): string {
	const at = raw.indexOf(start);
	expect(at, start).toBeGreaterThanOrEqual(0);
	const stop = raw.indexOf(end, at);
	expect(stop, end).toBeGreaterThan(at);
	return raw.slice(at, stop + end.length);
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

/** TypeScript source without its comments. */
function withoutTsComments(source: string): string {
	return source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
}

const RULE_ARGS = "text, boolean, date, integer, numeric, numeric, date";
const CONSTRAINT_STATEMENT =
	"alter table public.leases add constraint leases_grace_period_days_check check (grace_period_days between 0 and 30);";
const CONSTRAINT_COMMENT =
	"comment on constraint leases_grace_period_days_check on public.leases is 'The app''s zod bound on the grace period (0 to 30 days; null allowed), enforced at the source so no row can push the late rule''s date math out of range.';";
const DUE_CONSTRAINT_STATEMENT =
	"alter table public.rent_charges add constraint rent_charges_due_date_finite check (isfinite(due_date));";
const DUE_CONSTRAINT_COMMENT =
	"comment on constraint rent_charges_due_date_finite on public.rent_charges is 'No infinite due date (null allowed: a line may have none), enforced at the source so no line can make get_rent_roll''s days late subtract an infinite late date.';";
const LEDGER_CONSTRAINT_STATEMENT =
	"alter table public.leases add constraint leases_ledger_start_date_check check (ledger_start_date between date '0001-01-01' and date '9999-12-31');";
const LEDGER_CONSTRAINT_COMMENT =
	"comment on constraint leases_ledger_start_date_check on public.leases is 'A four-digit year (0001-01-01 to 9999-12-31; null allowed), the form the app''s ledger date field takes, enforced at the source so get_rent_roll''s earliest month always truncates within timestamptz''s range.';";
/** get_rent_roll's days late: the subtraction an infinite late date breaks. */
const ROLL_DAYS_LATE = "v_today - min(c.late_on) as days_late";
/** get_rent_roll's earliest month: the truncation a far ledger start breaks. */
const ROLL_EARLIEST_MONTH =
	"'earliest_month', ( select date_trunc('month', min(l.ledger_start_date))::date from public.leases l";
const OLD_RULE_TEST =
	"and p_due_date + greatest(coalesce(p_grace, 0), 0) < p_today";
const NEW_RULE_TEST =
	"and p_due_date < p_today - greatest(coalesce(p_grace, 0), 0)";
const OLD_WINDOW =
	"and c.due_date + greatest(coalesce(l.grace_period_days, 0), 0) between current_date - 3 and current_date - 1";
const NEW_WINDOW =
	"and c.due_date between current_date - 3 - greatest(coalesce(l.grace_period_days, 0), 0) and current_date - 1 - greatest(coalesce(l.grace_period_days, 0), 0)";
/** The queue's late_on, computed only for a row inside the window. */
const LATE_ON_SELECT =
	"c.due_date + greatest(coalesce(l.grace_period_days, 0), 0) from public.rent_charges c";
const OLD_STEP_2 = [
	"  -- Step 2: claim. A claimed row left over an hour (a crashed drain run) is",
	"  -- claimed again; attempt_count counts the tries. Rows that survived step 1",
	"  -- have their charge and lease, so the inner joins drop nothing.",
].join("\n");
const NEW_STEP_2 = [
	"  -- Step 2: claim. A claimed row older than an hour is one a run left",
	"  -- unstamped (a crash or cut-short run, a gate or retryable send error, a",
	"  -- malformed or thrown row, a failed stamp, the send deadline) and is",
	"  -- claimed again; attempt_count counts claims, not sends. Rows that survived",
	"  -- step 1 have their charge and lease, so the inner joins drop nothing.",
].join("\n");
const STATUS_COMMENT_START =
	"comment on column public.rent_late_alerts.delivery_status is";
const NEW_STATUS_COMMENT = `${STATUS_COMMENT_START}
  'Email lifecycle: pending = queued; claimed = taken by a drain run; a row the run did not stamp (a gate lookup error, a retryable send error such as 429, 5xx or no answer, a row that threw or came back malformed, a failed stamp, a row reached after the send deadline, a run cut short) stays claimed and a later run reclaims it after 1 hour; sent = Resend accepted; suppressed = an email gate said no (the in-app alert exists regardless); failed = Resend refused the message with a status sendEmail does not retry (one under 500 other than 401, 403, 409 or 429); expired = no longer late, or past the 3-day window, before a run stamped an outcome (a send whose sent stamp never landed can end here too).';`;
/** The statuses the column comment says sendEmail retries below 500. */
const COMMENT_RETRYABLE_STATUSES = [401, 403, 409, 429];
const NOTICES_COMMENT_START = "comment on table public.tenant_notices is";
/** The table comment as 20261215015340_tenant_notices.sql left it live. */
const LIVE_NOTICES_COMMENT = `${NOTICES_COMMENT_START}
  'One row per late-rent notice email attempt. Written only by the send-tenant-notice Edge Function with the service role (pending, then sent or failed) and read by the owner''s late-notice dialog. Owners have SELECT only.';`;
const NEW_NOTICES_COMMENT = `${NOTICES_COMMENT_START}
  'One row per late notice email attempt (a late rent or an unpaid balance notice, both kind late_rent). Written only by the send-tenant-notice Edge Function with the service role (pending, then sent or failed) and read by the owner''s late-notice dialog. Owners have SELECT only.';`;
/** The one sentence of the table comment the guard changes, live and new. */
const LIVE_NOTICES_FIRST_SENTENCE =
	"One row per late-rent notice email attempt.";
const NEW_NOTICES_FIRST_SENTENCE =
	"One row per late notice email attempt (a late rent or an unpaid balance notice, both kind late_rent).";

const RULE_START = "create or replace function public.rent_charge_is_late(";
const RULE_END = `revoke all on function public.rent_charge_is_late(${RULE_ARGS}) from public, anon, authenticated;`;
const QUEUE_START = "create or replace function public.queue_rent_late_alerts(";
const QUEUE_END =
	"grant execute on function public.queue_rent_late_alerts(uuid) to service_role;";
const CLAIM_START = "create or replace function public.claim_rent_late_alerts(";
const CLAIM_END =
	"grant execute on function public.claim_rent_late_alerts(integer, uuid) to service_role;";
/** The rollback's drops, the last constraint added first. */
const DROP_CONSTRAINTS = [
	"alter table public.leases drop constraint leases_ledger_start_date_check;",
	"alter table public.rent_charges drop constraint rent_charges_due_date_finite;",
	"alter table public.leases drop constraint leases_grace_period_days_check;",
];

const RAW = readBySuffix(MIGRATIONS, "_rent_late_overflow_guard.sql");
const RAW_ROLLBACK = readBySuffix(
	ROLLBACKS,
	"_rent_late_overflow_guard.rollback.sql",
);
const SQL = code(RAW);
/** The migration's `--` comment text, markers dropped, whitespace collapsed. */
const PROSE = RAW.split("\n")
	.filter((line) => line.startsWith("--"))
	.map((line) => line.replace(/^--\s?/, ""))
	.join(" ")
	.replace(/\s+/g, " ");
const ROLLBACK = code(RAW_ROLLBACK);
const RAW_RULE_FILE = readBySuffix(MIGRATIONS, "_rent_ledger_late_rule.sql");
const RAW_QUEUE_FILE = readBySuffix(MIGRATIONS, "_rent_late_followups.sql");
const RAW_ALERTS_FILE = readBySuffix(MIGRATIONS, "_rent_late_alerts.sql");
const RAW_NOTICES_FILE = readBySuffix(MIGRATIONS, "_tenant_notices.sql");

const RULE = definition(SQL, "rent_charge_is_late");
const QUEUE = definition(SQL, "queue_rent_late_alerts");
const RAW_CLAIM = definition(RAW, "claim_rent_late_alerts");
const LIVE_RULE = definition(code(RAW_RULE_FILE), "rent_charge_is_late");
const LIVE_QUEUE = definition(code(RAW_QUEUE_FILE), "queue_rent_late_alerts");
const RAW_LIVE_CLAIM = definition(RAW_ALERTS_FILE, "claim_rent_late_alerts");

/** The live statements the guard replaces, as the live files hold them. */
const LIVE = [
	through(RAW_RULE_FILE, RULE_START, RULE_END),
	through(RAW_QUEUE_FILE, QUEUE_START, QUEUE_END),
	through(RAW_ALERTS_FILE, CLAIM_START, CLAIM_END),
	through(RAW_ALERTS_FILE, STATUS_COMMENT_START, "';"),
	through(RAW_NOTICES_FILE, NOTICES_COMMENT_START, "';"),
];

/* Finders: each returns the defects it sees; the negative controls plant one. */

/** What keeps the migration's schema changes from being the guard's. */
function constraintDefects(sql: string): string[] {
	const defects: string[] = [];
	if (!sql.includes(CONSTRAINT_STATEMENT)) {
		defects.push("no 0..30 grace CHECK, validated at once");
	}
	if (!sql.includes(DUE_CONSTRAINT_STATEMENT)) {
		defects.push("no finite due date CHECK, validated at once");
	}
	if (!sql.includes(LEDGER_CONSTRAINT_STATEMENT)) {
		defects.push("no four-digit-year ledger start CHECK, validated at once");
	}
	if (/\bnot valid\b/i.test(sql)) defects.push("a CHECK is NOT VALID");
	if (/\b(?:update|delete from) public\.(?:leases|rent_charges)\b/i.test(sql)) {
		defects.push("a repair UPDATE or DELETE");
	}
	if (/\bdisable trigger\b/i.test(sql)) defects.push("a trigger is disabled");
	return defects;
}

/**
 * The year width of the app's ledger date field (`LEDGER_DATE_PATTERN`,
 * `^\d{N}-\d{2}-\d{2}$`), or null when the pattern has another shape.
 */
function ledgerFieldYearDigits(source: string): number | null {
	const match =
		/LEDGER_DATE_PATTERN\s*=\s*\/\^\\d\{(\d+)\}-\\d\{2\}-\\d\{2\}\$\//.exec(
			source,
		);
	return match ? Number(match[1]) : null;
}

/** The CHECK bound a year of `digits` digits writes: its first and last day. */
function ledgerBound(digits: number): string {
	return `between date '${"1".padStart(digits, "0")}-01-01' and date '${"9".repeat(digits)}-12-31'`;
}

/** What keeps a rule body from being the guard's. */
function ruleDefects(rule: string): string[] {
	const defects: string[] = [];
	if (!rule.includes(NEW_RULE_TEST)) {
		defects.push("the rule does not test due < today - grace");
	}
	if (/p_due_date\s*\+/.test(rule)) {
		defects.push("the rule adds to the due date");
	}
	if (rule.replace(NEW_RULE_TEST, OLD_RULE_TEST) !== LIVE_RULE) {
		defects.push("another change to the live body");
	}
	return defects;
}

/** The queue's WHERE clause: what every candidate row is tested with. */
function queueWhere(queue: string): string {
	const start = queue.indexOf(" where c.type = 'rent'");
	expect(start).toBeGreaterThan(0);
	return queue.slice(start, queue.indexOf(" order by c.id", start));
}

/** What keeps a queue body from being the guard's. */
function queueDefects(queue: string): string[] {
	const defects: string[] = [];
	if (!queue.includes(NEW_WINDOW)) {
		defects.push(
			"the window is not due between today - 3 - grace and today - 1 - grace",
		);
	}
	if (/c\.due_date\s*\+/.test(queueWhere(queue))) {
		defects.push("the window adds to the due date");
	}
	if (queue.replace(NEW_WINDOW, OLD_WINDOW) !== LIVE_QUEUE) {
		defects.push("another change to the live body");
	}
	return defects;
}

/** What keeps a raw claim from being the live one with the new comment. */
function claimDefects(rawClaim: string): string[] {
	const defects: string[] = [];
	if (!rawClaim.includes(NEW_STEP_2)) {
		defects.push("the step-2 comment is not the new text");
	}
	if (rawClaim.includes("a crashed drain run")) {
		defects.push("the step-2 comment names only a crashed drain run");
	}
	if (rawClaim.replace(NEW_STEP_2, OLD_STEP_2) !== RAW_LIVE_CLAIM) {
		defects.push("another change to the live body");
	}
	return defects;
}

/** What keeps a delivery_status comment from describing the drain as it is. */
function statusCommentDefects(comment: string): string[] {
	const defects: string[] = [];
	if (comment.includes("failed = send error")) {
		defects.push("failed is any send error");
	}
	if (!comment.includes("stays claimed and a later run reclaims it")) {
		defects.push("the left-claimed causes are missing");
	}
	if (/\bAPI key\b/i.test(comment)) {
		defects.push(
			"names a missing API key, which fails the whole run with 500 before the claim",
		);
	}
	if (comment !== NEW_STATUS_COMMENT) defects.push("not the new text");
	return defects;
}

/** What keeps a tenant_notices table comment from naming both notices. */
function noticesCommentDefects(comment: string): string[] {
	const defects: string[] = [];
	if (comment.includes(LIVE_NOTICES_FIRST_SENTENCE)) {
		defects.push("a row is a late-rent notice only");
	}
	if (!/\bunpaid balance notice\b/.test(comment)) {
		defects.push("the unpaid balance notice is missing");
	}
	if (!comment.includes("both kind late_rent")) {
		defects.push("the kind both notices share is missing");
	}
	if (comment !== NEW_NOTICES_COMMENT) defects.push("not the new text");
	return defects;
}

/** Every [min, max] the app's zod schemas give grace_period_days. */
function zodGraceBounds(source: string): Array<[number, number]> {
	return [
		...source.matchAll(
			/grace_period_days:\s*z\s*\.number\(\)\s*\.int\([^)]*\)\s*\.min\((\d+)[^)]*\)\s*\.max\((\d+)/g,
		),
	].map((match): [number, number] => [Number(match[1]), Number(match[2])]);
}

/** The statuses below 500 that sendEmail calls retryable. */
function sendEmailRetryableStatuses(source: string): number[] {
	const match = /RETRYABLE_STATUSES[^=]*=\s*new Set\(\[([^\]]*)\]\)/.exec(
		source,
	);
	return (match?.[1] ?? "")
		.split(",")
		.map((status) => Number(status.trim()))
		.filter((status) => Number.isInteger(status) && status > 0);
}

const ZOD_SOURCES = [
	"src/lib/validation/leases.ts",
	"src/lib/validation/lease-wizard.schemas.ts",
].map((path) => withoutTsComments(readFileSync(join(ROOT, path), "utf8")));
const RESEND = withoutTsComments(
	readFileSync(join(ROOT, "supabase/functions/_shared/resend.ts"), "utf8"),
);
const LEDGER_DATE_FIELD = withoutTsComments(
	readFileSync(
		join(ROOT, "src/components/ledger/ledger-date-field.tsx"),
		"utf8",
	),
);
const TRACK_SINCE_DIALOG = withoutTsComments(
	readFileSync(
		join(ROOT, "src/components/ledger/track-since-dialog.tsx"),
		"utf8",
	),
);
/** get_rent_roll as the newest migration that creates it defines it. */
const ROLL = definition(code(newestCreating("get_rent_roll")), "get_rent_roll");

describe("the guard: three CHECKs, three functions, a column and a table comment", () => {
	it("creates rent_charge_is_late, queue_rent_late_alerts and claim_rent_late_alerts, and no other schema object", () => {
		expect(createdFunctions(SQL)).toEqual([
			"rent_charge_is_late",
			"queue_rent_late_alerts",
			"claim_rent_late_alerts",
		]);
		expect(SQL.match(/\balter table\b[^;]*;/gi)).toEqual([
			CONSTRAINT_STATEMENT,
			DUE_CONSTRAINT_STATEMENT,
			LEDGER_CONSTRAINT_STATEMENT,
		]);
		expect(SQL).not.toMatch(
			/\b(create|drop) (table|index|trigger|policy|view|type)\b|\bcron\.\w+\s*\(/i,
		);
		expect(SQL.match(/\bcomment on constraint\b/gi)).toHaveLength(3);
		expect(SQL.match(/\bcomment on function\b/gi)).toHaveLength(3);
		expect(
			SQL.match(
				/\bcomment on column public\.rent_late_alerts\.delivery_status is\b/gi,
			),
		).toHaveLength(1);
		expect(
			SQL.match(/\bcomment on table public\.tenant_notices is\b/gi),
		).toHaveLength(1);
		expect(SQL.match(/\bcomment on\b/gi)).toHaveLength(8);
	});

	it("keeps each signature, volatility, SECURITY DEFINER and search_path", () => {
		expect(header(RULE)).toBe(header(LIVE_RULE));
		expect(header(QUEUE)).toBe(header(LIVE_QUEUE));
		expect(header(code(RAW_CLAIM))).toBe(header(code(RAW_LIVE_CLAIM)));
		expect(header(RULE)).toContain("immutable set search_path = ''");
	});

	it("restates the live revokes and grants, and the function comments, unchanged", () => {
		expect(functionAcl(SQL)).toEqual([
			...functionAcl(code(RAW_RULE_FILE)).filter((line) =>
				line.includes("rent_charge_is_late"),
			),
			...functionAcl(code(RAW_QUEUE_FILE)).filter((line) =>
				line.includes("queue_rent_late_alerts"),
			),
			...functionAcl(code(RAW_ALERTS_FILE)).filter((line) =>
				line.includes("claim_rent_late_alerts"),
			),
		]);
		expect(functionAcl(SQL)).toEqual([
			`revoke all on function public.rent_charge_is_late(${RULE_ARGS}) from public, anon, authenticated;`,
			"revoke all on function public.queue_rent_late_alerts(uuid) from public, anon, authenticated;",
			"grant execute on function public.queue_rent_late_alerts(uuid) to service_role;",
			"revoke all on function public.claim_rent_late_alerts(integer, uuid) from public, anon, authenticated;",
			"grant execute on function public.claim_rent_late_alerts(integer, uuid) to service_role;",
		]);
		for (const [start, live] of [
			[
				`comment on function public.rent_charge_is_late(${RULE_ARGS}) is`,
				RAW_RULE_FILE,
			],
			[
				"comment on function public.queue_rent_late_alerts(uuid) is",
				RAW_QUEUE_FILE,
			],
			[
				"comment on function public.claim_rent_late_alerts(integer, uuid) is",
				RAW_ALERTS_FILE,
			],
		] as const) {
			expect(statement(RAW, start)).toBe(statement(live, start));
		}
	});
});

describe("leases.grace_period_days: 0..30 at the source", () => {
	it("adds the CHECK validated at once, with no repair and no trigger disabled", () => {
		expect(constraintDefects(SQL)).toEqual([]);
		expect(RAW).toContain(
			"Production held no grace outside 0..30 on 2026-12-17",
		);
		expect(RAW).toContain(
			"a row out of range would abort this whole migration",
		);
	});

	it("documents the CHECK as the app's zod bound", () => {
		expect(SQL).toContain(CONSTRAINT_COMMENT);
	});

	it("matches every zod bound the app gives the field (0 to 30)", () => {
		const bounds = ZOD_SOURCES.flatMap(zodGraceBounds);
		expect(bounds.length).toBeGreaterThanOrEqual(3);
		expect(bounds.filter(([min, max]) => min !== 0 || max !== 30)).toEqual([]);
	});
});

describe("rent_charges.due_date: no infinite date at the source", () => {
	it("adds the CHECK validated at once, documented, with production's due dates in the header", () => {
		expect(constraintDefects(SQL)).toEqual([]);
		expect(SQL).toContain(DUE_CONSTRAINT_COMMENT);
		expect(PROSE).toContain(
			"Production held due dates only from 2026-11-01 to 2026-12-12 on 2026-12-17.",
		);
	});

	it("guards the subtraction an infinite late date breaks: get_rent_roll's days late", () => {
		expect(ROLL).toContain(ROLL_DAYS_LATE);
		expect(PROSE).toContain(
			"its days late, v_today - min(late_on), raised 22008 (cannot subtract infinite dates)",
		);
	});
});

describe("leases.ledger_start_date: a four-digit year at the source", () => {
	it("adds the CHECK validated at once, documented, and says production's dates must be checked first", () => {
		expect(constraintDefects(SQL)).toEqual([]);
		expect(SQL).toContain(LEDGER_CONSTRAINT_COMMENT);
		expect(PROSE).toContain(
			"Production held ledger start dates only from 2026-11-01 to 2026-12-12 on 2026-12-17; check again right before applying it that none is outside the bound",
		);
	});

	it("guards the truncation a far date breaks: get_rent_roll's earliest month", () => {
		expect(ROLL).toContain(ROLL_EARLIEST_MONTH);
	});

	it("bounds the date to the year width of the app's ledger date field", () => {
		expect(TRACK_SINCE_DIALOG).toContain("startDate: ledgerDateSchema(");
		expect(LEDGER_DATE_FIELD).toContain(".regex(LEDGER_DATE_PATTERN,");
		const digits = ledgerFieldYearDigits(LEDGER_DATE_FIELD);
		expect(digits).toBe(4);
		expect(LEDGER_CONSTRAINT_STATEMENT).toContain(ledgerBound(digits ?? 0));
	});
});

describe("rent_charge_is_late: nothing added to the owner's due date", () => {
	it("tests due < today - grace", () => {
		expect(RULE).toContain(NEW_RULE_TEST);
		expect(RULE).not.toContain(OLD_RULE_TEST);
	});

	it("is the live body with that change and nothing else", () => {
		expect(ruleDefects(RULE)).toEqual([]);
		const raw = through(RAW, RULE_START, "$function$;");
		expect(
			raw.replace(
				"p_due_date < p_today - greatest(coalesce(p_grace, 0), 0)",
				"p_due_date + greatest(coalesce(p_grace, 0), 0) < p_today",
			),
		).toBe(through(RAW_RULE_FILE, RULE_START, "$function$;"));
	});
});

describe("queue_rent_late_alerts: the window adds nothing to the owner's due date", () => {
	it("bounds the due date by today - 3 - grace and today - 1 - grace", () => {
		expect(QUEUE).toContain(NEW_WINDOW);
		expect(QUEUE).not.toContain(OLD_WINDOW);
		expect(queueWhere(QUEUE)).not.toMatch(/c\.due_date\s*\+/);
	});

	it("keeps late_on in the select list, reached only by a row inside the window", () => {
		expect(QUEUE).toContain(`c.owner_user_id, ${LATE_ON_SELECT}`);
		expect(QUEUE.split("c.due_date +")).toHaveLength(2);
	});

	it("is the live body with that change and nothing else", () => {
		expect(queueDefects(QUEUE)).toEqual([]);
		const raw = through(RAW, QUEUE_START, "$function$;");
		expect(
			raw.replace(
				"and c.due_date between current_date - 3 - greatest(coalesce(l.grace_period_days, 0), 0) and current_date - 1 - greatest(coalesce(l.grace_period_days, 0), 0)",
				"and c.due_date + greatest(coalesce(l.grace_period_days, 0), 0) between current_date - 3 and current_date - 1",
			),
		).toBe(through(RAW_QUEUE_FILE, QUEUE_START, "$function$;"));
	});
});

describe("claim_rent_late_alerts and delivery_status: the drain as it is", () => {
	it("changes only the claim's step-2 comment", () => {
		expect(claimDefects(RAW_CLAIM)).toEqual([]);
		expect(code(RAW_CLAIM)).toBe(code(RAW_LIVE_CLAIM));
	});

	it("says what stays claimed, what is failed and what expires", () => {
		expect(statusCommentDefects(statement(RAW, STATUS_COMMENT_START))).toEqual(
			[],
		);
	});

	it("names the statuses sendEmail retries below 500", () => {
		expect(sendEmailRetryableStatuses(RESEND)).toEqual(
			COMMENT_RETRYABLE_STATUSES,
		);
		expect(RESEND).toContain("res.status >= 500");
	});
});

describe("tenant_notices: the table comment names both notices", () => {
	it("says a row is a late rent or an unpaid balance notice, both kind late_rent", () => {
		expect(
			noticesCommentDefects(statement(RAW, NOTICES_COMMENT_START)),
		).toEqual([]);
	});

	it("changes only the comment's first sentence", () => {
		expect(
			NEW_NOTICES_COMMENT.replace(
				NEW_NOTICES_FIRST_SENTENCE,
				LIVE_NOTICES_FIRST_SENTENCE,
			),
		).toBe(LIVE_NOTICES_COMMENT);
		expect(statement(RAW_NOTICES_FILE, NOTICES_COMMENT_START)).toBe(
			LIVE_NOTICES_COMMENT,
		);
	});

	it("matches the table: kind allows late_rent alone", () => {
		expect(code(RAW_NOTICES_FILE)).toContain(
			"kind text not null check (kind in ('late_rent')),",
		);
	});
});

describe("the rent roll's body and the ledger summary need no change", () => {
	it("get_rent_roll adds the grace to a due date only once the rule calls the line late", () => {
		expect(ROLL.match(/\bdue(?:_date)?\s*\+/g)).toEqual(["due_date +"]);
		expect(ROLL).toContain(
			"case when x.due <= v_end and public.rent_charge_is_late(x.type, x.voided, x.due_date, x.grace_period_days, x.amount, x.paid, v_today) then x.due_date + greatest(coalesce(x.grace_period_days, 0), 0) end as late_on",
		);
		expect(RAW).toContain("get_rent_roll's body needs no change");
	});

	it("get_lease_ledger_summary only calls the rule", () => {
		const summary = definition(
			code(newestCreating("get_lease_ledger_summary")),
			"get_lease_ledger_summary",
		);
		expect(summary).not.toMatch(/due_date\s*\+/);
		expect(summary.split("public.rent_charge_is_late(")).toHaveLength(3);
	});
});

describe("rollback: the constraints dropped, the live statements byte for byte", () => {
	it("holds each live statement verbatim, comments in the bodies included", () => {
		for (const live of LIVE) {
			expect(live.length).toBeGreaterThan(100);
			expect(RAW_ROLLBACK).toContain(live);
		}
	});

	it("holds nothing else", () => {
		expect(ROLLBACK).toBe(code([...DROP_CONSTRAINTS, ...LIVE].join("\n")));
	});

	it("restores the live delivery_status and tenant_notices comments, one each", () => {
		expect(statement(RAW_ROLLBACK, STATUS_COMMENT_START)).toBe(
			statement(RAW_ALERTS_FILE, STATUS_COMMENT_START),
		);
		expect(statement(RAW_ROLLBACK, NOTICES_COMMENT_START)).toBe(
			LIVE_NOTICES_COMMENT,
		);
		expect(ROLLBACK.match(/\bcomment on function\b/gi)).toHaveLength(3);
		expect(
			ROLLBACK.match(
				/\bcomment on column public\.rent_late_alerts\.delivery_status is\b/gi,
			),
		).toHaveLength(1);
		expect(
			ROLLBACK.match(/\bcomment on table public\.tenant_notices is\b/gi),
		).toHaveLength(1);
		expect(ROLLBACK.match(/\bcomment on\b/gi)).toHaveLength(5);
	});
});

describe("file hygiene", () => {
	it("is pure ASCII, the migration and the rollback", () => {
		for (const text of [RAW, RAW_ROLLBACK]) {
			expect([...text].filter((char) => char.charCodeAt(0) > 127)).toEqual([]);
			expect(text).not.toMatch(/\\u[0-9a-f]{4}/i);
		}
	});

	it("never writes a banned rent phrase", () => {
		expect(RAW.toLowerCase()).not.toMatch(/(paid|pay|record|collect) rent/);
	});
});

describe("negative controls: a planted defect is reported", () => {
	it("reports a CHECK added NOT VALID, a repair UPDATE and a disabled trigger", () => {
		expect(
			constraintDefects(
				SQL.replace(
					CONSTRAINT_STATEMENT,
					`${CONSTRAINT_STATEMENT.slice(0, -1)} not valid; update public.leases set grace_period_days = 30 where grace_period_days > 30; alter table public.leases disable trigger lease_terms_lock_before_update;`,
				),
			),
		).toEqual([
			"no 0..30 grace CHECK, validated at once",
			"a CHECK is NOT VALID",
			"a repair UPDATE or DELETE",
			"a trigger is disabled",
		]);
	});

	it("reports a different bound", () => {
		expect(
			constraintDefects(
				SQL.replace("between 0 and 30);", "between 0 and 31);"),
			),
		).toEqual(["no 0..30 grace CHECK, validated at once"]);
	});

	it("reports a due-date CHECK that lets an infinite date through, NOT VALID, or a repair DELETE", () => {
		expect(
			constraintDefects(
				SQL.replace(
					"check (isfinite(due_date));",
					"check (due_date is not null);",
				),
			),
		).toEqual(["no finite due date CHECK, validated at once"]);
		expect(
			constraintDefects(
				SQL.replace(
					DUE_CONSTRAINT_STATEMENT,
					`${DUE_CONSTRAINT_STATEMENT.slice(0, -1)} not valid; delete from public.rent_charges where not isfinite(due_date);`,
				),
			),
		).toEqual([
			"no finite due date CHECK, validated at once",
			"a CHECK is NOT VALID",
			"a repair UPDATE or DELETE",
		]);
	});

	it("reports a ledger start bound past a four-digit year", () => {
		expect(
			constraintDefects(
				SQL.replace("date '9999-12-31');", "date '294276-12-31');"),
			),
		).toEqual(["no four-digit-year ledger start CHECK, validated at once"]);
	});

	it("reports a ledger date field whose year is not four digits", () => {
		const fiveDigits = LEDGER_DATE_FIELD.replace(
			"/^\\d{4}-\\d{2}-\\d{2}$/",
			"/^\\d{5}-\\d{2}-\\d{2}$/",
		);
		expect(fiveDigits).not.toBe(LEDGER_DATE_FIELD);
		expect(LEDGER_CONSTRAINT_STATEMENT).not.toContain(
			ledgerBound(ledgerFieldYearDigits(fiveDigits) ?? 0),
		);
		expect(
			ledgerFieldYearDigits(LEDGER_DATE_FIELD.replace("/^\\d{4}-", "/^\\d+-")),
		).toBeNull();
	});

	it("reports the live rule: the grace added to the due date", () => {
		expect(ruleDefects(LIVE_RULE)).toEqual([
			"the rule does not test due < today - grace",
			"the rule adds to the due date",
		]);
	});

	it("reports any other change to the rule", () => {
		expect(
			ruleDefects(RULE.replace("and not p_is_voided", "and p_is_voided")),
		).toEqual(["another change to the live body"]);
	});

	it("reports the live queue: the grace added to the due date in its window", () => {
		expect(queueDefects(LIVE_QUEUE)).toEqual([
			"the window is not due between today - 3 - grace and today - 1 - grace",
			"the window adds to the due date",
		]);
	});

	it("reports any other change to the queue", () => {
		expect(queueDefects(QUEUE.replace("limit 10000", "limit 1000"))).toEqual([
			"another change to the live body",
		]);
	});

	it("reports the live claim's comment, and a code change beside the new one", () => {
		expect(claimDefects(RAW_LIVE_CLAIM)).toEqual([
			"the step-2 comment is not the new text",
			"the step-2 comment names only a crashed drain run",
		]);
		expect(
			claimDefects(
				RAW_CLAIM.replace("interval '1 hour'", "interval '2 hours'"),
			),
		).toEqual(["another change to the live body"]);
	});

	it("reports the live delivery_status comment", () => {
		expect(
			statusCommentDefects(statement(RAW_ALERTS_FILE, STATUS_COMMENT_START)),
		).toEqual([
			"failed is any send error",
			"the left-claimed causes are missing",
			"not the new text",
		]);
	});

	it("reports a missing API key named as a cause of failed", () => {
		expect(
			statusCommentDefects(
				NEW_STATUS_COMMENT.replace(
					"409 or 429);",
					"409 or 429) or no API key is set;",
				),
			),
		).toEqual([
			"names a missing API key, which fails the whole run with 500 before the claim",
			"not the new text",
		]);
	});

	it("reports the live tenant_notices comment", () => {
		expect(noticesCommentDefects(LIVE_NOTICES_COMMENT)).toEqual([
			"a row is a late-rent notice only",
			"the unpaid balance notice is missing",
			"the kind both notices share is missing",
			"not the new text",
		]);
	});

	it("reports a zod bound that drifts from the CHECK", () => {
		const drifted = ZOD_SOURCES.map((source) =>
			source.replace(
				'.max(30, "Grace period cannot exceed 30 days")',
				'.max(60, "Grace period cannot exceed 60 days")',
			),
		);
		expect(
			drifted
				.flatMap(zodGraceBounds)
				.filter(([min, max]) => min !== 0 || max !== 30),
		).toEqual([
			[0, 60],
			[0, 60],
		]);
	});

	it("reports a retryable status the comment does not name", () => {
		expect(
			sendEmailRetryableStatuses(
				RESEND.replace(
					"new Set([401, 403, 409, 429])",
					"new Set([401, 403, 408, 409, 429])",
				),
			),
		).not.toEqual(COMMENT_RETRYABLE_STATUSES);
	});

	it("reports a rollback without any one constraint drop", () => {
		for (const drop of DROP_CONSTRAINTS) {
			expect(ROLLBACK).toContain(drop);
			expect(ROLLBACK.replace(drop, "")).not.toBe(
				code([...DROP_CONSTRAINTS, ...LIVE].join("\n")),
			);
		}
	});

	it("reports a grant added to the guard", () => {
		expect(
			functionAcl(
				`${SQL} grant execute on function public.rent_charge_is_late(${RULE_ARGS}) to authenticated;`,
			),
		).not.toEqual(functionAcl(SQL));
	});
});
