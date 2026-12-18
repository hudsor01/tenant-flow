import AxeBuilder from "@axe-core/playwright";
import { expect, type Locator, type Page, test } from "@playwright/test";
import { loginAsOwner } from "../auth-helpers";
import { waitForEntranceAnimations } from "../lib/authed-dashboard";
import { blockWrites } from "../lib/reflow-states";

/**
 * Rent roll accessibility and 320px reflow smoke (Phase 66.5, ROLL-01;
 * UI-SPEC Accessibility Contract: "owner-axe allowlist gains /rent-roll").
 *
 * Owner A opens /rent-roll on production data, and axe runs over the whole page
 * (table, totals strip and app-shell chrome) with the WCAG 2.1 A/AA tags at 320
 * and 1280; at 320 the document must not scroll sideways. No figure is
 * asserted: owner A's ledger is no fixture, so the page may show any of its
 * loaded states (a roll, the untracked callout, or no units). Only the load
 * error fails, since a page that cannot load its data has not been checked.
 *
 * PLACEMENT IS LOAD-BEARING. This file sits at the ROOT of `tests/e2e/tests/`,
 * not under `tests/e2e/tests/owner/`: any path with an `owner/` segment is
 * claimed by the `owner` project's testMatch glob, which CI never runs.
 *
 * REGISTRATION IS ALSO LOAD-BEARING. `owner-axe` is an explicit filename
 * allowlist, so this file is named in its `testMatch` in `playwright.config.ts`
 * (CI's e2e-smoke runs `--project=smoke --project=public --project=owner-axe`)
 * and in the `chromium` project's `testIgnore`, so it does not run twice.
 *
 * AUTHENTICATION is in-test, by `loginAsOwner` (session cookies injected onto
 * the fresh per-test context), so the spec needs no saved session file and no
 * `setup-owner` dependency.
 *
 * WRITES NOTHING. The spec only navigates and measures, and `blockWrites`
 * answers any write the page might attempt with a rejection before it reaches
 * production (reads, including the `get_rent_roll` RPC, pass through).
 */
const WCAG_2_1_AA_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"];

/**
 * Waits until react-dom has hydrated `locator`'s node: react-dom precaches a
 * fiber on every host node it hydrates (`__reactFiber$<random>`), so an own key
 * starting with `__react` is the hydration signal; visibility is not (the
 * reports-hub.spec.ts and app-shell-sidebar.spec.ts gate).
 */
async function waitForHydrated(locator: Locator): Promise<void> {
	await expect
		.poll(
			() =>
				locator.evaluate((node) =>
					Object.keys(node).some((key) => key.startsWith("__react")),
				),
			{ timeout: 15000 },
		)
		.toBe(true);
}

/**
 * Signs in, opens /rent-roll at `width`, and resolves once the page rests on a
 * loaded state: the heading is hydrated, the table card is no longer busy, the
 * load error is absent and the BlurFade entrances have finished.
 */
async function openRentRoll(page: Page, width: number): Promise<void> {
	await page.setViewportSize({ width, height: 900 });
	await blockWrites(page.context());
	await loginAsOwner(page);
	await page.goto("/rent-roll");
	expect(page.url()).not.toContain("/login");

	const main = page.locator("main#main-content");
	const heading = main.getByRole("heading", { level: 1, name: "Rent Roll" });
	await expect(heading).toBeVisible({ timeout: 15000 });
	await waitForHydrated(heading);

	await expect(main.locator('[data-slot="card"][aria-busy]')).toHaveAttribute(
		"aria-busy",
		"false",
		{ timeout: 15000 },
	);
	await expect(main.getByText("Couldn't load the rent roll.")).toHaveCount(0);
	await waitForEntranceAnimations(page);
}

for (const width of [320, 1280]) {
	test(`the rent roll has zero WCAG 2.1 A/AA violations at ${width}`, async ({
		page,
	}) => {
		await openRentRoll(page, width);

		const results = await new AxeBuilder({ page })
			.withTags(WCAG_2_1_AA_TAGS)
			.analyze();

		expect(results.violations).toEqual([]);
	});
}

test("the rent roll does not scroll sideways at 320", async ({ page }) => {
	await openRentRoll(page, 320);

	const { scrollWidth, innerWidth } = await page.evaluate(() => ({
		scrollWidth: document.documentElement.scrollWidth,
		innerWidth: window.innerWidth,
	}));
	// Positive control: the viewport really is 320 wide.
	expect(innerWidth).toBe(320);
	expect(scrollWidth).toBeLessThanOrEqual(innerWidth + 1);
});
