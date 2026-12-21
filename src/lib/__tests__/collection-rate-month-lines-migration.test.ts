/**
 * Migration `*_collection_rate_month_lines.sql` (fix list P0-2, 2026-12-20),
 * read as text, with its rollback.
 *
 * The Dashboard's collection rate and the Rent Roll share one definition.
 * get_rent_roll gains one total, Collected: what was paid against each of the
 * month's lines, capped at the line's amount, a credit adding nothing. And
 * get_collection_rate reads only the roll's totals: scheduled is the roll's
 * Charged floored at 0, collected the roll's Collected capped at scheduled,
 * the rate round(collected / scheduled * 100, 1) or 0 (so 0 to 100), plus
 * the roll's tracked and untracked lease counts.
 *
 * Both functions were live with the bodies of `*_rent_late_followups.sql`
 * (get_rent_roll) and `*_collection_rate_tracking_month.sql`
 * (get_collection_rate), byte-pinned below by the md5(prosrc) production
 * reported on 2026-12-20. So the new roll is pinned as that body with exactly
 * five lines added, and the rollback as those files' statements. The figures
 * themselves run in the migration-replay gate
 * (scripts/migration-replay-collection-rate.sql). Files are found by version
 * and the exact rest of their name: `*_rent_roll.sql` ends like this file's
 * neighbours would if they were named `*_rent_roll`, so no lookup here or
 * there may match by suffix alone.
 */
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const MIGRATIONS = join(process.cwd(), "supabase/migrations");
const ROLLBACKS = join(MIGRATIONS, "rollbacks");
const NAME = "_collection_rate_month_lines";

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
	const files = texts
		.filter(([, text]) => creates(name).test(code(text)))
		.map(([file]) => file);
	return files.at(-1) ?? "";
}

/** The raw text between the $function$ markers of `name`'s CREATE. */
function rawBody(sql: string, name: string): string {
	const start = sql.search(creates(name));
	expect(start, name).toBeGreaterThanOrEqual(0);
	const open = sql.indexOf("$function$", start);
	const close = sql.indexOf("$function$", open + 1);
	expect(open, name).toBeGreaterThan(start);
	expect(close, name).toBeGreaterThan(open);
	return sql.slice(open + "$function$".length, close);
}

/** The CREATE statement of `name`, from `create` to the closing `$function$;`. */
function definition(sql: string, name: string): string {
	const start = sql.search(creates(name));
	expect(start, name).toBeGreaterThanOrEqual(0);
	const end = sql.indexOf("$function$;", sql.indexOf("$function$", start) + 1);
	expect(end, name).toBeGreaterThan(start);
	return sql.slice(start, end + "$function$;".length);
}

/** The literal of the COMMENT ON FUNCTION statement for `signature`, outside `--` lines. */
function functionComment(sql: string, signature: string): string {
	// Read without its `--` lines: a commented-out statement sets nothing.
	const text = code(sql);
	const marker = `comment on function public.${signature} is`;
	const at = text.indexOf(marker);
	expect(at, signature).toBeGreaterThanOrEqual(0);
	const match = /^\s*'((?:[^']|'')*)';/.exec(text.slice(at + marker.length));
	expect(match, signature).not.toBeNull();
	return match?.[1] ?? "";
}

function md5(text: string): string {
	return createHash("md5").update(text).digest("hex");
}

/** The argument text of every call to `fn`, parentheses balanced. */
function callArgs(sql: string, fn: string): string[] {
	const args: string[] = [];
	for (const match of sql.matchAll(new RegExp(`\\b${fn}\\(`, "gi"))) {
		const start = (match.index ?? 0) + match[0].length;
		let depth = 1;
		let at = start;
		while (at < sql.length && depth > 0) {
			if (sql[at] === "(") depth += 1;
			if (sql[at] === ")") depth -= 1;
			at += 1;
		}
		args.push(sql.slice(start, at - 1));
	}
	return args;
}

