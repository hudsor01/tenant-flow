import * as Sentry from "@sentry/nextjs";
import { createServerClient } from "@supabase/ssr";
import { type NextRequest, NextResponse } from "next/server";
import { env } from "#env";
import {
	AD_REGION_COOKIE,
	AD_REGION_OPT_IN,
	isOptInCountry,
} from "#lib/analytics/ad-region";
import {
	matchesAnyRoutePrefix,
	matchesRoutePrefix,
	PRIVATE_ROUTE_PREFIXES,
	PROXY_ADMITTED_SUBSCRIPTION_STATUSES,
} from "#lib/routes/private-routes";
import { requiresMfaStepUp } from "#lib/supabase/mfa-assurance";
import { updateSession } from "#lib/supabase/middleware";
import type { Database } from "#types/supabase";

// The statuses step 7 admits are `PROXY_ADMITTED_SUBSCRIPTION_STATUSES`
// (`#lib/routes/private-routes`, shared with the checkout success page):
// `active`, `trialing`, `past_due` and `free`. `unpaid`, `canceled`, `expired`, etc.
// stay locked out of every private route except Settings
// (`SUBSCRIPTION_EXEMPT_PREFIXES`); they recover via /billing/plans.

/**
 * Private routes a signed-in owner reaches whatever their subscription
 * status (owner, 2026-11-09): Settings and its subpaths, where an owner whose
 * plan or trial has lapsed downloads their data, requests account deletion and
 * resubscribes. Only the subscription requirement is lifted: sign-in, the MFA
 * step-up and the `users` read still apply. Matched on a path-segment
 * boundary, so `/settingsx` or `/settings-old` would not be Settings.
 */
const SUBSCRIPTION_EXEMPT_PREFIXES = ["/settings"] as const;

function isSubscriptionExempt(pathname: string): boolean {
	return matchesAnyRoutePrefix(pathname, SUBSCRIPTION_EXEMPT_PREFIXES);
}

/**
 * Paths that skip the `users` read and the subscription gate (step 5): the
 * plan pages, where a lapsed owner resubscribes, and the Stripe checkout's
 * return. `/pricing` and `/auth` are not private, so they pass at step 3 and
 * never reach this check; they stay listed so that a future private route
 * under either cannot send a lapsed owner from `/pricing` to `/pricing`.
 */
const SUBSCRIPTION_ALLOWLIST_PREFIXES = [
	"/pricing",
	"/billing/checkout",
	"/billing/plans",
	"/auth",
] as const;

/**
 * The gate, in the order `gate()` runs it:
 *   1. `/blog` and `/blog/*` pass with no session refresh.
 *   2. `updateSession()` refreshes the session and reads the MFA assurance
 *      level.
 *   3. A path outside `PRIVATE_ROUTE_PREFIXES` (`#lib/routes/private-routes`)
 *      passes: the gate is a deny-list, so an unknown URL reaches Next's
 *      `not-found.tsx` instead of a "redirect to login" loop. Add a prefix
 *      there when you ship a new gated route.
 *   4. No user, or an aal1 session that must step up to MFA, goes to
 *      `/login?redirect=<path+query>`.
 *   5. `/billing/checkout` and `/billing/plans` and their subpaths
 *      (`SUBSCRIPTION_ALLOWLIST_PREFIXES`) pass with no `users` read.
 *   6. One `users` read (`is_admin`, `subscription_status`): a failure goes to
 *      `/login` (fail-secure); `/admin*` without `is_admin` goes to
 *      `/dashboard`.
 *   7. A non-admin needs an active, trialing or past_due subscription, else
 *      `/pricing`, except on Settings and its subpaths
 *      (`SUBSCRIPTION_EXEMPT_PREFIXES`). Admins bypass.
 */

/** Combined row read once per request and used by both gates. */
type UserGateRow = {
	is_admin: boolean | null;
	subscription_status: string | null;
};

function isPrivateRoute(pathname: string): boolean {
	return matchesAnyRoutePrefix(pathname, PRIVATE_ROUTE_PREFIXES);
}

