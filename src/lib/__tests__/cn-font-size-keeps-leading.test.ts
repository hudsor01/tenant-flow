/**
 * cn(): a caller's font size keeps a primitive's line-height. tailwind-merge
 * 3.7.2 made `text-*` drop an earlier `leading-*` again (3.7.1 kept both), so
 * CardTitle (leading-none), FieldLabel (leading-snug), FieldDescription
 * (leading-normal) and others lost their leading when a caller passed a size:
 * 49 elements' line-height changed. TAILWIND_MERGE_EXTENSION's override
 * keeps both, as Tailwind 4 resolves them (the leading wins).
 */
import { describe, expect, it } from "vitest";
import { cn } from "#lib/utils";

describe("cn keeps a primitive's leading under a caller's font size", () => {
	it.each([
		[
			"leading-none font-semibold",
			"text-base",
			"leading-none font-semibold text-base",
		],
		["text-sm leading-normal", "text-xs", "leading-normal text-xs"],
		["leading-snug", "text-caption", "leading-snug text-caption"],
	])("%s + %s", (primitive, caller, merged) => {
		expect(cn(primitive, caller)).toBe(merged);
	});

	it("still lets a size with its own line height replace the leading", () => {
		expect(cn("leading-none", "text-lg/7")).toBe("text-lg/7");
	});

	it("still lets a later font size replace an earlier one", () => {
		expect(cn("text-sm", "text-base")).toBe("text-base");
	});
});
