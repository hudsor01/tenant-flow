/**
 * The Meta Business domain verification tag for tenantflow.app (the Hudson
 * Digital Solutions portfolio). Meta reads it from the server-rendered head of
 * the home page and can re-check it later, so the tag must stay in the root
 * layout's <head> while the domain is verified there.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const LAYOUT = readFileSync(join(process.cwd(), "src/app/layout.tsx"), "utf8");

/** The root layout's <head> block, or "" when there is none. */
function headOf(source: string): string {
	const start = source.indexOf("<head>");
	const end = source.indexOf("</head>");
	return start >= 0 && end > start ? source.slice(start, end) : "";
}

describe("Meta domain verification", () => {
	it("renders the facebook-domain-verification tag in the root layout's head", () => {
		expect(headOf(LAYOUT)).toMatch(
			/<meta\s+name="facebook-domain-verification"\s+content="t80dukh4msc6jhdavabhex5lleye68"\s*\/>/,
		);
	});
});
