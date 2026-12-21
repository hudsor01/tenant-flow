/**
 * Migration `*_revenue_trends_calendar_months.sql` (fix list P0-3,
 * 2026-12-20), read as text, with its rollback.
 *
 * get_revenue_trends_optimized labelled rolling windows that start on
 * today's day of the month with the month they start in, so on the 20th the
 * row "2026-11" covered Nov 20 to Dec 19 and a lease starting Dec 1 counted
 * in November. Its months are now calendar months, and a month's revenue is
 * dashboard_lease_position's scheduled_rent on the month's last day (the
 * owner's day for this month): the rule of the Dashboard's 6-month chart.
 *
 * The live body is production's (md5(prosrc) read 2026-12-20), kept verbatim
 * in the rollback, so the new body is pinned as that body with only the two
 * month lines and the monthly_expected block swapped. CREATE OR REPLACE
 * resets every attribute it does not restate, so the header is pinned whole:
 * without SECURITY DEFINER the function would run as the caller, who may not
 * execute owner_local_day or the helper. The figures run in the
 * migration-replay gate (scripts/migration-replay-revenue-trends.sql). Files
 * are found by version and the exact rest of their name.
 */
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const MIGRATIONS = join(process.cwd(), "supabase/migrations");
const ROLLBACKS = join(MIGRATIONS, "rollbacks");
const NAME = "_revenue_trends_calendar_months";
const FN = "get_revenue_trends_optimized";
const SIGNATURE = `public.${FN}(uuid, integer, date)`;
const HELPER_SIGNATURE = "public.dashboard_lease_position(uuid, date)";

/** The one file in `dir` named a version and then exactly `suffix`. */
function readByName(dir: string, suffix: string): string {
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

/** `create [or replace] function public.<name>(`, in either case. */
function creates(name: string): RegExp {
	return new RegExp(
		`create\\s+(?:or\\s+replace\\s+)?function\\s+public\\.${name}\\(`,
		"i",
	);
}

/** The newest migration whose code creates `name`. */
function newestCreating(name: string): string {
	const files = readdirSync(MIGRATIONS)
		.filter((file) => file.endsWith(".sql"))
		.sort()
		.filter((file) =>
			creates(name).test(code(readFileSync(join(MIGRATIONS, file), "utf8"))),
		);
	expect(files.length, name).toBeGreaterThan(0);
	return files.at(-1) ?? "";
}

/** The raw text between the $function$ markers of `name`'s CREATE. */
function rawBody(sql: string, name: string): string {
	const start = sql.search(creates(name));
	expect(start, name).toBeGreaterThanOrEqual(0);
	const open = sql.indexOf("$function$", start);
	const close = sql.indexOf("$function$", open + 1);
	return sql.slice(open + "$function$".length, close);
}

/** A body's lines: trimmed, with blank and comment lines dropped. */
function bodyLines(sql: string, name: string): string[] {
	return rawBody(sql, name)
		.split("\n")
		.map((line) => line.trim())
		.filter((line) => line.length > 0 && !line.startsWith("--"));
}

/** The CREATE through `as $function$`, whitespace collapsed. */
function header(sql: string, name: string): string {
	const text = code(sql);
	const start = text.search(creates(name));
	expect(start, name).toBeGreaterThanOrEqual(0);
	const end = text.indexOf("as $function$", start);
	return text.slice(start, end + "as $function$".length);
}

/** The literal of the COMMENT ON FUNCTION statement for `signature`, outside `--` lines. */
function functionComment(sql: string, signature: string): string {
	// Read without its `--` lines: a commented-out statement sets nothing.
	const text = code(sql);
	const marker = `comment on function ${signature} is`;
	const at = text.indexOf(marker);
	expect(at, signature).toBeGreaterThanOrEqual(0);
	const match = /^\s*'((?:[^']|'')*)';/.exec(text.slice(at + marker.length));
	expect(match, signature).not.toBeNull();
	return match?.[1] ?? "";
}

function md5(text: string): string {
	return createHash("md5").update(text).digest("hex");
}

