/**
 * Migration M11 of phase 66.4 (`*_storage_cleanup_queue.sql`, review cycle
 * 8), read as text. The SQL runs only in Postgres (the replay gate, where
 * scripts/migration-replay-expenses.sql drives every case, and the
 * owner-gated apply), so this pins what would do harm if it drifted:
 * - The queue is service_role only: RLS on, no policy, every grant revoked
 *   from PUBLIC, anon and authenticated on the table and its sequence.
 * - The four triggers are AFTER DELETE FOR EACH STATEMENT with an OLD TABLE,
 *   on the tables and buckets the owner named, and skip a blank path.
 * - The two enqueue functions never trust a client-written path: they queue
 *   only an object that exists in storage.objects, by its stored name, and
 *   only when the deleting actor (the document's owner_user_id, the photo
 *   delete's auth.uid()) owns it or the actor is the server; an unprovable
 *   owner is never queued.
 * - Every function is SECURITY DEFINER with a pinned search_path; claim and
 *   settle are executable by service_role only, the trigger functions and the
 *   invoker by no client role.
 * - The claim keeps what a live row names, bounds p_limit and skips locked
 *   rows; the invoker sends nothing without a URL, a secret or a queue.
 * - The secret is generated in the database (no literal secret), and the
 *   cron job runs every 10 minutes, unscheduled first.
 * Planted negatives prove each check reports its defect.
 *
 * The file is found by suffix, not version: it is renamed to its production
 * version after the apply.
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

/** The SQL without its `--` comments (they name what it must not do). */
function code(sql: string): string {
	return sql.replace(/--[^\n]*/g, "");
}

const CODE = code(M11);

/** `name`'s CREATE FUNCTION statement, up to the end of its body. */
function functionText(sql: string, name: string): string {
	const start = sql.search(new RegExp(`create function public\\.${name}\\(`));
	expect(start).toBeGreaterThanOrEqual(0);
	const end = sql.indexOf("$function$;", start);
	expect(end).toBeGreaterThan(start);
	return sql.slice(start, end + "$function$;".length);
}

/** The function's attributes: everything between its signature and `as`. */
function header(text: string): string {
	return text.slice(0, text.indexOf("as $function$"));
}

const TRIGGER_FUNCTIONS = [
	"enqueue_deleted_document_files()",
	"enqueue_deleted_maintenance_photo_files()",
	"delete_documents_of_deleted_parents()",
] as const;
const CLAIM = "claim_storage_object_deletions(integer)";
const SETTLE = "settle_storage_object_deletions(bigint[], bigint[], text)";
const INVOKE = "invoke_storage_cleanup()";
const ALL_FUNCTIONS = [...TRIGGER_FUNCTIONS, CLAIM, SETTLE, INVOKE];

