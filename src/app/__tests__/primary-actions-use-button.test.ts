/**
 * Primary actions render through the Button primitive (QA 2026-11-28 S-02, D9).
 *
 * Hand-styled primary `<button>`s and links drew their own height and radius
 * (Settings' Save Changes 40px at rounded-lg py-2.5, the tenants page's Add
 * Tenant 41px, the error pages' Try Again 48px at px-6 py-3) beside Button's
 * 44px rounded-md. This scan reads every non-test .tsx under src/app and
 * src/components (the primitives in src/components/ui excepted) and fails on a
 * raw `<button>` or `<Link>` whose class string carries the primary action
 * pairing, `bg-primary` with `text-primary-foreground`.
 *
 * `REVIEWED` holds the sites that keep the pairing on purpose, each with why.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = process.cwd();

const REVIEWED: Record<string, string> = {
	"src/app/(owner)/settings/page.tsx":
		"the selected settings tab's fill, a tab state, not an action",
	"src/app/(owner)/reports/expenses/_components/expense-table.tsx":
		"the current page number in the expense pagination, a 32px chip, not an action",
};

function sources(): string[] {
	const out: string[] = [];
	for (const dir of ["src/app", "src/components"]) {
		for (const entry of readdirSync(join(ROOT, dir), {
			recursive: true,
			withFileTypes: true,
		})) {
			if (!entry.isFile() || !entry.name.endsWith(".tsx")) continue;
			const path = relative(ROOT, join(entry.parentPath, entry.name));
			if (path.startsWith("src/components/ui/")) continue;
			if (/__tests__|\.test\.|\.spec\./.test(path)) continue;
			out.push(path);
		}
	}
	return out;
}

/** Each raw `<button` / `<Link` opening tag, read to its first `>` outside braces. */
function openingTags(source: string): { line: number; tag: string }[] {
	const tags: { line: number; tag: string }[] = [];
	for (const match of source.matchAll(/<(button|Link)\b/g)) {
		let depth = 0;
		let end = match.index;
		for (; end < source.length; end += 1) {
			const char = source[end];
			if (char === "{") depth += 1;
			else if (char === "}") depth -= 1;
			else if (char === ">" && depth === 0) break;
		}
		tags.push({
			line: source.slice(0, match.index).split("\n").length,
			tag: source.slice(match.index, end + 1),
		});
	}
	return tags;
}

const PRIMARY = /(?<![\w/:-])bg-primary(?![\w/-])/;
const PRIMARY_TEXT = /(?<![\w/:-])text-primary-foreground(?![\w/-])/;

describe("primary actions use the Button primitive", () => {
	it("leaves no hand-styled primary button or link outside the reviewed sites", () => {
		const offenders: string[] = [];
		let scanned = 0;
		for (const file of sources()) {
			const source = readFileSync(join(ROOT, file), "utf8");
			for (const { line, tag } of openingTags(source)) {
				scanned += 1;
				if (PRIMARY.test(tag) && PRIMARY_TEXT.test(tag) && !REVIEWED[file]) {
					offenders.push(`${file}:${line}`);
				}
			}
		}
		expect(scanned).toBeGreaterThan(200);
		expect(offenders).toEqual([]);
	});

	it("keeps each reviewed site's pairing (the entry is still needed)", () => {
		for (const file of Object.keys(REVIEWED)) {
			const source = readFileSync(join(ROOT, file), "utf8");
			expect(
				openingTags(source).some(
					({ tag }) => PRIMARY.test(tag) && PRIMARY_TEXT.test(tag),
				),
				file,
			).toBe(true);
		}
	});
});
