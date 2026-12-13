/**
 * Migration M14 of phase 66.4 (`*_storage_cleanup_parking.sql`, review
 * cycle 9), read as text. The SQL runs only in Postgres (the replay gate,
 * where scripts/migration-replay-expenses.sql drives every case, and the
 * owner-gated apply), so this pins what would do harm if it drifted:
 * - Parking is the settle's: the settle parks a p_failed row with attempts
 *   >= 10 not parked yet (parked_at = now()) and returns how many it parked;
 *   the claim takes only rows with parked_at NULL, never caps attempts and
 *   returns three columns again (no final_attempt); the invoker sends nothing
 *   unless an unparked row exists.
 * - The queue records the object's owner (object_owner) and the claim's
 *   sweep keeps a queued path only for a live row of that owner (documents,
 *   leases, a photo's request), any live row when the owner is unknown, and
 *   a live documents row with no owner. Each live set is bounded by the
 *   queue (a materialized CTE) and tested by an uncorrelated IN.
 * - The two enqueue functions are M11's bodies with only the owner computed
 *   for every actor and stored (blank as NULL).
 * - claim and settle are dropped and created again with their comments,
 *   revokes and grants to service_role; the enqueue functions and the
 *   invoker keep no client grant. Two columns are added and the rows M13
 *   parked stay parked. No table, index, trigger, policy or job is created.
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
const M14 = migration("_storage_cleanup_parking.sql");

/** The SQL without its `--` comments (they name what it must not do). */
function code(sql: string): string {
	return sql.replace(/--[^\n]*/g, "");
}

const CODE = code(M14);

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

/** Whitespace collapsed to single spaces. */
function flat(text: string): string {
	return text.replace(/\s+/g, " ").trim();
}

const DOCUMENT_ENQUEUE = "enqueue_deleted_document_files()";
const PHOTO_ENQUEUE = "enqueue_deleted_maintenance_photo_files()";
const CLAIM = "claim_storage_object_deletions(integer)";
const SETTLE = "settle_storage_object_deletions(bigint[], bigint[], text)";
const INVOKE = "invoke_storage_cleanup()";
const ALL_FUNCTIONS = [DOCUMENT_ENQUEUE, PHOTO_ENQUEUE, CLAIM, SETTLE, INVOKE];

const documentEnqueue = functionText(CODE, "enqueue_deleted_document_files");
const photoEnqueue = functionText(
	CODE,
	"enqueue_deleted_maintenance_photo_files",
);
const claim = functionText(CODE, "claim_storage_object_deletions");
const settle = functionText(CODE, "settle_storage_object_deletions");
const invoke = functionText(CODE, "invoke_storage_cleanup");

/** The claim's sweep: from its CTEs to the claim proper. */
function sweepOf(claimText: string): string {
	const start = claimText.indexOf("with queued as materialized (");
	const end = claimText.indexOf("return query");
	expect(start).toBeGreaterThan(-1);
	expect(end).toBeGreaterThan(start);
	return claimText.slice(start, end);
}

/** The sweep's DELETE: after its CTEs. */
function deleteOf(sweep: string): string {
	const start = sweep.indexOf("delete from public.storage_object_deletions q");
	expect(start).toBeGreaterThan(-1);
	return sweep.slice(start);
}

const sweep = sweepOf(claim);

