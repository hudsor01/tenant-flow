import { expect, test } from "@playwright/test";

test.describe("Routing aliases — Phase 3 (CRIT-05 + CRIT-06)", () => {
	// Each redirect rule is asserted with two checks:
	//  1. status code is 301 or 308 (Next.js permanent: true emits 308; we
	//     accept either to avoid lock-in to one specific code if a future
	//     maintainer ever swaps to statusCode: 301)
	//  2. Location header matches the canonical destination exactly
	//
	// maxRedirects: 0 stops Playwright from auto-following — we want to
	// inspect the redirect response itself, not the final destination.

	test("CRIT-05: /signup 301/308s to /pricing", async ({ page }) => {
		const response = await page.request.get("/signup", { maxRedirects: 0 });
		expect([301, 308]).toContain(response.status());
		expect(response.headers().location).toBe("/pricing");
	});

	test("CRIT-06: /terms-of-service 301/308s to /terms", async ({ page }) => {
		const response = await page.request.get("/terms-of-service", {
			maxRedirects: 0,
		});
		expect([301, 308]).toContain(response.status());
		expect(response.headers().location).toBe("/terms");
	});

	test("CRIT-06: /privacy-policy 301/308s to /privacy", async ({ page }) => {
		const response = await page.request.get("/privacy-policy", {
			maxRedirects: 0,
		});
		expect([301, 308]).toContain(response.status());
		expect(response.headers().location).toBe("/privacy");
	});

	// /pricing/cancel was a Stripe cancel_url (2025-09-13 to 2025-09-19), so
	// its page's deletion keeps a redirect, with the query string (66.2-39 fix
	// round 4, Part 8n).
	test("/pricing/cancel 301/308s to /billing/checkout/cancel, query kept", async ({
		page,
	}) => {
		const response = await page.request.get("/pricing/cancel?from=stripe", {
			maxRedirects: 0,
		});
		expect([301, 308]).toContain(response.status());
		expect(response.headers().location).toBe(
			"/billing/checkout/cancel?from=stripe",
		);
	});

	// /properties/units was a second units list, folded into /units (QA
	// 2026-11-29 F21). next.config redirects run before the proxy, so the 308
	// answers a signed-out request too.
	test("/properties/units 301/308s to /units", async ({ page }) => {
		const response = await page.request.get("/properties/units", {
			maxRedirects: 0,
		});
		expect([301, 308]).toContain(response.status());
		expect(response.headers().location).toBe("/units");
	});

	// PUBUX-08: /help-center and /rss-feed never existed as pages in any
	// commit. The speculative CRIT-06 aliases were removed (the
	// no-typo-courtesy-redirects rule: 404 is correct for URLs that never
	// existed). These assertions now guard against re-adding the speculative
	// redirects. The real destinations (/help, /feed.xml) are asserted below.
	test("PUBUX-08: /help-center 404s (speculative alias removed)", async ({
		page,
	}) => {
		const response = await page.request.get("/help-center", {
			maxRedirects: 0,
		});
		expect(response.status()).toBe(404);
	});

	test("PUBUX-08: /rss-feed 404s (speculative alias removed)", async ({
		page,
	}) => {
		const response = await page.request.get("/rss-feed", {
			maxRedirects: 0,
		});
		expect(response.status()).toBe(404);
	});

	test("/help renders (the real help page — no alias needed)", async ({
		page,
	}) => {
		const response = await page.request.get("/help", { maxRedirects: 0 });
		expect(response.status()).toBe(200);
	});

	test("Bonus: /feed.xml returns 200 with RSS content-type for anonymous readers", async ({
		page,
	}) => {
		// Pre-fix: anon GET /feed.xml fell through PUBLIC_ROUTES and 307'd
		// to /login. Post-fix: PUBLIC_ROUTES contains /feed.xml so the
		// route handler renders directly. This assertion catches the
		// latent bug forever.
		const response = await page.request.get("/feed.xml", {
			maxRedirects: 0,
		});
		expect(response.status()).toBe(200);
		expect(response.headers()["content-type"]).toMatch(/xml/i);
	});
});