/** The names of the functions the file creates, in order. */
function createdFunctions(sql: string): string[] {
	return [...sql.matchAll(/create function public\.(\w+)\(/g)].map(
		(m) => m[1] ?? "",
	);
}

/** Every `grant ...;` statement, whitespace collapsed. */
function grants(sql: string): string[] {
	return [...sql.matchAll(/\bgrant [^;]+;/g)].map((m) =>
		m[0].replace(/\s+/g, " "),
	);
}

/** A trigger's CREATE TRIGGER statement, whitespace collapsed. */
function triggerText(sql: string, name: string): string {
	const match = new RegExp(`create trigger ${name}\\b[^;]+;`).exec(sql);
	expect(match).not.toBeNull();
	return (match?.[0] ?? "").replace(/\s+/g, " ");
}

describe("M11: the queue is service_role only", () => {
	it("creates the table the storage-cleanup function claims from", () => {
		expect(CODE).toContain("create table public.storage_object_deletions (");
		for (const column of [
			"id bigint generated always as identity primary key,",
			"bucket_id text not null,",
			"object_path text not null,",
			"enqueued_at timestamptz not null default now(),",
			"attempts integer not null default 0,",
			"last_attempt_at timestamptz,",
			"last_error text,",
		]) {
			expect(CODE).toContain(column);
		}
		expect(CODE).toContain(
			"check (bucket_id in ('tenant-documents', 'maintenance-photos'))",
		);
		expect(CODE).toContain("check (btrim(object_path) <> '')");
		expect(CODE).toMatch(/unique \(bucket_id, object_path\)/);
	});

	it("enables RLS, creates no policy, and revokes every client grant on the table and its sequence", () => {
		expect(CODE).toContain(
			"alter table public.storage_object_deletions enable row level security;",
		);
		expect(CODE).not.toMatch(/create policy/i);
		expect(CODE).toContain(
			"revoke all on table public.storage_object_deletions from public, anon, authenticated;",
		);
		expect(CODE).toContain(
			"revoke all on sequence public.storage_object_deletions_id_seq from public, anon, authenticated;",
		);
		expect(grants(CODE).filter((g) => g.includes(" on table "))).toEqual([]);
	});
});

describe("M11: deleted rows queue their files, in the deleting statement", () => {
	it.each([
		[
			"trg_documents_enqueue_deleted_files",
			"after delete on public.documents referencing old table as deleted_documents for each statement execute function public.enqueue_deleted_document_files();",
		],
		[
			"trg_maintenance_request_photos_enqueue_deleted_files",
			"after delete on public.maintenance_request_photos referencing old table as deleted_photos for each statement execute function public.enqueue_deleted_maintenance_photo_files();",
		],
		[
			"trg_maintenance_requests_delete_documents",
			"after delete on public.maintenance_requests referencing old table as deleted_parents for each statement execute function public.delete_documents_of_deleted_parents('maintenance_request');",
		],
		[
			"trg_expenses_delete_documents",
			"after delete on public.expenses referencing old table as deleted_parents for each statement execute function public.delete_documents_of_deleted_parents('expense');",
		],
	])(
		"%s is a statement-level AFTER DELETE trigger with an OLD TABLE",
		(name, rest) => {
			expect(triggerText(CODE, name)).toBe(`create trigger ${name} ${rest}`);
		},
	);

	/** The two enqueue functions, with the actor each trusts. */
	const ENQUEUE = [
		{
			name: "enqueue_deleted_document_files",
			bucket: "tenant-documents",
			table: "deleted_documents d",
			path: "d.file_path",
			actor: "r.actor",
		},
		{
			name: "enqueue_deleted_maintenance_photo_files",
			bucket: "maintenance-photos",
			table: "deleted_photos p",
			path: "p.storage_path",
			actor: "v_actor",
		},
	] as const;

	it.each(ENQUEUE)(
		"$name queues only an existing object of its bucket, by its stored name, once",
		({ name, bucket, table, path }) => {
			const text = functionText(CODE, name);
			expect(text).toContain(
				`from ${table}\n    join storage.objects o\n      on o.bucket_id = '${bucket}'\n     and o.name = ${path}\n    where ${path} is not null\n      and btrim(${path}) <> ''`,
			);
			expect(text).toContain(
				`insert into public.storage_object_deletions (bucket_id, object_path)\n    values ('${bucket}', r.name)\n    on conflict (bucket_id, object_path) do nothing;`,
			);
			// The queued name is the object's, never the row's path.
			expect(text).not.toMatch(/values \([^)]*(file_path|storage_path)/);
		},
	);

	it("takes the actor from the deleted document's owner, and from the deleting session for a photo", () => {
		expect(functionText(CODE, "enqueue_deleted_document_files")).toContain(
			"select distinct d.owner_user_id as actor, o.name, o.owner, o.owner_id",
		);
		expect(
			functionText(CODE, "enqueue_deleted_maintenance_photo_files"),
		).toContain("v_actor uuid := (select auth.uid());");
	});

	it.each(ENQUEUE)(
		"$name queues for a server actor, else only an object the actor owns (owner, owner_id, then the path)",
		({ name, bucket, actor }) => {
			const text = functionText(CODE, name);
			const check = text.indexOf(`if ${actor} is not null then`);
			const owner = text.indexOf(
				"v_owner := coalesce(r.owner::text, r.owner_id);",
			);
			const derived = text.indexOf(
				`v_owner := public.storage_object_owner('${bucket}', r.name)::text;`,
			);
			const skip = text.indexOf(
				`continue when v_owner is null or v_owner <> ${actor}::text;`,
			);
			const insert = text.indexOf(
				"insert into public.storage_object_deletions",
			);
			expect(check).toBeGreaterThan(-1);
			expect(owner).toBeGreaterThan(check);
			expect(derived).toBeGreaterThan(owner);
			expect(skip).toBeGreaterThan(derived);
			expect(insert).toBeGreaterThan(skip);
			// The path is derived only when the object records no owner, and a
			// path that does not parse counts as unprovable, not as an error.
			expect(text).toMatch(
				/if v_owner is null then\s+begin\s+v_owner := public\.storage_object_owner\([^;]+;\s+exception when others then\s+v_owner := null;\s+end;\s+end if;/,
			);
		},
	);

	it("reports an enqueue that would queue an unprovable owner", () => {
		const planted = functionText(
			CODE,
			"enqueue_deleted_document_files",
		).replace(
			"continue when v_owner is null or v_owner <> r.actor::text;",
			"continue when v_owner <> r.actor::text;",
		);
		expect(planted).not.toContain(
			"continue when v_owner is null or v_owner <> r.actor::text;",
		);
	});

	it("drops the documents of the deleted parents, and refuses any other entity type", () => {
		const parents = functionText(CODE, "delete_documents_of_deleted_parents");
		expect(parents).toMatch(
			/delete from public\.documents d\s+using deleted_parents p\s+where d\.entity_type = v_entity_type\s+and d\.entity_id = p\.id;/,
		);
		expect(parents).toMatch(
			/v_entity_type not in \('maintenance_request', 'expense'\) then\s+raise exception [^;]+using errcode = '22023';/,
		);
	});

	it("reports a row-level trigger", () => {
		const planted = CODE.replace(
			"referencing old table as deleted_documents\n  for each statement",
			"for each row",
		);
		expect(() =>
			triggerText(planted, "trg_documents_enqueue_deleted_files"),
		).not.toThrow();
		expect(
			triggerText(planted, "trg_documents_enqueue_deleted_files"),
		).not.toContain("for each statement");
	});
});

describe("M11: every function is SECURITY DEFINER with a pinned search_path and its grants", () => {
	it("creates exactly the six functions", () => {
		expect(createdFunctions(CODE)).toEqual([
			"enqueue_deleted_document_files",
			"enqueue_deleted_maintenance_photo_files",
			"delete_documents_of_deleted_parents",
			"claim_storage_object_deletions",
			"settle_storage_object_deletions",
			"invoke_storage_cleanup",
		]);
	});

	it.each(ALL_FUNCTIONS)(
		"%s is SECURITY DEFINER with a pinned search_path",
		(signature) => {
			const name = signature.slice(0, signature.indexOf("("));
			const attributes = header(functionText(CODE, name));
			expect(attributes).toMatch(/\bsecurity definer\b/);
			expect(attributes).toMatch(
				name === "invoke_storage_cleanup"
					? /set search_path to 'public', 'extensions'/
					: /set search_path to ''/,
			);
		},
	);

	it.each(ALL_FUNCTIONS)(
		"%s: every client role's EXECUTE is revoked",
		(signature) => {
			expect(CODE).toContain(
				`revoke all on function public.${signature} from public, anon, authenticated;`,
			);
		},
	);

	it("grants EXECUTE on claim and settle to service_role only, and on nothing else", () => {
		expect(grants(CODE)).toEqual([
			`grant execute on function public.${CLAIM} to service_role;`,
			`grant execute on function public.${SETTLE} to service_role;`,
		]);
	});

	it("comments the table and every function", () => {
		expect(CODE).toContain(
			"comment on table public.storage_object_deletions is",
		);
		for (const signature of ALL_FUNCTIONS) {
			expect(CODE).toContain(`comment on function public.${signature} is`);
		}
	});

	it("reports a grant to authenticated", () => {
		const planted = `${CODE}\ngrant execute on function public.${CLAIM} to authenticated;`;
		expect(grants(planted)).not.toEqual([
			`grant execute on function public.${CLAIM} to service_role;`,
			`grant execute on function public.${SETTLE} to service_role;`,
		]);
	});
});

describe("M11: the claim, the settle and the invoker", () => {
	const claim = functionText(CODE, "claim_storage_object_deletions");
	const settle = functionText(CODE, "settle_storage_object_deletions");
	const invoke = functionText(CODE, "invoke_storage_cleanup");

	it("refuses a p_limit outside 1..1000 with 22023", () => {
		expect(claim).toMatch(
			/if p_limit is null or p_limit < 1 or p_limit > 1000 then\s+raise exception [^;]+using errcode = '22023';/,
		);
	});

	it("drops a path a live document, lease or photo names, before it claims", () => {
		const drop = claim.indexOf("delete from public.storage_object_deletions q");
		const take = claim.indexOf("return query");
		expect(drop).toBeGreaterThan(-1);
		expect(take).toBeGreaterThan(drop);
		for (const live of [
			"select 1 from public.documents d\n                      where d.file_path = q.object_path",
			"select 1 from public.leases l\n                         where l.signed_document_path = q.object_path",
			"select 1 from public.maintenance_request_photos ph\n                     where ph.storage_path = q.object_path",
		]) {
			expect(claim).toContain(live);
		}
	});

	it("takes rows by attempts then id, skipping locked and recently attempted ones, and stamps them", () => {
		expect(claim).toMatch(
			/where q\.last_attempt_at is null\s+or q\.last_attempt_at < now\(\) - interval '5 minutes'\s+order by q\.attempts, q\.id\s+limit p_limit\s+for update skip locked/,
		);
		expect(claim).toMatch(
			/set attempts = q\.attempts \+ 1,\s+last_attempt_at = now\(\)/,
		);
		expect(claim).toContain("returning q.id, q.bucket_id, q.object_path;");
	});

	it("settles: deletes the done rows, records a bounded error on the failed ones", () => {
		expect(settle).toContain(
			"where q.id = any(coalesce(p_done, '{}'::bigint[]));",
		);
		expect(settle).toContain(
			"set last_error = left(coalesce(nullif(btrim(p_error), ''), 'storage remove failed'), 500)",
		);
		expect(settle).toContain(
			"where q.id = any(coalesce(p_failed, '{}'::bigint[]));",
		);
	});

	it("the invoker returns without a URL, a secret or a queue, else POSTs the secret as a Bearer", () => {
		const blank = invoke.indexOf(
			"if v_url is null or btrim(v_url) = '' or v_secret is null or btrim(v_secret) = '' then",
		);
		const empty = invoke.indexOf(
			"if not exists (select 1 from public.storage_object_deletions) then",
		);
		const post = invoke.indexOf("perform net.http_post(");
		expect(blank).toBeGreaterThan(-1);
		expect(empty).toBeGreaterThan(blank);
		expect(post).toBeGreaterThan(empty);
		expect(invoke).toContain("'Authorization', 'Bearer ' || v_secret");
		expect(invoke).toContain("timeout_milliseconds := 5000");
		expect(invoke).toContain(
			"select value into v_url    from public.app_config where key = 'storage_cleanup.url';",
		);
		expect(invoke).toContain(
			"select value into v_secret from public.app_config where key = 'storage_cleanup.secret';",
		);
	});
});

describe("M11: the secret, the URL and the job", () => {
	it("generates the secret in the database and seeds a blank URL, never overwriting either", () => {
		expect(CODE).toMatch(
			/insert into public\.app_config \(key, value\)\s+values\s+\('storage_cleanup\.secret', encode\(extensions\.gen_random_bytes\(32\), 'hex'\)\),\s+\('storage_cleanup\.url', ''\)\s+on conflict \(key\) do nothing;/,
		);
	});

	it("holds no literal secret (no long hex or base64 string)", () => {
		expect(M11).not.toMatch(/'[0-9a-f]{32,}'/i);
		expect(M11).not.toMatch(/'[A-Za-z0-9+/=]{40,}'/);
	});

	it("schedules storage-cleanup every 10 minutes, unscheduling any job of the name first", () => {
		const unschedule = CODE.indexOf(
			"select cron.unschedule('storage-cleanup') where exists (\n  select 1 from cron.job where jobname = 'storage-cleanup'\n);",
		);
		const schedule = CODE.indexOf(
			"select cron.schedule(\n  'storage-cleanup',\n  '2-59/10 * * * *',\n  $$select public.invoke_storage_cleanup()$$\n);",
		);
		expect(unschedule).toBeGreaterThan(-1);
		expect(schedule).toBeGreaterThan(unschedule);
	});

	it("is pure ASCII and controls no transaction", () => {
		expect([...M11].every((ch) => ch.charCodeAt(0) < 128)).toBe(true);
		expect(CODE).not.toMatch(/^\s*(begin|commit|rollback)\s*;/im);
	});

	it("reports a literal secret", () => {
		const planted = M11.replace(
			"encode(extensions.gen_random_bytes(32), 'hex')",
			`'${"ab".repeat(32)}'`,
		);
		expect(planted).toMatch(/'[0-9a-f]{32,}'/i);
	});
});
