/**
 * The late notice document (66.5 D-15, D-16, D-27, D-31; UI-SPEC S7): one
 * LateNoticeData object in, the HTML generate-pdf renders out. It is a
 * courtesy reminder from the owner, so the output must carry no legal-demand
 * wording, no payment link and no TenantFlow payment claim, and every value
 * the owner or the tenant record supplies must reach the HTML escaped. It is
 * headed late rent only when a rent line on it is late (66.5 review cycle 5).
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { formatDate } from "#lib/formatters/date";
import { lateFeeTerms } from "#lib/ledger/late-fee-terms";
import {
	buildLateNoticeHtml,
	type LateNoticeData,
	lateNoticeHeading,
} from "#lib/notices/late-rent-notice-html";
import { formatCurrency } from "#lib/utils/currency";

const BASE: LateNoticeData = {
	noticeDate: "2026-12-14",
	tenantName: "Jordan Tenant",
	propertyAddress: "12 Main St",
	unitLabel: "Unit 4B",
	ownerName: "Pat Owner",
	ownerEmail: "owner@example.com",
	lines: [
		{
			description: "Rent",
			dueDate: "2026-12-01",
			amount: 1450,
			unpaid: 1450,
		},
		{
			description: "Water bill",
			dueDate: "2026-12-05",
			amount: 60.25,
			unpaid: 30.25,
		},
	],
	totalOwed: 1480.25,
	rentIsLate: true,
	lateFee: { amount: 75, graceDays: 5 },
	note: "",
};

const longDate = (ymd: string) => formatDate(ymd, { style: "long" });

/**
 * Phrases a courtesy notice must never contain (D-15, UI-27, T-66.5-14/15):
 * a cure deadline, termination or eviction wording, a statute citation, a
 * link, the copy guard's banned substrings, and the product's name (the
 * notice names only the owner).
 */
const BANNED: readonly RegExp[] = [
	/quit/i,
	/evict/i,
	/terminat/i,
	/deadline/i,
	/within \d+\s*-?\s*days?/i,
	/§/,
	/statute/i,
	/http/i,
	/unpaid rent/i,
	/paid rent/i,
	/pay rent/i,
	/record rent/i,
	/collect rent/i,
	/tenantflow/i,
];

function bannedHits(html: string): string[] {
	return BANNED.filter((pattern) => pattern.test(html)).map(String);
}

const FIXTURES = {
	base: BASE,
	noFee: { ...BASE, lateFee: null },
	noGrace: { ...BASE, lateFee: { amount: 50, graceDays: 0 } },
	noOwnerName: { ...BASE, ownerName: null, note: "Call me" },
	emptyOwnerName: { ...BASE, ownerName: "", unitLabel: null },
	credit: {
		...BASE,
		lines: [
			...BASE.lines,
			{
				description: "Credit",
				dueDate: "2026-12-02",
				amount: -50,
				unpaid: -50,
			},
		],
		totalOwed: 1430.25,
	},
	note: { ...BASE, note: "Please call me this week.\nThanks." },
	unpaidBalance: { ...BASE, rentIsLate: false },
} satisfies Record<string, LateNoticeData>;

