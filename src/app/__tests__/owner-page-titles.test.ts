/**
 * Owner route titles (QA 2026-11-28 L-04 / D-04).
 *
 * `ownerPageMetadata()` writes `title.absolute`, which opts out of every
 * ancestor `title.template`. Once any ancestor layout uses it, a descendant's
 * plain `metadata = { title: "X" }` no longer gets the root "%s | TenantFlow"
 * template, so its tab title depends on where the route sits in the tree. Two
 * rules keep every owner tab titled:
 *
 * 1. No exported `metadata` object under `src/app/(owner)` sets a plain
 *    top-level `title:` — the title comes from `ownerPageMetadata(...)`
 *    (spread it when the route adds a field such as `robots`).
 * 2. Every owner `page.tsx` resolves its title from `ownerPageMetadata` in the
 *    page itself or in a layout between it and `(owner)/` — otherwise the
 *    route falls back to the generic marketing title.
 *
 * Intercepting-modal slots (`@modal`) render over a page that owns the title,
 * so they are not scanned.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { describe, expect, it } from "vitest";

const cwd = process.cwd();
const OWNER_ROOT = join(cwd, "src/app/(owner)");

function walkRouteFiles(root: string): string[] {
	const entries = readdirSync(root, { recursive: true, withFileTypes: true });
	const files: string[] = [];
	for (const entry of entries) {
		if (!entry.isFile()) continue;
		if (entry.name !== "page.tsx" && entry.name !== "layout.tsx") continue;
		const absPath = join(entry.parentPath, entry.name);
		if (absPath.includes("/@modal/")) continue;
		if (absPath.includes("/__tests__/")) continue;
		files.push(absPath);
	}
	return files.sort();
}

/** The object literal assigned to `export const metadata`, or null. */
function exportedMetadataLiteral(source: string): string | null {
	const start = source.search(
		/export const metadata(?::\s*Metadata)?\s*=\s*\{/,
	);
	if (start === -1) return null;
	const open = source.indexOf("{", start);
	let depth = 0;
	for (let i = open; i < source.length; i++) {
		const ch = source[i];
		if (ch === "{") depth++;
		if (ch === "}") {
			depth--;
			if (depth === 0) return source.slice(open, i + 1);
		}
	}
	return null;
}

/** True when the literal sets `title:` at its own top level (depth 1). */
function hasTopLevelTitle(literal: string): boolean {
	let depth = 0;
	for (let i = 0; i < literal.length; i++) {
		const ch = literal[i];
		if (ch === "{" || ch === "[" || ch === "(") depth++;
		else if (ch === "}" || ch === "]" || ch === ")") depth--;
		else if (depth === 1 && /^title\s*:/.test(literal.slice(i))) {
			const prev = literal[i - 1] ?? "";
			if (!/[\w$]/.test(prev)) return true;
		}
	}
	return false;
}

function usesOwnerPageMetadata(file: string): boolean {
	return (
		existsSync(file) && /ownerPageMetadata\(/.test(readFileSync(file, "utf8"))
	);
}

/** Layouts from the page's own directory up to (but excluding) `(owner)/`. */
function titleSources(pageFile: string): string[] {
	const sources = [pageFile];
	let dir = dirname(pageFile);
	while (dir.startsWith(OWNER_ROOT) && dir !== OWNER_ROOT) {
		sources.push(join(dir, "layout.tsx"));
		dir = dirname(dir);
	}
	return sources;
}

const routeFiles = walkRouteFiles(OWNER_ROOT);
const pageFiles = routeFiles.filter((f) => f.endsWith("/page.tsx"));

describe("owner route titles", () => {
	it("finds the owner route files", () => {
		expect(pageFiles.length).toBeGreaterThan(40);
	});

	for (const abs of routeFiles) {
		const rel = relative(cwd, abs);
		it(`${rel} sets no plain-string metadata title`, () => {
			const literal = exportedMetadataLiteral(readFileSync(abs, "utf8"));
			expect(
				literal !== null && hasTopLevelTitle(literal),
				`${rel}: use ownerPageMetadata(title, description) instead of a plain \`title:\``,
			).toBe(false);
		});
	}

	for (const abs of pageFiles) {
		const rel = relative(cwd, abs);
		it(`${rel} takes its title from ownerPageMetadata`, () => {
			expect(
				titleSources(abs).some(usesOwnerPageMetadata),
				`${rel}: neither the page nor a layout above it calls ownerPageMetadata`,
			).toBe(true);
		});
	}
});

describe("meta: metadata title detection", () => {
	it("flags a plain top-level title", () => {
		const literal = exportedMetadataLiteral(
			'export const metadata: Metadata = {\n\ttitle: "Vendors",\n};',
		);
		expect(literal !== null && hasTopLevelTitle(literal)).toBe(true);
	});

	it("ignores nested openGraph and twitter titles", () => {
		const literal = exportedMetadataLiteral(
			'export const metadata: Metadata = {\n\topenGraph: { title: "A" },\n\ttwitter: { title: "B" },\n};',
		);
		expect(literal !== null && hasTopLevelTitle(literal)).toBe(false);
	});

	it("accepts a spread of ownerPageMetadata", () => {
		const literal = exportedMetadataLiteral(
			'export const metadata: Metadata = {\n\t...ownerPageMetadata("Checkout", "Done"),\n\trobots: "noindex",\n};',
		);
		expect(literal !== null && hasTopLevelTitle(literal)).toBe(false);
	});

	it("ignores compound keys such as subtitle", () => {
		const literal = exportedMetadataLiteral(
			'export const metadata = {\n\tsubtitle: "x",\n};',
		);
		expect(literal !== null && hasTopLevelTitle(literal)).toBe(false);
	});
});