/**
 * Production's comment on dashboard_lease_position before this migration
 * (read 2026-12-20): 20261110123118's text, except that it cites the version
 * the occupancy migration had when it was applied, 20261102200501, where the
 * repo file, edited after the rename, cites 20261110123126. The rollback must
 * restore production's text, so it is pinned by its md5, not by the file.
 */
const PRODUCTION_HELPER_COMMENT_MD5 = "c9c544a3c7691fd17e12b8d4e4dd0f9e";

/** The rollback's helper comment, compared with production's as stored ('' read as '). */
function helperCommentDefects(raw: string): string[] {
	const stored = functionComment(raw, HELPER_SIGNATURE).replaceAll("''", "'");
	return md5(stored) === PRODUCTION_HELPER_COMMENT_MD5
		? []
		: ["the helper comment is not production's"];
}

/** `before` with each `[old, new]` line swap applied, each old line once. */
function swapped(
	before: readonly string[],
	swaps: ReadonlyArray<readonly [string, string]>,
): string[] {
	let lines = [...before];
	for (const [oldLine, newLine] of swaps) {
		expect(
			lines.filter((line) => line === oldLine),
			oldLine,
		).toHaveLength(1);
		const at = lines.indexOf(oldLine);
		lines = [...lines.slice(0, at), newLine, ...lines.slice(at + 1)];
	}
	return lines;
}

/** `before` with the one place `oldBlock` stands replaced by `newBlock`. */
function blockSwapped(
	before: readonly string[],
	oldBlock: readonly string[],
	newBlock: readonly string[],
): string[] {
	const at = before.flatMap((_, index) =>
		oldBlock.every((line, offset) => before[index + offset] === line)
			? [index]
			: [],
	);
	expect(at, oldBlock[0]).toHaveLength(1);
	const from = at[0] ?? 0;
	return [
		...before.slice(0, from),
		...newBlock,
		...before.slice(from + oldBlock.length),
	];
}

const MONTH_SWAPS = [
	[
		"select (v_today - (gs || ' months')::interval)::date as month_start,",
		"select (date_trunc('month', v_today) - (gs || ' months')::interval)::date as month_start,",
	],
	[
		"((v_today - (gs || ' months')::interval) + interval '1 month' - interval '1 day')::date as month_end",
		"(date_trunc('month', v_today) - (gs || ' months')::interval + interval '1 month' - interval '1 day')::date as month_end",
	],
] as const;

/** The live monthly_expected: an overlap join of rolling windows. */
const OLD_EXPECTED = [
	"select m.month_start, coalesce(sum(l.rent_amount), 0)::bigint as expected_revenue",
	"from months m left join leases l on l.owner_user_id = p_user_id",
	"and l.lease_status in ('active', 'ended', 'expired') and l.start_date <= m.month_end",
	"and (l.end_date is null or l.end_date >= m.month_start)",
	"and l.unit_id in (",
	"select u.id from units u join properties p on p.id = u.property_id",
	"where p.owner_user_id = p_user_id and p.status <> 'inactive'",
	")",
	"group by m.month_start",
];

/** The Dashboard's rule: the helper on the month's last day, or today. */
const HELPER_CALL =
	"public.dashboard_lease_position(p_user_id, least(m.month_end, v_today))";
const NEW_EXPECTED = [
	"select m.month_start, pos.scheduled_rent as expected_revenue",
	"from months m",
	`cross join lateral ${HELPER_CALL} pos`,
];

const HEADER =
	"create or replace function public.get_revenue_trends_optimized(p_user_id uuid, p_months integer default 12, p_today date default current_date) returns jsonb language plpgsql volatile security definer set search_path to 'public' as $function$";
/**
 * service_role is revoked too, so the grant appends authenticated, then
 * service_role, to the owner's entry: production's proacl text exactly,
 * {postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}.
 */
const REVOKE = `revoke all on function ${SIGNATURE} from public, anon, authenticated, service_role;`;
const GRANT = `grant execute on function ${SIGNATURE} to authenticated, service_role;`;
/** production's md5(prosrc) of the live body, read 2026-12-20. */
const LIVE_MD5 = "3a5fbaaed0c390a20b5045aa92685ae0";
const HELPER_CALLERS_BEFORE =
	"Private helper of get_dashboard_stats and get_dashboard_data_v2:";
