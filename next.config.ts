import { withSentryConfig } from "@sentry/nextjs/config";
import type { NextConfig } from "next";

/**
 * Build-time environment validation
 * Importing env.ts here ensures validation runs during `next build`
 * This catches missing/invalid env vars BEFORE deployment, not at runtime
 *
 * @see https://env.t3.gg/docs/nextjs#validate-schema-on-build
 */
import "./src/env";
// 308s for the blog listings' page 1 and old `?page=N` links.
import { LISTING_REDIRECTS } from "./src/lib/blog/blog-page-urls";
// Redirect-or-410 map for deleted blog posts (SEO ranking-equity recovery).
import {
	type BlogRedirect,
	DELETED_BLOG_REDIRECTS,
	filterActiveRedirects,
} from "./src/lib/seo/blog-redirects";
// 308 map for the Phase 56 reporting-hub consolidation (RPTHUB-02).
import { REPORTING_REDIRECTS } from "./src/lib/seo/reporting-redirects";

// Build-time fetch of the published blog slug set (anon PostgREST read — RLS
// exposes only status=published). Used to drop ghost 301s whose slug has been
// republished by the blog factory, so a reclaimed URL serves its new post on
// the very next deploy with zero manual edits. FAIL-OPEN: any error returns
// null and redirects() keeps the FULL map — a Supabase blip can never break
// the build, worst case a reclaimed slug keeps 301ing until the next deploy.
async function fetchPublishedBlogSlugs(): Promise<Set<string> | null> {
	const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
	const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
	if (!url || !key || url.includes("placeholder")) return null;
	try {
		const res = await fetch(
			`${url}/rest/v1/blogs?select=slug&status=eq.published&limit=2000`,
			{ headers: { apikey: key, Authorization: `Bearer ${key}` } },
		);
		if (!res.ok) return null;
		const rows = (await res.json()) as { slug?: unknown }[];
		return new Set(
			rows
				.map((r) => r.slug)
				.filter((slug): slug is string => typeof slug === "string"),
		);
	} catch {
		return null;
	}
}

// The route handler that serves 410 Gone for a deleted blog post.
const BLOG_GONE_ROUTE = "/api/blog-gone";

// The deleted-post map minus any slug that has been published again. Fetched
// once per build: redirects() and rewrites() both read it.
let activeBlogRedirectsPromise: Promise<BlogRedirect[]> | undefined;
function activeBlogRedirects(): Promise<BlogRedirect[]> {
	activeBlogRedirectsPromise ??= fetchPublishedBlogSlugs().then((slugs) =>
		filterActiveRedirects(DELETED_BLOG_REDIRECTS, slugs ?? new Set<string>()),
	);
	return activeBlogRedirectsPromise;
}

