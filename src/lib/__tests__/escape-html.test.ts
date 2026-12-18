/**
 * The shared browser `escapeHtml` (66.5 D-16; the document template builder,
 * the rent increase notice dialog, the work-order template and the lease
 * template still keep local copies of their own): owner-entered text reaches
 * HTML that generate-pdf renders, so the five markup characters must come
 * out as entities, `&` first so no entity is escaped twice in one pass.
 */
import { describe, expect, it } from "vitest";
import { escapeHtml } from "#lib/escape-html";

describe("escapeHtml", () => {
	it("escapes the five markup characters", () => {
		expect(escapeHtml(`<a href="x">Tom & 'Jo'</a>`)).toBe(
			"&lt;a href=&quot;x&quot;&gt;Tom &amp; &#39;Jo&#39;&lt;/a&gt;",
		);
	});

	it("escapes an existing entity once, ampersand first", () => {
		expect(escapeHtml("&amp;")).toBe("&amp;amp;");
		expect(escapeHtml("&lt;")).toBe("&amp;lt;");
	});

	it("leaves plain text unchanged", () => {
		expect(escapeHtml("Unit 4B, 12 Main St.")).toBe("Unit 4B, 12 Main St.");
	});
});
