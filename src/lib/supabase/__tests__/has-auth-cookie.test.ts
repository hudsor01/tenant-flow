/**
 * @vitest-environment jsdom
 */
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("#lib/supabase/cookie-name", () => ({
	SUPABASE_AUTH_COOKIE_NAME: "sb-test-project-auth-token",
}));

import { hasSupabaseAuthCookie } from "#lib/supabase/has-auth-cookie";

const NAME = "sb-test-project-auth-token";

function setCookies(names: string[]) {
	for (const name of names) {
		document.cookie = `${name}=stub; path=/`;
	}
}

afterEach(() => {
	for (const entry of document.cookie.split("; ")) {
		document.cookie = `${entry.split("=", 1)[0]}=; Max-Age=0; path=/`;
	}
});

describe("hasSupabaseAuthCookie", () => {
	it.each([
		["the session cookie", ["theme", NAME]],
		["a chunked session cookie", [`${NAME}.0`, `${NAME}.1`]],
		["a session beside a verifier", [`${NAME}-code-verifier`, NAME]],
	])("reads %s as signed in", (_name, cookies) => {
		setCookies(cookies);
		expect(hasSupabaseAuthCookie()).toBe(true);
	});

	it.each([
		["no cookie", []],
		// What an unconfirmed sign-up leaves behind (owner report 2026-12-21).
		["a PKCE verifier alone", [`${NAME}-code-verifier`]],
		[
			"the per-flow verifiers",
			[`${NAME}-flow-abc-code-verifier`, `${NAME}-flows-code-verifier`],
		],
		["a chunked verifier", [`${NAME}-code-verifier.0`]],
		["another project's session", [`x${NAME}`]],
	])("reads %s as signed out", (_name, cookies) => {
		setCookies(cookies);
		expect(hasSupabaseAuthCookie()).toBe(false);
	});
});
