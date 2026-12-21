/**
 * The detail page's contact links: a phone number as typed becomes a tel: link
 * of its digits (and a leading +); an email becomes a mailto: link.
 */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { telHref } from "#lib/formatters/phone";
import { mailtoHref } from "../maintenance-utils";

describe("the contact links", () => {
	it("dial a phone number's digits", () => {
		expect(telHref("(555) 010-2000")).toBe("tel:5550102000");
		expect(telHref("+1 555.010.2000")).toBe("tel:+15550102000");
	});

	it("make no link without something to dial or mail", () => {
		expect(telHref(null)).toBeUndefined();
		expect(telHref("")).toBeUndefined();
		expect(telHref("ext. only")).toBeUndefined();
		expect(mailtoHref(null)).toBeUndefined();
		expect(mailtoHref("")).toBeUndefined();
	});

	it("mail an email address", () => {
		expect(mailtoHref("jobs@aceplumbing.example")).toBe(
			"mailto:jobs@aceplumbing.example",
		);
	});
});

// Fix list 2026-12 UX-10: the tenants page built its own link from the phone
// as typed, spaces and brackets included.
it("no source builds a tel: link but telHref", () => {
	const files = execFileSync("git", ["ls-files", "--", "src"], {
		encoding: "utf8",
	})
		.split("\n")
		.filter((file) => /\.tsx?$/.test(file) && !file.includes(".test."));
	expect(
		files.filter((file) => readFileSync(file, "utf8").includes("tel:$" + "{")),
	).toEqual(["src/lib/formatters/phone.ts"]);
});
