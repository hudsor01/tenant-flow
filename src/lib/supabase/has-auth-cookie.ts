import { SUPABASE_AUTH_COOKIE_NAME } from "#lib/supabase/cookie-name";

/**
 * Whether this browser holds a Supabase session cookie: the cookie itself, or
 * a chunk of it (`<name>.0`).
 *
 * Names are compared whole. Starting an email sign-up, a Google sign-in or a
 * password reset leaves `<name>-code-verifier` cookies (PKCE) in a browser
 * that has no session, so a search for the bare name anywhere in
 * `document.cookie` reads a signed-out visitor as signed in.
 */
export function hasSupabaseAuthCookie(): boolean {
	return document.cookie.split("; ").some((entry) => {
		const name = entry.split("=", 1)[0] ?? "";
		if (name === SUPABASE_AUTH_COOKIE_NAME) return true;
		const chunk = name.startsWith(`${SUPABASE_AUTH_COOKIE_NAME}.`)
			? name.slice(SUPABASE_AUTH_COOKIE_NAME.length + 1)
			: "";
		return /^\d+$/.test(chunk);
	});
}