const nextConfig: NextConfig = {
	output: "standalone",
	reactCompiler: true,

	// The build type-checks the app, not its tests. Vercel builds without
	// `tests/` (.vercelignore), and a unit test under src imports an E2E helper
	// from there, so checking tests in the build failed every production deploy
	// after #1057. `bun run typecheck` still checks every test, in lefthook and
	// in CI.
	typescript: {
		tsconfigPath: "tsconfig.build.json",
	},

	// NO `deploymentId` HERE ON PURPOSE -- it would be dead config.
	//
	// Vercel Skew Protection needs the deployment id stamped on framework
	// requests, and Next supplies it with zero configuration from 14.1.4 onward
	// when Vercel runs the build. Only 13.4.7-14.1.3 needed the old
	// experimental.useDeploymentId flags.
	//
	// The Vercel project (created 2025-06-20, after the 2024-11-19 cutoff,
	// framework nextjs, autoExposeSystemEnvs on) has Skew Protection enabled by
	// default.
	//
	// The evidence for that used to be 239 `?dpl=` stamps in production HTML. As
	// of 16.3 there are ZERO, on a cache MISS as well as a HIT: asset URLs are
	// now content-addressed (`GeistMono_Variable.p.11tlzvxxbe5bj.woff2`) because
	// 16.3 made static assets immutable and reusable across deployments, so they
	// cannot suffer skew and no longer need a deployment-id query stamp. Do not
	// read the missing stamps as Skew Protection being off, and do not "fix" it
	// by setting `deploymentId`. Server Action skew is a separate mechanism --
	// see the Sentry ignoreErrors entry added in #978.
	//
	// Setting it anyway is not neutral. `deploymentId` exists for custom and
	// prebuilt deployment ids, so it introduces a way for the build-time value to
	// diverge from the id Vercel assigns at serve time -- which stamps asset URLs
	// that then 404. Reach for it only for `vercel deploy --prebuilt`, which the
	// docs call out as the case that needs a custom id.

	// NO `experimental.useTypeScriptCli` HERE -- it is the default from 16.3.
	//
	// TypeScript 7.0 is the Go-native compiler and ships NO JavaScript compiler
	// API (createProgram and transpileModule are undefined), and Next used that
	// API for its build-time type check, so `next build` exited 1 with
	// "TypeScript 7.0.2 does not provide the compiler API required by Next.js.
	// Enable experimental.useTypeScriptCli...". The flag made Next shell out to
	// the tsc CLI instead, and 16.2.12 carried it as a backport.
	//
	// 16.3 defaults it to true (`useTypeScriptCli: true` in the defaults of
	// next/dist/server/config-shared.js), so pinning it here asserts nothing.
	// Verified rather than assumed: with the flag gone, the build still reports
	// "Running TypeScript ... Finished TypeScript", and Next stopped listing it
	// under "Experiments (use with caution)" because a default is not an
	// experiment.
	experimental: {
		optimizePackageImports: [
			"@tanstack/react-query",
			"@tanstack/react-form",
			"@tanstack/react-virtual",
		],
	},

	// External images
	images: {
		// Cache optimized images for 7 days before re-fetching from origin
		minimumCacheTTL: 60 * 60 * 24 * 7,
		// next/image local sources with a query string must be allowlisted.
		// First entry keeps ALL query-less local images working (defining
		// localPatterns is restrictive); second allows the generated blog
		// covers' ?v=2 cache-buster (poisoned-optimizer-cache recovery).
		localPatterns: [
			{ pathname: "/**", search: "" },
			{ pathname: "/api/og/blog/**" },
		],
		remotePatterns: [
			{ protocol: "https", hostname: "*.supabase.co" },
			{ protocol: "https", hostname: "images.unsplash.com" },
			{ protocol: "https", hostname: "api.dicebear.com" },
			{ protocol: "https", hostname: "*.googleusercontent.com" },
			// Local Supabase development (excluded from production builds)
			...(process.env.NODE_ENV !== "production"
				? [
						{ protocol: "http" as const, hostname: "127.0.0.1" },
						{ protocol: "http" as const, hostname: "localhost" },
					]
				: []),
		],
	},

	async rewrites() {
		return {
			// Deleted blog posts with no same-topic page answer 410 Gone, so Google
			// drops them as removed instead of reporting a soft 404 (a redirect to
			// an unrelated page) or retrying a 404. `beforeFiles` runs ahead of the
			// /blog/[slug] route. The `error-<timestamp>` slugs are posts an earlier
			// writer saved from failed generations; the validate_blog_post trigger
			// now rejects that slug shape, so none can be published again.
			beforeFiles: [
				...(await activeBlogRedirects()).flatMap((r) =>
					r.destination === null
						? [{ source: r.source, destination: BLOG_GONE_ROUTE }]
						: [],
				),
				{
					source: "/blog/:slug(error-\\d+)",
					destination: BLOG_GONE_ROUTE,
				},
			],
		};
	},

	async redirects() {
		return [
			{
				// Canonical host: www -> apex. FIRST in the array because it is a
				// host-level rule, not a path rule — every entry below it is about
				// which path you land on, this one is about which hostname you are
				// on at all.
				//
				// Why this exists: `www.tenantflow.app` was serving an expired
				// wildcard certificate (2026-08-04 production audit). Root cause was
				// that www had never been added as a project domain, so Vercel never
				// provisioned or renewed a cert for it. Adding the domain fixed TLS
				// but made www a full alias — it now serves the site at 200, so the
				// same content answers on two hostnames.
				//
				// `rel=canonical` already points at the apex on every page, so search
				// consolidates correctly either way; this closes it at the HTTP layer
				// so there is one reachable origin rather than two.
				//
				// In code rather than the Vercel dashboard deliberately: version
				// controlled, reviewable in a diff, and it survives a project being
				// re-created — which is exactly the class of silent config drift that
				// caused the expired-certificate incident in the first place.
				//
				// `permanent: true` (308) is safe HERE in a way it was not for
				// `/documents` in Phase 65. That was a route whose PURPOSE changed, so
				// the permanent redirect had to be reversed. A canonical hostname does
				// not reverse — apex stays apex. Every self-reference in the app
				// already uses the apex (`grep -rn "www\.tenantflow\.app" src/` returns
				// nothing; canonicals, OG tags, sitemap and robots `Host:` all agree).
				//
				// No loop: the `has` host condition matches ONLY www, and the
				// destination is the apex, which does not match the condition.
				source: "/:path*",
				has: [{ type: "host", value: "www.tenantflow.app" }],
				destination: "https://tenantflow.app/:path*",
				permanent: true,
			},
			{
				// Password-manager well-known endpoint (W3C draft, consumed
				// by 1Password, Bitwarden, iCloud Keychain, Chrome, Firefox,
				// Edge). Password managers issue a GET when a user clicks
				// "change password" on a saved credential and follow the
				// redirect to the page where the form lives.
				//
				// `/auth/update-password` handles both inbound flows:
				//   - Email-recovery link (URL hash carries an error param;
				//     page renders "Reset Link Issue" copy if the token
				//     expired).
				//   - Password-manager click (no hash; page renders the
				//     "Secure Your Account" change-password form).
				// Both terminate in `auth.updateUser({ password })`, which
				// works whether the caller is currently authenticated or
				// holds a one-time recovery session.
				//
				// `permanent: false` produces a 307 so the method is
				// preserved (always GET in practice). Some older managers
				// expect 302/303 specifically; in practice all major
				// browsers and password managers follow 307 for GET.
				source: "/.well-known/change-password",
				destination: "/auth/update-password",
				permanent: false,
			},
			// CRIT-05: /signup redirect loop. /pricing is the canonical entry
			// point (Stripe checkout funnels through Supabase signup). No
			// /signup page exists; the redirect IS the fix. Implements
			// requirement CRIT-05 (eliminate loop).
			{
				source: "/signup",
				destination: "/pricing",
				permanent: true,
			},
			// CRIT-06: long-form legal URL aliases. These verbose forms genuinely
			// existed as pages; the canonical paths use the short forms
			// throughout footer + llms.txt + sitemap.xml. permanent: true emits
			// 308 — Google + browsers treat as 301 for SEO + cache.
			{
				source: "/terms-of-service",
				destination: "/terms",
				permanent: true,
			},
			{
				source: "/privacy-policy",
				destination: "/privacy",
				permanent: true,
			},
			// Consolidated /support into /help — the two pages were near
			// duplicates (both "get help" hubs). /help is the canonical
			// surface (hero + channels + resources). permanent: true emits
			// 308 (Google treats as 301 so /support's ranking transfers).
			{
				source: "/support",
				destination: "/help",
				permanent: true,
			},
			// /pricing/cancel was a page and a Stripe `cancel_url`: from 3eb2fe370
			// (2025-09-13) to 59687ae68 (2025-09-19) the pricing page sent
			// `${origin}/pricing/cancel` to its checkout route, which passed it to
			// Stripe as `cancel_url`. Nothing has linked to it since, and the page
			// is deleted (66.2-39 fix round 4, Part 8n); checkout's cancel page is
			// /billing/checkout/cancel. Next passes the query string through.
			{
				source: "/pricing/cancel",
				destination: "/billing/checkout/cancel",
				permanent: true,
			},
			// /properties/units ("Unit Management") was a second list of the same
			// units as /units; the two are one page now, /units, which /units/new,
			// /units/<id>/edit and the breadcrumbs already name (QA 2026-11-29
			// F21). The old page is deleted. Redirects run before the proxy, which
			// then gates /units as it gated /properties (both are private).
			{
				source: "/properties/units",
				destination: "/units",
				permanent: true,
			},
			// The blog listings paginated with `?page=N` until they went static
			// (2026-11-24 SEO audit BL1, CT-1); page N now lives at
			// `<listing>/page/N`, and page 1 at the bare listing. See
			// src/lib/blog/blog-page-urls.ts.
			...LISTING_REDIRECTS,
			// Deleted blog posts with a same-topic page: 308 each ghost slug there
			// so its Google ranking signal transfers. The entries with no such page
			// answer 410 Gone from rewrites() below. See
			// src/lib/seo/blog-redirects.ts for the map + reclaim notes. Filtered
			// at build time against the published slug set: a ghost slug whose post
			// has been republished serves the post, not the redirect.
			...(await activeBlogRedirects()).flatMap((r) =>
				r.destination === null
					? []
					: [{ source: r.source, destination: r.destination, permanent: true }],
			),
			// Phase 56 reporting-hub consolidation: 7 entries, six pointing INTO
			// /reports and exactly one pointing OUT — /reports/analytics ->
			// /analytics/overview. That outbound entry is deliberate (D-29 full
			// separation: /reports holds statements and exports, every chart lives
			// under /analytics) and must NOT be "corrected" by anyone assuming
			// every arrow points at the hub.
			//
			// The map module's own header documents the two guard sets that must
			// never appear as sources: Guard A, the 3 identity no-ops (/reports,
			// /reports/generate, /reports/year-end — a self-redirect is
			// ERR_TOO_MANY_REDIRECTS on a route that works today), and Guard B, the
			// 7 /analytics/* paths that are not moving at all.
			//
			// No filterActiveRedirects here — that exists only because the blog map
			// is build-time-filtered against a live Supabase slug set. This map is
			// static, so `permanent: true` is applied uniformly at this spread site.
			...REPORTING_REDIRECTS.map((r) => ({
				source: r.source,
				destination: r.destination,
				permanent: true,
			})),
		];
	},
};

