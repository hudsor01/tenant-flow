/**
 * Migration `*_occupancy_trends_calendar_months.sql` (the sibling of fix list
 * P0-3, 2026-12-20), read as text, with its rollback.
 *
 * get_occupancy_trends_optimized labelled rolling windows that start on
 * today's day of the month with the month they start in, so on the 20th the
 * row "2026-11" covered Nov 20 to Dec 19 and a lease starting Dec 1 marked
 * its unit occupied in November. Its months are now calendar months: this
 * month stays the stored occupancy, and each past month counts the units
 * with a lease running on the month's last day, the rule the Dashboard's
 * dashboard_lease_position applies to that day.
 *
 * The live body is production's (md5(prosrc) read 2026-12-20), kept verbatim
 * in the rollback, so the new body is pinned as that body with exactly two
 * lines swapped. CREATE OR REPLACE resets every attribute it does not
 * restate, so the header is pinned whole. Production has no comment on the
 * function: the migration adds one and the rollback sets it back to null.
 * The figures run in the migration-replay gate
 * (scripts/migration-replay-occupancy-trends.sql). Files are found by version
 * and the exact rest of their name. Every check calls a finder, and each
 * negative control plants a defect for the same finder to report.
 */
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const MIGRATIONS = join(process.cwd(), "supabase/migrations");
const ROLLBACKS = join(MIGRATIONS, "rollbacks");
const NAME = "_occupancy_trends_calendar_months";
const FN = "get_occupancy_trends_optimized";
const SIGNATURE = `public.${FN}(uuid, integer, date)`;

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

/** Every migration as [file, text], oldest first. */
const MIGRATION_TEXTS: ReadonlyArray<readonly [string, string]> = readdirSync(
	MIGRATIONS,
)
	.filter((file) => file.endsWith(".sql"))
	.sort()
	.map((file) => [file, readFileSync(join(MIGRATIONS, file), "utf8")] as const);

