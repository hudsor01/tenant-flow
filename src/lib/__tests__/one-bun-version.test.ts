/**
 * One Bun version everywhere: package.json's packageManager, every workflow's
 * setup-bun step and Vercel's install command. They are separate strings, and
 * Vercel otherwise installs with whichever Bun 1 it ships.
 */
import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

function read(path: string): string {
	return readFileSync(resolve(process.cwd(), path), "utf8");
}

const VERSION = /"packageManager": "bun@(\d+\.\d+\.\d+)"/.exec(
	read("package.json"),
)?.[1];

describe("one Bun version", () => {
	it("is pinned exactly in package.json", () => {
		expect(VERSION).toBeDefined();
	});

	it("is the version every workflow sets up", () => {
		const pins = readdirSync(resolve(process.cwd(), ".github/workflows"))
			.filter((file) => file.endsWith(".yml"))
			.flatMap((file) =>
				[
					...read(`.github/workflows/${file}`).matchAll(/bun-version: (\S+)/g),
				].map((match) => `${file} ${match[1]}`),
			);
		expect(pins.length).toBeGreaterThan(0);
		expect(pins.filter((pin) => !pin.endsWith(` ${VERSION}`))).toEqual([]);
	});

	it("is the version Vercel installs with", () => {
		expect(read("vercel.json")).toContain(
			`"installCommand": "bunx bun@${VERSION} install --frozen-lockfile"`,
		);
	});
});
