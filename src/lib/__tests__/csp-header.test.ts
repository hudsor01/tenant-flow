import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { User } from "@supabase/supabase-js";
import { NextRequest, NextResponse } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * CISEC-02 regression guard. Pins two things that would silently
 * regress the security fix:
 *
 *  1. `vercel.json`'s static `script-src` RETAINS `'unsafe-inline'`.
 *     Public/static routes are intentionally NOT nonced (a per-request
 *     nonce forces dynamic rendering — CISEC-02 keeps marketing static),
 *     and Next emits bare, non-nonced inline scripts there (next-themes
 *     no-flash, React hydration runtime, RSC flight payload). Removing
 *     `'unsafe-inline'` from the static CSP would CSP-block all of them
 *     and dead-render every marketing page. The nonce hardening applies
 *     to private routes (assertions b-d) AND credential-entry auth routes
 *     (assertion f) — both are non-SEO surfaces where dynamic rendering
 *     is acceptable; true-public marketing routes stay static (e).
 *
 *  2. On a PRIVATE route the proxy forwards the per-request nonce CSP on
 *     the REQUEST `Content-Security-Policy` header passed to
 *     `updateSession` (the load-bearing path Next parses for the
 *     hydration-script nonce — `getScriptNonceFromHeader`), NOT only on the
 *     response, and the request-side nonce token is byte-for-byte equal
 *     to the response-side nonce token. The request-side assertion is
 *     the one that FAILS under a naive response-only wiring.
 *
 * This test uses the REAL `next/server` `NextResponse` so the response
 * `Content-Security-Policy` header is genuine; only `updateSession`, the
 * Supabase gate client, Sentry, and `#env` are mocked.
 */

// `updateSession` is mocked so we can (a) capture the `requestHeaders`
// argument the proxy forwards and (b) return a real NextResponse the
// proxy can attach the response CSP to.
const mockUpdateSession =
	vi.fn<
		(
			request: NextRequest,
			requestHeaders?: Headers,
		) => Promise<{ user: User | null; supabaseResponse: NextResponse }>
	>();

vi.mock("#lib/supabase/middleware", () => ({
	updateSession: (request: NextRequest, requestHeaders?: Headers) =>
		mockUpdateSession(request, requestHeaders),
}));

// Gate query — return an active, non-admin owner so a private route
// reaches the pass-through return where the response CSP is set.
vi.mock("@supabase/ssr", () => ({
	createServerClient: () => ({
		from: () => ({
			select: () => ({
				eq: () => ({
					maybeSingle: async () => ({
						data: { is_admin: false, subscription_status: "active" },
						error: null,
					}),
				}),
			}),
		}),
	}),
}));

vi.mock("@sentry/nextjs", () => ({
	captureException: vi.fn(),
	captureMessage: vi.fn(),
}));

vi.mock("#env", () => ({
	env: {
		NEXT_PUBLIC_SUPABASE_URL: "http://test",
		NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test",
	},
}));

import { proxy } from "#proxy";

function buildRequest(pathname: string): NextRequest {
	return new NextRequest(new URL(pathname, "http://localhost:3050"));
}

function makeUser(): User {
	return {
		id: "user-123",
		app_metadata: {},
		aud: "authenticated",
		created_at: "2026-01-01",
	} as User;
}

/** Isolates the `script-src` directive from a serialized CSP string. */
function scriptSrcDirective(csp: string): string {
	return (
		csp
			.split(";")
			.map((d) => d.trim())
			.find((d) => d.startsWith("script-src")) ?? ""
	);
}

/** Extracts the `nonce-XXX` token (with quotes) from a CSP string. */
function extractNonceToken(csp: string): string | null {
	const match = csp.match(/'nonce-[^']+'/);
	return match ? match[0] : null;
}

// Vitest runs from the repo root, so vercel.json is at cwd/vercel.json.
const VERCEL_JSON_PATH = resolve(process.cwd(), "vercel.json");

function readVercelCsp(): string {
	const raw = JSON.parse(readFileSync(VERCEL_JSON_PATH, "utf8")) as {
		headers: { source: string; headers: { key: string; value: string }[] }[];
	};
	for (const entry of raw.headers) {
		const csp = entry.headers.find((h) => h.key === "Content-Security-Policy");
		if (csp) return csp.value;
	}
	throw new Error("No Content-Security-Policy header found in vercel.json");
}

// File scope, not the first describe's: every test that calls proxy() needs
// this implementation, and a `-t` run that skips the first describe would
// otherwise leave updateSession returning undefined. clearAllMocks keeps
// each test's toHaveBeenCalledOnce counts its own.
beforeEach(() => {
	vi.clearAllMocks();
	// Default happy path: authenticated active owner, real NextResponse.
	mockUpdateSession.mockImplementation(async (_request, requestHeaders) => ({
		user: makeUser(),
		supabaseResponse: NextResponse.next(
			requestHeaders ? { request: { headers: requestHeaders } } : undefined,
		),
	}));
});