describe("buildLateNoticeHtml", () => {
	it("lays out the S7 content in order", () => {
		const html = buildLateNoticeHtml(BASE);
		const ordered = [
			"<h1>Notice of Late Rent</h1>",
			`Date: ${longDate("2026-12-14")}`,
			"<strong>To:</strong> Jordan Tenant",
			"<strong>Property:</strong> 12 Main St, Unit 4B",
			"<strong>From:</strong> Pat Owner",
			"<strong>Contact:</strong> owner@example.com",
			`Our records show the following unpaid balance under your lease as of ${longDate("2026-12-14")}.`,
			"<th>Description</th>",
			"<th>Due date</th>",
			'<th class="money">Amount</th>',
			'<th class="money">Unpaid</th>',
			"<tfoot>",
			"Total owed",
			`Your lease provides for a late fee of ${lateFeeTerms(75, 5)}.`,
			"<h2>How to pay</h2>",
			"Please contact Pat Owner at owner@example.com to arrange payment. If you have already made this payment, thank you, and please disregard this notice.",
			"Sincerely,",
			'<p class="disclaimer">This is a reminder of an unpaid balance under your lease. It is not a legal notice.</p>',
		];
		let from = 0;
		for (const fragment of ordered) {
			const at = html.indexOf(fragment, from);
			expect(at, `"${fragment}" missing or out of order`).toBeGreaterThan(-1);
			from = at + fragment.length;
		}
		expect(html.startsWith("<!DOCTYPE html>")).toBe(true);
	});

	it("heads the notice late rent only when a rent line is late, else an unpaid balance", () => {
		const late = buildLateNoticeHtml(BASE);
		expect(late).toContain("<title>Notice of Late Rent</title>");
		expect(late).toContain("<h1>Notice of Late Rent</h1>");
		expect(late).not.toContain("Unpaid Balance");

		const balance = buildLateNoticeHtml(FIXTURES.unpaidBalance);
		expect(balance).toContain("<title>Notice of Unpaid Balance</title>");
		expect(balance).toContain("<h1>Notice of Unpaid Balance</h1>");
		expect(balance).not.toContain("Late Rent");

		expect(lateNoticeHeading(BASE)).toBe("Notice of Late Rent");
		expect(lateNoticeHeading(FIXTURES.unpaidBalance)).toBe(
			"Notice of Unpaid Balance",
		);
	});

	it("renders one table row per line with its formatted figures", () => {
		const html = buildLateNoticeHtml(BASE);
		const body = html.slice(html.indexOf("<tbody>"), html.indexOf("</tbody>"));
		expect(body.match(/<tr>/g)).toHaveLength(2);
		expect(body).toContain(
			`<tr><td>Rent</td><td>${longDate("2026-12-01")}</td><td class="money">${formatCurrency(1450)}</td><td class="money">${formatCurrency(1450)}</td></tr>`,
		);
		expect(body).toContain(
			`<tr><td>Water bill</td><td>${longDate("2026-12-05")}</td><td class="money">${formatCurrency(60.25)}</td><td class="money">${formatCurrency(30.25)}</td></tr>`,
		);
		const foot = html.slice(html.indexOf("<tfoot>"), html.indexOf("</tfoot>"));
		expect(foot).toContain(
			`<td colspan="3">Total owed</td><td class="money">${formatCurrency(1480.25)}</td>`,
		);
	});

	it("renders the total it is given and never recomputes it (D-31)", () => {
		const html = buildLateNoticeHtml({ ...BASE, totalOwed: 999.99 });
		const foot = html.slice(html.indexOf("<tfoot>"), html.indexOf("</tfoot>"));
		expect(foot).toContain(formatCurrency(999.99));
		expect(foot).not.toContain(formatCurrency(1480.25));
	});

	it("renders a credit line as a negative amount", () => {
		const html = buildLateNoticeHtml(FIXTURES.credit);
		expect(html).toContain(
			`<tr><td>Credit</td><td>${longDate("2026-12-02")}</td><td class="money">${formatCurrency(-50)}</td><td class="money">${formatCurrency(-50)}</td></tr>`,
		);
		expect(formatCurrency(-50)).toBe("-$50.00");
	});

	it("words the late fee through lateFeeTerms, only when the lease has one", () => {
		expect(buildLateNoticeHtml(FIXTURES.noGrace)).toContain(
			"Your lease provides for a late fee of $50, no grace period.",
		);
		const noFee = buildLateNoticeHtml(FIXTURES.noFee);
		expect(noFee).not.toMatch(/late fee/i);
		expect(noFee).not.toContain("Your lease provides");
	});

	it("lets the owner email stand in for a missing name, without repeating it", () => {
		for (const key of ["noOwnerName", "emptyOwnerName"] as const) {
			const html = buildLateNoticeHtml(FIXTURES[key]);
			expect(html).toContain("<strong>From:</strong> owner@example.com");
			expect(html).not.toContain("Contact:");
			expect(html).toContain("Sincerely,<br>owner@example.com");
			expect(html).toContain(
				"Please contact owner@example.com to arrange payment.",
			);
			expect(html).not.toContain("owner@example.com at owner@example.com");
		}
		expect(buildLateNoticeHtml(FIXTURES.noOwnerName)).toContain(
			"<strong>Note from owner@example.com:</strong><br>Call me",
		);
		expect(buildLateNoticeHtml(FIXTURES.emptyOwnerName)).toContain(
			"<strong>Property:</strong> 12 Main St</p>",
		);
	});

	it("includes the owner's note only when there is one", () => {
		expect(buildLateNoticeHtml(BASE)).not.toContain("Note from");
		expect(buildLateNoticeHtml({ ...BASE, note: "  \n " })).not.toContain(
			"Note from",
		);
		expect(buildLateNoticeHtml(FIXTURES.note)).toContain(
			"<p><strong>Note from Pat Owner:</strong><br>Please call me this week.<br>Thanks.</p>",
		);
	});

	it("escapes every value, turning the note's newlines into <br> after escaping", () => {
		const html = buildLateNoticeHtml({
			...BASE,
			tenantName: "<script>alert(1)</script>",
			ownerName: "O'Neil & Co",
			propertyAddress: '1 "Elm" <St>',
			unitLabel: "<i>4B</i>",
			ownerEmail: "o&n@example.com",
			lines: [
				{
					description: "<img src=x onerror=alert(1)>",
					dueDate: "2026-12-01",
					amount: 10,
					unpaid: 10,
				},
			],
			totalOwed: 10,
			note: "Line 1\n<b>2</b>",
		});
		expect(html).not.toContain("<script>");
		expect(html).not.toContain("<b>");
		expect(html).not.toContain("<i>");
		expect(html).not.toContain("<img");
		expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
		expect(html).toContain("O&#39;Neil &amp; Co");
		expect(html).toContain(
			"1 &quot;Elm&quot; &lt;St&gt;, &lt;i&gt;4B&lt;/i&gt;",
		);
		expect(html).toContain("o&amp;n@example.com");
		expect(html).toContain("&lt;img src=x onerror=alert(1)&gt;");
		expect(html).toContain("Line 1<br>&lt;b&gt;2&lt;/b&gt;");
	});

	it("carries no legal-demand, link or product wording in any fixture", () => {
		for (const [name, data] of Object.entries(FIXTURES)) {
			expect(bannedHits(buildLateNoticeHtml(data)), name).toEqual([]);
		}
	});

	it("catches a planted demand with the same banned-word helper (negative control)", () => {
		const planted = buildLateNoticeHtml(BASE).replace(
			"</body>",
			"<p>Pay or quit within 3 days. See https://example.com</p></body>",
		);
		expect(bannedHits(planted)).toEqual(
			expect.arrayContaining([String(/quit/i), String(/http/i)]),
		);
		expect(bannedHits("you must pay or quit")).toContain(String(/quit/i));
		expect(bannedHits("this is unpaid rent")).toEqual(
			expect.arrayContaining([String(/unpaid rent/i), String(/paid rent/i)]),
		);
	});

	it("keeps the builder source ASCII (no em-dash, UI-26)", () => {
		const source = readFileSync(
			"src/lib/notices/late-rent-notice-html.ts",
			"utf8",
		);
		// Printable ASCII plus tab and line breaks: anything else, an em-dash
		// included, fails.
		const nonAscii = /[^\t\n\r -~]/;
		expect(source).not.toMatch(nonAscii);
		expect(buildLateNoticeHtml(BASE)).not.toMatch(nonAscii);
	});
});