// Enable source maps in production, but not preview deployments
// Works on Vercel (VERCEL_ENV) and other platforms (NODE_ENV + explicit flag)
const isProduction =
	process.env.VERCEL_ENV === "production" ||
	(process.env.NODE_ENV === "production" &&
		process.env.VERCEL_ENV === undefined);

export default withSentryConfig(nextConfig, {
	org: process.env.SENTRY_ORG ?? "",
	project: process.env.SENTRY_PROJECT ?? "",
	silent: true,
	sourcemaps: {
		// Only upload on production deploys, skip previews
		disable: !isProduction,
		deleteSourcemapsAfterUpload: true,
		// Browser chunks only. A folder, never a glob: the Turbopack upload hands
		// each entry to the Sentry CLI as a folder path, so a glob matches
		// nothing, and `silent` hides the warning.
		assets: [".next/static/chunks"],
	},
	tunnelRoute: "/monitoring",
	bundleSizeOptimizations: {
		excludeDebugStatements: true,
		// Session Replay disabled in src/instrumentation-client.ts (PR #730).
		// These flags let the Sentry webpack plugin DefinePlugin-strip
		// replay branches that tree-shaking alone can't prove dead.
		excludeReplayShadowDom: true,
		excludeReplayIframe: true,
		excludeReplayWorker: true,
	},
	// Release tracking
	//
	// `release.name` MUST be set explicitly. The plugin's auto-detection only
	// covers Cordova / Heroku / AWS CodeBuild / CircleCI / Xcode / Gradle, and
	// otherwise falls back to the git HEAD commit SHA — which "requires access
	// to git CLI and for the root directory to be a valid repository"
	// (@sentry/nextjs types, `release.name`). Vercel builds have NO `.git`
	// directory (source is uploaded, not cloned), so detection finds nothing,
	// and per the same docs: "If you didn't provide a value and the plugin
	// can't automatically detect one, NO RELEASE WILL BE CREATED."
	//
	// That silently broke the post-deploy Sentry regression gate on every
	// production deploy — it queries
	// `/organizations/{org}/releases/{sha}/` with the 40-char SHA from the
	// Vercel deployment webhook and got a 404 every time, because the release
	// never existed. Pinning the name to VERCEL_GIT_COMMIT_SHA makes the
	// created release match exactly what the gate looks up.
	//
	// Spread-conditional so non-Vercel builds (local, CI) keep the previous
	// auto-detect behaviour instead of creating a release named "undefined".
	release: {
		...(process.env.VERCEL_GIT_COMMIT_SHA
			? { name: process.env.VERCEL_GIT_COMMIT_SHA }
			: {}),
		setCommits: {
			auto: true,
			ignoreMissing: true,
		},
	},
});