describe("CISEC-02 CSP hardening", () => {
	it("(a) vercel.json static script-src RETAINS 'unsafe-inline' (public routes are un-nonced)", () => {
		// Public/static routes are intentionally NOT nonced — a nonce forces
		// dynamic rendering, and CISEC-02 keeps marketing static. Next emits
		// bare inline scripts (next-themes no-flash, React hydration runtime,
		// RSC flight) on those pages, so the static CSP MUST keep
		// 'unsafe-inline' or every public page is dead-rendered. The nonce
		// hardening lives on private routes only (assertions b-d).
		const csp = readVercelCsp();
		const scriptSrc = scriptSrcDirective(csp);
		expect(scriptSrc).not.toBe("");
		expect(scriptSrc).toContain("'unsafe-inline'");
	});

	it("(b) forwards the nonce CSP on the REQUEST headers passed to updateSession on a private route", async () => {
		await proxy(buildRequest("/dashboard"));

		expect(mockUpdateSession).toHaveBeenCalledOnce();
		const requestHeaders = mockUpdateSession.mock.calls[0]?.[1];
		expect(requestHeaders).toBeInstanceOf(Headers);

		const requestCsp = requestHeaders?.get("content-security-policy");
		expect(requestCsp).toBeTruthy();
		const requestScriptSrc = scriptSrcDirective(requestCsp ?? "");
		expect(requestScriptSrc).toContain("'nonce-");
		expect(requestScriptSrc).toContain("'strict-dynamic'");
		expect(requestScriptSrc).not.toContain("'unsafe-inline'");
	});

	it("(c) request-side nonce equals response-side nonce on a private route", async () => {
		const response = await proxy(buildRequest("/dashboard"));

		const requestHeaders = mockUpdateSession.mock.calls[0]?.[1];
		const requestCsp = requestHeaders?.get("content-security-policy") ?? "";
		const responseCsp = response.headers.get("content-security-policy") ?? "";

		const requestNonce = extractNonceToken(requestCsp);
		const responseNonce = extractNonceToken(responseCsp);

		expect(requestNonce).toBeTruthy();
		expect(responseNonce).toBeTruthy();
		// Same per-request nonce on both sides — the assertion that pins
		// success criterion 2 and fails under response-only wiring.
		expect(requestNonce).toBe(responseNonce);
	});

	it("(d) private-route response CSP has nonce + strict-dynamic and no script-src unsafe-inline", async () => {
		const response = await proxy(buildRequest("/dashboard"));

		const responseCsp = response.headers.get("content-security-policy") ?? "";
		const responseScriptSrc = scriptSrcDirective(responseCsp);
		expect(responseScriptSrc).toContain("'nonce-");
		expect(responseScriptSrc).toContain("'strict-dynamic'");
		expect(responseScriptSrc).not.toContain("'unsafe-inline'");
		// style-src keeps 'unsafe-inline' (locked CISEC-02 decision).
		expect(responseCsp).toContain("style-src 'self' 'unsafe-inline'");
	});

	it("(e) does NOT forward a nonce CSP on a public marketing route", async () => {
		const response = await proxy(buildRequest("/"));

		expect(mockUpdateSession).toHaveBeenCalledOnce();
		const requestHeaders = mockUpdateSession.mock.calls[0]?.[1];
		// updateSession is called WITHOUT a CSP-bearing request-headers arg.
		expect(requestHeaders?.get("content-security-policy") ?? null).toBeNull();
		// No per-request nonce CSP on the response — the static vercel.json
		// header governs public routes.
		expect(response.headers.get("content-security-policy") ?? null).toBeNull();
	});

	// Credential-entry auth routes (/login, /auth/*) are public (not
	// auth-gated) but DO get the hardened nonce CSP — an inline-script XSS on
	// a credential page is the highest-value target. Pinned on /login and a
	// token-handling /auth/* page; both must get request+response nonce CSP
	// without being redirected (they are not auth-gated).
	it.each(["/login", "/auth/update-password"])(
		"(f) applies the nonce CSP to credential-entry auth route %s (request + response, not auth-gated)",
		async (authPath) => {
			const response = await proxy(buildRequest(authPath));

			// Request-side: the load-bearing nonce CSP is forwarded so Next
			// nonces the auth page's hydration scripts.
			const requestHeaders = mockUpdateSession.mock.calls[0]?.[1];
			const requestCsp = requestHeaders?.get("content-security-policy") ?? "";
			expect(scriptSrcDirective(requestCsp)).toContain("'nonce-");
			expect(scriptSrcDirective(requestCsp)).toContain("'strict-dynamic'");

			// Response-side: same nonce, no unsafe-inline in script-src. And
			// the route is NOT redirected (status < 300) — it stays a public
			// page, just hardened.
			const responseCsp = response.headers.get("content-security-policy") ?? "";
			expect(extractNonceToken(requestCsp)).toBe(
				extractNonceToken(responseCsp),
			);
			expect(scriptSrcDirective(responseCsp)).not.toContain("'unsafe-inline'");
			expect(response.status).toBeLessThan(300);
		},
	);
});