/** `text` from `start` up to (not including) `end`. */
function between(text: string, start: string, end: string): string {
	const from = text.indexOf(start);
	const to = text.indexOf(end, from);
	expect(from, start).toBeGreaterThanOrEqual(0);
	expect(to, end).toBeGreaterThan(from);
	return text.slice(from, to);
}

/**
 * `body` with each line of `additions` inserted after the one place its
 * `after` lines stand together.
 */
function withLinesAdded(
	body: string,
	additions: ReadonlyArray<{ after: readonly string[]; line: string }>,
): string {
	let lines = body.split("\n");
	for (const { after, line } of additions) {
		const at = lines.flatMap((_, index) =>
			after.every((anchor, offset) => lines[index + offset] === anchor)
				? [index]
				: [],
		);
		expect(at, after.join(" / ")).toHaveLength(1);
		const insertAt = (at[0] ?? 0) + after.length;
		lines = [...lines.slice(0, insertAt), line, ...lines.slice(insertAt)];
	}
	return lines.join("\n");
}

/** The capped Collected: each month line's payments, at most its amount. */
const CAP =
	"coalesce(sum(least(greatest(coalesce(c.paid, 0), 0), c.amount)) filter (where c.month_line and c.amount > 0), 0)";

/** The five lines the roll gains, each after its anchor in the live body. */
const ROLL_ADDITIONS = [
	{
		after: [
			"           coalesce(sum(c.paid) filter (where c.month_line), 0) as received,",
		],
		line: `           ${CAP} as collected,`,
	},
	{ after: ["           lf.received,"], line: "           lf.collected," },
	{
		// The vacant branch: after its start_date, charged and received nulls.
		after: [
			"           null::date,",
			"           null::numeric,",
			"           null::numeric,",
		],
		line: "           null::numeric,",
	},
	{
		after: [
			"    select sum(r.charged) filter (where r.tracked) as charged,",
			"           sum(r.received) filter (where r.tracked) as received,",
		],
		line: "           sum(r.collected) filter (where r.tracked) as collected,",
	},
	{
		after: ["             'received', round(tt.received, 2),"],
		line: "             'collected', round(tt.collected, 2),",
	},
] as const;

const ROLL_SIGNATURE = "get_rent_roll(date, date)";
const RATE_SIGNATURE = "get_collection_rate(uuid, date, date)";
const ROLL_REVOKE = `revoke all on function public.${ROLL_SIGNATURE} from public, anon, authenticated;`;
const ROLL_GRANT = `grant execute on function public.${ROLL_SIGNATURE} to authenticated;`;
const RATE_DROP = `drop function if exists public.${RATE_SIGNATURE};`;
const RATE_REVOKE = `revoke all on function public.${RATE_SIGNATURE} from public, anon, authenticated, service_role;`;
const RATE_GRANT = `grant execute on function public.${RATE_SIGNATURE} to authenticated;`;
const RATE_HEADER =
	"create function public.get_collection_rate(p_user_id uuid, p_month date default null, p_today date default current_date) returns TABLE(scheduled numeric, collected numeric, rate numeric, tracked_leases integer, untracked_leases integer) language plpgsql stable security definer set search_path to 'public' as $function$";
const OLD_RATE_HEADER =
	"create function public.get_collection_rate(p_user_id uuid, p_month date default null, p_today date default current_date) returns TABLE(scheduled numeric, collected numeric, rate numeric) language plpgsql stable security definer set search_path to 'public' as $function$";
const NULL_SAFE_GUARD =
	"if p_user_id is distinct from (select auth.uid()) then raise exception 'Access denied' using errcode = '42501'; end if;";
