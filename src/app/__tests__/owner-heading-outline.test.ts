/**
 * Owner report and analytics headings never skip a level (QA 2026-11-28
 * X-01): /analytics/financial and /reports/expenses went h1 then h3, as did
 * the other analytics and report sections, the insights sections and the
 * units page, whose tiles' h3s came before its h1.
 *
 * Every file below renders a page's sections directly under its h1, so none
 * may use an h3 (or deeper) at all. A section heading is an h2 that keeps an
 * h3's look (`text-title-3 tracking-normal` where its classes set no size):
 * globals.css styles h2 larger and tighter than h3 in `@layer base`.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { loadProjectDesignSystem } from "#test/utils/tailwind-engine";

const ROOT = process.cwd();

const SECTION_FILES = [
	"src/app/(owner)/analytics/financial/page.tsx",
	"src/app/(owner)/analytics/overview/page.tsx",
	"src/app/(owner)/analytics/property-performance/page.tsx",
	"src/app/(owner)/reports/expenses/_components/expense-category-breakdown.tsx",
	"src/app/(owner)/reports/balance-sheet/balance-section.tsx",
	"src/app/(owner)/reports/balance-sheet/equity-section.tsx",
	"src/app/(owner)/reports/cash-flow/cash-flow-breakdown.tsx",
	"src/app/(owner)/reports/cash-flow/cash-flow-activity.tsx",
	"src/app/(owner)/reports/income-statement/income-statement-page-breakdowns.tsx",
	"src/app/(owner)/reports/income-statement/income-statement-page-net-summary.tsx",
	"src/components/analytics/property-insights-section.tsx",
	"src/components/analytics/maintenance-insights-section.tsx",
	"src/components/analytics/lease-insights-section.tsx",
];

const SIZE_CLASS =
	/(^|\s)(text-(xs|sm|base|lg|xl|2xl|3xl|title-\d|caption)|typography-[\w-]+)(\s|$)/;

describe("owner section headings", () => {
	for (const rel of SECTION_FILES) {
		const source = readFileSync(join(ROOT, rel), "utf8");

		it(`${rel} uses no heading below h2`, () => {
			expect(source).not.toMatch(/<h[3-6][\s>]/);
		});

		it(`${rel} keeps each h2 at an h3's size and tracking`, () => {
			const classes = [...source.matchAll(/<h2 className="([^"]*)"/g)].map(
				(m) => m[1] ?? "",
			);
			expect(classes.length).toBeGreaterThan(0);
			for (const cls of classes) {
				expect(cls, `${rel}: "${cls}"`).toMatch(/(^|\s)tracking-normal(\s|$)/);
				if (!SIZE_CLASS.test(cls.replace("text-title-3", ""))) {
					expect(cls, `${rel}: "${cls}"`).toMatch(/(^|\s)text-title-3(\s|$)/);
				}
			}
		});
	}

	// The units list's tiles are Stat tiles now, whose labels are no headings
	// (QA 2026-11-29 F20, F21): the page's one heading is its h1.
	it("gives the units page an h1 and its tiles no heading", () => {
		const page = readFileSync(
			join(ROOT, "src/app/(owner)/units/page.tsx"),
			"utf8",
		);
		const tiles = readFileSync(
			join(ROOT, "src/app/(owner)/units/units-stat-cards.tsx"),
			"utf8",
		);
		expect(page).toMatch(/<h1[\s>]/);
		expect(page).not.toMatch(/<h[2-6][\s>]/);
		expect(tiles).not.toMatch(/<h[1-6][\s>]/);
		expect(tiles).toContain("<StatLabel>");
	});

	// Neither pin may be inert: each compiles to the declaration an h3 gets
	// from @layer base (font-size var(--text-title-3), letter-spacing normal).
	it("compiles both pins to an h3's size and tracking", async () => {
		const designSystem = await loadProjectDesignSystem();
		const [size, tracking] = designSystem.candidatesToCss([
			"text-title-3",
			"tracking-normal",
		]);
		expect(size).toMatch(/font-size:\s*var\(--text-title-3\)/);
		expect(tracking).toMatch(/letter-spacing:\s*var\(--tracking-normal\)/);
	}, 30_000);
});
