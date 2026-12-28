import type { MetadataRoute } from "next";
import { HELP_ARTICLES } from "#app/help/help-articles";
import { TAX_DATA_CHECKED_AT } from "#app/resources/landlord-tax-deduction-tracker/tax-deduction-data";
import { CHECKLIST_REVIEWED_AT } from "#app/resources/seasonal-maintenance-checklist/checklist-review";
import { DEPOSIT_RULES_CHECKED_AT } from "#app/resources/security-deposit-reference-card/deposit-data";
import { env } from "#env";
import { blogAnonClient } from "#lib/blog/blog-queries";
import { createLogger } from "#lib/frontend-logger";
import { MIN_INDEXED_CATEGORY_POSTS } from "#lib/seo/blog-categories";

// Cache sitemap for 24h via ISR — crawlers never hit a live DB call.
export const revalidate = 86400;

const logger = createLogger({ component: "Sitemap" });

// Real "Last Updated" dates pulled from the visible page bodies. Keeping
// these in sync with the sitemap matters: a `lastmod` that disagrees with
// what a crawler sees in the rendered page is the textbook signal Google
// uses to decide a sitemap is unreliable. Update both this constant and
// the page when the document actually changes.
//
// Source: src/app/{terms,privacy,refund-policy,security-policy}/page.tsx visible
// "Last Updated" line.
const TERMS_LAST_UPDATED = "2026-12-28";
const PRIVACY_LAST_UPDATED = "2026-12-28";
const REFUND_POLICY_LAST_UPDATED = "2026-12-28";
const SECURITY_POLICY_LAST_UPDATED = "2026-11-26";

// "Last meaningful copy refresh" for the static marketing, company and
// compare pages. These pages don't have visible "Last Updated" lines
// like the legal pages, but they DO change in coordinated copy waves
// (pricing refreshes, feature reframings, brand updates). Bump this
// constant — together with whatever copy change triggered it — whenever
// the marketing surface changes materially. Leaving it stale is worse
// than fake-fresh: Google compares the lastmod to the rendered page
// content and degrades trust in the entire sitemap on disagreement.
//
// Battle-test Session 5 (P3) flagged that sparse lastmod coverage looked
// unintentional; this constant + per-page entries below close that gap
// without resorting to file-mtime ("today" on every commit) noise.
const STATIC_PAGES_LAST_UPDATED = "2026-12-20";

