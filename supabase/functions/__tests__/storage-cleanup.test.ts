/**
 * The storage-cleanup Edge Function and the queue it drains (66.4-22 review
 * cycles 8 and 9, migrations 20261208125801, the attempt cap
 * `*_storage_cleanup_attempt_cap.sql` and the parking
 * `*_storage_cleanup_parking.sql`). The function is Deno and the migrations
 * SQL, so they are read from disk as text, as `trial-lifecycle.test.ts` reads
 * its function, to pin what no unit here can run: that it is declared and
 * deployed public with its own auth, that a request without a well-formed
 * Bearer is refused before any client or read, that the Bearer is the
 * database's secret compared in constant time before any claim, that it fails
 * closed, that it calls the queue's functions by the names and with the row
 * shape the latest migration creates, and that it reports unsafe and parked
 * rows by count, never by path.
 * `supabase/functions/tests/storage-cleanup-test.ts` drives the handler in
 * Deno.
 */

import { readdirSync, readFileSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

function repo(relativePath: string): string {
	// Built first and passed as a variable: Vite rewrites a template literal
	// inside `new URL(…, import.meta.url)` as a static asset import.
	const fromHere = "../../../" + relativePath;
	return fileURLToPath(new URL(fromHere, import.meta.url));
}
function read(relativePath: string): string {
	return readFileSync(repo(relativePath), "utf8");
}

const FN = read("supabase/functions/storage-cleanup/index.ts");
const CONFIG = read("supabase/config.toml");
const DEPLOY = read("scripts/deploy-edge-functions.ts");
/** The one migration whose name ends with `suffix`, as text. */
function migration(suffix: string): string {
	return read(
		`supabase/migrations/${
			readdirSync(repo("supabase/migrations")).find((name) =>
				name.endsWith(suffix),
			) ?? `missing${suffix}`
		}`,
	);
}

const MIGRATION = migration("_storage_cleanup_queue.sql");
const PARKING_MIGRATION = migration("_storage_cleanup_parking.sql");

/** The function's code without its comments (they name what it must not do). */
const CODE = FN.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

/** A `config.toml` block: from the header to the next line-initial `[`. */
function tomlBlock(source: string, header: string): string {
	const at = source.indexOf(`${header}\n`);
	if (at === -1) throw new Error(`${header} is not in supabase/config.toml`);
	const after = source.slice(at + header.length + 1);
	const next = after.search(/^\[/m);
	return next === -1 ? after : after.slice(0, next);
}

/** Every function directory under supabase/functions (not _shared or tests). */
function functionSlugs(): string[] {
	const root = repo("supabase/functions");
	return readdirSync(root)
		.filter(
			(name) =>
				!name.startsWith("_") &&
				!name.startsWith(".") &&
				name !== "tests" &&
				statSync(`${root}/${name}`).isDirectory(),
		)
		.sort();
}

/** The deploy script's FUNCTIONS entries: slug and verify_jwt. */
function deployEntries(): Map<string, boolean> {
	const list = DEPLOY.slice(
		DEPLOY.indexOf("const FUNCTIONS"),
		DEPLOY.indexOf("];", DEPLOY.indexOf("const FUNCTIONS")),
	);
	const entries = new Map<string, boolean>();
	for (const m of list.matchAll(
		/slug:\s*"([^"]+)",\s*entrypoint:\s*"index\.ts",\s*verify_jwt:\s*(true|false)/g,
	)) {
		entries.set(m[1] as string, m[2] === "true");
	}
	return entries;
}

describe("storage-cleanup is declared and deployed like the other machine-invoked functions", () => {
	it("config.toml declares it with verify_jwt = false and the shared import map", () => {
		const block = tomlBlock(CONFIG, "[functions.storage-cleanup]");
		expect(block).toContain("verify_jwt = false");
		expect(block).toContain('import_map = "./functions/deno.json"');
	});

	it("the deploy script lists it with verify_jwt false", () => {
		expect(deployEntries().get("storage-cleanup")).toBe(false);
	});

	it("every function directory has a config.toml block and a deploy entry that agree on verify_jwt", () => {
		const deploy = deployEntries();
		for (const slug of functionSlugs()) {
			const block = tomlBlock(CONFIG, `[functions.${slug}]`);
			const jwtOff = /^verify_jwt = false$/m.test(block);
			expect(deploy.get(slug), slug).toBe(!jwtOff);
		}
		expect([...deploy.keys()].sort()).toEqual(functionSlugs());
	});
});

