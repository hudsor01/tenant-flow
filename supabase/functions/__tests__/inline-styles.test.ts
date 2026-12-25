/**
 * The PDF service deletes <style> blocks and keeps `style` attributes, so
 * generate-pdf writes the rules onto the elements. Every document it prints
 * is held here to the CSS that survives: the inliner's selectors, and no
 * `display`, which the service drops.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { buildTemplateHtml } from "#app/(owner)/documents/templates/components/build-template-html";
import { buildDepositLetterHtml } from "#lib/notices/deposit-letter-html";
import { buildLateNoticeHtml } from "#lib/notices/late-rent-notice-html";
import { inlineStyles, unsupportedSelectors } from "../_shared/inline-styles";

const wrap = (css: string, body: string) =>
	`<html><head><style>${css}</style></head><body>${body}</body></html>`;

function page(html: string): Document {
	return new DOMParser().parseFromString(html, "text/html");
}

/** An element's own `style` after inlining, as written. */
const styleOf = (css: string, body: string, selector: string) =>
	page(inlineStyles(wrap(css, body)))
		.querySelector(selector)
		?.getAttribute("style");

const deposit = buildDepositLetterHtml({
	letterDate: "2026-12-25",
	tenantName: 'Jordan "JJ" <b>Example</b>',
	propertyAddress: "12 Main St",
	ownerName: "Pat Owner",
	ownerEmail: "owner@example.com",
	movedOutOn: null,
	received: 100,
	deductions: [{ id: "a", label: "Cleaning", date: "2026-12-10", amount: 20 }],
	totalDeducted: 20,
	returns: [],
	totalReturned: 0,
	balance: 80,
	note: "",
});

const DOCUMENTS: Record<string, string> = {
	"deposit letter": deposit,
	"late notice": buildLateNoticeHtml({
		noticeDate: "2026-12-14",
		tenantName: "Jordan Example",
		propertyAddress: "12 Main St",
		unitLabel: null,
		ownerName: null,
		ownerEmail: "owner@example.com",
		lines: [
			{ description: "Rent", dueDate: "2026-12-01", amount: 10, unpaid: 10 },
		],
		totalOwed: 10,
		rentIsLate: true,
		lateFee: null,
		note: "",
	}),
	template: buildTemplateHtml({
		templateTitle: "Notice",
		branding: {
			companyName: "Example Rentals",
			logoUrl: null,
			primaryColor: "#0064ef",
		},
		customFields: [{ label: "Pets", value: "None" }],
		clauses: [{ id: "c", text: "Quiet hours" }],
		data: { moveInDate: "2026-12-01" },
	}),
	// Read as source: the values in them are not styles.
	report: readFileSync("supabase/functions/_shared/report-html.ts", "utf8"),
	"work order": readFileSync(
		"src/components/maintenance/detail/work-order-template.ts",
		"utf8",
	),
	"rent increase notice": readFileSync(
		"src/components/leases/rent-increase-notice-dialog.tsx",
		"utf8",
	),
};

describe("every document sent to the PDF service", () => {
	it.each(Object.entries(DOCUMENTS))(
		"%s uses only styles that print",
		(_name, html) => {
			const css = /<style>([\s\S]*?)<\/style>/.exec(html)?.[1] ?? "";
			expect(css).toMatch(/h1 \{/);
			expect(unsupportedSelectors(html)).toEqual([]);
			expect(css).not.toMatch(/display|gap:|flex/);
		},
	);
});

describe("inlineStyles", () => {
	it("changes nothing but the styles, and keeps the text's escaping", () => {
		const html = inlineStyles(deposit);
		expect(
			html
				.replace(/(<body[^>]*>)<div style="[^"]*">/, "$1")
				.replace("</div></body>", "</body>")
				.replaceAll(/ style="[^"]*"/g, ""),
		).toBe(deposit);
		expect(page(html).body.textContent).toContain(
			'To: Jordan "JJ" <b>Example</b>',
		);
	});

	it("draws the deposit letter's table: borders, right-aligned money, bold totals", () => {
		const cells = [
			...page(inlineStyles(deposit)).querySelectorAll<HTMLElement>("td"),
		];
		for (const cell of cells) expect(cell.style.border).toContain("1px solid");
		const cell = (text: string) =>
			cells.find((each) => each.textContent === text)?.style;
		expect(cell("$100.00")?.textAlign).toBe("right");
		expect(cell("Total deductions")?.fontWeight).toBe("700");
		expect(cell("Cleaning")?.fontWeight).toBe("");
	});

	it("ranks a class over a tag, and a later rule over an equal one", () => {
		expect(
			styleOf(
				".a { color: red } p { color: blue } .a { margin: 0 }",
				'<p class="a">x</p>',
				"p",
			),
		).toBe("color: red; margin: 0");
	});

	it("matches a descendant at any depth, and nothing outside it", () => {
		const css = ".t tfoot td { color: red }";
		const body =
			'<table class="t"><tbody><tr><td id="in">1</td></tr></tbody><tfoot><tr><td id="foot">2</td></tr></tfoot></table><table><tfoot><tr><td id="out">3</td></tr></tfoot></table>';
		expect(styleOf(css, body, "#foot")).toBe("color: red");
		expect(styleOf(css, body, "#in")).toBeNull();
		expect(styleOf(css, body, "#out")).toBeNull();
	});

	it("is not thrown off by an element with no closing tag", () => {
		expect(
			styleOf(".a p { color: red }", '<div><br class="a"><p>x</p></div>', "p"),
		).toBeNull();
	});

	it("keeps an element's own style over the rules", () => {
		expect(
			styleOf(
				"td { text-align: left; color: red }",
				'<table><tr><td style="text-align:right;">1</td></tr></table>',
				"td",
			),
		).toBe("color: red; text-align: right");
	});

	it("moves the body's font to a wrapper the service keeps, without its margin", () => {
		expect(
			styleOf(
				"body { font-family: 'Helvetica Neue', Arial; margin: 48px }",
				"<p>x</p>",
				"body > div",
			),
		).toBe("font-family: 'Helvetica Neue', Arial");
	});

	it("names the selectors it cannot write", () => {
		expect(
			unsupportedSelectors(wrap("a > b { x: y } p:hover, p { x: y }", "")),
		).toEqual(["a > b", "p:hover"]);
	});
});