// Public-but-credential-sensitive routes: the login form and the auth
// token-handling pages (password update, email confirm). These are NOT
// auth-gated (a logged-out user must reach /login), but they DO get the
// hardened nonce CSP — an inline-script XSS on a credential-entry page is
// the highest-value target, and these pages are not SEO-ranking surfaces,
// so the dynamic-render cost of a per-request nonce is acceptable here
// (unlike marketing/blog, which stay static). See needsNonceCsp.
const AUTH_ROUTE_PREFIXES = ["/login", "/auth"];

function isAuthRoute(pathname: string): boolean {
	return matchesAnyRoutePrefix(pathname, AUTH_ROUTE_PREFIXES);
}

/**
 * Routes that receive the per-request nonce CSP: authenticated app routes
 * PLUS the credential-entry auth routes. Kept separate from `isPrivateRoute`
 * (the auth gate) so /login can be nonce-hardened without being auth-gated
 * into a redirect loop.
 */
function needsNonceCsp(pathname: string): boolean {
	return isPrivateRoute(pathname) || isAuthRoute(pathname);
}

/**
 * CISEC-02 — Builds the per-request nonce CSP applied to private
 * (authenticated) routes AND credential-entry auth routes (/login,
 * /auth/*). Marketing/blog/static pages keep the static `vercel.json`
 * CSP so they stay statically rendered (a nonce forces dynamic
 * rendering); auth pages aren't SEO surfaces so the cost is acceptable.
 *
 * The load-bearing directive is `script-src 'self' 'nonce-<nonce>'
 * 'strict-dynamic'`. Next 16.2.6 parses this string off the forwarded
 * REQUEST `content-security-policy` header (getScriptNonceFromHeader,
 * app-render.js:167-168) to auto-nonce its hydration scripts — it never
 * reads `x-nonce`. `'strict-dynamic'` is mandatory in the App Router
 * (no `_document.tsx` to manually nonce hydration scripts) and it makes
 * the browser ignore host allowlists in `script-src`, so the
 * `*.supabase.co *.sentry.io *.stripe.com` allowlist stays in
 * `connect-src`, NOT `script-src`. `'unsafe-eval'` is gated to dev only.
 *
 * `style-src` keeps `'unsafe-inline'` (locked CISEC-02 decision —
 * script-src-scoped only; runtime-injected inline styles are a
 * documented MEDIUM-risk follow-up, not part of this plan).
 *
 * This CSP and `vercel.json`'s static one differ ON PURPOSE, and must not
 * be synced: this one has no `script-src 'unsafe-inline'`, adds
 * `object-src 'none'`, and allows none of Meta's hosts. The static CSP
 * allows `https://connect.facebook.net` (script-src) and
 * `https://www.facebook.com` (img-src, connect-src) for the Meta pixel on
 * the public pages (pre-campaign fix list P0-1). The pixel never runs on a
 * route this CSP covers (`META_PIXEL_EXCLUDED_PREFIXES` in
 * `#lib/routes/private-routes` lists every private route plus `/login` and
 * `/auth`), so copying those hosts here would only widen what an injected
 * script could reach. Every other directive is the same in both;
 * csp-header.test.ts pins both CSPs.
 */
/**
 * next-themes injects a deterministic inline no-flash <script> (it sets the
 * theme class on <html> before paint) that it does NOT nonce. On nonce-CSP
 * routes 'strict-dynamic' makes the browser ignore 'unsafe-inline', so that
 * script is blocked — a console CSP error plus a one-paint theme flash. The
 * script body is stable (derived from the fixed ThemeProvider props in
 * providers.tsx), so we allow exactly it by hash. 'strict-dynamic' still
 * honors hashes for top-level scripts, and this script loads nothing else, so
 * there's no trust-propagation risk. If the next-themes version or the
 * ThemeProvider config (providers.tsx) changes, the script body changes and
 * this hash must be updated. The drift signal is explicit: the exact CSP
 * console error on /login + /auth/* names the new required hash
 * ("a hash ('sha256-...') ... is required"), so recompute it from there.
 * (A render-based unit guard is unreliable — renderToStaticMarkup does not
 * reproduce Next's SSR-serialized next-themes script byte-for-byte.)
 */