describe("the function's auth and failure paths", () => {
	it("answers POST only", () => {
		expect(CODE).toContain('if (req.method !== "POST") {');
		expect(CODE.indexOf('req.method !== "POST"')).toBeLessThan(
			CODE.indexOf("validateEnv("),
		);
	});

	it("reads the env once, with its full list", () => {
		expect(CODE.match(/validateEnv\(/g)).toHaveLength(1);
		expect(CODE).toMatch(
			/required: \[\s*"SUPABASE_URL",\s*"SUPABASE_SERVICE_ROLE_KEY",\s*"STORAGE_CLEANUP_INVOKE_SECRET",\s*\]/,
		);
		expect(CODE).not.toMatch(/Deno\.env\.get\("(?!DENO_TEST_NO_SERVE)/);
	});

	it("refuses a header that is not `Bearer <token>` before reading the environment or creating a client", () => {
		const shape = CODE.indexOf("if (!/^Bearer \\S/.test(authHeader)) {");
		expect(shape).toBeGreaterThan(CODE.indexOf('req.method !== "POST"'));
		expect(shape).toBeLessThan(CODE.indexOf("validateEnv("));
		expect(shape).toBeLessThan(CODE.indexOf("createAdminClient)("));
		// The same 401 body as the secret check.
		const refusal = 'return json(req, 401, { error: "unauthorized" });';
		expect(CODE.indexOf(refusal, shape)).toBeLessThan(
			CODE.indexOf("validateEnv("),
		);
		expect(CODE.match(/const authHeader = /g)).toHaveLength(1);
	});

	// 66.4-22 review cycle 31: the secret was an app_config row, read with a
	// service-role client for every well-shaped header. It is the function's
	// own secret now, compared before any client exists.
	it("checks the Bearer against its own secret in constant time, before any client or claim", () => {
		const compare = CODE.indexOf(
			"if (!timingSafeEqualStr(authHeader, expected)) {",
		);
		expect(CODE).toContain(
			'const expected = `Bearer ${env["STORAGE_CLEANUP_INVOKE_SECRET"]}`;',
		);
		expect(compare).toBeGreaterThan(CODE.indexOf("validateEnv("));
		expect(compare).toBeLessThan(CODE.indexOf("createAdminClient)("));
		expect(compare).toBeLessThan(
			CODE.indexOf('"claim_storage_object_deletions"'),
		);
		expect(CODE).toContain('return json(req, 401, { error: "unauthorized" });');
		// No table is read: not app_config, not any other (Storage's
		// `supabase.storage.from(bucket)` is a bucket).
		expect(CODE).not.toMatch(/supabase\s*\.from\(/);
		expect(CODE).not.toContain("storage_cleanup.secret");
		expect(CODE).toContain('from "../_shared/timing-safe.ts"');
		expect(CODE).not.toMatch(/authHeader\s*===|===\s*`Bearer/);
	});

	it("never returns an error's message: unexpected errors go through errorResponse", () => {
		expect(CODE).not.toMatch(/\.message\b/);
		expect(CODE).toContain(
			'return errorResponse(req, 500, err, { fn: "storage-cleanup" });',
		);
		expect(CODE).toContain(
			'return errorResponse(req, 500, claimError, { action: "claim" });',
		);
		expect(CODE).toContain("return errorResponse(req, 500, settleError, {");
	});

	it("claims and removes at most 1000 at a time, and stops on a short claim or its budgets", () => {
		expect(CODE).toContain("const CLAIM_LIMIT = 1000;");
		expect(CODE).toMatch(/\{\s*p_limit: CLAIM_LIMIT,\s*\}/);
		// One claim holds at most CLAIM_LIMIT rows: one remove call per bucket.
		expect(CODE).toContain(".remove(group.map((row) => row.object_path)),");
		expect(CODE).not.toContain("group.slice(");
		expect(CODE).toContain("if (rows.length < CLAIM_LIMIT) break;");
		expect(CODE).toContain(
			"while (rounds < MAX_ROUNDS && now() - startedAt < TIME_BUDGET_MS) {",
		);
	});

	it("records a sanitized error on a failed batch, never the raw message", () => {
		// Sanitized once, for the row's error and the report alike.
		expect(CODE).toMatch(
			/const removeErrorText = removeError\s*\?\s*sanitizeRemoveError\(removeError\)\s*:\s*null;/,
		);
		expect(CODE).toContain(
			"? { p_done: [], p_failed: ids, p_error: removeErrorText }",
		);
		expect(CODE).toContain(
			"captureWebhookError(new Error(removeErrorText), {",
		);
		expect(CODE.match(/sanitizeRemoveError\(/g)).toHaveLength(2);
		expect(CODE).toContain('const text = ["storage remove failed", ...parts].join(": ");');
	});
});

describe("the function and the migration agree", () => {
	it("calls the queue's functions with the migration's argument names", () => {
		expect(MIGRATION).toContain(
			"create function public.claim_storage_object_deletions(p_limit integer)",
		);
		expect(MIGRATION).toMatch(
			/create function public\.settle_storage_object_deletions\(\s*p_done bigint\[\],\s*p_failed bigint\[\],\s*p_error text\s*\)/,
		);
		expect(CODE).toContain('"settle_storage_object_deletions"');
		expect(CODE).toMatch(/p_done: \[\],\s*p_failed: ids,/);
		expect(CODE).toContain("{ p_done: ids, p_failed: [], p_error: null }");
	});

	it("removes only the buckets the queue may name", () => {
		const names = (text: string | undefined, quote: string) =>
			[...(text ?? "").matchAll(new RegExp(`${quote}([a-z-]+)${quote}`, "g"))]
				.map((m) => m[1])
				.sort();
		// The newest CHECK: account deletion added the owner's other files.
		const file = readdirSync("supabase/migrations").find((f) =>
			f.endsWith("_full_account_deletion.sql"),
		);
		const check = readFileSync(`supabase/migrations/${file}`, "utf8").match(
			/check \(bucket_id in \(([^)]*)\)/,
		)?.[1];
		const code = CODE.match(
			/const BUCKETS: ReadonlySet<string> = new Set\(\[([^\]]*)\]\);/,
		)?.[1];
		expect(names(check, "'")).toHaveLength(6);
		expect(names(code, '"')).toEqual(names(check, "'"));
	});

	it("reads the secret the migration generates, which the invoker sends", () => {
		expect(MIGRATION).toContain(
			"('storage_cleanup.secret', encode(extensions.gen_random_bytes(32), 'hex'))",
		);
		expect(MIGRATION).toContain(
			"select value into v_secret from public.app_config where key = 'storage_cleanup.secret';",
		);
		expect(MIGRATION).toContain("'Authorization', 'Bearer ' || v_secret");
	});
});

describe("parking: the settle's parked count, parked and unsafe rows", () => {
	it("reads the claim's three columns, the row the parking migration returns, and no final_attempt", () => {
		expect(PARKING_MIGRATION).toContain(
			"returns table(id bigint, bucket_id text, object_path text)",
		);
		expect(PARKING_MIGRATION).toContain(
			"returning q.id, q.bucket_id, q.object_path;",
		);
		expect(FN).not.toContain("final_attempt");
		expect(CODE).toMatch(
			/interface ClaimedRow \{\s*id: number;\s*bucket_id: string;\s*object_path: string;\s*\}/,
		);
	});

	it("reads the settle's integer as the parked count, failing closed on anything else", () => {
		expect(PARKING_MIGRATION).toMatch(
			/create function public\.settle_storage_object_deletions\(\s*p_done bigint\[\],\s*p_failed bigint\[\],\s*p_error text\s*\)\s*returns integer/,
		);
		expect(CODE).toContain(
			'if (typeof data !== "number" || !Number.isSafeInteger(data) || data < 0) {',
		);
		expect(CODE).toContain(
			"const { data: unsafeParked, error: unsafeError } = await withDeadline(",
		);
		expect(CODE).toContain(
			"const { data: settleParked, error: settleError } = await withDeadline(",
		);
		expect(CODE).toContain(
			"const settledParked = parseParked(settleParked);",
		);
		// Read only after the settle error is checked.
		expect(CODE.indexOf("const settledParked = parseParked(settleParked);")).toBeGreaterThan(
			CODE.indexOf("return errorResponse(req, 500, settleError, {"),
		);
	});

	it("reports every unsafe name by bucket and count, after settling it failed", () => {
		const settle = CODE.indexOf("p_error: UNSAFE_PATH_ERROR,");
		const report = CODE.indexOf(
			"captureWebhookError(new Error(UNSAFE_PATH_ERROR), {",
		);
		expect(settle).toBeGreaterThan(-1);
		expect(report).toBeGreaterThan(settle);
		expect(CODE).toMatch(
			/action: "storage_cleanup_unsafe_path",\s+bucket,\s+count: unsafeRows\.length,/,
		);
	});

	it("reports the rows each settle parked, by its count, for unsafe names and failed removes", () => {
		expect(CODE).toContain(
			"function reportParked(bucket: string, parked: number): number {",
		);
		expect(CODE).toMatch(
			/\{ action: "storage_cleanup_parked", bucket, count: parked \}/,
		);
		expect(CODE).toContain(
			"parked += reportParked(bucket, parseParked(unsafeParked));",
		);
		expect(CODE).toContain("parked += reportParked(bucket, settledParked);");
		// Only after a failed remove: a removed row is gone, not parked.
		const failedBranch = CODE.indexOf("failed += ids.length;");
		const parkedCall = CODE.indexOf(
			"parked += reportParked(bucket, settledParked);",
		);
		const removedBranch = CODE.indexOf("removed += ids.length;");
		expect(failedBranch).toBeGreaterThan(-1);
		expect(parkedCall).toBeGreaterThan(failedBranch);
		expect(removedBranch).toBeGreaterThan(parkedCall);
	});

	it("never hands a path to a report", () => {
		const calls = [...CODE.matchAll(/captureWebhookError\(([\s\S]*?)\);/g)];
		// The remove failure, the unsafe names, the parked rows and a run cut
		// short.
		expect(calls).toHaveLength(4);
		for (const m of calls) {
			expect(m[1] ?? "").not.toMatch(/object_path|\.paths?\b/);
		}
	});
});

describe("a run outlives its caller and fits the wall-clock limit (66.4-22 review cycle 23)", () => {
	/** A `const NAME = <digits, underscores>;` of the function, as a number. */
	function constant(name: string): number {
		const match = new RegExp(`const ${name} = ([\\d_]+);`).exec(CODE);
		expect(match, name).not.toBeNull();
		return Number((match?.[1] ?? "").replaceAll("_", ""));
	}

	it("registers the run with EdgeRuntime.waitUntil before waiting for it, after the secret check", () => {
		const register = CODE.indexOf("keepRunning(run);");
		expect(register).toBeGreaterThan(
			CODE.indexOf(
				"if (!secret || !timingSafeEqualStr(authHeader, `Bearer ${secret}`)) {",
			),
		);
		expect(CODE.indexOf("return await run;")).toBeGreaterThan(register);
		expect(CODE).toContain('Reflect.get(globalThis, "EdgeRuntime")');
		expect(CODE).toContain('Reflect.get(runtime, "waitUntil")');
		expect(CODE).toContain("Reflect.apply(waitUntil, runtime, [run]);");
	});

	it("puts a deadline on every claim, settle and Storage remove", () => {
		expect(CODE.match(/await supabase\.rpc\(/g)).toBeNull();
		expect(CODE.match(/await supabase\.storage/g)).toBeNull();
		expect(CODE.match(/supabase\.rpc\(/g)).toHaveLength(3);
		expect(CODE.match(/deadlines\.rpc,/g)).toHaveLength(3);
		expect(CODE.match(/deadlines\.remove,/g)).toHaveLength(1);
		// A remove past its deadline lands in the catch: a failed remove.
		const remove = CODE.indexOf('"storage remove",');
		expect(remove).toBeGreaterThan(CODE.indexOf("let removeError: unknown = null;"));
		expect(remove).toBeLessThan(CODE.indexOf("} catch (thrown) {", remove));
		expect(CODE).toContain('this.name = "TimeoutError";');
	});

	it("ends a request, its slowest round included, within the 150 s wall-clock limit", () => {
		const rpc = constant("RPC_DEADLINE_MS");
		const remove = constant("REMOVE_DEADLINE_MS");
		// A claim, then per bucket a settle of unsafe names, a remove and its
		// settle. Nothing is read before the run's clock starts (cycle 31).
		const slowestRound = rpc + BUCKET_COUNT * (rpc + remove + rpc);
		expect(constant("TIME_BUDGET_MS") + slowestRound).toBeLessThanOrEqual(
			150_000,
		);
	});

	it("reports an instance shut down with a run still going, by count", () => {
		expect(CODE).toContain('addEventListener("beforeunload", (event) => {');
		expect(CODE).toContain("if (runsInFlight === 0) return;");
		expect(CODE).toMatch(
			/action: "storage_cleanup_cut_short",\s+runs: runsInFlight,/,
		);
	});
});

/** The buckets the function may name (BUCKETS). */
const BUCKET_COUNT = 2;
