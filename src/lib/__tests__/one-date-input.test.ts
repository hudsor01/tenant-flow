/**
 * `DateInput` (`#lib/forms/fields/date-input`) is the app's one date control
 * (fix list P3 UX-12): a raw date input has no year bounds and no message.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = join(import.meta.dirname, "../../..");
const DATE_INPUT = "src/lib/forms/fields/date-input.tsx";
/** `type="date"`, `type={"date"}` or `type='date'` on an element. */
const RAW_DATE_TYPE = /\btype=\{?\s*["'`]date["'`]/;

/** Comments may name the attribute; only code renders it. */
function rendersRawDate(source: string): boolean {
	return RAW_DATE_TYPE.test(
		source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, ""),
	);
}

describe("raw date inputs", () => {
	const files = readdirSync(join(ROOT, "src"), { recursive: true })
		.map((file) => `src/${String(file)}`)
		.filter((file) => file.endsWith(".tsx") && !file.includes(".test."));

	it("appear in DateInput only", () => {
		expect(files.length).toBeGreaterThan(300);
		const raw = files.filter((file) =>
			rendersRawDate(readFileSync(join(ROOT, file), "utf8")),
		);
		expect(raw).toEqual([DATE_INPUT]);
	});

	it("are found in each way of writing the attribute", () => {
		expect(rendersRawDate('<Input type="date" />')).toBe(true);
		expect(rendersRawDate('<input type={"date"} />')).toBe(true);
		expect(rendersRawDate('/* <input type="date"> */')).toBe(false);
		expect(rendersRawDate('<DateInput value="" />')).toBe(false);
	});
});
