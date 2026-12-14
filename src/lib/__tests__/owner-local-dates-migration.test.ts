/**
 * The owner-local-dates migrations (phase 66.3.1, DATE-01 / DATE-03), read as
 * text (V-3).
 *
 * Each owner RPC that reads "today" is dropped and re-created with
 * `p_today date default current_date` as its last parameter and reads the
 * owner's day only through `public.owner_local_day(p_today)`. The SQL runs
 * only in Postgres, so this pins the parts that would do harm if they
 * drifted:
 * - DROP + CREATE gives the new function EXECUTE to PUBLIC, and for anon
 *   `p_user_id != (select auth.uid())` is NULL, so the identity guard passes.
 *   Every function must be revoked from public, anon and authenticated and
 *   granted exactly its production set, never to anon.
 * - The old identity must be dropped: two overloads make a named call
 *   ambiguous (42725).
 * - No body may read `current_date` or `now()` for the owner's day.
 * Planted negatives prove the finder reports each of those defects. The
 * files are found by suffix, not version, so renaming a migration to its
 * production version keeps this test pointed at it.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const MIGRATIONS = join(process.cwd(), "supabase/migrations");
const OWNER_LOCAL_DATES_FILE = /_owner_local_dates_[a-z0-9_]+\.sql$/;
const DASHBOARD_SUFFIX = "_owner_local_dates_dashboard.sql";
const ANALYTICS_SUFFIX = "_owner_local_dates_analytics.sql";
const LEDGER_SUFFIX = "_owner_local_dates_ledger_and_jobs.sql";

/**
 * The owner RPCs of the research inventory (RESEARCH A1, rows 1-15): every
 * one, and nothing else, is dropped and re-created across the three files.
 */
const RESEARCH_OWNER_RPCS = [
	"calculate_monthly_metrics",
	"get_collection_rate",
	"get_dashboard_data_v2",
	"get_dashboard_stats",
	"get_dashboard_time_series",
	"get_expense_summary",
	"get_financial_overview",
	"get_lease_ledger_summary",
	"get_lease_stats",
	"get_maintenance_analytics",
	"get_occupancy_trends_optimized",
	"get_property_performance_analytics",
	"get_revenue_trends_optimized",
	"reverse_charge",
	"reverse_receipt",
] as const;

function migration(suffix: string): string {
	const matches = readdirSync(MIGRATIONS).filter((f) => f.endsWith(suffix));
	expect(matches).toHaveLength(1);
	return readFileSync(join(MIGRATIONS, matches[0] ?? ""), "utf8");
}

function withoutComments(sql: string): string {
	return sql
		.split("\n")
		.filter((line) => !line.trimStart().startsWith("--"))
		.join("\n");
}

