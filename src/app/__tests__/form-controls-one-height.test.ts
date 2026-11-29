/**
 * Text and select controls render through the primitives at one height (QA
 * 2026-11-28 S-01, S-06; D9, D10).
 *
 * Hand-styled controls drew their own height and focus ring: Settings' Contact
 * Email, Phone and password inputs were 40px with a `focus:ring-primary/20`
 * ring (under WCAG 1.4.11's 3:1), the inspection inputs 36px with a 1px ring,
 * the lead magnet's email field a 2px offset ring, the data table's filter
 * inputs and rows-per-page select 32px. The primitives (Input, NativeSelect,
 * SelectTrigger, InputGroup, Checkbox) draw the 44px control and the opaque
 * 3px ring-ring. This scan reads every non-test .tsx under src/app and
 * src/components (the primitives in src/components/ui excepted) and fails on:
 * - a raw `<input>`, `<select>` or `<textarea>` that the user sees (a file
 *   input behind a dropzone or a styled label, and `REVIEWED_RAW`, excepted);
 * - an `<Input>`, `<SelectTrigger>` or `<NativeSelect>` whose class string
 *   sets a height of its own (h-7 to h-10);
 * - a translucent hand-drawn focus ring (`focus:ring-<token>/<alpha>`).
 */
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = process.cwd();

const REVIEWED_RAW: Record<string, string> = {
	"src/components/applications/rental-application-form.tsx":
		"the honeypot field: off screen, aria-hidden, tabIndex -1, for bots only",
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

/** Each opening tag of `names`, read to its first `>` outside braces. */
function openingTags(
	source: string,
	names: readonly string[],
): { line: number; tag: string }[] {
	const tags: { line: number; tag: string }[] = [];
	const pattern = new RegExp(`<(${names.join("|")})(?=[\\s/>])`, "g");
	for (const match of source.matchAll(pattern)) {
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

/** A file input the user never sees: a dropzone's, or one behind a label. */
function isHiddenFileInput(tag: string): boolean {
	if (/\{\.\.\.getInputProps\(\)\}/.test(tag)) return true;
	return (
		/type="file"/.test(tag) && /(?<![\w:-])(sr-only|hidden)(?![\w-])/.test(tag)
	);
}

const OWN_HEIGHT = /(?<![\w:/-])h-(7|8|9|10)(?![\w./-])/;
const TRANSLUCENT_FOCUS_RING = /(?<![\w-])focus:ring-[a-z-]+\/\d+/;

/** The source with its comments blanked, newlines kept (prose names tags). */
function withoutComments(source: string): string {
	const blank = (text: string) => text.replace(/[^\n]/g, " ");
	return source
		.replace(/\/\*[\s\S]*?\*\//g, blank)
		.replace(
			/(^|[^:"'`])\/\/[^\n]*/g,
			(match, lead: string) => lead + blank(match.slice(lead.length)),
		);
}

function offenders(file: string, raw: string): string[] {
	const source = withoutComments(raw);
	const found: string[] = [];
	for (const { line, tag } of openingTags(source, [
		"input",
		"select",
		"textarea",
	])) {
		if (isHiddenFileInput(tag) || REVIEWED_RAW[file]) continue;
		found.push(`${file}:${line} raw control`);
	}
	for (const { line, tag } of openingTags(source, [
		"Input",
		"SelectTrigger",
		"NativeSelect",
	])) {
		if (OWN_HEIGHT.test(tag)) found.push(`${file}:${line} own height`);
	}
	source.split("\n").forEach((text, index) => {
		if (TRANSLUCENT_FOCUS_RING.test(text)) {
			found.push(`${file}:${index + 1} translucent focus ring`);
		}
	});
	return found;
}

describe("text and select controls use the primitives at one height", () => {
	it("leaves no hand-styled or hand-sized control outside the reviewed sites", () => {
		const found: string[] = [];
		let scanned = 0;
		for (const file of sources()) {
			scanned += 1;
			found.push(...offenders(file, readFileSync(join(ROOT, file), "utf8")));
		}
		expect(scanned).toBeGreaterThan(500);
		expect(found).toEqual([]);
	});

	it("still sees the reviewed and hidden controls it skips", () => {
		const honeypot = readFileSync(
			join(ROOT, "src/components/applications/rental-application-form.tsx"),
			"utf8",
		);
		expect(openingTags(honeypot, ["input"])).toHaveLength(1);
		const documents = readFileSync(
			join(ROOT, "src/components/documents/documents-section.tsx"),
			"utf8",
		);
		const [fileInput] = openingTags(documents, ["input"]);
		expect(fileInput && isHiddenFileInput(fileInput.tag)).toBe(true);
	});

	it("catches the shapes it names (positive controls)", () => {
		const file = "src/components/x.tsx";
		expect(
			offenders(
				file,
				'<input id="a" onChange={(e) => set(e.target.value)} className="h-10" />',
			),
		).toEqual([`${file}:1 raw control`]);
		expect(offenders(file, '<select id="b">')).toEqual([
			`${file}:1 raw control`,
		]);
		expect(offenders(file, '<Input className="h-8 w-40" />')).toEqual([
			`${file}:1 own height`,
		]);
		expect(
			offenders(file, '<SelectTrigger className="h-9 w-18 data-size:h-9">'),
		).toEqual([`${file}:1 own height`]);
		expect(
			offenders(file, 'className="focus:ring-2 focus:ring-primary/20"'),
		).toEqual([`${file}:1 translucent focus ring`]);
		// Prose naming a tag, the primitive at its own height, a width, a file
		// input behind a label.
		expect(offenders(file, "{/* the <input> it renders */}")).toEqual([]);
		expect(offenders(file, "// a native <select>")).toEqual([]);
		expect(offenders(file, '<Input className="w-40 lg:w-56" />')).toEqual([]);
		expect(offenders(file, '<Input className="min-h-10" />')).toEqual([]);
		expect(
			offenders(file, '<input type="file" className="sr-only" />'),
		).toEqual([]);
		expect(offenders(file, "<input {...getInputProps()} />")).toEqual([]);
	});
});
