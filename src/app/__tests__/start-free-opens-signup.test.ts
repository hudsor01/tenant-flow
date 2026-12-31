/**
 * No "Start free" leads to the pricing page. Those buttons open the sign-up
 * form in place (`TrialSignupButton`); on the pricing page a visitor had to
 * press "Start free" a second time (owner, 2026-12-30). Read as text, so a page
 * added later is held to it too. A link that offers prices ("View Pricing")
 * may still go there.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const START_FREE = /<StartFreeLabel|Start (?:your )?free|Create account/i;
const files = ["src/app", "src/components"].flatMap((root) =>
	readdirSync(join(process.cwd(), root), { recursive: true, encoding: "utf8" })
		.filter((name) => name.endsWith(".tsx") && !/__tests__|\.test\./.test(name))
		.map((name) => {
			const path = `${root}/${name}`;
			// The paths are this repository's own files, never input.
			// nosemgrep: AIK_ts_generic_path_traversal
			return { path, text: readFileSync(join(process.cwd(), path), "utf8") };
		}),
);

/** The links in `text` that say "Start free", whatever address they carry. */
const startFreeLinks = (text: string) =>
	(text.match(/<(Link|a)\b[\s\S]*?<\/\1>/g) ?? []).filter((link) =>
		START_FREE.test(link),
	);

describe("Start free", () => {
	it("is never a link", () => {
		expect(files.length).toBeGreaterThan(300);
		expect(
			files.flatMap(({ path, text }) =>
				startFreeLinks(text).map((link) => `${path}: ${link.slice(0, 80)}`),
			),
		).toEqual([]);
	});

	it("is counted as a sign-up click only where it opens the form", () => {
		expect(
			files
				.filter(({ text }) => /ctaTrackAttributes\(/.test(text))
				.map(({ path }) => path)
				.sort(),
		).toEqual([
			"src/components/layout/navbar.tsx",
			"src/components/layout/navbar/navbar-mobile-menu.tsx",
			"src/components/pricing/pricing-card-featured.tsx",
			"src/components/pricing/pricing-card-standard.tsx",
			"src/components/pricing/trial-signup.tsx",
		]);
	});

	it("finds one, so the first test can fail", () => {
		expect(
			startFreeLinks('<Link href="/pricing">\n<StartFreeLabel />\n</Link>'),
		).toHaveLength(1);
		expect(startFreeLinks('<Link href="/pricing">View Pricing</Link>')).toEqual(
			[],
		);
	});
});
