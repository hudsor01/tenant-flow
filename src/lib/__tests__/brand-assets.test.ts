/**
 * vercel.json serves images as `immutable` for a year, so a redrawn icon
 * needs a new URL: the metadata, the web manifest and browserconfig.xml carry
 * one `?v=` tag, on every icon link.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

function read(path: string): string {
	return readFileSync(resolve(process.cwd(), path), "utf8");
}

function iconLinks(path: string, pattern: RegExp): string[] {
	return [...read(path).matchAll(pattern)].map((match) => match[1] ?? "");
}

const LINKS = {
	metadata: iconLinks(
		"src/lib/generate-metadata.ts",
		/url: "(\/(?:favicon|apple-touch-icon)[^"]*)"/g,
	),
	manifest: iconLinks("public/manifest.json", /"src": "([^"]+)"/g),
	browserconfig: iconLinks("public/browserconfig.xml", /logo src="([^"]+)"/g),
};

describe("the icon links' version tag", () => {
	it("is on every icon link, and the same everywhere", () => {
		expect(LINKS.metadata).toHaveLength(4);
		expect(LINKS.manifest.length).toBeGreaterThanOrEqual(4);
		expect(LINKS.browserconfig).toHaveLength(1);
		const tags = Object.values(LINKS)
			.flat()
			.map((link) => link.split("?")[1]);
		expect(tags[0]).toMatch(/^v=\d+$/);
		expect(new Set(tags).size).toBe(1);
	});

	it("points at files that exist", () => {
		for (const link of Object.values(LINKS).flat()) {
			expect(() =>
				readFileSync(resolve(process.cwd(), `public${link.split("?")[0]}`)),
			).not.toThrow();
		}
	});
});

describe("the full logo in the share metadata", () => {
	it("is declared at the size the file has", () => {
		const png = readFileSync(
			resolve(process.cwd(), "public/tenant-flow-logo.png"),
		);
		// A PNG's IHDR: width and height, big-endian, at bytes 16 and 20.
		const [width, height] = [png.readUInt32BE(16), png.readUInt32BE(20)];
		expect(read("src/lib/generate-metadata.ts").replace(/\s+/g, " ")).toContain(
			`/tenant-flow-logo.png\`, width: ${width}, height: ${height},`,
		);
	});
});

describe("the brand blue behind the icon", () => {
	it("is the light theme's primary in both themes", () => {
		const css = read("src/app/globals.css");
		const brand = [...css.matchAll(/\s--brand: ([^;]+);/g)];
		expect(brand).toHaveLength(2);
		const lightPrimary = /--primary: ([^;]+);/.exec(css)?.[1];
		for (const [, value] of brand) expect(value).toBe(lightPrimary);
	});
});