const RATE_STATEMENTS = [
	"v_today date := public.owner_local_day(p_today);",
	"v_pct constant numeric := 100;",
	"p_month := coalesce(p_month, date_trunc('month', v_today)::date);",
	"v_totals := public.get_rent_roll(p_month, p_today) -> 'totals';",
	"v_due := greatest(coalesce((v_totals ->> 'charged')::numeric, 0), 0);",
	"v_paid := least(coalesce((v_totals ->> 'collected')::numeric, 0), v_due);",
	"return query select v_due, v_paid, case when v_due > 0 then round(v_paid / v_due * v_pct, 1) else 0 end, (v_totals ->> 'tracked_leases')::integer, (v_totals ->> 'untracked_leases')::integer;",
];
const ADDED_COMMENT_SENTENCE =
	"Totals also carry Collected, the figure get_collection_rate reads: paid against each of the month''s lines, capped at the line''s amount, a credit adding nothing (P0-2). ";
const COMMENT_ANCHOR = "p_today bounded by owner_local_day (66.3.1 DATE-01).";

/** production's md5(prosrc), read on 2026-12-20. */
const LIVE_ROLL_MD5 = "12ce726693e619ea4fb2ca0b0a495a58";
const LIVE_RATE_MD5 = "780c1c70661f7cc2a7e90aac908d9ca8";

/* Finders: each returns the defects it sees; the negative controls plant one. */

/** lease_figures must define Collected once, as the capped sum. */
function collectedDefects(roll: string): string[] {
	const figures = between(roll, "lease_figures as (", "roll_rows as (");
	const defined = figures.split(" as collected,").length - 1;
	if (defined !== 1)
		return [`lease_figures defines collected ${defined} times`];
	return figures.includes(`${CAP} as collected,`)
		? []
		: ["collected is not capped at each line's amount"];
}

/**
 * The totals' Collected must never be coalesced (null with no tracked lease).
 * The totals object sits inside the roll's outer object, so a coalesce is
 * seen once per enclosing call; each distinct one is reported once.
 */
function coalescedCollected(roll: string): string[] {
	return [
		...new Set(
			callArgs(roll, "jsonb_build_object").flatMap((object) =>
				callArgs(object, "coalesce").filter((arg) => /\bcollected\b/.test(arg)),
			),
		),
	];
}

/** The guard must refuse a null caller: `is distinct from`, never `!=`. */
function guardDefects(body: string): string[] {
	const defects: string[] = [];
	if (!body.includes(NULL_SAFE_GUARD)) defects.push("no null-safe guard");
	if (/!=|<>/.test(body)) defects.push("a != comparison");
	return defects;
}

/** Any read of a table: get_collection_rate reads only through the roll. */
function tableReads(body: string): string[] {
	const names = (body.match(/\bpublic\.[a-z_]+/g) ?? []).filter(
		(name) =>
			name !== "public.owner_local_day" && name !== "public.get_rent_roll",
	);
	const clauses = body.match(/\b(?:from|join)\s+[a-z_.]+/gi) ?? [];
	return [...names, ...clauses];
}

/** Drop, create, revoke, grant, in that order, and no other grant. */
function rateAclDefects(sql: string): string[] {
	const defects: string[] = [];
	const drop = sql.indexOf(RATE_DROP);
	const create = sql.indexOf(RATE_HEADER.slice(0, 44));
	const revoke = sql.indexOf(RATE_REVOKE);
	const grant = sql.indexOf(RATE_GRANT);
	if (drop < 0) defects.push("missing drop");
	if (create < 0) defects.push("missing create");
	if (revoke < 0) defects.push("missing revoke");
	if (grant < 0) defects.push("missing grant");
	if (drop >= 0 && create >= 0 && create < drop) {
		defects.push("create before drop");
	}
	if (create >= 0 && revoke >= 0 && revoke < create) {
		defects.push("revoke before create");
	}
	if (revoke >= 0 && grant >= 0 && grant < revoke) {
		defects.push("grant before revoke");
	}
	defects.push(
		...(sql.match(/\bgrant\b[^;]*\bget_collection_rate\b[^;]*;/gi) ?? [])
			.filter((statement) => statement !== RATE_GRANT)
			.map((statement) => `extra ${statement}`),
	);
	return defects;
}