const THEME_NO_FLASH_SCRIPT_HASH =
	"'sha256-AvM/QMxsEDhcwNLYb1jYS2mLUCd0snlFdk5VDvtk7II='";

function buildNonceCsp(nonce: string): string {
	const isDev = process.env.NODE_ENV === "development";
	const scriptSrc = `script-src 'self' 'nonce-${nonce}' 'strict-dynamic' ${THEME_NO_FLASH_SCRIPT_HASH}${
		isDev ? " 'unsafe-eval'" : ""
	}`;
	return [
		"default-src 'self'",
		scriptSrc,
		"style-src 'self' 'unsafe-inline'",
		"img-src 'self' data: blob: https://*.supabase.co",
		"media-src 'self' data: blob: https://*.supabase.co",
		"connect-src 'self' *.supabase.co *.sentry.io *.stripe.com",
		"font-src 'self'",
		"object-src 'none'",
		"frame-src 'self' blob: https://*.supabase.co",
		"frame-ancestors 'none'",
		"base-uri 'self'",
		"form-action 'self'",
	].join("; ");
}

function redirectWithCookies(
	url: URL,
	supabaseResponse: NextResponse,
): NextResponse {
	// Every caller builds `url` from a fixed path on this site's own origin.
	// nosemgrep: AIK_ts_express_open_redirect
	const redirectResponse = NextResponse.redirect(url);
	supabaseResponse.cookies.getAll().forEach((cookie) => {
		redirectResponse.cookies.set(cookie.name, cookie.value, cookie);
	});
	return redirectResponse;
}

/**
 * AUTH-12: build the /login redirect URL, preserving the FULL destination
 * (pathname + query string) in the `redirect` param so post-login navigation
 * restores `?page=2`-style state and the /settings?email_change=… round-trip.
 * Builds a fresh /login URL from the origin so the original query params don't
 * leak onto /login (where nothing reads them). `searchParams.set` URL-encodes
 * the value; the login consumer decodes it via `URLSearchParams.get`.
 */
function buildLoginRedirect(request: NextRequest): URL {
	const url = new URL("/login", request.nextUrl.origin);
	url.searchParams.set(
		"redirect",
		request.nextUrl.pathname + request.nextUrl.search,
	);
	return url;
}

/**
 * Next.js 16: proxy.ts replaces deprecated middleware.ts. Runs the gate, then
 * tells the pages when the visitor must be asked before ad measurement
 * (LEGAL-02): a session cookie, for visitors from the EEA, the UK and
 * Switzerland alone, by the country Vercel reads off the IP address.
 */
export async function proxy(request: NextRequest): Promise<NextResponse> {
	const response = await gate(request);
	if (
		isOptInCountry(request.headers.get("x-vercel-ip-country")) &&
		!request.cookies.has(AD_REGION_COOKIE)
	) {
		response.cookies.set(AD_REGION_COOKIE, AD_REGION_OPT_IN, {
			path: "/",
			sameSite: "lax",
			secure: request.nextUrl.protocol === "https:",
		});
	}
	return response;
}