describe("M14: what the file creates and replaces", () => {
	it("replaces both enqueue functions, drops and creates claim and settle, and replaces the invoker, nothing else", () => {
		expect(
			[...CODE.matchAll(/create (or replace )?function public\.(\w+)\(/g)].map(
				(m) => `${m[1] ?? ""}${m[2] ?? ""}`,
			),
		).toEqual([
			"or replace enqueue_deleted_document_files",
			"or replace enqueue_deleted_maintenance_photo_files",
			"claim_storage_object_deletions",
			"settle_storage_object_deletions",
			"or replace invoke_storage_cleanup",
		]);
		for (const [drop, create] of [
			[
				"drop function public.claim_storage_object_deletions(integer);",
				"create function public.claim_storage_object_deletions(",
			],
			[
				"drop function public.settle_storage_object_deletions(bigint[], bigint[], text);",
				"create function public.settle_storage_object_deletions(",
			],
		] as const) {
			const at = CODE.indexOf(drop);
			expect(at, drop).toBeGreaterThan(-1);
			expect(CODE.indexOf(create)).toBeGreaterThan(at);
		}
		expect(CODE.match(/\bdrop function\b/g)).toHaveLength(2);
		expect(CODE).not.toMatch(/create (table|index|trigger|policy)\b/i);
		expect(CODE).not.toMatch(/cron\.(un)?schedule/);
	});

	it("adds parked_at and object_owner, nullable with no default, and nothing else to the table", () => {
		expect(flat(CODE)).toContain(
			"alter table public.storage_object_deletions add column parked_at timestamptz, add column object_owner text;",
		);
		expect(CODE.match(/\balter table\b/gi)).toHaveLength(1);
		expect(CODE).not.toMatch(/\bdefault\b/i);
	});

	it("keeps the rows M13 parked parked: attempts >= 10 reads parked_at = now()", () => {
		expect(flat(CODE)).toContain(
			"update public.storage_object_deletions q set parked_at = now() where q.attempts >= 10 and q.parked_at is null;",
		);
		expect(
			CODE.indexOf("update public.storage_object_deletions q\nset parked_at"),
		).toBeGreaterThan(CODE.indexOf("add column parked_at timestamptz,"));
	});

	it("keeps every function's attributes", () => {
		for (const text of [documentEnqueue, photoEnqueue, claim, settle]) {
			const attributes = header(text);
			expect(attributes).toMatch(/\bsecurity definer\b/);
			expect(attributes).toMatch(/set search_path to ''/);
		}
		for (const text of [claim, settle]) {
			expect(header(text)).toMatch(/\bvolatile\b/);
		}
		expect(header(documentEnqueue)).toContain("returns trigger");
		expect(header(photoEnqueue)).toContain("returns trigger");
		expect(header(invoke)).toMatch(/\bsecurity definer\b/);
		expect(header(invoke)).toMatch(/set search_path to 'public', 'extensions'/);
		expect(header(invoke)).toContain("returns void");
	});
});

describe("M14: parking is the settle's", () => {
	it("returns the claim's three columns again, with no final_attempt", () => {
		expect(claim).toContain(
			"returns table(id bigint, bucket_id text, object_path text)",
		);
		expect(claim).toContain("returning q.id, q.bucket_id, q.object_path;");
		expect(CODE).not.toContain("final_attempt");
	});

	it("claims only unparked rows, by attempts then id, skipping locked and recently attempted ones, and caps no attempt", () => {
		expect(claim).toMatch(
			/where q\.parked_at is null\s+and \(q\.last_attempt_at is null\s+or q\.last_attempt_at < now\(\) - interval '5 minutes'\)\s+order by q\.attempts, q\.id\s+limit p_limit\s+for update skip locked/,
		);
		expect(claim).toMatch(
			/set attempts = q\.attempts \+ 1,\s+last_attempt_at = now\(\)/,
		);
		expect(claim).not.toMatch(/\b10\b/);
		expect(claim).toMatch(/^[\s\S]*#variable_conflict use_column\n/);
		expect(claim).toMatch(
			/if p_limit is null or p_limit < 1 or p_limit > 1000 then\s+raise exception [^;]+using errcode = '22023';/,
		);
	});

	it("settles: deletes the done rows, records the error on the failed ones, then parks the failed ones at 10 attempts or more, once, and returns that count", () => {
		expect(settle).toMatch(
			/create function public\.settle_storage_object_deletions\(\s*p_done bigint\[\],\s*p_failed bigint\[\],\s*p_error text\s*\)\s*returns integer/,
		);
		const text = flat(body(settle));
		const done = text.indexOf(
			"delete from public.storage_object_deletions q where q.id = any(coalesce(p_done, '{}'::bigint[]));",
		);
		const error = text.indexOf(
			"update public.storage_object_deletions q set last_error = left(coalesce(nullif(btrim(p_error), ''), 'storage remove failed'), 500) where q.id = any(coalesce(p_failed, '{}'::bigint[]));",
		);
		const park = text.indexOf(
			"update public.storage_object_deletions q set parked_at = now() where q.id = any(coalesce(p_failed, '{}'::bigint[])) and q.attempts >= 10 and q.parked_at is null; get diagnostics v_parked = row_count; return v_parked;",
		);
		expect(done).toBeGreaterThan(-1);
		expect(error).toBeGreaterThan(done);
		expect(park).toBeGreaterThan(error);
		expect(settle.match(/\b10\b/g)).toHaveLength(1);
	});

	it("keeps M11's settle otherwise: the same delete and the same error", () => {
		const m11Settle = flat(
			body(functionText(code(M11), "settle_storage_object_deletions")),
		);
		const text = flat(body(settle));
		for (const statement of m11Settle
			.split(";")
			.map((part) => part.trim())
			.filter(
				(part) => part.startsWith("delete") || part.startsWith("update"),
			)) {
			expect(text).toContain(`${statement};`);
		}
	});

	it("the invoker returns without a request unless an unparked row exists, and is otherwise M13's", () => {
		const blank = invoke.indexOf(
			"if v_url is null or btrim(v_url) = '' or v_secret is null or btrim(v_secret) = '' then",
		);
		const unparked = invoke.search(
			/if not exists \(select 1 from public\.storage_object_deletions q\s+where q\.parked_at is null\) then\s+return;/,
		);
		const post = invoke.indexOf("perform net.http_post(");
		expect(blank).toBeGreaterThan(-1);
		expect(unparked).toBeGreaterThan(blank);
		expect(post).toBeGreaterThan(unparked);
		const m13Invoke = functionText(code(M13), "invoke_storage_cleanup");
		const strip = (text: string) =>
			body(text)
				.replace(
					/\n {2}if not exists \(select 1 from public\.storage_object_deletions[^;]*;\n {2}end if;\n/,
					"\n",
				)
				.replace(/\n[ \t]*(?=\n)/g, "");
		expect(strip(invoke)).toBe(strip(m13Invoke));
	});

	it("reports a claim that parks at claim time or skips the parked check", () => {
		const capped = claim.replace(
			"where q.parked_at is null\n      and ",
			"where q.attempts < 10\n      and ",
		);
		expect(capped).not.toMatch(/where q\.parked_at is null\s+and/);
		expect(capped).toMatch(/\b10\b/);
	});

	it("reports a settle that never parks", () => {
		const planted = settle.replace(
			/\n {2}update public\.storage_object_deletions q\n {2}set parked_at = now\(\)[^;]*;/,
			"",
		);
		expect(planted).not.toBe(settle);
		expect(flat(body(planted))).not.toContain("set parked_at = now()");
	});

	it("reports an invoker that posts for a queue of parked rows", () => {
		const planted = invoke.replace(
			/select 1 from public\.storage_object_deletions q\s+where q\.parked_at is null/,
			"select 1 from public.storage_object_deletions",
		);
		expect(planted).not.toMatch(/where q\.parked_at is null/);
	});
});

describe("M14: the sweep keeps a path only for its owner's live row", () => {
	it.each([
		[
			"live_documents",
			"select d.file_path as object_path, d.owner_user_id::text as owner from public.documents d where d.file_path in (select k.object_path from queued k where k.bucket_id = 'tenant-documents')",
		],
		[
			"live_leases",
			"select l.signed_document_path as object_path, l.owner_user_id::text as owner from public.leases l where l.signed_document_path in (select k.object_path from queued k where k.bucket_id = 'tenant-documents')",
		],
		[
			"live_photos",
			"select ph.storage_path as object_path, mr.owner_user_id::text as owner from public.maintenance_request_photos ph join public.maintenance_requests mr on mr.id = ph.maintenance_request_id where ph.storage_path in (select k.object_path from queued k where k.bucket_id = 'maintenance-photos')",
		],
	])(
		"reads %s once, with its owner, for the queued paths of its bucket only",
		(name, select) => {
			expect(flat(sweep)).toContain(`${name} as materialized ( ${select} )`);
		},
	);

	it("reads the queue's paths once", () => {
		expect(flat(sweep)).toContain(
			"with queued as materialized ( select k.bucket_id, k.object_path from public.storage_object_deletions k ),",
		);
	});

	it.each([
		[
			"a document of the queued owner",
			"(q.object_path, q.object_owner) in (select ld.object_path, ld.owner from live_documents ld)",
		],
		[
			"a lease of the queued owner",
			"(q.object_path, q.object_owner) in (select ll.object_path, ll.owner from live_leases ll)",
		],
		[
			"a photo on a request of the queued owner",
			"(q.object_path, q.object_owner) in (select lp.object_path, lp.owner from live_photos lp)",
		],
		[
			"a server-written document (no owner)",
			"q.object_path in (select ld.object_path from live_documents ld where ld.owner is null)",
		],
		[
			"any document or lease, for a queued path of unknown owner",
			"(q.object_owner is null and (q.object_path in (select ld.object_path from live_documents ld) or q.object_path in (select ll.object_path from live_leases ll)))",
		],
		[
			"any photo, for a queued path of unknown owner",
			"(q.object_owner is null and q.object_path in (select lp.object_path from live_photos lp))",
		],
	])("drops a queued path %s names", (_case, predicate) => {
		expect(flat(deleteOf(sweep))).toContain(predicate);
	});

	it("tests a path by its owner only through the pair sets: no path-only set over owned rows", () => {
		const del = flat(deleteOf(sweep));
		// The only path-only tests are under `q.object_owner is null` or over
		// rows with no owner.
		const pathOnly = [
			...del.matchAll(
				/q\.object_path in \(select (\w+)\.object_path from (\w+) \1( where \1\.owner is null)?\)/g,
			),
		];
		expect(pathOnly).toHaveLength(4);
		const unknownOwner = [
			...del.matchAll(/q\.object_owner is null and \(?q\.object_path in/g),
		];
		const ownerless = pathOnly.filter((m) => m[3] !== undefined);
		expect(unknownOwner).toHaveLength(2);
		expect(ownerless).toHaveLength(1);
	});

	it("sweeps before it claims, and correlates no subquery with the queue row", () => {
		const del = deleteOf(sweep);
		expect(del).not.toMatch(/\bexists\b/i);
		const subqueries = [...del.matchAll(/\(select [^()]+\)/g)];
		expect(subqueries).toHaveLength(7);
		for (const sub of subqueries) {
			expect(sub[0]).not.toContain("q.");
		}
		// The CTEs read the queue through `queued` only, never the row.
		expect(sweep.slice(0, sweep.indexOf("delete from"))).not.toMatch(/\bq\./);
	});

	it("reports a sweep that drops a path for any owner's live row", () => {
		const planted = deleteOf(sweep).replace(
			"(q.object_path, q.object_owner) in (select ld.object_path, ld.owner\n                                                     from live_documents ld)",
			"q.object_path in (select ld.object_path from live_documents ld)",
		);
		expect(planted).not.toBe(deleteOf(sweep));
		expect(flat(planted)).not.toContain(
			"(q.object_path, q.object_owner) in (select ld.object_path, ld.owner from live_documents ld)",
		);
	});

	it("reports a photo set keyed on the uploader rather than the request's owner", () => {
		const planted = sweep.replace(
			"mr.owner_user_id::text as owner",
			"ph.uploaded_by::text as owner",
		);
		expect(flat(planted)).not.toContain("mr.owner_user_id::text as owner");
	});
});

describe("M14: the enqueue functions store the object's owner", () => {
	/**
	 * A body with comments dropped, whitespace collapsed, and the owner
	 * block and the queue insert reduced to M11's: what must match M11.
	 */
	function reduced(text: string, bucket: string): string {
		return flat(code(body(text)))
			.replace(
				/ ?v_owner := coalesce\(r\.owner::text, r\.owner_id\); if v_owner is null then begin v_owner := public\.storage_object_owner\('[a-z-]+', r\.name\)::text; exception when others then v_owner := null; end; end if;/,
				"",
			)
			.replace(
				`insert into public.storage_object_deletions (bucket_id, object_path, object_owner) values ('${bucket}', r.name, nullif(btrim(v_owner), ''))`,
				`insert into public.storage_object_deletions (bucket_id, object_path) values ('${bucket}', r.name)`,
			);
	}

	it.each([
		["enqueue_deleted_document_files", "tenant-documents", "r.actor"],
		[
			"enqueue_deleted_maintenance_photo_files",
			"maintenance-photos",
			"v_actor",
		],
	])(
		"%s computes the owner for every actor, gates only a user actor, and stores the owner (blank as NULL)",
		(name, bucket, actor) => {
			const text = functionText(CODE, name);
			const flatBody = flat(body(text));
			const owner = flatBody.indexOf(
				"v_owner := coalesce(r.owner::text, r.owner_id);",
			);
			const fallback = flatBody.indexOf(
				`begin v_owner := public.storage_object_owner('${bucket}', r.name)::text; exception when others then v_owner := null; end;`,
			);
			const gate = flatBody.indexOf(
				`if ${actor} is not null then continue when v_owner is null or v_owner <> ${actor}::text; end if;`,
			);
			const insert = flatBody.indexOf(
				`insert into public.storage_object_deletions (bucket_id, object_path, object_owner) values ('${bucket}', r.name, nullif(btrim(v_owner), '')) on conflict (bucket_id, object_path) do nothing;`,
			);
			expect(owner).toBeGreaterThan(-1);
			expect(fallback).toBeGreaterThan(owner);
			expect(gate).toBeGreaterThan(fallback);
			expect(insert).toBeGreaterThan(gate);
		},
	);

	it.each([
		["enqueue_deleted_document_files", "tenant-documents"],
		["enqueue_deleted_maintenance_photo_files", "maintenance-photos"],
	])("%s is M11's body otherwise", (name, bucket) => {
		const m11 = functionText(code(M11), name);
		const m14 = functionText(CODE, name);
		expect(reduced(m14, bucket)).toBe(
			flat(code(body(m11))).replace(
				/ ?v_owner := coalesce\(r\.owner::text, r\.owner_id\); if v_owner is null then begin v_owner := public\.storage_object_owner\('[a-z-]+', r\.name\)::text; exception when others then v_owner := null; end; end if;/,
				"",
			),
		);
	});

	it("reports an enqueue that computes the owner only inside the user-actor branch", () => {
		const m11 = flat(
			code(body(functionText(code(M11), "enqueue_deleted_document_files"))),
		);
		expect(
			m11.indexOf("v_owner := coalesce(r.owner::text, r.owner_id);"),
		).toBeGreaterThan(m11.indexOf("if r.actor is not null then"));
		expect(m11).not.toContain(", object_owner)");
	});
});

describe("M14: grants, comments and the file", () => {
	it("revokes every client role's EXECUTE on all five functions", () => {
		for (const signature of ALL_FUNCTIONS) {
			expect(CODE).toContain(
				`revoke all on function public.${signature} from public, anon, authenticated;`,
			);
		}
	});

	it("grants EXECUTE on claim and settle to service_role only, after creating each, and on nothing else", () => {
		expect(grants(CODE)).toEqual([
			`grant execute on function public.${CLAIM} to service_role;`,
			`grant execute on function public.${SETTLE} to service_role;`,
		]);
		expect(
			CODE.indexOf(`grant execute on function public.${CLAIM}`),
		).toBeGreaterThan(
			CODE.indexOf("create function public.claim_storage_object_deletions("),
		);
		expect(
			CODE.indexOf(`grant execute on function public.${SETTLE}`),
		).toBeGreaterThan(
			CODE.indexOf("create function public.settle_storage_object_deletions("),
		);
	});

	it("reports a grant to authenticated", () => {
		const planted = `${CODE}\ngrant execute on function public.${SETTLE} to authenticated;`;
		expect(grants(planted)).toHaveLength(3);
	});

	it("comments the table and all five functions, naming parking and the owner", () => {
		expect(M14).toMatch(
			/comment on table public\.storage_object_deletions is\s+'(?:[^']|'')*object_owner(?:[^']|'')*parked_at(?:[^']|'')*set parked_at = null and attempts = 0(?:[^']|'')*';/,
		);
		for (const signature of ALL_FUNCTIONS) {
			expect(CODE).toContain(`comment on function public.${signature} is`);
		}
		expect(M14).toMatch(
			/comment on function public\.settle_storage_object_deletions\(bigint\[\], bigint\[\], text\) is\s+'(?:[^']|'')*attempts >= 10(?:[^']|'')*returns how many rows this call parked(?:[^']|'')*';/,
		);
		expect(M14).toMatch(
			/comment on function public\.claim_storage_object_deletions\(integer\) is\s+'(?:[^']|'')*parked_at NULL(?:[^']|'')*attempts is not capped(?:[^']|'')*';/,
		);
		expect(M14).toMatch(
			/comment on function public\.invoke_storage_cleanup\(\) is\s+'(?:[^']|'')*no unparked row \(parked_at NULL(?:[^']|'')*';/,
		);
	});

	it("is pure ASCII and controls no transaction", () => {
		expect([...M14].every((ch) => ch.charCodeAt(0) < 128)).toBe(true);
		expect(CODE).not.toMatch(/^\s*(begin|commit|rollback)\s*;/im);
	});
});
