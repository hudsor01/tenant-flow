/**
 * The storage-cleanup Edge Function and the queue it drains (66.4-22 review
 * cycle 8, migrations 20261208125801 and the attempt cap,
 * `*_storage_cleanup_attempt_cap.sql`). The function is Deno and the
 * migrations SQL, so they are read from disk as text, as
 * `trial-lifecycle.test.ts` reads its function, to pin what no unit here can
 * run: that it is declared and deployed public with its own auth, that the
 * Bearer is the database's secret compared in constant time before anything
 * else, that it fails closed, that it calls the queue's functions by the
 * names and with the row shape the migrations create, and that it reports
 * unsafe and parked rows by count, never by path.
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
const CAP_MIGRATION = migration("_storage_cleanup_attempt_cap.sql");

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
		expect(CODE).toContain(
			'required: ["SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY"]',
		);
		expect(CODE).not.toMatch(/Deno\.env\.get\("(?!DENO_TEST_NO_SERVE)/);
	});

	it("checks the Bearer against the database's secret in constant time, before any claim, and admits nobody without one", () => {
		const secretRead = CODE.indexOf('.eq("key", "storage_cleanup.secret")');
		const compare = CODE.indexOf(
			"if (!secret || !timingSafeEqualStr(authHeader, `Bearer ${secret}`)) {",
		);
		const claim = CODE.indexOf('"claim_storage_object_deletions"');
		expect(secretRead).toBeGreaterThan(-1);
		expect(compare).toBeGreaterThan(secretRead);
		expect(claim).toBeGreaterThan(compare);
		expect(CODE).toContain('return json(req, 401, { error: "unauthorized" });');
		// A blank secret reads as none.
		expect(CODE).toContain(
			'return typeof value === "string" && value.trim() !== "" ? value : null;',
		);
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
		expect(CODE).toContain("{ p_limit: CLAIM_LIMIT }");
		expect(CODE).toContain("group.slice(at, at + CLAIM_LIMIT)");
		expect(CODE).toContain("if (rows.length < CLAIM_LIMIT) break;");
		expect(CODE).toContain(
			"while (rounds < MAX_ROUNDS && now() - startedAt < TIME_BUDGET_MS) {",
		);
	});

	it("records a sanitized error on a failed batch, never the raw message", () => {
		expect(CODE).toContain("p_error: sanitizeRemoveError(removeError),");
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

	it("removes only the two buckets the queue may name", () => {
		expect(MIGRATION).toContain(
			"check (bucket_id in ('tenant-documents', 'maintenance-photos'))",
		);
		expect(CODE).toMatch(
			/const BUCKETS: ReadonlySet<string> = new Set\(\[\s*"tenant-documents",\s*"maintenance-photos",\s*\]\);/,
		);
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

describe("the attempt cap: the claim's final_attempt, parked and unsafe rows", () => {
	it("parses the claim's final_attempt as a required boolean, the column the cap migration returns", () => {
		expect(CAP_MIGRATION).toContain(
			"returns table(id bigint, bucket_id text, object_path text, final_attempt boolean)",
		);
		expect(CAP_MIGRATION).toContain(
			"returning q.id, q.bucket_id, q.object_path, q.attempts >= 10;",
		);
		expect(CODE).toContain("final_attempt: boolean;");
		expect(CODE).toContain(
			'const finalAttempt = Reflect.get(row, "final_attempt");',
		);
		expect(CODE).toContain('typeof finalAttempt === "boolean"');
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

	it("reports the failed rows on their final attempt as parked, for unsafe names and failed removes", () => {
		expect(CODE).toContain(
			"const parked = failedRows.filter((row) => row.final_attempt).length;",
		);
		expect(CODE).toMatch(
			/\{ action: "storage_cleanup_parked", bucket, count: parked \}/,
		);
		expect(CODE).toContain("parked += reportParked(bucket, unsafeRows);");
		expect(CODE).toContain("parked += reportParked(bucket, batch);");
		// Only after a failed remove: a removed row is gone, not parked.
		const failedBranch = CODE.indexOf("failed += ids.length;");
		const parkedCall = CODE.indexOf("parked += reportParked(bucket, batch);");
		const removedBranch = CODE.indexOf("removed += ids.length;");
		expect(failedBranch).toBeGreaterThan(-1);
		expect(parkedCall).toBeGreaterThan(failedBranch);
		expect(removedBranch).toBeGreaterThan(parkedCall);
	});

	it("never hands a path to a report", () => {
		const calls = [...CODE.matchAll(/captureWebhookError\(([\s\S]*?)\);/g)];
		// The remove failure, the unsafe names and the parked rows.
		expect(calls).toHaveLength(3);
		for (const m of calls) {
			expect(m[1] ?? "").not.toMatch(/object_path|\.paths?\b/);
		}
	});
});
