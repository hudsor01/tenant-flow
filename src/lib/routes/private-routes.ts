/**
 * Source of truth for route prefixes that require authentication, and for
 * the subscription statuses the proxy admits to them.
 * Imported by proxy.ts (middleware gate) and robots.ts (disallow list); the
 * checkout success page reads the admitted statuses, and the Meta pixel
 * (`#lib/analytics/meta-pixel`) the paths it never runs on.
 * Never edit this file without updating its consumers.
 */

/**
 * Whether `pathname` is `prefix` or a path below it. Every route-prefix match
 * in the request path (`proxy.ts`: the private routes, the auth routes and
 * so the nonce-CSP routes, `/blog`, the subscription allowlist and exemption,
 * `/admin`) goes through here, so a prefix matches on a path-segment boundary:
 * `/billing/plans` covers `/billing/plans/x` but not `/billing/plansx`
 * (66.2-39 fix round 4, Part 8l; the allowlist and the admin check matched
 * any continuation). No prefix is meant to match a non-boundary
 * continuation. The proxy's `config.matcher` states the same boundaries in
 * its pattern, because Next reads it as a literal at build time.
 */
export function matchesRoutePrefix(pathname: string, prefix: string): boolean {
	return pathname === prefix || pathname.startsWith(`${prefix}/`);
}

export function matchesAnyRoutePrefix(
	pathname: string,
	prefixes: readonly string[],
): boolean {
	return prefixes.some((prefix) => matchesRoutePrefix(pathname, prefix));
}

/**
 * The subscription statuses the proxy admits to a private route (its step 7;
 * Settings is exempt whatever the status). `past_due` is admitted so a
 * delinquent owner keeps access while Stripe retries the payment (the
 * failed-payment email and the past_due banner say so) and can reach the
 * in-app payment fix. Stripe's Revenue recovery settings cancel the
 * subscription when every retry fails (owner, 2026-11-09): it emits
 * `customer.subscription.deleted`→`canceled`, and the gate then locks the
 * owner out (as it would `unpaid`, which another setting writes), unless the
 * account fits the Free plan: the database then writes `free` in its place
 * (`move_ended_plan_to_free`). Read by
 * `proxy.ts` and by the checkout success page, which offers the dashboard
 * only once the owner's status is one of these (66.2-39 fix round 4, Parts 8m
 * and 8o).
 */
export const PROXY_ADMITTED_SUBSCRIPTION_STATUSES: ReadonlySet<string> =
	new Set(["active", "trialing", "past_due", "free"]);

export const PRIVATE_ROUTE_PREFIXES = [
	"/admin",
	"/analytics",
	// Phase 66 (APPLY-03). Three things a future editor needs:
	//
	// 1. The `(owner)` route group does NOT appear in the URL, so a page at
	//    src/app/(owner)/applications/page.tsx is served at `/applications` and
	//    gets no gate whatsoever from its directory position. THIS LIST is the
	//    gate and nothing else. The entry is here from wave 1, before the route
	//    exists, because a private route must be gated before it ships — the
	//    reverse order is how an authenticated surface goes public for a commit.
	//
	// 2. `isPrivateRoute` (proxy.ts) matches on a path-segment boundary
	//    (`matchesRoutePrefix` above), so this entry provably cannot capture
	//    the public `/apply/<token>` route.
	//
	// 3. `/apply` is deliberately absent from BOTH this array and
	//    ROBOTS_ONLY_PRIVATE_PATHS (D-13/D-14; META_PIXEL_EXCLUDED_PREFIXES
	//    lists it, which gates nothing and keeps the Meta pixel off the page).
	//    It is public by ABSENCE — the proxy is a deny-list. The
	//    roadmap's APPLY-01 text says to add the route to a public allow-list
	//    array in the proxy; no such array exists in this codebase and none was
	//    created. Do not add one, and do not add `/apply` here. Its crawler
	//    exclusion is the page's own `robots: { index: false, follow: false }`
	//    metadata, NOT a robots.txt disallow: a disallow would stop the crawler
	//    from ever fetching the page and reading that meta tag, making indexing
	//    MORE likely, not less. Both properties are pinned by predicate-level
	//    assertions in robots.test.ts.
	"/applications",
	// Phase 66.7 (BANK-01): the bank statement import. Added with
	// src/app/(owner)/bank-import/page.tsx, which the route group does not gate
	// (see the /applications note above). No menu entry until it can record.
	"/bank-import",
	"/billing",
	"/dashboard",
	"/documents",
	// Phase 66.4 (EXP-01): the owner's expenses list. Added in the same commit
	// as src/app/(owner)/expenses/page.tsx, which the route group does not gate
	// (see the /applications note above).
	"/expenses",
	// Pre-campaign fix list P0-5: the owner feedback form. Added with
	// src/app/(owner)/feedback/page.tsx, which the route group does not gate
	// (see the /applications note above). The trial emails link here, so a
	// signed-out reader is sent to /login?redirect=/feedback.
	"/feedback",
	// Phase 75 (IMPORT-01): the one-spreadsheet import. Added with
	// src/app/(owner)/import/page.tsx, which the route group does not gate
	// (see the /applications note above). Matched on a path segment, so it
	// never catches a public page whose name starts with "import".
	"/import",
	"/inspections",
	"/leases",
	"/maintenance",
	"/notifications",
	"/profile",
	"/properties",
	"/reports",
	// Phase 66.5 (ROLL-01, D-07): the owner's rent roll. Added in the same
	// commit as src/app/(owner)/rent-roll/page.tsx, which the route group does
	// not gate (see the /applications note above).
	"/rent-roll",
	"/settings",
	"/tenants",
	"/units",
] as const;

/**
 * Where the Meta pixel never runs (pre-campaign fix list P0-1): every private
 * route, so a new one is covered the day it is added above; the sign-in and
 * `/auth` pages; the lease signing and rental application pages, whose URLs
 * carry a token that the pixel would send Meta as the page address; and
 * search, whose query is what the visitor typed. Matched on a path-segment
 * boundary (`matchesAnyRoutePrefix`), so `/signage` is not `/sign`. The
 * Privacy Policy's Section 4.2 lists these pages, and legal-pages-facts.test.ts
 * holds the two together.
 */
export const META_PIXEL_EXCLUDED_PREFIXES = [
	...PRIVATE_ROUTE_PREFIXES,
	"/login",
	"/auth",
	"/sign",
	"/apply",
	"/search",
] as const;

/**
 * Additional paths that should be disallowed for crawlers but are NOT
 * auth-gated (they serve public content or are transactional endpoints).
 */
export const ROBOTS_ONLY_PRIVATE_PATHS = [
	"/api",
	"/auth/callback",
	"/auth/confirm-email",
	"/auth/signout",
	"/auth/update-password",
	"/_next/data",
	"/monitoring",
] as const;