/** Isolates a single named directive from a serialized CSP string. */
function directive(csp: string, name: string): string {
	return (
		csp
			.split(";")
			.map((d) => d.trim())
			.find((d) => d.startsWith(`${name} `) || d === name) ?? ""
	);
}

/** A serialized CSP as directive name -> the directive as written. */
function directiveMap(csp: string): Map<string, string> {
	const directives = new Map<string, string>();
	for (const part of csp.split(";")) {
		const text = part.trim();
		if (text) directives.set(text.split(/\s+/)[0] ?? "", text);
	}
	return directives;
}

/** Every "directive source" pair in a CSP whose source is a Meta host, sorted. */
function metaHostPairs(csp: string): string[] {
	return [...directiveMap(csp)]
		.flatMap(([name, text]) =>
			text
				.split(/\s+/)
				.slice(1)
				.filter((source) => /facebook|fbcdn|meta/i.test(source))
				.map((source) => `${name} ${source}`),
		)
		.sort();
}

/** The directives the two CSPs set differently on purpose (proxy.ts above buildNonceCsp). */
const SPLIT_DIRECTIVES = new Set([
	"script-src",
	"img-src",
	"connect-src",
	"object-src",
]);

/**
 * SEC-02 regression guard. Both CSP definitions (the proxy's per-request
 * nonce CSP on private routes AND the static vercel.json CSP) must allow
 * `https://*.supabase.co` on img-src, media-src, and frame-src so
 * private-route storage media (maintenance photos/videos, inspection
 * photos, document image + PDF <iframe> previews, avatars) renders instead
 * of being CSP-blocked. NO bare `https:` scheme-source may be introduced
 * (that would relax the policy to any origin), and frame-ancestors stays
 * 'none' (clickjacking protection).
 *
 * The two definitions are NOT in sync, on purpose: the static CSP's img-src
 * also allows `https://www.facebook.com`, the Meta pixel's beacon on the
 * public pages, and the nonce CSP does not (pre-campaign fix list P0-1;
 * the Meta block below compares the two directive by directive).
 */
describe("SEC-02 storage-media CSP allowances", () => {
	const SUPA = "https://*.supabase.co";

	it.each([
		["img-src", `img-src 'self' data: blob: ${SUPA} https://www.facebook.com`],
		["media-src", `media-src 'self' data: blob: ${SUPA}`],
		["frame-src", `frame-src 'self' blob: ${SUPA}`],
	])(
		"vercel.json static CSP %s allows the Supabase storage host",
		(name, expected) => {
			const csp = readVercelCsp();
			expect(directive(csp, name)).toBe(expected);
		},
	);

	it("vercel.json keeps frame-ancestors 'none' and adds no bare https: source", () => {
		const csp = readVercelCsp();
		expect(directive(csp, "frame-ancestors")).toBe("frame-ancestors 'none'");
		// A bare `https:` scheme-source (any origin) must never appear — only
		// the scoped `https://*.supabase.co` host-source is allowed.
		expect(csp).not.toMatch(/(?:^|[\s;])https:(?![/])/);
	});

	it.each([
		["img-src", `img-src 'self' data: blob: ${SUPA}`],
		["media-src", `media-src 'self' data: blob: ${SUPA}`],
		["frame-src", `frame-src 'self' blob: ${SUPA}`],
	])(
		"proxy nonce CSP %s allows the Supabase storage host",
		async (name, expected) => {
			const response = await proxy(buildRequest("/dashboard"));
			const responseCsp = response.headers.get("content-security-policy") ?? "";
			expect(directive(responseCsp, name)).toBe(expected);
		},
	);

	it("proxy nonce CSP keeps frame-ancestors 'none' and adds no bare https: source", async () => {
		const response = await proxy(buildRequest("/dashboard"));
		const responseCsp = response.headers.get("content-security-policy") ?? "";
		expect(directive(responseCsp, "frame-ancestors")).toBe(
			"frame-ancestors 'none'",
		);
		expect(responseCsp).not.toMatch(/(?:^|[\s;])https:(?![/])/);
	});
});

