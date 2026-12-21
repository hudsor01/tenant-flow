/**
 * `bun run typecheck`, which lefthook's pre-commit and CI both run, checks the
 * whole program every time. It never trusts a saved incremental cache.
 *
 * Why: on 2026-12-20, in a worktree whose tsconfig.tsbuildinfo had gone stale,
 * TypeScript 7.0.2's incremental `tsc --noEmit` exited 0 while
 * `tsc --noEmit --incremental false` reported 31 errors from a changed function
 * signature. CI starts with no cache, but the local gate passed broken code.
 * With TypeScript 7 a full check of the root project takes about 2 seconds, so
 * the cache saves nothing worth that risk.
 *
 * "incremental": false lives in the root tsconfig, which tests/integration and
 * tests/e2e extend. It also keeps Next's own type check off its
 * .next/cache/.tsbuildinfo: Next's runTypeCheck builds an incremental program
 * only when the tsconfig asks for one.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

/** compilerOptions.incremental of a tsconfig file, or undefined when it is not set. */
function incrementalSetting(path: string): unknown {
	const config: unknown = JSON.parse(
		readFileSync(resolve(process.cwd(), path), "utf8"),
	);
	if (typeof config !== "object" || config === null) return undefined;
	const options: unknown = Reflect.get(config, "compilerOptions");
	if (typeof options !== "object" || options === null) return undefined;
	return Reflect.get(options, "incremental");
}

describe("type checking runs in full, never from a saved cache", () => {
	it("turns incremental compilation off in the root tsconfig", () => {
		expect(incrementalSetting("tsconfig.json")).toBe(false);
	});

	it.each(["tests/integration/tsconfig.json", "tests/e2e/tsconfig.json"])(
		"%s inherits that setting and does not turn it back on",
		(path) => {
			expect(incrementalSetting(path)).toBeUndefined();
		},
	);
});
