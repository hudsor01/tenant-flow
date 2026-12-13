/**
 * Migration M13 of phase 66.4 (`*_storage_cleanup_attempt_cap.sql`, review
 * cycle 8), read as text. The SQL runs only in Postgres (the replay gate,
 * where scripts/migration-replay-expenses.sql drives every case, and the
 * owner-gated apply), so this pins what would do harm if it drifted:
 * - The claim takes only rows with attempts < 10 (and the 5-minute rule),
 *   stamps attempts + 1 and last_attempt_at, and returns final_attempt when
 *   the stamped attempts reached 10: a row at 10 is parked, never claimed
 *   again. It keeps #variable_conflict, SECURITY DEFINER, the empty
 *   search_path and the 22023 p_limit check.
 * - The claim's sweep reads each live-path set as an uncorrelated
 *   `object_path in (select ...)` (a hashed SubPlan), never a correlated
 *   EXISTS, and still drops a path a live document, lease or photo names.
 * - The invoker sends nothing unless a claimable row (attempts < 10) exists,
 *   and is otherwise M11's invoker.
 * - The claim is dropped and created again (its result type changes) with
 *   its comment, its revoke and its grant to service_role; the invoker keeps
 *   no client grant. No other function, table, index or job is created.
 * Planted negatives prove each check reports its defect.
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

const M11 = migration("_storage_cleanup_queue.sql");
const M13 = migration("_storage_cleanup_attempt_cap.sql");

/** The SQL without its `--` comments (they name what it must not do). */
function code(sql: string): string {
	return sql.replace(/--[^\n]*/g, "");
}

const CODE = code(M13);

/** `name`'s CREATE [OR REPLACE] FUNCTION statement, up to the end of its body. */
function functionText(sql: string, name: string): string {
	const start = sql.search(
		new RegExp(`create (or replace )?function public\\.${name}\\(`),
	);
	expect(start).toBeGreaterThanOrEqual(0);
	const end = sql.indexOf("$function$;", start);
	expect(end).toBeGreaterThan(start);
	return sql.slice(start, end + "$function$;".length);
}

/** The function's attributes: everything between its signature and `as`. */
function header(text: string): string {
	return text.slice(0, text.indexOf("as $function$"));
}

/** The function's body: between the two `$function$` markers. */
function body(text: string): string {
	const start = text.indexOf("as $function$") + "as $function$".length;
	return text.slice(start, text.lastIndexOf("$function$;"));
}

/** Every `grant ...;` statement, whitespace collapsed. */
function grants(sql: string): string[] {
	return [...sql.matchAll(/\bgrant [^;]+;/g)].map((m) =>
		m[0].replace(/\s+/g, " "),
	);
}

const CLAIM = "claim_storage_object_deletions(integer)";
const INVOKE = "invoke_storage_cleanup()";

const claim = functionText(CODE, "claim_storage_object_deletions");
const invoke = functionText(CODE, "invoke_storage_cleanup");