/** Every character past 7-bit ASCII (MCP apply_migration decodes escapes). */
function nonAscii(raw: string): string[] {
	return [...raw].filter((char) => char.charCodeAt(0) > 127);
}

const RAW = readByName(MIGRATIONS, `${NAME}.sql`);
const RAW_ROLLBACK = readByName(ROLLBACKS, `${NAME}.rollback.sql`);
const SQL = code(RAW);
const RAW_FOLLOWUPS = readByName(MIGRATIONS, "_rent_late_followups.sql");
const RAW_TRACKING = readByName(
	MIGRATIONS,
	"_collection_rate_tracking_month.sql",
);
const ROLL = definition(SQL, "get_rent_roll");
const RATE = definition(SQL, "get_collection_rate");
const RATE_BODY = code(rawBody(RAW, "get_collection_rate"));
const LIVE_ROLL_BODY = rawBody(RAW_FOLLOWUPS, "get_rent_roll");
const LIVE_RATE_BODY = rawBody(RAW_TRACKING, "get_collection_rate");

describe("the newest definitions", () => {
	it("this file creates both functions last, whichever verb creates them", () => {
		for (const name of ["get_rent_roll", "get_collection_rate"]) {
			const newest = newestCreating(MIGRATION_TEXTS, name);
			expect(/^\d{14}_/.test(newest) && newest.slice(14), name).toBe(
				`${NAME}.sql`,
			);
		}
	});

	it("starts from production's bodies (md5(prosrc), 2026-12-20)", () => {
		expect(md5(LIVE_ROLL_BODY)).toBe(LIVE_ROLL_MD5);
		expect(md5(LIVE_RATE_BODY)).toBe(LIVE_RATE_MD5);
	});
});

describe("get_rent_roll: one total more, nothing else", () => {
	it("is the live body with exactly the five lines added at their anchors", () => {
		expect(rawBody(RAW, "get_rent_roll")).toBe(
			withLinesAdded(LIVE_ROLL_BODY, ROLL_ADDITIONS),
		);
	});

	it("keeps the live header, so CREATE OR REPLACE keeps its ACL", () => {
		const header = (sql: string) =>
			code(sql).slice(0, code(sql).indexOf("$function$") + "$function$".length);
		expect(header(definition(RAW, "get_rent_roll"))).toBe(
			header(definition(RAW_FOLLOWUPS, "get_rent_roll")),
		);
		expect(ROLL).toMatch(
			/^create or replace function public\.get_rent_roll\(p_month date, p_today date default current_date\) returns jsonb language plpgsql stable security definer set search_path to 'public' as \$function\$ /,
		);
	});

	it("caps Collected at each line's amount and reads receipts only through c.paid", () => {
		expect(collectedDefects(ROLL)).toEqual([]);
		for (const { line } of ROLL_ADDITIONS) {
			expect(line, line).not.toMatch(/\brr\.|rent_receipts|receipt/);
		}
		const names = (sql: string) =>
			new Set(sql.match(/\bpublic\.[a-z_]+\b/g) ?? []);
		expect(names(ROLL)).toEqual(
			names(definition(code(RAW_FOLLOWUPS), "get_rent_roll")),
		);
	});

	it("sums Collected over tracked rows and leaves it null, never 0, with none", () => {
		expect(ROLL).toContain(
			"sum(r.collected) filter (where r.tracked) as collected,",
		);
		expect(ROLL).toContain("'collected', round(tt.collected, 2),");
		expect(coalescedCollected(ROLL)).toEqual([]);
	});

	it("restates the live revoke and grant, and no other grant", () => {
		expect(SQL).toContain(ROLL_REVOKE);
		expect(SQL).toContain(ROLL_GRANT);
		expect(SQL.indexOf(ROLL_GRANT)).toBeGreaterThan(SQL.indexOf(ROLL_REVOKE));
		expect(
			(SQL.match(/\bgrant\b[^;]*\bget_rent_roll\b[^;]*;/gi) ?? []).filter(
				(statement) => statement !== ROLL_GRANT,
			),
		).toEqual([]);
	});

	it("restates the live comment with the one sentence about Collected", () => {
		const live = functionComment(RAW_FOLLOWUPS, ROLL_SIGNATURE);
		const at = live.indexOf(COMMENT_ANCHOR);
		expect(at).toBeGreaterThan(0);
		expect(functionComment(RAW, ROLL_SIGNATURE)).toBe(
			`${live.slice(0, at)}${ADDED_COMMENT_SENTENCE}${live.slice(at)}`,
		);
	});
});