/** The newest file of `texts` whose code creates function `name`. */
function newestCreating(
	texts: ReadonlyArray<readonly [string, string]>,
	name: string,
): string {
	return (
		texts.filter(([, text]) => creates(name).test(code(text))).at(-1)?.[0] ?? ""
	);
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

function md5(text: string): string {
	return createHash("md5").update(text).digest("hex");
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

/** The month's last day, as the live body already writes it. */
const MONTH_END = "(m.month_date + interval '1 month' - interval '1 day')";

const SWAPS = [
	[
		"(v_today - (gs || ' months')::interval)::date AS month_date",
		"(date_trunc('month', v_today) - (gs || ' months')::interval)::date AS month_date",
	],
	[
		"AND (l.end_date IS NULL OR l.end_date >= m.month_date)",
		`AND (l.end_date IS NULL OR l.end_date >= ${MONTH_END})`,
	],
] as const;

const HEADER =
	"create or replace function public.get_occupancy_trends_optimized(p_owner_id uuid, p_months integer default 12, p_today date default current_date) returns jsonb language plpgsql volatile security definer set search_path to 'public' as $function$";
/**
 * service_role is revoked too, so the grant appends authenticated, then
 * service_role, to the owner's entry: production's proacl text exactly,
 * {postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}.
 */
const REVOKE = `revoke all on function ${SIGNATURE} from public, anon, authenticated, service_role;`;
const GRANT = `grant execute on function ${SIGNATURE} to authenticated, service_role;`;
const NULL_COMMENT = `comment on function ${SIGNATURE} is null;`;
/** production's md5(prosrc) of the live body, read 2026-12-20. */
const LIVE_MD5 = "f7700f1e4c0dc67b3248aa18cd7f085a";

/* Finders: each returns the defects it sees; the negative controls plant one. */

/**
 * The new body must be the live one with exactly the two lines swapped: the
 * first line where `after` differs from that, or nothing.
 */
function swapDefects(
	after: readonly string[],
	before: readonly string[],
): string[] {
	const expected = swapped(before, SWAPS);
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

/** A month that starts on today's day of the month instead of the 1st. */
function rollingStarts(lines: readonly string[]): string[] {
	return lines.filter((line) =>
		/(?<!date_trunc\('month', )\b(?:v_today|current_date)\s*-\s*\(\s*gs\b/i.test(
			line,
		),
	);
}

/**
 * The Dashboard's rule on a month's last day: a lease running then (start on
 * or before it, end null or on or after it), and this month the stored
 * occupancy (the snapshot's count, once).
 */
function ruleDefects(lines: readonly string[]): string[] {
	const text = lines.join(" ");
	const defects: string[] = [];
	const ends = text.split(`l.end_date >= ${MONTH_END}`).length - 1;
	if (ends !== 1) defects.push(`${ends} month-end end tests`);
	const starts = text.split(`l.start_date <= ${MONTH_END}`).length - 1;
	if (starts !== 1) defects.push(`${starts} month-end start tests`);
	if (/\bl\.end_date\s*>=\s*m\.month_date\b(?!\s*\+)/i.test(text)) {
		defects.push("an overlap end test (the month's first day)");
	}
	const snapshots =
		text.split("WHEN m.month_offset = 0 THEN us.occupied_units").length - 1;
	if (snapshots !== 1) defects.push(`${snapshots} stored-occupancy months`);
	return defects;
}

/** current_date or now() inside the body bypasses the owner's day. */
function dayBypasses(lines: readonly string[]): string[] {
	return lines.join(" ").match(/\bcurrent_date\b|\bnow\s*\(/gi) ?? [];
}

/** No DROP (it re-grants PUBLIC); exactly the revoke and the grant. */
function aclDefects(sql: string): string[] {
	const defects: string[] = [];
	if (/\bdrop\s+function\b/i.test(sql)) defects.push("drop function");
	if (!sql.includes(REVOKE)) defects.push("missing revoke");
	if (!sql.includes(GRANT)) defects.push("missing grant");
	if (sql.indexOf(GRANT) < sql.indexOf(REVOKE)) {
		defects.push("grant before revoke");
	}
	defects.push(
		...(sql.match(/\b(?:grant|revoke)\b[^;]*;/gi) ?? [])
			.filter((statement) => statement !== REVOKE && statement !== GRANT)
			.map((statement) => `extra ${statement}`),
	);
	return defects;
}

/** CREATE OR REPLACE resets what it does not restate: the header, whole. */
function headerDefects(sql: string): string[] {
	const found = header(sql, FN);
	return found === HEADER ? [] : [`header ${JSON.stringify(found)}`];
}

/** The literals of every COMMENT ON FUNCTION for the signature in `sql`. */
function comments(sql: string): string[] {
	const marker = `comment on function ${SIGNATURE} is`;
	const found: string[] = [];
	for (
		let at = sql.indexOf(marker);
		at >= 0;
		at = sql.indexOf(marker, at + 1)
	) {
		const rest = sql.slice(at + marker.length);
		const literal = /^\s*'((?:[^']|'')*)';/.exec(rest);
		found.push(
			literal ? (literal[1] ?? "") : /^\s*null;/i.test(rest) ? "null" : "?",
		);
	}
	return found;
}

/** The migration's one comment must document the calendar-month rule. */
function commentDefects(sql: string): string[] {
	const found = comments(sql);
	if (found.length !== 1) return [`${found.length} comments`];
	const comment = found[0] ?? "";
	return [
		"calendar months",
		"stored occupancy",
		"running on the month''s last day",
		"public.dashboard_lease_position''s rule on that day",
		"Keys {month, occupancy_rate, total_units, occupied_units}",
	]
		.filter((phrase) => !comment.includes(phrase))
		.map((phrase) => `no ${JSON.stringify(phrase)}`);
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

/** Production has none: the rollback's one comment statement sets null. */
function rollbackCommentDefects(sql: string): string[] {
	const found = comments(sql);
	return found.length === 1 && found[0] === "null" && sql.includes(NULL_COMMENT)
		? []
		: [`comments ${JSON.stringify(found)}`];
}

function nonAscii(raw: string): string[] {
	return [...raw].filter((char) => char.charCodeAt(0) > 127);
}

const RAW = readByName(MIGRATIONS, `${NAME}.sql`);
const RAW_ROLLBACK = readByName(ROLLBACKS, `${NAME}.rollback.sql`);
const RAW_LIVE = readByName(MIGRATIONS, "_owner_local_dates_analytics.sql");
const AFTER = bodyLines(RAW, FN);
const BEFORE = bodyLines(RAW_ROLLBACK, FN);
const VERSION = MIGRATION_TEXTS.find(
	([file]) => file.slice(14) === `${NAME}.sql`,
)?.[0];

describe("get_occupancy_trends_optimized by calendar month", () => {
	it("is the newest definition, whichever verb creates it", () => {
		const newest = newestCreating(MIGRATION_TEXTS, FN);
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

	it("is the live body with the month start and the lease's end swapped", () => {
		expect(swapDefects(AFTER, BEFORE)).toEqual([]);
	});

	it("starts every month on its 1st, counts a lease running on its last day and keeps this month's snapshot", () => {
		expect(rollingStarts(AFTER)).toEqual([]);
		expect(ruleDefects(AFTER)).toEqual([]);
		expect(dayBypasses(AFTER)).toEqual([]);
	});

	it("keeps the label of the month's first day and the four keys, newest first", () => {
		for (const line of [
			"TO_CHAR(m.month_date, 'YYYY-MM') AS month,",
			"'month', mo.month,",
			"'occupancy_rate', CASE",
			"'total_units',    mo.total_units,",
			"'occupied_units', mo.occupied_units",
			") ORDER BY mo.month_date DESC",
		]) {
			expect(AFTER, line).toContain(line);
		}
	});

	it("drops nothing and restates production's grants in production's order", () => {
		expect(aclDefects(code(RAW))).toEqual([]);
	});

	it("adds the comment production lacks, and says so", () => {
		// The SQL without its `--` lines: a commented-out statement sets nothing.
		expect(commentDefects(code(RAW))).toEqual([]);
		// No earlier file comments on this signature: production has none.
		expect(
			MIGRATION_TEXTS.filter(
				([file, text]) =>
					VERSION !== undefined &&
					file < VERSION &&
					comments(code(text)).length > 0,
			).map(([file]) => file),
		).toEqual([]);
		expect(RAW.replace(/\n--\s?/g, " ")).toContain(
			"Production has no comment on the function: THIS FILE ADDS ONE",
		);
	});

	it("is pure ASCII", () => {
		expect(nonAscii(RAW)).toEqual([]);
		expect(nonAscii(RAW_ROLLBACK)).toEqual([]);
	});
});

describe("rollback: production's body, grants and no comment", () => {
	it("restores the body production runs, byte for byte", () => {
		expect(rollbackBodyDefects(RAW_ROLLBACK)).toEqual([]);
	});

	it("restores the grants and drops nothing", () => {
		expect(aclDefects(code(RAW_ROLLBACK))).toEqual([]);
	});

	it("sets the comment back to null", () => {
		expect(rollbackCommentDefects(code(RAW_ROLLBACK))).toEqual([]);
	});
});

describe("negative controls: each check fails on its planted defect", () => {
	it("the live body fails the swap and the rule (it is what the rollback holds)", () => {
		expect(swapDefects(BEFORE, BEFORE)).toEqual([
			`line ${BEFORE.indexOf(SWAPS[0][0])}: ${JSON.stringify(SWAPS[0][0])}, not ${JSON.stringify(SWAPS[0][1])}`,
		]);
		expect(rollingStarts(BEFORE)).toEqual([SWAPS[0][0]]);
		expect(ruleDefects(BEFORE)).toEqual([
			"0 month-end end tests",
			"an overlap end test (the month's first day)",
		]);
	});

	it("reports a body one line off the swapped live body", () => {
		const line = "TO_CHAR(m.month_date, 'YYYY-MM') AS month,";
		const planted = AFTER.map((each) =>
			each === line ? "TO_CHAR(m.month_date, 'YYYY-MM-DD') AS month," : each,
		);
		expect(swapDefects(planted, BEFORE)).toEqual([
			`line ${AFTER.indexOf(line)}: "TO_CHAR(m.month_date, 'YYYY-MM-DD') AS month,", not ${JSON.stringify(line)}`,
		]);
	});

	it("reports the lease counted on the month's first day again", () => {
		const planted = AFTER.map((each) =>
			each === SWAPS[1][1] ? SWAPS[1][0] : each,
		);
		expect(ruleDefects(planted)).toEqual([
			"0 month-end end tests",
			"an overlap end test (the month's first day)",
		]);
	});

	it("reports this month read from the leases, not the stored occupancy", () => {
		const planted = AFTER.filter(
			(each) => each !== "WHEN m.month_offset = 0 THEN us.occupied_units",
		);
		expect(ruleDefects(planted)).toEqual(["0 stored-occupancy months"]);
	});

	it("reports current_date in place of the owner's day", () => {
		const planted = AFTER.map((line) =>
			line.replace(
				"date_trunc('month', v_today)",
				"date_trunc('month', current_date)",
			),
		);
		expect(dayBypasses(planted)).toEqual(["current_date"]);
		expect(rollingStarts(planted)).toEqual([]);
	});

	it("reports a rolling month start without date_trunc", () => {
		const planted = AFTER.map((line) =>
			line.replace("date_trunc('month', v_today) - (gs", "v_today - (gs"),
		);
		expect(rollingStarts(planted)).toHaveLength(1);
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

	it("reports the revoke that leaves service_role's entry (another proacl text)", () => {
		const old = `revoke all on function ${SIGNATURE} from public, anon, authenticated;`;
		expect(aclDefects(code(RAW).replace(REVOKE, old))).toEqual([
			"missing revoke",
			`extra ${old}`,
		]);
	});

	it("reports the grant above the revoke", () => {
		const sql = code(RAW);
		const planted = sql
			.replace(` ${GRANT}`, "")
			.replace(REVOKE, `${GRANT} ${REVOKE}`);
		expect(planted).not.toBe(sql);
		expect(aclDefects(planted)).toEqual(["grant before revoke"]);
	});

	it("reports a header without SECURITY DEFINER", () => {
		const planted = RAW.replace("security definer\n", "");
		expect(planted).not.toBe(RAW);
		expect(headerDefects(planted)).toEqual([
			`header ${JSON.stringify(HEADER.replace(" security definer", ""))}`,
		]);
	});

	it("reports a comment without the rule, and a second comment", () => {
		const planted = code(RAW).replace(
			"calendar months of the owner''s day",
			"months",
		);
		expect(planted).not.toBe(code(RAW));
		expect(commentDefects(planted)).toEqual(['no "calendar months"']);
		expect(commentDefects(`${code(RAW)} ${NULL_COMMENT}`)).toEqual([
			"2 comments",
		]);
	});

	it("reads no comment from a statement commented out", () => {
		const commented = RAW.replace(
			`comment on function ${SIGNATURE} is\n`,
			`-- comment on function ${SIGNATURE} is\n`,
		);
		expect(commented).not.toBe(RAW);
		expect(commentDefects(code(commented))).toEqual(["0 comments"]);
	});

	it.each([
		["a body comment edited", "-- ONE RULE (see the header):", "-- ONE RULE:"],
		["trailing whitespace", "  RETURN v_result;\n", "  RETURN v_result; \n"],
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

	it("reports a rollback that keeps the migration's comment", () => {
		const planted = code(RAW_ROLLBACK).replace(
			NULL_COMMENT,
			`comment on function ${SIGNATURE} is 'Per-month occupancy trend';`,
		);
		expect(rollbackCommentDefects(planted)).toEqual([
			'comments ["Per-month occupancy trend"]',
		]);
	});

	it("reads a later plain CREATE FUNCTION as the newest definition", () => {
		const planted = [
			...MIGRATION_TEXTS,
			[
				"29991231000000_synthetic.sql",
				`create function public.${FN}(p_owner_id uuid) returns jsonb language sql as $function$ select '[]'::jsonb $function$;`,
			] as const,
		];
		expect(newestCreating(planted, FN)).toBe("29991231000000_synthetic.sql");
	});

	it("reports a character past ASCII", () => {
		expect(nonAscii(RAW.replace("Pure ASCII.", "Pure ASCII…"))).toEqual(["…"]);
	});
});
