import { useSyncExternalStore } from "react";
import { SUPABASE_AUTH_COOKIE_NAME } from "#lib/supabase/cookie-name";

function subscribe(): () => void {
	return () => {};
}

// The auth cookie alone, as the marketing navbar reads it: no session query, so
// marketing pages keep supabase-js and zod off their bundles (2026-11-24 SEO
// audit S1). A stale cookie reads as signed in, and the proxy (getUser()) and
// every Edge Function still check the real session, so trusting the cookie for
// copy exposes nothing. The substring match covers a chunked cookie
// (`<name>.0`).
function readSignedIn(): boolean {
	return document.cookie.includes(SUPABASE_AUTH_COOKIE_NAME);
}

function readServerSignedIn(): boolean {
	return false;
}

/**
 * Whether the browser holds a Supabase auth cookie. `false` in the server HTML
 * and during hydration, so the first client paint matches the server; the
 * cookie is read right after.
 */
export function useHasAuthCookie(): boolean {
	return useSyncExternalStore(subscribe, readSignedIn, readServerSignedIn);
}