async function gate(request: NextRequest): Promise<NextResponse> {
	const { pathname } = request.nextUrl;
	const privateRoute = isPrivateRoute(pathname);

	// CISEC-02 — On private (authenticated) routes AND credential-entry auth
	// routes (/login, /auth/*), generate a per-request nonce and forward the
	// nonce CSP on the REQUEST `Content-Security-Policy` header so Next 16
	// auto-nonces its hydration scripts at render time (see buildNonceCsp).
	// `x-nonce` is a non-load-bearing convenience for app code that reads
	// `headers()`. Marketing/blog/static routes are NOT touched here — they
	// stay on the static `vercel.json` CSP so they remain statically
	// rendered (a nonce forces dynamic rendering; auth pages aren't SEO
	// surfaces so the cost is acceptable there, marketing pages are).
	let nonceCsp: string | undefined;
	let requestHeaders: Headers | undefined;
	if (needsNonceCsp(pathname)) {
		const nonce = Buffer.from(crypto.randomUUID()).toString("base64");
		nonceCsp = buildNonceCsp(nonce);
		requestHeaders = new Headers(request.headers);
		// THE load-bearing header: Next parses the nonce off the forwarded
		// request's `content-security-policy` (app-render.js:167-168).
		requestHeaders.set("Content-Security-Policy", nonceCsp);
		// Convenience only — NOT how Next sources the hydration nonce.
		requestHeaders.set("x-nonce", nonce);
	}

	// F2: /blog and /blog/* are public and never read the session, so the
	// per-request Supabase session-refresh in updateSession is pure waste here.
	// Running it on every (heavily prefetched + crawler-hit) request is what
	// saturated Supabase and produced the intermittent 503s on the dynamic blog
	// list routes. Skip it; the pages use the cookie-less anon client, the
	// browser Supabase client refreshes the token client-side, and every private
	// route below still runs updateSession + the auth gates. /blog is never
	// private- or auth-gated, so nothing here depends on the refreshed session.
	if (matchesRoutePrefix(pathname, "/blog")) {
		return NextResponse.next();
	}

	const { user, assuranceLevel, supabaseResponse } = await updateSession(
		request,
		requestHeaders,
	);

	// Sets the per-request nonce CSP on a private-route response so the
	// browser enforces it. Applied to BOTH the pass-through and every
	// redirect return below. No-op on public routes (nonceCsp undefined).
	const withCsp = <T extends NextResponse>(response: T): T => {
		if (nonceCsp) {
			response.headers.set("Content-Security-Policy", nonceCsp);
		}
		return response;
	};

	// Everything that isn't a known private route — public pages, unknown
	// URLs, blog slugs, comparison pages, etc. — passes through so Next.js
	// can render the matched page or its `not-found.tsx`. Auth-gating
	// arbitrary typo URLs was making `/featres` redirect to `/login` instead
	// of showing a 404, which is hostile UX. `withCsp` applies the nonce CSP
	// for credential-entry auth routes (/login, /auth/*) and is a no-op for
	// true-public routes (marketing keeps the static `vercel.json` CSP).
	if (!privateRoute) {
		return withCsp(supabaseResponse);
	}

	if (!user) {
		return withCsp(
			redirectWithCookies(buildLoginRedirect(request), supabaseResponse),
		);
	}

	// SEC-01: an aal1 session belonging to an MFA-enrolled user must complete
	// step-up (aal2) before any private route — server-enforced here so it
	// can't be bypassed by typing a URL. Keys on `nextLevel` (not the raw JWT
	// aal claim) so a no-MFA aal1 user is NOT locked out. /login is public
	// (not in PRIVATE_ROUTE_PREFIXES), so redirecting there is loop-free; the
	// login page auto-opens the OTP challenge on mount.
	if (requiresMfaStepUp(assuranceLevel)) {
		return withCsp(
			redirectWithCookies(buildLoginRedirect(request), supabaseResponse),
		);
	}

	// Allowlist check BEFORE the DB query (cycle-2 P2-2 perf fix). These
	// paths intentionally bypass the subscription gate — querying for
	// state we'd then ignore is wasted work on the highest-latency-
	// sensitive surfaces (Stripe redirect-back round-trip lands on
	// /billing/checkout). Admin routes still need the gate, so check
	// /admin separately below.
	const isSubscriptionAllowlisted = matchesAnyRoutePrefix(
		pathname,
		SUBSCRIPTION_ALLOWLIST_PREFIXES,
	);
	const isAdminRoute = matchesRoutePrefix(pathname, "/admin");
	if (!isAdminRoute && isSubscriptionAllowlisted) {
		return withCsp(supabaseResponse);
	}

	// Single combined fetch for both gates. One DB round-trip instead of
	// two, AND consistent failure handling — pre-fix, an admin's
	// /admin/x request that errored out in the admin gate would fall
	// through to the subscription gate on the NEXT request and risk
	// redirecting the admin to /pricing despite their role. Co-locating
	// admin + subscription state in one row read eliminates that drift.
	//
	// Failure modes (battle-test Session 8 P0):
	//   - `await` throws (connection pool exhaustion under burst): catch
	//     captures to Sentry at `error` level (page-worthy outage).
	//   - in-band `result.error` (PostgREST 4xx/RLS/parse): captured at
	//     `warning` level (per-request, typically recoverable).
	//   - missing row (data: null, error: null): row genuinely absent —
	//     captured as `warning` with `path: "missing_row"` so a /login
	//     loop (re-auth doesn't restore an absent row) is observable
	//     (cycle-2 P2-1).
	// Any of these leave `gateRow` as null. The downstream "gate unknown"
	// branch then redirects to /login?redirect=<original> — a fail-secure
	// re-auth that doesn't pin admins at /pricing.
	const subClient = createServerClient<Database>(
		env.NEXT_PUBLIC_SUPABASE_URL,
		env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
		{
			cookies: {
				getAll: () => request.cookies.getAll(),
				setAll: () => {},
			},
		},
	);
	let gateRow: UserGateRow | null = null;
	try {
		const result = await subClient
			.from("users")
			.select("is_admin, subscription_status")
			.eq("id", user.id)
			.maybeSingle();
		if (result.error) {
			Sentry.captureException(result.error, {
				tags: { component: "proxy", check: "user_gate", path: "in_band" },
				extra: { userId: user.id, pathname },
				level: "warning",
			});
		} else if (result.data === null) {
			// Authenticated user with no `public.users` row. This is a data-
			// integrity bug — the `handle_new_user` trigger should create
			// the row on signup. If we silently re-auth, the user can land
			// in a /login → /dashboard loop (re-auth won't restore an
			// absent row). Capture as `warning` so the bug is observable
			// even without a thrown exception (cycle-2 P2-1).
			Sentry.captureMessage("Authenticated user has no public.users row", {
				tags: {
					component: "proxy",
					check: "user_gate",
					path: "missing_row",
				},
				extra: { userId: user.id, pathname },
				level: "warning",
			});
		} else {
			gateRow = result.data;
		}
	} catch (caught) {
		Sentry.captureException(caught, {
			tags: { component: "proxy", check: "user_gate", path: "throw" },
			extra: { userId: user.id, pathname },
			level: "error",
		});
	}

	// Gate failure → fail-secure re-auth. Sends the user back through the
	// login flow; on success the next request re-queries the DB and the
	// real role/subscription state takes effect. Avoids the bug where an
	// admin during a DB blip would otherwise be redirected to /pricing.
	if (gateRow === null) {
		return withCsp(
			redirectWithCookies(buildLoginRedirect(request), supabaseResponse),
		);
	}

	// /admin/* is admin-only. The (admin) route group's layout.tsx performs a
	// second server-side is_admin check against public.users.
	if (isAdminRoute && !gateRow.is_admin) {
		return withCsp(
			redirectWithCookies(new URL("/dashboard", request.url), supabaseResponse),
		);
	}

	// Subscription gate: authenticated non-admin users need an active,
	// trialing or past_due subscription, or the Free plan, to reach private routes. Admins
	// bypass. The allowlist (SUBSCRIPTION_ALLOWLIST_PREFIXES) was already
	// short-circuited above, before the `users` read;
	// Settings is exempt here, after it (SUBSCRIPTION_EXEMPT_PREFIXES), so a
	// lapsed owner still passes sign-in, MFA and the read to reach it.
	if (!gateRow.is_admin && !isAdminRoute && !isSubscriptionExempt(pathname)) {
		const status = gateRow.subscription_status;
		if (!status || !PROXY_ADMITTED_SUBSCRIPTION_STATUSES.has(status)) {
			return withCsp(
				redirectWithCookies(new URL("/pricing", request.url), supabaseResponse),
			);
		}
	}

	return withCsp(supabaseResponse);
}

// Skips Next's static assets and image optimizer, the favicon, image files,
// the Sentry tunnel and the API routes, each on a path-segment boundary (the
// rule of `matchesRoutePrefix`, which Next cannot call: it reads the matcher
// as a literal at build time):
// `/monitoring` and `/monitoring/x`, never `/monitoringx`; the dot in
// `favicon.ico` is literal (66.2-39 fix round 4, Part 8l).
export const config = {
	matcher: [
		"/((?!_next/static(?:/|$)|_next/image(?:/|$)|favicon\\.ico$|.*\\.(?:svg|png|jpg|jpeg|gif|webp|mp4)$|monitoring(?:/|$)|api(?:/|$)).*)",
	],
};