function escapeRegExp(text: string): string {
	return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** A literal with each run of spaces matching any whitespace. */
function looseLiteral(text: string): string {
	return text.trim().split(/\s+/).map(escapeRegExp).join("\\s+");
}

function occurrences(haystack: string, needle: string): number {
	return haystack.split(needle).length - 1;
}

interface OwnerRpcRow {
	/** The migration file's name ends with this. */
	readonly suffix: string;
	readonly name: string;
	/** Production's identity, dropped. */
	readonly oldIdentity: string;
	/** The identity the revoke and grant name. */
	readonly newIdentity: string;
	/** The full parameter list the create header declares. */
	readonly signature: string;
	/** Production's grant set, exactly. */
	readonly grants: string;
	/** Production's volatility (pg_proc.provolatile), stated explicitly. */
	readonly volatility: "volatile" | "stable";
	/** Production's identity guard, verbatim. */
	readonly guard: string;
	/** Text the body must also contain, verbatim. */
	readonly bodyPins?: readonly string[];
}

/** p_start_date defaults to null and resolves to January 1 of the owner's year. */
const START_OF_OWNER_YEAR =
	"p_start_date := coalesce(p_start_date, date_trunc('year', v_today)::date);";

/** p_month defaults to null and resolves to the first of the owner's month. */
const START_OF_OWNER_MONTH =
	"p_month := coalesce(p_month, date_trunc('month', v_today)::date);";

/** A charge is late once its due date plus the grace days is before the owner's day. */
const LATE_ON_OWNER_DAY = "and c.due_date + v_grace < v_today";

/**
 * Owner RPCs production carries a COMMENT ON FUNCTION for (obj_description,
 * read 2026-12-02). DROP removes it, so the migration must re-comment each on
 * its new identity.
 */
const COMMENTED_IN_PRODUCTION: ReadonlySet<string> = new Set([
	"calculate_monthly_metrics",
	"get_dashboard_data_v2",
	"get_dashboard_stats",
	"get_dashboard_time_series",
	"get_revenue_trends_optimized",
	"get_maintenance_analytics",
	"get_property_performance_analytics",
	"get_collection_rate",
	"get_lease_ledger_summary",
	"reverse_charge",
	"reverse_receipt",
]);

const OWNER_RPCS: readonly OwnerRpcRow[] = [
	{
		suffix: DASHBOARD_SUFFIX,
		name: "get_dashboard_data_v2",
		oldIdentity: "uuid",
		newIdentity: "uuid, date",
		signature: "p_user_id uuid, p_today date default current_date",
		grants: "authenticated, service_role",
		volatility: "volatile",
		guard: "if p_user_id != (select auth.uid()) then",
	},
	{
		suffix: DASHBOARD_SUFFIX,
		name: "get_dashboard_stats",
		oldIdentity: "uuid",
		newIdentity: "uuid, date",
		signature: "p_user_id uuid, p_today date default current_date",
		grants: "authenticated, service_role",
		volatility: "volatile",
		guard: "IF p_user_id != (SELECT auth.uid()) THEN",
	},
	{
		suffix: DASHBOARD_SUFFIX,
		name: "get_dashboard_time_series",
		oldIdentity: "uuid, text, integer",
		newIdentity: "uuid, text, integer, date",
		signature:
			"p_user_id uuid, p_metric_name text, p_days integer default 30, p_today date default current_date",
		grants: "authenticated, service_role",
		volatility: "volatile",
		guard: "IF p_user_id != (SELECT auth.uid()) THEN",
	},
	{
		suffix: DASHBOARD_SUFFIX,
		name: "get_lease_stats",
		oldIdentity: "uuid",
		newIdentity: "uuid, date",
		signature: "p_user_id uuid, p_today date default current_date",
		grants: "authenticated, service_role",
		volatility: "volatile",
		guard: "if p_user_id != (select auth.uid()) then",
	},
	{
		suffix: DASHBOARD_SUFFIX,
		name: "calculate_monthly_metrics",
		oldIdentity: "uuid",
		newIdentity: "uuid, date",
		signature: "p_user_id uuid, p_today date default current_date",
		grants: "authenticated, service_role",
		volatility: "volatile",
		guard: "IF p_user_id != (SELECT auth.uid()) THEN",
	},
	{
		suffix: ANALYTICS_SUFFIX,
		name: "get_expense_summary",
		oldIdentity: "uuid, date, date",
		newIdentity: "uuid, date, date, date",
		signature:
			"p_user_id uuid, p_start_date date default null, p_end_date date default null, p_today date default current_date",
		grants: "authenticated, service_role",
		volatility: "volatile",
		guard: "if p_user_id != (select auth.uid()) then",
		bodyPins: [
			START_OF_OWNER_YEAR,
			"v_end date := coalesce(p_end_date, v_today);",
		],
	},
	{
		suffix: ANALYTICS_SUFFIX,
		name: "get_financial_overview",
		oldIdentity: "uuid, date, date",
		newIdentity: "uuid, date, date, date",
		signature:
			"p_user_id uuid, p_start_date date default null, p_end_date date default null, p_today date default current_date",
		grants: "authenticated, service_role",
		volatility: "volatile",
		guard: "IF p_user_id != (SELECT auth.uid()) THEN",
		bodyPins: [
			START_OF_OWNER_YEAR,
			"v_end date := coalesce(p_end_date, v_today);",
		],
	},
	{
		suffix: ANALYTICS_SUFFIX,
		name: "get_revenue_trends_optimized",
		oldIdentity: "uuid, integer",
		newIdentity: "uuid, integer, date",
		signature:
			"p_user_id uuid, p_months integer default 12, p_today date default current_date",
		grants: "authenticated, service_role",
		volatility: "volatile",
		guard: "if p_user_id != (select auth.uid()) then",
	},
	{
		suffix: ANALYTICS_SUFFIX,
		name: "get_occupancy_trends_optimized",
		oldIdentity: "uuid, integer",
		newIdentity: "uuid, integer, date",
		signature:
			"p_owner_id uuid, p_months integer default 12, p_today date default current_date",
		grants: "authenticated, service_role",
		volatility: "volatile",
		guard: "IF p_owner_id != (SELECT auth.uid()) THEN",
	},
	{
		suffix: ANALYTICS_SUFFIX,
		name: "get_maintenance_analytics",
		oldIdentity: "uuid",
		newIdentity: "uuid, date",
		signature: "user_id uuid, p_today date default current_date",
		grants: "authenticated, service_role",
		volatility: "volatile",
		guard: "IF user_id != (SELECT auth.uid()) THEN",
	},
	{
		suffix: ANALYTICS_SUFFIX,
		name: "get_property_performance_analytics",
		oldIdentity: "uuid, uuid, text, integer",
		newIdentity: "uuid, uuid, text, integer, date",
		signature:
			"p_user_id uuid, p_property_id uuid default null, p_timeframe text default '30d', p_limit integer default null, p_today date default current_date",
		grants: "authenticated, service_role",
		volatility: "volatile",
		guard: "IF p_user_id != (SELECT auth.uid()) THEN",
		bodyPins: [
			"v_start_date := split_part(p_timeframe, '..', 1)::date;",
			"v_end_date := split_part(p_timeframe, '..', 2)::date;",
			"v_start_date := v_today - v_days;",
			"v_end_date := v_today;",
		],
	},
	{
		suffix: LEDGER_SUFFIX,
		name: "get_collection_rate",
		oldIdentity: "uuid, date",
		newIdentity: "uuid, date, date",
		signature:
			"p_user_id uuid, p_month date default null, p_today date default current_date",
		grants: "authenticated",
		volatility: "stable",
		guard: "if p_user_id != (select auth.uid()) then",
		bodyPins: [START_OF_OWNER_MONTH],
	},
	{
		suffix: LEDGER_SUFFIX,
		name: "get_lease_ledger_summary",
		oldIdentity: "uuid",
		newIdentity: "uuid, date",
		signature: "p_lease_id uuid, p_today date default current_date",
		grants: "authenticated",
		volatility: "stable",
		guard: "where l.id = p_lease_id and l.owner_user_id = v_owner;",
		bodyPins: ["v_owner uuid := (select auth.uid());", LATE_ON_OWNER_DAY],
	},
	{
		suffix: LEDGER_SUFFIX,
		name: "reverse_charge",
		oldIdentity: "uuid",
		newIdentity: "uuid, date",
		signature: "p_charge_id uuid, p_today date default current_date",
		grants: "authenticated",
		volatility: "volatile",
		guard: "where id = v_charge.lease_id and owner_user_id = v_owner",
		bodyPins: [
			"v_owner  uuid := (select auth.uid());",
			"charge_id, lease_id, owner_user_id, amount, method, received_date, description, reverses_id",
			"v_today, 'Reversal of receipt', rr.id",
		],
	},
	{
		suffix: LEDGER_SUFFIX,
		name: "reverse_receipt",
		oldIdentity: "uuid",
		newIdentity: "uuid, date",
		signature: "p_receipt_id uuid, p_today date default current_date",
		grants: "authenticated",
		volatility: "volatile",
		guard: "where id = v_receipt.lease_id and owner_user_id = v_owner",
		bodyPins: [
			"v_owner   uuid := (select auth.uid());",
			"charge_id, lease_id, owner_user_id, amount, method, received_date, description, reverses_id",
			"v_receipt.method, v_today, 'Reversal of receipt', p_receipt_id",
		],
	},
];

/**
 * Instant reads (`now()`, `current_timestamp`, `localtimestamp`) an owner RPC
 * body may keep, because they stamp a moment rather than name the owner's
 * day. Each entry carries the exact count and the reason; a count that no
 * longer matches is a finding, so an entry cannot go stale silently.
 */
const INSTANT_NOW_ALLOWED: Readonly<
	Record<string, { readonly count: number; readonly reason: string }>
> = {};

const UTC_DAY_MARKER = "UTC day on purpose (66.3.1 DATE-03)";
const UTC_MONTH_MARKER = "UTC month on purpose (66.3.1 DATE-03";

interface ServerUtcDayRow {
	/** The migration file's name ends with this. */
	readonly suffix: string;
	readonly name: string;
	/** The comment text that must sit above every UTC day read, in the body. */
	readonly marker: string;
	/** Why the UTC day is right here (cron hour, no owner browser, quota). */
	readonly reason: string;
}

/**
 * Functions re-created with CREATE OR REPLACE only to comment the UTC day
 * they keep (server jobs and the e-sign quota, DATE-03). Their signature and
 * ACL do not change, so the file must not drop, revoke or grant on them, and
 * the owner-RPC pins do not apply.
 */
const SERVER_UTC_DAY: readonly ServerUtcDayRow[] = [
	{
		suffix: LEDGER_SUFFIX,
		name: "expire_leases",
		marker: UTC_DAY_MARKER,
		reason: "cron expire-leases 23:00 UTC, the same Central calendar day",
	},
	{
		suffix: LEDGER_SUFFIX,
		name: "generate_lease_rent_charges",
		marker: UTC_DAY_MARKER,
		reason:
			"cron generate-rent-charges 05:00 UTC; charge dates come from the period, never the run day",
	},
	{
		suffix: LEDGER_SUFFIX,
		name: "queue_lease_reminders",
		marker: UTC_DAY_MARKER,
		reason: "cron queue-lease-reminders 06:00 UTC = 00:00 CST, the same day",
	},
	{
		suffix: LEDGER_SUFFIX,
		name: "meter_esign_send",
		marker: UTC_MONTH_MARKER,
		reason: "the 25/month e-sign quota is counted on the UTC month",
	},
	{
		suffix: LEDGER_SUFFIX,
		name: "get_esign_usage_current_month",
		marker: UTC_MONTH_MARKER,
		reason: "shows the quota window meter_esign_send enforces",
	},
];

/**
 * Functions a later owner-local-dates migration re-creates only to comment
 * their UTC day, keyed by file suffix.
 */
const SERVER_JOB_FUNCTIONS: Readonly<Record<string, readonly string[]>> =
	SERVER_UTC_DAY.reduce<Record<string, string[]>>((bySuffix, row) => {
		bySuffix[row.suffix] = [...(bySuffix[row.suffix] ?? []), row.name];
		return bySuffix;
	}, {});

/** A line that reads the UTC day or month (not an instant like `updated_at = now()`). */
const UTC_DAY_READ =
	/\bcurrent_date\b|date_trunc\(\s*'month'\s*,\s*now\(\s*\)\s*\)/i;

/** Everything wrong with one server function's re-creation. */
function serverUtcDayFindings(sql: string, row: ServerUtcDayRow): string[] {
	const findings: string[] = [];
	const name = escapeRegExp(row.name);
	const create = new RegExp(
		`create\\s+or\\s+replace\\s+function\\s+public\\.${name}\\s*\\(`,
		"gi",
	);
	const creates = [...sql.matchAll(create)];
	if (creates.length !== 1) {
		findings.push(
			`${row.name}: "create or replace function public.${row.name}(" appears ${creates.length} time(s)`,
		);
		return findings;
	}
	const at = creates[0]?.index ?? 0;
	const bodyStart = sql.indexOf("$function$", at);
	const bodyEnd =
		bodyStart === -1 ? -1 : sql.indexOf("$function$", bodyStart + 1);
	if (bodyStart === -1 || bodyEnd === -1) {
		findings.push(`${row.name}: no $function$ body`);
		return findings;
	}
	const lines = sql.slice(bodyStart + "$function$".length, bodyEnd).split("\n");
	const isComment = (line: string) => line.trimStart().startsWith("--");

	if (!lines.some((line) => isComment(line) && line.includes(row.marker))) {
		findings.push(`${row.name}: the body does not carry "${row.marker}"`);
	}
	const reads = lines
		.map((line, i) => ({ line, i }))
		.filter(({ line }) => !isComment(line) && UTC_DAY_READ.test(line));
	if (reads.length === 0) {
		findings.push(`${row.name}: the body no longer reads the UTC day`);
	}
	for (const { line, i } of reads) {
		// Adjacent day-read lines form one group under one comment block.
		let j = i - 1;
		while (
			j >= 0 &&
			!isComment(lines[j] ?? "") &&
			UTC_DAY_READ.test(lines[j] ?? "")
		) {
			j -= 1;
		}
		const block: string[] = [];
		while (j >= 0 && isComment(lines[j] ?? "")) {
			block.push(lines[j] ?? "");
			j -= 1;
		}
		if (!block.some((comment) => comment.includes(row.marker))) {
			findings.push(
				`${row.name}: no "${row.marker}" comment above "${line.trim()}"`,
			);
		}
	}

	const code = withoutComments(sql);
	const acl = new RegExp(
		`^\\s*(?:drop|revoke|grant|alter|comment)\\b[^;]*\\bpublic\\.${name}\\b`,
		"gim",
	);
	for (const match of code.matchAll(acl)) {
		findings.push(`${row.name}: the file changes it with "${match[0].trim()}"`);
	}
	return findings;
}

const HELPER_CASE =
	"select case when p_today between current_date - 1 and current_date + 1 then p_today else current_date end";
const HELPER_REVOKE =
	"revoke all on function public.owner_local_day(date) from public, anon, authenticated;";

/** Everything wrong with one owner RPC's drop, create, body and grants. */
function ownerRpcFindings(sql: string, row: OwnerRpcRow): string[] {
	const findings: string[] = [];
	const code = withoutComments(sql);
	const lower = code.toLowerCase();
	const name = escapeRegExp(row.name);

	const drop = `drop function if exists public.${row.name}(${row.oldIdentity});`;
	const dropAt = lower.indexOf(drop.toLowerCase());
	if (dropAt === -1) findings.push(`${row.name}: missing "${drop}"`);

	const create = new RegExp(
		`create\\s+function\\s+public\\.${name}\\s*\\(`,
		"i",
	);
	const created = create.exec(code);
	if (!created) {
		findings.push(`${row.name}: no "create function public.${row.name}("`);
		return findings;
	}
	if (dropAt > created.index) {
		findings.push(`${row.name}: the drop comes after the create`);
	}

	const bodyStart = code.indexOf("$function$", created.index);
	const bodyEnd =
		bodyStart === -1 ? -1 : code.indexOf("$function$", bodyStart + 1);
	if (bodyStart === -1 || bodyEnd === -1) {
		findings.push(`${row.name}: no $function$ body`);
		return findings;
	}
	const header = code.slice(created.index, bodyStart);
	const body = code.slice(bodyStart + "$function$".length, bodyEnd);

	const signature = new RegExp(
		`^create\\s+function\\s+public\\.${name}\\s*\\(\\s*${looseLiteral(row.signature)}\\s*\\)\\s*returns\\b`,
		"i",
	);
	if (!signature.test(header)) {
		findings.push(
			`${row.name}: the header does not declare (${row.signature}) with p_today last`,
		);
	}
	for (const volatility of ["volatile", "stable", "immutable"] as const) {
		const stated = new RegExp(`\\b${volatility}\\b`, "i").test(header);
		if (volatility === row.volatility && !stated) {
			findings.push(`${row.name}: the header does not state ${volatility}`);
		}
		if (volatility !== row.volatility && stated) {
			findings.push(
				`${row.name}: the header states ${volatility}, production is ${row.volatility}`,
			);
		}
	}
	if (!/\bsecurity\s+definer\b/i.test(header)) {
		findings.push(`${row.name}: the header is not security definer`);
	}
	if (!/\bset\s+search_path\s+to\s+'public'/i.test(header)) {
		findings.push(`${row.name}: the header does not pin search_path to public`);
	}

	if (!body.includes("public.owner_local_day(p_today)")) {
		findings.push(
			`${row.name}: the body does not read public.owner_local_day(p_today)`,
		);
	}
	const utcDays = body.match(/current_date/gi) ?? [];
	if (utcDays.length > 0) {
		findings.push(
			`${row.name}: the body still reads current_date ${utcDays.length} time(s)`,
		);
	}
	const instants = (
		body.match(/\bnow\s*\(\s*\)|\bcurrent_timestamp\b|\blocaltimestamp\b/gi) ??
		[]
	).length;
	const allowedInstants = INSTANT_NOW_ALLOWED[row.name]?.count ?? 0;
	if (instants !== allowedInstants) {
		findings.push(
			`${row.name}: the body reads now() ${instants} time(s), ${allowedInstants} allowed`,
		);
	}
	if (!body.includes(row.guard)) {
		findings.push(`${row.name}: the identity guard "${row.guard}" is gone`);
	}
	for (const pin of row.bodyPins ?? []) {
		if (!body.includes(pin)) {
			findings.push(`${row.name}: the body does not contain "${pin}"`);
		}
	}

	const revoke = `revoke all on function public.${row.name}(${row.newIdentity}) from public, anon, authenticated;`;
	const revokes = occurrences(code, revoke);
	if (revokes !== 1) {
		findings.push(`${row.name}: "${revoke}" appears ${revokes} time(s)`);
	}
	const grant = `grant execute on function public.${row.name}(${row.newIdentity}) to ${row.grants};`;
	const grants = occurrences(code, grant);
	if (grants !== 1) {
		findings.push(`${row.name}: "${grant}" appears ${grants} time(s)`);
	}
	const revokeAt = code.indexOf(revoke);
	const grantAt = code.indexOf(grant);
	if (revokeAt !== -1 && revokeAt < bodyEnd) {
		findings.push(`${row.name}: the revoke comes before the create`);
	}
	if (revokeAt !== -1 && grantAt !== -1 && grantAt < revokeAt) {
		findings.push(`${row.name}: the grant comes before the revoke`);
	}

	const anyGrant = new RegExp(
		`grant\\s[^;]*\\bon\\s+function\\s+public\\.${name}\\s*\\([^)]*\\)\\s+to\\s+([^;]*);`,
		"gi",
	);
	for (const match of code.matchAll(anyGrant)) {
		const grantees = (match[1] ?? "").split(",").map((g) => g.trim());
		if (grantees.some((g) => /^(anon|public)$/i.test(g))) {
			findings.push(`${row.name}: granted to ${match[1]}`);
		} else if (match[0] !== grant) {
			findings.push(`${row.name}: an extra grant "${match[0]}"`);
		}
	}
	return findings;
}

function ownerLocalDateFiles(): string[] {
	return readdirSync(MIGRATIONS).filter((f) => OWNER_LOCAL_DATES_FILE.test(f));
}

describe("owner-local-dates migrations (V-3)", () => {
	it.each(OWNER_RPCS.map((row) => [row.name, row] as const))(
		"re-creates %s with p_today, the owner's day and its exact grants",
		(_name, row) => {
			expect(ownerRpcFindings(migration(row.suffix), row)).toEqual([]);
		},
	);

	it("counts a lease ending on the owner's day as expiring soon (get_lease_stats)", () => {
		const code = withoutComments(migration(DASHBOARD_SUFFIX));
		const start = code.indexOf("create function public.get_lease_stats(");
		const end = code.indexOf("$function$;", start);
		expect(start).toBeGreaterThan(-1);
		expect(end).toBeGreaterThan(start);
		const body = code.slice(start, end);
		expect(body).toContain("and end_date between v_today and v_today + 30");
		expect(body).not.toMatch(/\bnow\s*\(\s*\)/i);
	});

	it("pins every owner RPC of the dashboard family", () => {
		expect(
			OWNER_RPCS.filter((r) => r.suffix === DASHBOARD_SUFFIX).map(
				(r) => r.name,
			),
		).toEqual([
			"get_dashboard_data_v2",
			"get_dashboard_stats",
			"get_dashboard_time_series",
			"get_lease_stats",
			"calculate_monthly_metrics",
		]);
	});

	it("pins every owner RPC of the analytics family", () => {
		expect(
			OWNER_RPCS.filter((r) => r.suffix === ANALYTICS_SUFFIX).map(
				(r) => r.name,
			),
		).toEqual([
			"get_expense_summary",
			"get_financial_overview",
			"get_revenue_trends_optimized",
			"get_occupancy_trends_optimized",
			"get_maintenance_analytics",
			"get_property_performance_analytics",
		]);
	});

	it("applies the analytics family after the migration that creates owner_local_day", () => {
		const files = ownerLocalDateFiles().sort();
		const dashboard = files.findIndex((f) => f.endsWith(DASHBOARD_SUFFIX));
		const analytics = files.findIndex((f) => f.endsWith(ANALYTICS_SUFFIX));
		expect(dashboard).toBeGreaterThan(-1);
		expect(analytics).toBeGreaterThan(dashboard);
	});

	it("resolves the year-to-date start from the owner's day, never the UTC year", () => {
		const code = withoutComments(migration(ANALYTICS_SUFFIX));
		expect(occurrences(code, "p_start_date date default null")).toBe(2);
		expect(occurrences(code, START_OF_OWNER_YEAR)).toBe(2);
		expect(code).not.toMatch(/date_trunc\(\s*'year'[^)]*current_date/i);
	});

	it("pins every owner RPC of the ledger family", () => {
		expect(
			OWNER_RPCS.filter((r) => r.suffix === LEDGER_SUFFIX).map((r) => r.name),
		).toEqual([
			"get_collection_rate",
			"get_lease_ledger_summary",
			"reverse_charge",
			"reverse_receipt",
		]);
	});

	it("applies the ledger family after the migration that creates owner_local_day", () => {
		const files = ownerLocalDateFiles().sort();
		const dashboard = files.findIndex((f) => f.endsWith(DASHBOARD_SUFFIX));
		const ledger = files.findIndex((f) => f.endsWith(LEDGER_SUFFIX));
		expect(dashboard).toBeGreaterThan(-1);
		expect(ledger).toBeGreaterThan(dashboard);
	});

	it("resolves the collection-rate month and the late status from the owner's day", () => {
		const code = withoutComments(migration(LEDGER_SUFFIX));
		expect(occurrences(code, "p_month date default null")).toBe(1);
		expect(occurrences(code, START_OF_OWNER_MONTH)).toBe(1);
		expect(occurrences(code, LATE_ON_OWNER_DAY)).toBe(2);
		expect(code).not.toMatch(/p_month\s+date\s+default\s+\(?\s*date_trunc/i);
		expect(code).not.toMatch(/v_grace\s*<\s*current_date/i);
	});

	it("dates every receipt reversal on the owner's day, never the UTC day", () => {
		const code = withoutComments(migration(LEDGER_SUFFIX));
		expect(code).not.toMatch(/current_date\s*,\s*'Reversal of receipt'/i);
		expect(occurrences(code, "v_today, 'Reversal of receipt'")).toBe(2);
	});

	it("names only owner rpcs in the commented-in-production set", () => {
		const names = OWNER_RPCS.map((r) => r.name);
		expect(
			[...COMMENTED_IN_PRODUCTION].filter((n) => !names.includes(n)),
		).toEqual([]);
		expect(COMMENTED_IN_PRODUCTION.size).toBe(11);
	});

	it.each(
		OWNER_RPCS.filter((r) => COMMENTED_IN_PRODUCTION.has(r.name)).map(
			(r) => [r.name, r] as const,
		),
	)(
		"re-comments %s on its new identity (DROP removed production's comment)",
		(_name, row) => {
			const code = withoutComments(migration(row.suffix));
			const comment = `comment on function public.${row.name}(${row.newIdentity}) is`;
			expect(occurrences(code, comment)).toBe(1);
			expect(code.indexOf(comment)).toBeGreaterThan(
				code.indexOf(`create function public.${row.name}(`),
			);
		},
	);

	it.each(SERVER_UTC_DAY.map((row) => [row.name, row] as const))(
		"keeps the UTC day in %s, commented where it is read, ACL untouched",
		(_name, row) => {
			expect(row.reason).not.toBe("");
			expect(serverUtcDayFindings(migration(row.suffix), row)).toEqual([]);
		},
	);

	describe("the 15-RPC sweep is complete across the three files", () => {
		const files = ownerLocalDateFiles();
		const all = files.map((f) =>
			withoutComments(readFileSync(join(MIGRATIONS, f), "utf8")),
		);

		function names(pattern: RegExp): string[] {
			return [
				...new Set(
					all.flatMap((code) =>
						[...code.matchAll(pattern)].map((m) => (m[1] ?? "").toLowerCase()),
					),
				),
			].sort();
		}

		it("is three files", () => {
			expect(files.map((f) => f.replace(/^\d+/, "")).sort()).toEqual(
				[ANALYTICS_SUFFIX, DASHBOARD_SUFFIX, LEDGER_SUFFIX].sort(),
			);
		});

		it("pins exactly the 15 owner RPCs of the research inventory", () => {
			expect(RESEARCH_OWNER_RPCS).toHaveLength(15);
			expect(OWNER_RPCS.map((r) => r.name).sort()).toEqual([
				...RESEARCH_OWNER_RPCS,
			]);
		});

		it("drops exactly those 15", () => {
			expect(
				names(/drop\s+function\s+if\s+exists\s+public\.([a-z0-9_]+)\s*\(/gi),
			).toEqual([...RESEARCH_OWNER_RPCS]);
		});

		it("re-creates exactly those 15 (plus the helper) with CREATE FUNCTION", () => {
			expect(names(/create\s+function\s+public\.([a-z0-9_]+)\s*\(/gi)).toEqual(
				[...RESEARCH_OWNER_RPCS, "owner_local_day"].sort(),
			);
		});

		it("re-creates only the server functions with CREATE OR REPLACE", () => {
			expect(
				names(/create\s+or\s+replace\s+function\s+public\.([a-z0-9_]+)\s*\(/gi),
			).toEqual(SERVER_UTC_DAY.map((r) => r.name).sort());
		});
	});

	describe("the finder binds (planted defects)", () => {
		const sql = migration(DASHBOARD_SUFFIX);
		const row = OWNER_RPCS.find((r) => r.name === "get_dashboard_data_v2");
		if (!row) throw new Error("get_dashboard_data_v2 row missing");

		function planted(from: string, to: string): string {
			expect(sql).toContain(from);
			const mutated = sql.replace(from, to);
			expect(mutated).not.toBe(sql);
			return mutated;
		}

		it("reports a missing revoke", () => {
			const mutated = planted(
				"revoke all on function public.get_dashboard_data_v2(uuid, date) from public, anon, authenticated;",
				"",
			);
			expect(ownerRpcFindings(mutated, row)).toContainEqual(
				expect.stringContaining("revoke all on function"),
			);
		});

		it("reports a body that still reads current_date", () => {
			const mutated = planted(
				"generate_series(v_today - 29, v_today,",
				"generate_series(current_date - 29, v_today,",
			);
			expect(ownerRpcFindings(mutated, row)).toContainEqual(
				expect.stringContaining("still reads current_date"),
			);
		});

		it("reports a body that reads now()", () => {
			const mutated = planted(
				"generate_series(v_today - 29, v_today,",
				"generate_series(now()::date - 29, v_today,",
			);
			expect(ownerRpcFindings(mutated, row)).toContainEqual(
				expect.stringContaining("reads now() 1 time(s), 0 allowed"),
			);
		});

		it("reports a grant to anon", () => {
			const mutated = planted(
				"grant execute on function public.get_dashboard_data_v2(uuid, date) to authenticated, service_role;",
				"grant execute on function public.get_dashboard_data_v2(uuid, date) to authenticated, service_role, anon;",
			);
			const findings = ownerRpcFindings(mutated, row);
			expect(findings).toContainEqual(
				expect.stringContaining("granted to authenticated, service_role, anon"),
			);
		});

		it("reports a missing drop", () => {
			const mutated = planted(
				"drop function if exists public.get_dashboard_data_v2(uuid);",
				"",
			);
			expect(ownerRpcFindings(mutated, row)).toContainEqual(
				expect.stringContaining(
					'missing "drop function if exists public.get_dashboard_data_v2(uuid);"',
				),
			);
		});

		it("reports p_today that is not the last parameter", () => {
			const mutated = planted(
				"create function public.get_dashboard_data_v2(p_user_id uuid, p_today date default current_date)",
				"create function public.get_dashboard_data_v2(p_today date default current_date, p_user_id uuid)",
			);
			expect(ownerRpcFindings(mutated, row)).toContainEqual(
				expect.stringContaining("with p_today last"),
			);
		});

		it("reports a lost body pin (the owner-year start)", () => {
			const analytics = migration(ANALYTICS_SUFFIX);
			const expenseRow = OWNER_RPCS.find(
				(r) => r.name === "get_expense_summary",
			);
			if (!expenseRow) throw new Error("get_expense_summary row missing");
			expect(analytics).toContain(START_OF_OWNER_YEAR);
			const mutated = analytics.replace(
				START_OF_OWNER_YEAR,
				"p_start_date := coalesce(p_start_date, date_trunc('year', current_date)::date);",
			);
			const findings = ownerRpcFindings(mutated, expenseRow);
			expect(findings).toContainEqual(
				expect.stringContaining(`does not contain "${START_OF_OWNER_YEAR}"`),
			);
			expect(findings).toContainEqual(
				expect.stringContaining("still reads current_date 1 time(s)"),
			);
		});

		it("reports a lost identity guard", () => {
			const mutated = planted(
				"if p_user_id != (select auth.uid()) then",
				"if false then",
			);
			expect(ownerRpcFindings(mutated, row)).toContainEqual(
				expect.stringContaining("identity guard"),
			);
		});
	});

	describe("the server-function finder binds (planted defects)", () => {
		const sql = migration(LEDGER_SUFFIX);
		const row = SERVER_UTC_DAY.find((r) => r.name === "queue_lease_reminders");
		if (!row) throw new Error("queue_lease_reminders row missing");

		function planted(from: string, to: string): string {
			expect(sql).toContain(from);
			const mutated = sql.replace(from, to);
			expect(mutated).not.toBe(sql);
			return mutated;
		}

		it("reports a day read with no marker above it", () => {
			const mutated = planted(
				"    -- UTC day on purpose (66.3.1 DATE-03): the same UTC day as the window above.\n",
				"",
			);
			expect(serverUtcDayFindings(mutated, row)).toContainEqual(
				expect.stringContaining(
					'comment above "v_days_until_expiry := v_lease.end_date - current_date;"',
				),
			);
		});

		it("reports a body that no longer reads the UTC day", () => {
			const meter = SERVER_UTC_DAY.find((r) => r.name === "meter_esign_send");
			if (!meter) throw new Error("meter_esign_send row missing");
			const from =
				"    and event_type = 'send'\n    -- UTC month on purpose (66.3.1 DATE-03): the 25/month e-sign quota is";
			expect(sql).toContain(from);
			const start = sql.indexOf(from);
			const read = "    and created_at >= date_trunc('month', now());";
			const at = sql.indexOf(read, start);
			const mutated = `${sql.slice(0, at)}    and created_at >= p_since;${sql.slice(at + read.length)}`;
			expect(serverUtcDayFindings(mutated, meter)).toContainEqual(
				expect.stringContaining("no longer reads the UTC day"),
			);
		});

		it("reports a grant, revoke or drop on a server function", () => {
			const mutated = `${sql}\ngrant execute on function public.queue_lease_reminders() to authenticated;\n`;
			expect(serverUtcDayFindings(mutated, row)).toContainEqual(
				expect.stringContaining(
					'changes it with "grant execute on function public.queue_lease_reminders"',
				),
			);
			const dropped = `drop function if exists public.queue_lease_reminders();\n${sql}`;
			expect(serverUtcDayFindings(dropped, row)).toContainEqual(
				expect.stringContaining('changes it with "drop function'),
			);
		});

		it("reports a server function re-created twice or not at all", () => {
			const twice = `${sql}\ncreate or replace function public.queue_lease_reminders() returns void language sql as $function$ select 1 $function$;\n`;
			expect(serverUtcDayFindings(twice, row)).toContainEqual(
				expect.stringContaining("appears 2 time(s)"),
			);
			const gone = sql.replace(
				"CREATE OR REPLACE FUNCTION public.queue_lease_reminders(",
				"CREATE OR REPLACE FUNCTION public.queue_lease_reminders_gone(",
			);
			expect(serverUtcDayFindings(gone, row)).toContainEqual(
				expect.stringContaining("appears 0 time(s)"),
			);
		});
	});

	describe("public.owner_local_day", () => {
		const sql = migration(DASHBOARD_SUFFIX);
		const code = withoutComments(sql);

		function helper(): string {
			const start = code.indexOf(
				"create function public.owner_local_day(p_today date)",
			);
			const end = code.indexOf("$$;", start);
			expect(start).toBeGreaterThan(-1);
			expect(end).toBeGreaterThan(start);
			return code.slice(start, end);
		}

		it("clamps the client's day to within one day of the UTC day", () => {
			const text = helper();
			expect(text).toContain("returns date");
			expect(text).toContain("language sql");
			expect(text).toMatch(/\bstable\b/);
			expect(text).toContain("set search_path = ''");
			expect(text).toContain(HELPER_CASE);
			expect(text).not.toMatch(/security\s+definer/i);
		});

		it("is no client role's: revoked from everyone, granted to no one", () => {
			expect(occurrences(code, HELPER_REVOKE)).toBe(1);
			expect(code).not.toMatch(
				/grant\s[^;]*\bon\s+function\s+public\.owner_local_day\b/i,
			);
		});

		it("is created before the first owner RPC that reads it", () => {
			const helperAt = code.indexOf("create function public.owner_local_day(");
			const firstRpcAt = Math.min(
				...OWNER_RPCS.filter((r) => r.suffix === DASHBOARD_SUFFIX).map((r) =>
					code.indexOf(`create function public.${r.name}(`),
				),
			);
			expect(helperAt).toBeGreaterThan(-1);
			expect(firstRpcAt).toBeGreaterThan(helperAt);
		});
	});

	describe("every owner-local-dates migration file", () => {
		const files = ownerLocalDateFiles();

		it("exists (liveness floor)", () => {
			expect(files.length).toBeGreaterThanOrEqual(1);
			expect(files.some((f) => f.endsWith(DASHBOARD_SUFFIX))).toBe(true);
		});

		it.each(files)("%s creates only pinned functions", (file) => {
			const code = withoutComments(
				readFileSync(join(MIGRATIONS, file), "utf8"),
			);
			const pinned = new Set<string>([
				...OWNER_RPCS.filter((r) => file.endsWith(r.suffix)).map((r) => r.name),
				...Object.entries(SERVER_JOB_FUNCTIONS)
					.filter(([suffix]) => file.endsWith(suffix))
					.flatMap(([, names]) => names),
				...(file.endsWith(DASHBOARD_SUFFIX) ? ["owner_local_day"] : []),
			]);
			const created = [
				...code.matchAll(
					/create\s+(?:or\s+replace\s+)?function\s+public\.([a-z0-9_]+)/gi,
				),
			].map((m) => (m[1] ?? "").toLowerCase());
			expect(created.length).toBeGreaterThan(0);
			expect(created.filter((n) => !pinned.has(n))).toEqual([]);
		});

		it.each(files)("%s is pure ASCII", (file) => {
			const lines = readFileSync(join(MIGRATIONS, file), "utf8").split("\n");
			const offending = lines
				.map((line, i) => ({ line: i + 1, bad: /[^\t\n\x20-\x7e]/.test(line) }))
				.filter((l) => l.bad)
				.map((l) => `${file}:${l.line}`);
			expect(offending).toEqual([]);
		});
	});
});