/**
 * Pre-campaign fix list P0-1: the Meta pixel runs on the public pages, which
 * get the static vercel.json CSP, so that CSP allows Meta's two hosts and no
 * other: the script from `https://connect.facebook.net`, its beacon to
 * `https://www.facebook.com` (img-src for an image request, connect-src for a
 * fetch or sendBeacon). The proxy's nonce CSP, on the routes the pixel never
 * runs on (META_PIXEL_EXCLUDED_PREFIXES covers every private route plus
 * /login and /auth), allows none of them: copying them there to "sync" the
 * two would only widen what an injected script on an account page could
 * reach. proxy.ts states the same difference above buildNonceCsp.
 *
 * ACCEPTED LIMIT. In Chrome, Meta's library sends a beacon of 2048 characters
 * or more (a long address, such as one with many campaign tags and an
 * fbclid) as a form POST to https://www.facebook.com/tr/ in a hidden frame,
 * which the static CSP's form-action 'self' and frame-src block, so that one
 * event is lost. The CSP is not widened for it: adding the host to
 * form-action and frame-src is the owner's call, and would change the pairs
 * the comparison below allows.
 */
describe("P0-1 Meta pixel hosts: the static CSP only", () => {
	it("vercel.json allows Meta's script host in script-src", () => {
		expect(directive(readVercelCsp(), "script-src")).toBe(
			"script-src 'self' 'unsafe-inline' https://connect.facebook.net",
		);
	});

	it("vercel.json allows Meta's beacon host in connect-src", () => {
		expect(directive(readVercelCsp(), "connect-src")).toBe(
			"connect-src 'self' *.supabase.co *.sentry.io *.stripe.com https://www.facebook.com",
		);
	});

	it("vercel.json allows exactly those two Meta hosts, no wildcard", () => {
		const hosts = new Set(
			readVercelCsp().match(/[^\s;]*(?:facebook|fbcdn|meta)[^\s;]*/gi) ?? [],
		);
		expect([...hosts].sort()).toEqual([
			"https://connect.facebook.net",
			"https://www.facebook.com",
		]);
	});

	it("vercel.json and the proxy differ only in script-src, img-src, connect-src and object-src", async () => {
		const response = await proxy(buildRequest("/dashboard"));
		const nonceCsp = response.headers.get("content-security-policy") ?? "";
		const staticCsp = readVercelCsp();
		const nonce = directiveMap(nonceCsp);
		const fixed = directiveMap(staticCsp);
		for (const name of new Set([...fixed.keys(), ...nonce.keys()])) {
			if (SPLIT_DIRECTIVES.has(name)) continue;
			expect(fixed.get(name), name).toBe(nonce.get(name));
		}
		expect(fixed.get("img-src")).toBe(
			`${nonce.get("img-src")} https://www.facebook.com`,
		);
		expect(fixed.get("connect-src")).toBe(
			`${nonce.get("connect-src")} https://www.facebook.com`,
		);
		expect(fixed.get("script-src")).toBe(
			"script-src 'self' 'unsafe-inline' https://connect.facebook.net",
		);
		expect(nonce.get("object-src")).toBe("object-src 'none'");
		expect(fixed.has("object-src")).toBe(false);
		expect(metaHostPairs(staticCsp)).toEqual([
			"connect-src https://www.facebook.com",
			"img-src https://www.facebook.com",
			"script-src https://connect.facebook.net",
		]);
		expect(metaHostPairs(nonceCsp)).toEqual([]);
	});

	it.each(["/dashboard", "/login", "/auth/update-password"])(
		"the proxy's nonce CSP on %s allows no Meta host",
		async (path) => {
			const response = await proxy(buildRequest(path));
			const responseCsp = response.headers.get("content-security-policy") ?? "";
			expect(responseCsp).toContain("'strict-dynamic'");
			expect(responseCsp).not.toMatch(/facebook|fbcdn/i);
		},
	);
});

describe("the ad region cookie (LEGAL-02)", () => {
	const from = (path: string, country: string, cookie?: string) =>
		new NextRequest(new URL(path, "http://localhost:3050"), {
			headers: {
				"x-vercel-ip-country": country,
				...(cookie ? { cookie } : {}),
			},
		});

	it("is set for a visitor from Europe, on the blog too, and for nobody else", async () => {
		for (const path of ["/", "/blog/a-post"]) {
			const response = await proxy(from(path, "DE"));
			expect(response.cookies.get("tf-ad-region")?.value, path).toBe("opt-in");
			expect(response.cookies.get("tf-ad-region")?.maxAge).toBeUndefined();
		}
		const us = await proxy(from("/", "US"));
		expect(us.cookies.get("tf-ad-region")).toBeUndefined();
	});

	it("is not set again once the browser has it", async () => {
		const response = await proxy(from("/", "DE", "tf-ad-region=opt-in"));
		expect(response.cookies.get("tf-ad-region")).toBeUndefined();
	});
});