// `changeFrequency` is no longer consulted by Google as of 2023, and the
// `lastmod` field is the only freshness signal that still affects crawl
// scheduling. We omit `changeFrequency` from every entry below — emitting
// it would be ~30% more bytes for zero crawler effect.
//
// Per https://developers.google.com/search/docs/crawling-indexing/sitemaps/build-sitemap
// (last updated 2025-12-10): "Google uses the `<lastmod>` value if it's
// consistently and verifiably (for example by comparing to the last
// modification of the page) accurate."
//
// Rule of thumb in this file: only emit `lastModified` when we can point
// to a real timestamp on the underlying entity (database row, document
// constant). For a static marketing page that hasn't materially changed
// since launch, we omit `lastModified` rather than fake it — Google
// handles missing lastmod gracefully (it falls back to its own
// last-crawled timestamp). Faking "now" on every revalidation teaches
// Google to ignore the entire sitemap's freshness signal.

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
	const baseUrl = env.NEXT_PUBLIC_APP_URL || "https://tenantflow.app";

	// High-priority marketing pages. `lastModified` comes from
	// `STATIC_PAGES_LAST_UPDATED` (single source of truth for the static
	// marketing surface — bumped manually with each copy refresh wave).
	const marketingPages: MetadataRoute.Sitemap = [
		{ url: baseUrl, lastModified: STATIC_PAGES_LAST_UPDATED, priority: 1.0 },
		{
			url: `${baseUrl}/features`,
			lastModified: STATIC_PAGES_LAST_UPDATED,
			priority: 0.9,
		},
		{
			url: `${baseUrl}/pricing`,
			lastModified: STATIC_PAGES_LAST_UPDATED,
			priority: 0.9,
		},
	];

	// Comparison pages share the same refresh cadence as marketing copy.
	// Per-competitor data lives in `src/data/compare-data.ts`; bump
	// `STATIC_PAGES_LAST_UPDATED` when that file gets a material edit.
	const comparePages: MetadataRoute.Sitemap = [
		"buildium",
		"appfolio",
		"rentredi",
	].map((competitor) => ({
		url: `${baseUrl}/compare/${competitor}`,
		lastModified: STATIC_PAGES_LAST_UPDATED,
		priority: 0.8,
	}));

	// /compare hub — indexable page, no noindex, not robots-blocked.
	const compareHub: MetadataRoute.Sitemap = [
		{
			url: `${baseUrl}/compare`,
			lastModified: STATIC_PAGES_LAST_UPDATED,
			priority: 0.8,
		},
	];

	// Each resource carries the review date it prints under its H1 and gives
	// as its JSON-LD dateModified, so its lastmod is that date.
	const resourcePages: MetadataRoute.Sitemap = [
		["seasonal-maintenance-checklist", CHECKLIST_REVIEWED_AT],
		["landlord-tax-deduction-tracker", TAX_DATA_CHECKED_AT],
		["security-deposit-reference-card", DEPOSIT_RULES_CHECKED_AT],
	].map(([resource, reviewedAt]) => ({
		url: `${baseUrl}/resources/${resource}`,
		lastModified: reviewedAt,
		priority: 0.7,
	}));

	// Help articles carry their own review date (help-articles.ts).
	const helpArticlePages: MetadataRoute.Sitemap = HELP_ARTICLES.map(
		(article) => ({
			url: `${baseUrl}/help/${article.slug}`,
			lastModified: article.reviewedAt,
			priority: 0.6,
		}),
	);

	const companyPages: MetadataRoute.Sitemap = [
		{
			url: `${baseUrl}/about`,
			lastModified: STATIC_PAGES_LAST_UPDATED,
			priority: 0.7,
		},
		{
			url: `${baseUrl}/contact`,
			lastModified: STATIC_PAGES_LAST_UPDATED,
			priority: 0.7,
		},
		{
			url: `${baseUrl}/faq`,
			lastModified: STATIC_PAGES_LAST_UPDATED,
			priority: 0.6,
		},
		{
			url: `${baseUrl}/help`,
			lastModified: STATIC_PAGES_LAST_UPDATED,
			priority: 0.6,
		},
	];

	// Legal pages — real lastmod from constants above. The visible
	// "Last Updated" line in each page body is the canonical source; this
	// const tracks it so the sitemap doesn't drift out of sync.
	const legalPages: MetadataRoute.Sitemap = [
		{
			url: `${baseUrl}/terms`,
			lastModified: TERMS_LAST_UPDATED,
			priority: 0.3,
		},
		{
			url: `${baseUrl}/privacy`,
			lastModified: PRIVACY_LAST_UPDATED,
			priority: 0.3,
		},
		{
			url: `${baseUrl}/refund-policy`,
			lastModified: REFUND_POLICY_LAST_UPDATED,
			priority: 0.3,
		},
		{
			url: `${baseUrl}/security-policy`,
			lastModified: SECURITY_POLICY_LAST_UPDATED,
			priority: 0.3,
		},
	];

	// Dynamic blog posts and categories from database.
	let blogPages: MetadataRoute.Sitemap = [];
	let blogCategoryPages: MetadataRoute.Sitemap = [];
	let blogHubLastModified: string | undefined;
	let resourcesHubLastModified: string | undefined;
	try {
		const supabase = blogAnonClient();

		const timeout = new Promise<never>((_, reject) =>
			setTimeout(
				() => reject(new Error("Sitemap DB query timed out after 5s")),
				5000,
			),
		);

		const query = supabase
			.from("blogs")
			.select("slug, published_at, updated_at, category")
			.eq("status", "published")
			.order("published_at", { ascending: false });

		const blogResult = await Promise.race([query, timeout]);
		const { data: blogPosts, error } = blogResult;

		if (error) {
			throw new Error(`Failed to fetch blog posts: ${error.message}`);
		}

		const posts = blogPosts ?? [];

		logger.info("Generating blog sitemap entries", {
			action: "generateBlogSitemap",
			route: "/sitemap.xml",
			metadata: { postCount: posts.length },
		});

		blogPages = posts.map((post) => ({
			url: `${baseUrl}/blog/${post.slug}`,
			// Honest signal: prefer `updated_at` if the row was edited,
			// otherwise the publish date.
			lastModified: post.updated_at ?? post.published_at ?? undefined,
			priority: 0.7,
		}));

		// Hub lastmod derives from the most recent post — that's the
		// honest "what changed on this URL" signal. If no posts exist,
		// omit lastmod entirely.
		blogHubLastModified =
			posts[0]?.updated_at ?? posts[0]?.published_at ?? undefined;
		// `/resources` is the same hub-y pattern as `/blog` — its content
		// is the link list to resource detail pages. Use the same most-
		// recent-post timestamp as a proxy for hub freshness.
		resourcesHubLastModified = blogHubLastModified;

		// Category hub lastmod = the most recent post within that
		// category. Group then take max(published_at|updated_at). A category
		// with fewer than MIN_INDEXED_CATEGORY_POSTS posts is noindex (its
		// page says so), so it stays out of the sitemap until it fills
		// (2026-11-24 SEO audit CT-2).
		const categoryFreshness = new Map<string, string>();
		const categoryCounts = new Map<string, number>();
		for (const post of posts) {
			if (!post.category) continue;
			const slug = String(post.category).toLowerCase().replace(/\s+/g, "-");
			categoryCounts.set(slug, (categoryCounts.get(slug) ?? 0) + 1);
			const stamp = post.updated_at ?? post.published_at;
			if (!stamp) continue;
			const current = categoryFreshness.get(slug);
			if (!current || stamp > current) {
				categoryFreshness.set(slug, stamp);
			}
		}
		blogCategoryPages = Array.from(categoryFreshness.entries())
			.filter(
				([slug]) =>
					(categoryCounts.get(slug) ?? 0) >= MIN_INDEXED_CATEGORY_POSTS,
			)
			.map(([slug, stamp]) => ({
				url: `${baseUrl}/blog/category/${slug}`,
				lastModified: stamp,
				priority: 0.6,
			}));
	} catch (error) {
		logger.error("Failed to generate blog sitemap entries", {
			action: "generateBlogSitemap",
			route: "/sitemap.xml",
			timestamp: new Date().toISOString(),
			metadata: {
				error: error instanceof Error ? error.message : String(error),
				stack: error instanceof Error ? error.stack : undefined,
			},
		});
		// The CI compile-check build (`checks` job) runs `next build` with a
		// placeholder Supabase host that is unresolvable, so the query hangs to
		// the 5s timeout. That build is never deployed — emit the static
		// (blog-less) sitemap instead of failing, mirroring the placeholder
		// guard in `generateStaticParams`. For real builds (Vercel/e2e) a
		// genuine DB outage re-throws so ISR serves the last-good cached sitemap
		// (stale-if-error) instead of baking a blog-less sitemap for 24h.
		if (!env.NEXT_PUBLIC_SUPABASE_URL?.includes("placeholder")) {
			throw error;
		}
	}

	// Hub freshness derives from the most recent post (honest signal of
	// what changed on the URL). If the DB lookup failed or the table is
	// empty, fall back to the static-pages constant so the URL still
	// ships with a lastmod — sparse coverage was the P3 finding from
	// battle-test Session 5.
	const contentHubs: MetadataRoute.Sitemap = [
		{
			url: `${baseUrl}/blog`,
			lastModified: blogHubLastModified ?? STATIC_PAGES_LAST_UPDATED,
			priority: 0.8,
		},
		{
			url: `${baseUrl}/resources`,
			lastModified: resourcesHubLastModified ?? STATIC_PAGES_LAST_UPDATED,
			priority: 0.7,
		},
	];

	const allPages = [
		...marketingPages,
		...contentHubs,
		...compareHub,
		...comparePages,
		...resourcePages,
		...companyPages,
		...helpArticlePages,
		...legalPages,
		...blogPages,
		...blogCategoryPages,
	];

	logger.info("Generated sitemap", {
		action: "generateSitemap",
		route: "/sitemap.xml",
		metadata: {
			totalEntries: allPages.length,
			staticEntries:
				allPages.length - blogPages.length - blogCategoryPages.length,
			blogEntries: blogPages.length,
			categoryEntries: blogCategoryPages.length,
		},
	});

	return allPages;
}