describe("M13: what the file creates and replaces", () => {
	it("drops the claim and creates it again, and replaces the invoker, nothing else", () => {
		expect(
			[...CODE.matchAll(/create (or replace )?function public\.(\w+)\(/g)].map(
				(m) => `${m[1] ?? ""}${m[2] ?? ""}`,
			),
		).toEqual([
			"claim_storage_object_deletions",
			"or replace invoke_storage_cleanup",
		]);
		const drop = CODE.indexOf(
			"drop function public.claim_storage_object_deletions(integer);",
		);
		expect(drop).toBeGreaterThan(-1);
		expect(
			CODE.indexOf("create function public.claim_storage_object_deletions("),
		).toBeGreaterThan(drop);
		expect(CODE).not.toMatch(/create (table|index|trigger|policy)\b/i);
		expect(CODE).not.toMatch(/cron\.(un)?schedule/);
		expect(CODE).not.toMatch(/\balter table\b/i);
	});

	it("returns final_attempt as a fourth column", () => {
		expect(claim).toContain(
			"returns table(id bigint, bucket_id text, object_path text, final_attempt boolean)",
		);
		expect(claim).toContain(
			"returning q.id, q.bucket_id, q.object_path, q.attempts >= 10;",
		);
	});

	it("keeps the claim's attributes and its p_limit check", () => {
		const attributes = header(claim);
		expect(attributes).toMatch(/\bvolatile\b/);
		expect(attributes).toMatch(/\bsecurity definer\b/);
		expect(attributes).toMatch(/set search_path to ''/);
		expect(body(claim)).toMatch(/^\n#variable_conflict use_column\n/);
		expect(claim).toMatch(
			/if p_limit is null or p_limit < 1 or p_limit > 1000 then\s+raise exception [^;]+using errcode = '22023';/,
		);
	});

	it("keeps the invoker's attributes", () => {
		const attributes = header(invoke);
		expect(attributes).toMatch(/\bsecurity definer\b/);
		expect(attributes).toMatch(/set search_path to 'public', 'extensions'/);
		expect(attributes).toContain("returns void");
	});
});

describe("M13: the attempt cap", () => {
	it("takes only rows below 10 attempts, by attempts then id, skipping locked and recently attempted ones", () => {
		expect(claim).toMatch(
			/where q\.attempts < 10\s+and \(q\.last_attempt_at is null\s+or q\.last_attempt_at < now\(\) - interval '5 minutes'\)\s+order by q\.attempts, q\.id\s+limit p_limit\s+for update skip locked/,
		);
		expect(claim).toMatch(
			/set attempts = q\.attempts \+ 1,\s+last_attempt_at = now\(\)/,
		);
	});

	it("the invoker returns without a request unless a claimable row exists, before it posts", () => {
		const blank = invoke.indexOf(
			"if v_url is null or btrim(v_url) = '' or v_secret is null or btrim(v_secret) = '' then",
		);
		const claimable = invoke.search(
			/if not exists \(select 1 from public\.storage_object_deletions q\s+where q\.attempts < 10\) then\s+return;/,
		);
		const post = invoke.indexOf("perform net.http_post(");
		expect(blank).toBeGreaterThan(-1);
		expect(claimable).toBeGreaterThan(blank);
		expect(post).toBeGreaterThan(claimable);
	});

	it("reports a claim that takes a parked row", () => {
		const planted = claim.replace(
			"where q.attempts < 10\n      and ",
			"where ",
		);
		expect(planted).not.toMatch(/where q\.attempts < 10/);
	});

	it("reports an invoker that posts for a queue of parked rows", () => {
		const planted = invoke.replace(
			/select 1 from public\.storage_object_deletions q\s+where q\.attempts < 10/,
			"select 1 from public.storage_object_deletions",
		);
		expect(planted).not.toMatch(/where q\.attempts < 10/);
	});

	it("caps the claim and the invoker at the same count, and the comments name it", () => {
		expect(claim.match(/\b10\b/g)).toHaveLength(2);
		expect(invoke.match(/\b10\b/g)).toHaveLength(1);
		expect(M13).toMatch(
			/comment on table public\.storage_object_deletions is\s+'[^']*at attempts = 10 it is parked, never claimed again[^']*set attempts = 0[^']*';/,
		);
		expect(M13).toMatch(
			/comment on function public\.claim_storage_object_deletions\(integer\) is\s+'[^']*attempts < 10[^']*final_attempt[^']*';/,
		);
		expect(M13).toMatch(
			/comment on function public\.invoke_storage_cleanup\(\) is\s+'[^']*no claimable row \(attempts < 10[^']*';/,
		);
	});
});

describe("M13: the sweep reads each live-path set once", () => {
	it.each([
		[
			"tenant-documents",
			"q.object_path in (select d.file_path\n                                from public.documents d\n                                where d.file_path is not null)",
		],
		[
			"tenant-documents",
			"q.object_path in (select l.signed_document_path\n                                   from public.leases l\n                                   where l.signed_document_path is not null)",
		],
		[
			"maintenance-photos",
			"q.object_path in (select ph.storage_path\n                               from public.maintenance_request_photos ph\n                               where ph.storage_path is not null)",
		],
	])(
		"drops a %s path a live row names, by an uncorrelated IN",
		(bucket, live) => {
			expect(claim).toContain(live);
			expect(claim).toContain(`q.bucket_id = '${bucket}'`);
		},
	);

	it("sweeps before it claims, and correlates no subquery with the queue", () => {
		const drop = claim.indexOf("delete from public.storage_object_deletions q");
		const take = claim.indexOf("return query");
		expect(drop).toBeGreaterThan(-1);
		expect(take).toBeGreaterThan(drop);
		const sweep = claim.slice(drop, take);
		expect(sweep).not.toMatch(/\bexists\b/i);
		// Inside each subquery, nothing names the outer row.
		for (const sub of sweep.matchAll(/\(select [^()]+\)/g)) {
			expect(sub[0]).not.toContain("q.");
		}
		expect([...sweep.matchAll(/\(select [^()]+\)/g)]).toHaveLength(3);
	});

	it("reports M11's correlated EXISTS sweep", () => {
		const m11Claim = functionText(code(M11), "claim_storage_object_deletions");
		const drop = m11Claim.indexOf(
			"delete from public.storage_object_deletions q",
		);
		const sweep = m11Claim.slice(drop, m11Claim.indexOf("return query"));
		expect(sweep).toMatch(/\bexists\b/i);
	});
});

describe("M13: grants, comments and the file", () => {
	it("revokes every client role's EXECUTE on both functions", () => {
		for (const signature of [CLAIM, INVOKE]) {
			expect(CODE).toContain(
				`revoke all on function public.${signature} from public, anon, authenticated;`,
			);
		}
	});

	it("grants EXECUTE on the claim to service_role only, after creating it, and on nothing else", () => {
		expect(grants(CODE)).toEqual([
			`grant execute on function public.${CLAIM} to service_role;`,
		]);
		expect(
			CODE.indexOf(`grant execute on function public.${CLAIM}`),
		).toBeGreaterThan(
			CODE.indexOf("create function public.claim_storage_object_deletions("),
		);
	});

	it("comments the table and both functions", () => {
		expect(CODE).toContain(
			"comment on table public.storage_object_deletions is",
		);
		for (const signature of [CLAIM, INVOKE]) {
			expect(CODE).toContain(`comment on function public.${signature} is`);
		}
	});

	it("reports a grant to authenticated", () => {
		const planted = `${CODE}\ngrant execute on function public.${CLAIM} to authenticated;`;
		expect(grants(planted)).not.toEqual([
			`grant execute on function public.${CLAIM} to service_role;`,
		]);
	});

	it("keeps M11's invoker otherwise: the same reads, the same POST", () => {
		const m11Invoke = functionText(code(M11), "invoke_storage_cleanup");
		const strip = (text: string) =>
			body(text)
				.replace(
					/\n {2}if not exists \(select 1 from public\.storage_object_deletions[^;]*;\n {2}end if;\n/,
					"\n",
				)
				.replace(/\n[ \t]*(?=\n)/g, "");
		expect(strip(invoke)).toBe(strip(m11Invoke));
	});

	it("is pure ASCII and controls no transaction", () => {
		expect([...M13].every((ch) => ch.charCodeAt(0) < 128)).toBe(true);
		expect(CODE).not.toMatch(/^\s*(begin|commit|rollback)\s*;/im);
	});
});
