/**
 * One focus style (QA 2026-11-28 S-06, D10): the primitives' 3px opaque
 * ring-ring.
 *
 * Controls drew their own: the onboarding tour's close a 2px ring offset 2px
 * on any focus, the skip link and sidebar logo a 2px primary ring, the data
 * table's column header a 2px outline offset 2px and its filter clear buttons
 * a 1px ring, the property row and action bar buttons a 2px ring offset 1px
 * over Button's own, the slider thumb 4px, the marketing cards 2px. The base
 * `*:focus-visible` rule drew a 2px outline offset 2px in a 4px ring/20 halo
 * for every control without a style of its own.
 *
 * This scan reads every non-test .ts/.tsx under src/app and src/components and
 * fails on a focus-state ring width other than 3px (or 0, which removes one),
 * a focus-state ring offset and a focus-state outline width or offset; and it
 * reads globals.css' base rule. `REVIEWED` holds the one kept on purpose.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = process.cwd();

const REVIEWED: Record<string, string> = {
	"src/components/ui/calendar.tsx":
		"the focused day's ring sits on a 2px background offset: on the today cell's solid accent the bare ring read 1.75:1 (divergence register)",
};

function sources(): string[] {
	const out: string[] = [];
	for (const dir of ["src/app", "src/components"]) {
		for (const entry of readdirSync(join(ROOT, dir), {
			recursive: true,
			withFileTypes: true,
		})) {
			if (!entry.isFile() || !/\.tsx?$/.test(entry.name)) continue;
			const path = relative(ROOT, join(entry.parentPath, entry.name));
			if (/__tests__|\.test\.|\.spec\./.test(path)) continue;
			out.push(path);
		}
	}
	return out;
}

/** A variant that applies on focus: focus, focus-visible, a focused group. */
const FOCUS_VARIANT = String.raw`(?:focus|focus-visible|focus-within|has-\[[^\]\s]*focus[^\]\s]*\]|group-data-\[focused=true\]\/\w+)`;

const OFF_STYLE = new RegExp(
	String.raw`(?<![\w-])${FOCUS_VARIANT}:(?:ring-(?:1|2|4|8)|ring-offset-\d+|outline-(?:1|2|4|8)|outline-offset-\d+)(?![\w\[-])`,
);

/** The source with its comments blanked, newlines kept. */
function withoutComments(source: string): string {
	const blank = (text: string) => text.replace(/[^\n]/g, " ");
	return source
		.replace(/\/\*[\s\S]*?\*\//g, blank)
		.replace(
			/(^|[^:"'`])\/\/[^\n]*/g,
			(match, lead: string) => lead + blank(match.slice(lead.length)),
		);
}

function offenders(file: string, source: string): string[] {
	const found: string[] = [];
	withoutComments(source)
		.split("\n")
		.forEach((text, index) => {
			const match = OFF_STYLE.exec(text);
			if (match) found.push(`${file}:${index + 1} ${match[0]}`);
		});
	return found;
}

describe("one focus style", () => {
	it("draws no focus ring but the 3px one outside the reviewed site", () => {
		const found: string[] = [];
		let scanned = 0;
		for (const file of sources()) {
			scanned += 1;
			if (REVIEWED[file]) continue;
			found.push(...offenders(file, readFileSync(join(ROOT, file), "utf8")));
		}
		expect(scanned).toBeGreaterThan(500);
		expect(found).toEqual([]);
		// The reviewed site still draws what it is reviewed for.
		const calendar = readFileSync(
			join(ROOT, "src/components/ui/calendar.tsx"),
			"utf8",
		);
		expect(
			offenders("src/components/ui/calendar.tsx", calendar).length,
		).toBeGreaterThan(0);
	});

	it("draws the base focus-visible style as the same 3px opaque ring", () => {
		const css = readFileSync(join(ROOT, "src/app/globals.css"), "utf8");
		const rule = /\*:focus-visible\s*\{([^}]*)\}/.exec(css)?.[1] ?? "";
		expect(rule).toMatch(/outline:\s*3px solid var\(--color-ring\);/);
		expect(rule).toMatch(/outline-offset:\s*0;/);
		expect(rule).not.toMatch(/box-shadow|color-mix/);
	});

	it("catches the shapes it names (positive controls)", () => {
		const file = "src/components/x.tsx";
		for (const shape of [
			"focus:ring-2 focus:ring-ring focus:ring-offset-2",
			"focus-visible:ring-1 focus-visible:ring-ring",
			"focus-visible:outline-2 focus-visible:outline-offset-2",
			"hover:ring-4 focus-visible:ring-4",
			"has-[a:focus-visible]:ring-2 has-[a:focus-visible]:ring-ring",
			"group-data-[focused=true]/day:ring-offset-2",
		]) {
			expect(offenders(file, `className="${shape}"`)).toHaveLength(1);
		}
		for (const shape of [
			"outline-none focus-visible:ring-[3px] focus-visible:ring-ring",
			"focus-visible:ring-0",
			"focus-visible:ring-[3px] focus-visible:ring-inset",
			"has-[a:focus-visible]:ring-[3px]",
			"ring-2 ring-primary/70",
		]) {
			expect(offenders(file, `className="${shape}"`)).toEqual([]);
		}
		expect(offenders(file, "// was focus:ring-2 focus:ring-offset-2")).toEqual(
			[],
		);
	});
});