const HELPER_CALLERS_AFTER =
	"Private helper of get_dashboard_stats, get_dashboard_data_v2 and get_revenue_trends_optimized:";
/**
 * The helper's comment cited the overlap rule get_occupancy_trends_optimized
 * applied to a month (20261110123126); since
 * the occupancy_trends_calendar_months migration that function applies the
 * helper's own rule on each past month's last day.
 */
const HELPER_RULE_BEFORE =
	"The rule get_occupancy_trends_optimized applies to a month (20261110123126).";
const HELPER_RULE_AFTER =
	"get_occupancy_trends_optimized applies this rule on each past month''s last day (migration occupancy_trends_calendar_months, fix list P0-3).";

/* Finders: each returns the defects it sees; the negative controls plant one. */

/** A month that starts on today's day of the month instead of the 1st. */
function rollingStarts(lines: readonly string[]): string[] {
	return lines.filter((line) =>
		/\b(?:v_today|current_date)\s*-\s*\(\s*gs\b/.test(line),
	);
}

/** The helper must be called once, on the month's last day or today. */
function ruleDefects(lines: readonly string[]): string[] {
	const text = lines.join(" ");
	const calls = text.split(HELPER_CALL).length - 1;
	const defects = calls === 1 ? [] : [`${calls} helper calls`];
	if (/\bleft join leases\b|\bsum\(l\.rent_amount\)/.test(text)) {
		defects.push("an overlap join of leases");
	}
	return defects;
}

/** current_date or now() inside the body bypasses the owner's day. */
function dayBypasses(lines: readonly string[]): string[] {
	return lines.join(" ").match(/\bcurrent_date\b|\bnow\s*\(/gi) ?? [];
}

/** No DROP (it re-grants PUBLIC); exactly production's revoke and grant. */
function aclDefects(sql: string): string[] {
	const defects: string[] = [];
	if (/\bdrop\s+function\b/i.test(sql)) defects.push("drop function");
	if (!sql.includes(REVOKE)) defects.push("missing revoke");
	if (!sql.includes(GRANT)) defects.push("missing grant");
	defects.push(
		...(sql.match(/\b(?:grant|revoke)\b[^;]*;/gi) ?? [])
			.filter((statement) => statement !== REVOKE && statement !== GRANT)
			.map((statement) => `extra ${statement}`),
	);
	return defects;
}

function nonAscii(raw: string): string[] {
	return [...raw].filter((char) => char.charCodeAt(0) > 127);
}

/**
 * The new body must be the live one with exactly the two month lines and
 * the monthly_expected block swapped: the first line where `after` differs
 * from that, or nothing.
 */
function swapDefects(
	after: readonly string[],
	before: readonly string[],
): string[] {
	const expected = blockSwapped(
		swapped(before, MONTH_SWAPS),
		OLD_EXPECTED,
		NEW_EXPECTED,
	);
	const at = Array.from(
		{ length: Math.max(after.length, expected.length) },
		(_, index) => index,
	).find((index) => after[index] !== expected[index]);
	return at === undefined
		? []
		: [
				`line ${at}: ${JSON.stringify(after[at] ?? null)}, not ${JSON.stringify(expected[at] ?? null)}`,
			];
}

/** CREATE OR REPLACE resets what it does not restate: the header, whole. */
function headerDefects(sql: string): string[] {
	const found = header(sql, FN);
	return found === HEADER ? [] : [`header ${JSON.stringify(found)}`];
}

/**
 * The rollback must give production back its prosrc: the md5 production
 * reported and, byte for byte, the text of 20261203000405, comments and
 * whitespace included (bodyLines would not see either).
 */
function rollbackBodyDefects(raw: string): string[] {
	const body = rawBody(raw, FN);
	const defects: string[] = [];
	if (md5(body) !== LIVE_MD5) defects.push(`md5 ${md5(body)}, not ${LIVE_MD5}`);
	if (body !== rawBody(RAW_LIVE, FN)) {
		defects.push("not the text of 20261203000405");
	}
	return defects;
}

const RAW = readByName(MIGRATIONS, `${NAME}.sql`);
const RAW_ROLLBACK = readByName(ROLLBACKS, `${NAME}.rollback.sql`);
const RAW_LIVE = readByName(MIGRATIONS, "_owner_local_dates_analytics.sql");
const RAW_HELPER = readByName(MIGRATIONS, "_dashboard_trends_from_leases.sql");
const AFTER = bodyLines(RAW, FN);
const BEFORE = bodyLines(RAW_ROLLBACK, FN);

describe("get_revenue_trends_optimized by calendar month", () => {
	it("is the newest definition", () => {
		const newest = newestCreating(FN);
		expect(/^\d{14}_/.test(newest) && newest.slice(14)).toBe(`${NAME}.sql`);
	});

	it("restates the whole header: signature, defaults, jsonb, VOLATILE, SECURITY DEFINER, path", () => {
		expect(headerDefects(RAW)).toEqual([]);
		expect(
			headerDefects(
				RAW_LIVE.replace(
					`create function public.${FN}(`,
					`create or replace function public.${FN}(`,
				),
			),
		).toEqual([]);
		expect(headerDefects(RAW_ROLLBACK)).toEqual([]);
	});

	it("is the live body with the two month lines and monthly_expected swapped", () => {
		expect(swapDefects(AFTER, BEFORE)).toEqual([]);
	});

	it("starts every month on its 1st and counts the helper on its last day or today", () => {
		expect(rollingStarts(AFTER)).toEqual([]);
		expect(ruleDefects(AFTER)).toEqual([]);
		expect(dayBypasses(AFTER)).toEqual([]);
	});

	it("keeps the receipts by calendar month and the four keys", () => {
		for (const line of [
			"select to_char(date_trunc('month', rr.received_date), 'YYYY-MM') as month_key,",
			"'month', to_char(m.month_start, 'YYYY-MM'),",
			"'revenue', coalesce(me.expected_revenue, 0),",
			"'collections', coalesce(mc.collected, 0),",
			"'outstanding', coalesce(me.expected_revenue, 0) - coalesce(mc.collected, 0)",
			"left join monthly_collected mc on mc.month_key = to_char(m.month_start, 'YYYY-MM');",
		]) {
			expect(AFTER, line).toContain(line);
		}
	});

	it("drops nothing and restates production's grants exactly", () => {
		expect(aclDefects(code(RAW))).toEqual([]);
	});

	it("documents the calendar month, names the helper's new caller and the occupancy trends' month-end rule", () => {
		const comment = functionComment(RAW, SIGNATURE);
		expect(comment).toContain("calendar months");
		expect(comment).toContain("scheduled_rent on the month''s last day");
		expect(comment).toContain("monthly_revenue_6mo");
		expect(comment).toContain(
			"Keys stay {month, revenue, collections, outstanding}",
		);
		const live = functionComment(RAW_HELPER, HELPER_SIGNATURE);
		expect(live).toContain(HELPER_CALLERS_BEFORE);
		expect(live).toContain(HELPER_RULE_BEFORE);
		expect(functionComment(RAW, HELPER_SIGNATURE)).toBe(
			live
				.replace(HELPER_CALLERS_BEFORE, HELPER_CALLERS_AFTER)
				.replace(HELPER_RULE_BEFORE, HELPER_RULE_AFTER),
		);
	});

	it("is pure ASCII", () => {
		expect(nonAscii(RAW)).toEqual([]);
		expect(nonAscii(RAW_ROLLBACK)).toEqual([]);
	});
});

describe("rollback: production's body and both comments", () => {
	it("restores the body production runs, byte for byte", () => {
		expect(rollbackBodyDefects(RAW_ROLLBACK)).toEqual([]);
	});

	it("restores both comments and the grants, and drops nothing", () => {
		expect(functionComment(RAW_ROLLBACK, SIGNATURE)).toBe(
			functionComment(RAW_LIVE, SIGNATURE),
		);
		expect(helperCommentDefects(RAW_ROLLBACK)).toEqual([]);
		expect(aclDefects(code(RAW_ROLLBACK))).toEqual([]);
	});
});

describe("negative controls: each check fails on its planted defect", () => {
	it("reports a rollback that restores the repo's helper comment instead of production's", () => {
		const planted = RAW_ROLLBACK.replace(
			"(20261102200501)",
			"(20261110123126)",
		);
		expect(planted).not.toBe(RAW_ROLLBACK);
		expect(helperCommentDefects(planted)).toEqual([
			"the helper comment is not production's",
		]);
	});

	it("the live body fails the swap and the rule (it is what the rollback holds)", () => {
		expect(swapDefects(BEFORE, BEFORE)).toEqual([
			`line ${BEFORE.indexOf(MONTH_SWAPS[0][0])}: ${JSON.stringify(MONTH_SWAPS[0][0])}, not ${JSON.stringify(MONTH_SWAPS[0][1])}`,
		]);
		expect(rollingStarts(BEFORE)).toEqual([
			MONTH_SWAPS[0][0],
			MONTH_SWAPS[1][0],
		]);
		expect(ruleDefects(BEFORE)).toEqual([
			"0 helper calls",
			"an overlap join of leases",
		]);
	});

	it("reports a helper called on the month's first day", () => {
		const planted = AFTER.map((line) =>
			line.replace("least(m.month_end, v_today)", "m.month_start"),
		);
		expect(ruleDefects(planted)).toEqual(["0 helper calls"]);
	});

	it("reports current_date in place of the owner's day", () => {
		const planted = AFTER.map((line) =>
			line.replace(
				"least(m.month_end, v_today)",
				"least(m.month_end, current_date)",
			),
		);
		expect(dayBypasses(planted)).toEqual(["current_date"]);
	});

	it("reports a DROP and a grant to anon", () => {
		expect(
			aclDefects(
				`drop function if exists ${SIGNATURE}; ${code(RAW)} grant execute on function ${SIGNATURE} to anon;`,
			),
		).toEqual([
			"drop function",
			`extra grant execute on function ${SIGNATURE} to anon;`,
		]);
	});

	it("reports a body one line off the swapped live body", () => {
		const line = "'collections', coalesce(mc.collected, 0),";
		const planted = AFTER.map((each) =>
			each === line ? "'collections', coalesce(mc.collected, 1)," : each,
		);
		expect(swapDefects(planted, BEFORE)).toEqual([
			`line ${AFTER.indexOf(line)}: "'collections', coalesce(mc.collected, 1),", not ${JSON.stringify(line)}`,
		]);
	});

	it("reports a header without SECURITY DEFINER", () => {
		const planted = RAW.replace("security definer\n", "");
		expect(planted).not.toBe(RAW);
		expect(headerDefects(planted)).toEqual([
			`header ${JSON.stringify(HEADER.replace(" security definer", ""))}`,
		]);
	});

	it.each([
		["a body comment edited", "-- COLLECTED (NEW):", "-- COLLECTED:"],
		["trailing whitespace", "  return v_result;\n", "  return v_result; \n"],
	])(
		"reports a rollback body with %s, which normalising cannot see",
		(_name, from, to) => {
			const planted = RAW_ROLLBACK.replace(from, to);
			expect(planted).not.toBe(RAW_ROLLBACK);
			// Invisible to the trimmed, comment-free lines: only the raw text sees it.
			expect(bodyLines(planted, FN)).toEqual(bodyLines(RAW_ROLLBACK, FN));
			expect(rollbackBodyDefects(planted)).toEqual([
				expect.stringMatching(
					new RegExp(`^md5 [0-9a-f]{32}, not ${LIVE_MD5}$`),
				),
				"not the text of 20261203000405",
			]);
		},
	);

	it("reports a swap block edited by one character", () => {
		const edited = BEFORE.map((line) =>
			line === "group by m.month_start" ? "group by m.month_start " : line,
		);
		expect(() => blockSwapped(edited, OLD_EXPECTED, NEW_EXPECTED)).toThrow();
	});
});