describe("get_collection_rate: a reader of the roll's totals", () => {
	it("keeps production's arguments, STABLE, SECURITY DEFINER and path, with two counts more", () => {
		expect(
			RATE.slice(0, RATE.indexOf("$function$") + "$function$".length),
		).toBe(RATE_HEADER);
	});

	it("refuses another owner and a caller with no user (null-safe)", () => {
		expect(guardDefects(RATE_BODY)).toEqual([]);
	});

	it("reads no table itself: only owner_local_day and the roll", () => {
		expect(tableReads(RATE_BODY)).toEqual([]);
		expect(new Set(RATE_BODY.match(/\bpublic\.[a-z_]+/g))).toEqual(
			new Set(["public.owner_local_day", "public.get_rent_roll"]),
		);
	});

	it("floors scheduled at 0, caps collected at scheduled and keeps the rate in 0 to 100", () => {
		for (const statement of RATE_STATEMENTS) {
			expect(RATE_BODY, statement).toContain(statement);
		}
	});

	it("is dropped, created, revoked from every role and granted to authenticated only", () => {
		expect(rateAclDefects(SQL)).toEqual([]);
	});

	it("documents the definition and its 0 to 100 range", () => {
		const comment = functionComment(RAW, RATE_SIGNATURE);
		expect(comment).toContain("from 0 to 100");
		expect(comment).toContain("reads no table itself");
		expect(comment).toContain("capped at the line''s amount");
		expect(comment).toContain("authenticated-executable");
		expect(comment).not.toContain("can exceed 100");
	});
});

describe("the file", () => {
	it("is pure ASCII", () => {
		expect(nonAscii(RAW)).toEqual([]);
		expect(nonAscii(RAW_ROLLBACK)).toEqual([]);
	});

	it("records the reversed 2026-12-13 decision, the pre-apply checks and the rollback order", () => {
		const prose = RAW.replace(/\n--\s?/g, " ");
		expect(prose).toContain("A DECISION THIS REVERSES. 20261213164542");
		expect(prose).toContain("The fix for that month is P1-10");
		expect(prose).toContain("Revert and deploy the frontend first");
		expect(prose).toContain("{postgres=X/postgres,authenticated=X/postgres}");
		expect(RAW).toContain(LIVE_ROLL_MD5);
		expect(RAW).toContain(LIVE_RATE_MD5);
	});
});

describe("rollback: production's statements, byte for byte", () => {
	const ROLLBACK = code(RAW_ROLLBACK);

	it("drops the five-column function before it creates production's three-column one", () => {
		expect(ROLLBACK.indexOf(RATE_DROP)).toBeGreaterThanOrEqual(0);
		expect(ROLLBACK.indexOf(OLD_RATE_HEADER)).toBeGreaterThan(
			ROLLBACK.indexOf(RATE_DROP),
		);
		expect(ROLLBACK).not.toContain("tracked_leases integer");
	});

	it("restores get_collection_rate's body, ACL and comment", () => {
		expect(md5(rawBody(RAW_ROLLBACK, "get_collection_rate"))).toBe(
			LIVE_RATE_MD5,
		);
		// Drop, create, then revoke and grant: a revoke and grant above the
		// drop would act on the function it drops, and the one created after
		// it would keep PUBLIC's EXECUTE.
		expect(rateAclDefects(ROLLBACK)).toEqual([]);
		expect(functionComment(RAW_ROLLBACK, RATE_SIGNATURE)).toBe(
			functionComment(RAW_TRACKING, RATE_SIGNATURE),
		);
	});

	it("restores get_rent_roll's statements, the live file's text", () => {
		const live = between(
			RAW_FOLLOWUPS,
			"create or replace function public.get_rent_roll(",
			"authenticated-executable.';",
		);
		expect(RAW_ROLLBACK).toContain(`${live}authenticated-executable.';`);
		expect(md5(rawBody(RAW_ROLLBACK, "get_rent_roll"))).toBe(LIVE_ROLL_MD5);
	});
});

