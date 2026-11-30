/**
 * Every form field is built from shadcn's Field anatomy (QA 2026-11-29 F33):
 * `Field` + `FieldLabel` + the control + `FieldDescription` + `FieldError`,
 * with `data-invalid` on the Field and `aria-invalid` on the control, as
 * https://ui.shadcn.com/docs/components/radix/field and the TanStack Form guide
 * build it. Fields built from a bare `Label` (or a raw `<label>`) and a
 * hand-rolled error paragraph drew no invalid state: the primitives style
 * `aria-invalid` and `data-invalid`, which nothing set.
 *
 * Statically held here:
 * - no file outside `src/components/ui` imports `#components/ui/label` (the
 *   primitives' own `FieldLabel` wraps it);
 * - no raw `<label>` outside `src/components/ui`;
 * - every `<FieldError>` sits in a file that sets `data-invalid` or
 *   `aria-invalid`, so a message never shows beside a control that is not
 *   marked invalid.
 *
 * Standalone controls (search boxes, row checkboxes, toolbar filters) take an
 * `aria-label` and no Field, as shadcn's data-table examples render them;
 * `controls-have-accessible-names.test.ts` holds their names.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = process.cwd();
const SRC = join(ROOT, "src");
const UI_DIR = join(SRC, "components", "ui");

function collect(dir: string, out: string[] = []): string[] {
	for (const entry of readdirSync(dir, { withFileTypes: true })) {
		const path = join(dir, entry.name);
		if (entry.isDirectory()) {
			if (entry.name === "__tests__" || path === UI_DIR) continue;
			collect(path, out);
		} else if (
			entry.name.endsWith(".tsx") &&
			!/\.(test|spec)\.tsx$/.test(entry.name)
		) {
			out.push(path);
		}
	}
	return out;
}

/**
 * Raw `<label>`s that are not form fields, by file and count. The rental
 * application's honeypot is an off-screen, aria-hidden bait input for bots
 * (A-6): plain HTML on purpose, never shown to a person.
 */
const RAW_LABEL_EXEMPT: Record<string, number> = {
	"src/components/applications/rental-application-form.tsx": 1,
};

const files = collect(SRC).map((path) => ({
	file: relative(ROOT, path),
	source: readFileSync(path, "utf8"),
}));

describe("form fields use shadcn's Field anatomy", () => {
	it("reads the app's components (positive control)", () => {
		expect(files.length).toBeGreaterThan(300);
		expect(files.some(({ source }) => source.includes("<FieldLabel"))).toBe(
			true,
		);
	});

	it("imports no bare Label outside the primitives", () => {
		const offenders = files
			.filter(({ source }) => source.includes('from "#components/ui/label"'))
			.map(({ file }) => file);
		expect(offenders).toEqual([]);
	});

	it("renders no raw <label> outside the primitives", () => {
		const counts = Object.fromEntries(
			files
				.map(
					({ file, source }) =>
						[file, (source.match(/<label[\s>]/g) ?? []).length] as const,
				)
				.filter(([, count]) => count > 0),
		);
		expect(counts).toEqual(RAW_LABEL_EXEMPT);
	});

	it("marks the control invalid wherever a FieldError can show", () => {
		const offenders = files
			.filter(
				({ source }) =>
					source.includes("<FieldError") &&
					!/data-invalid=|aria-invalid=/.test(source),
			)
			.map(({ file }) => file);
		expect(offenders).toEqual([]);
	});
});
