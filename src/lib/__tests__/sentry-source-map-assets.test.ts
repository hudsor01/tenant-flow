/**
 * The Turbopack upload hands each `sourcemaps.assets` entry to the Sentry CLI
 * as a folder path, so a glob matches nothing and no source map is uploaded;
 * `silent: true` hides the warning (v10.0 audit).
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

function sourceMapAssets(config: string): string[] {
	const list = config.match(/^\s*assets: \[([^\]]*)\]/m)?.[1];
	if (list === undefined) throw new Error("no sourcemaps.assets");
	return [...list.matchAll(/"([^"]+)"/g)].map((match) => match[1] ?? "");
}

const isFolder = (asset: string) => !/[*?{}[\]!]|\.[a-z]+$/.test(asset);

describe("sourcemaps.assets in next.config.ts", () => {
	it("is the browser chunks folder", () => {
		const assets = sourceMapAssets(
			readFileSync(join(process.cwd(), "next.config.ts"), "utf8"),
		);
		expect(assets).toEqual([".next/static/chunks"]);
		expect(assets.every(isFolder)).toBe(true);
	});

	it("rejects the globs that uploaded nothing (negative control)", () => {
		const old = sourceMapAssets(
			'\tassets: [".next/static/chunks/app/**", ".next/static/chunks/*.js"],',
		);
		expect(old).toHaveLength(2);
		expect(old.some(isFolder)).toBe(false);
	});
});