describe("negative controls: each finder reports its planted defect", () => {
	it("reports Received in place of the capped Collected", () => {
		const planted = ROLL.replace(
			`${CAP} as collected,`,
			"coalesce(sum(c.paid) filter (where c.month_line), 0) as collected,",
		);
		expect(collectedDefects(planted)).toEqual([
			"collected is not capped at each line's amount",
		]);
	});

	it("reports a coalesced total Collected", () => {
		const planted = ROLL.replace(
			"'collected', round(tt.collected, 2),",
			"'collected', coalesce(round(tt.collected, 2), 0),",
		);
		expect(coalescedCollected(planted)).toEqual(["round(tt.collected, 2), 0"]);
	});

	it("reports a guard that lets a null caller through", () => {
		const planted = RATE_BODY.replace(
			"if p_user_id is distinct from (select auth.uid()) then",
			"if p_user_id != (select auth.uid()) then",
		);
		expect(guardDefects(planted)).toEqual([
			"no null-safe guard",
			"a != comparison",
		]);
	});

	it("reports a table read inside get_collection_rate", () => {
		const planted = RATE_BODY.replace(
			"return query select v_due,",
			"perform 1 from public.rent_receipts rr; return query select v_due,",
		);
		expect(tableReads(planted)).toEqual([
			"public.rent_receipts",
			"from public.rent_receipts",
		]);
	});

	it("reports a missing revoke", () => {
		expect(rateAclDefects(SQL.replace(RATE_REVOKE, ""))).toEqual([
			"missing revoke",
		]);
	});

	it("reports a grant to anon", () => {
		const planted = `${SQL} grant execute on function public.${RATE_SIGNATURE} to anon;`;
		expect(rateAclDefects(planted)).toEqual([
			`extra grant execute on function public.${RATE_SIGNATURE} to anon;`,
		]);
	});

	it("reports the drop after the create", () => {
		const planted = `${SQL.replace(RATE_DROP, "")} ${RATE_DROP}`;
		expect(rateAclDefects(planted)).toEqual(["create before drop"]);
	});

	it("reports a rollback whose revoke and grant sit above its drop", () => {
		const rollback = code(RAW_ROLLBACK);
		const planted = rollback
			.replace(` ${RATE_REVOKE}`, "")
			.replace(` ${RATE_GRANT}`, "")
			.replace(RATE_DROP, `${RATE_REVOKE} ${RATE_GRANT} ${RATE_DROP}`);
		expect(planted).not.toBe(rollback);
		expect(planted.split(RATE_REVOKE)).toHaveLength(2);
		expect(rateAclDefects(planted)).toEqual(["revoke before create"]);
	});

	it("reports a character past ASCII", () => {
		expect(nonAscii(RAW.replace("divided two figures", "÷"))).toEqual(["÷"]);
	});

	it("reads a later plain CREATE FUNCTION as the newest definition", () => {
		const planted = [
			...MIGRATION_TEXTS,
			[
				"29991231000000_synthetic.sql",
				"create function public.get_collection_rate(p_user_id uuid) returns void language sql as $function$ select $function$;",
			] as const,
		];
		expect(newestCreating(planted, "get_collection_rate")).toBe(
			"29991231000000_synthetic.sql",
		);
	});
});
