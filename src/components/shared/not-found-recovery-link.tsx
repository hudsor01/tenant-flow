"use client";

import { Home } from "lucide-react";
import Link from "next/link";
import { useSyncExternalStore } from "react";
import { Button } from "#components/ui/button";
import { SUPABASE_AUTH_COOKIE_NAME } from "#lib/supabase/cookie-name";

interface RecoveryTarget {
	href: string;
	label: string;
}

interface NotFoundRecoveryLinkProps {
	signedOut: RecoveryTarget;
	signedIn: RecoveryTarget;
}

function subscribe(): () => void {
	return () => {};
}

// The auth cookie alone, as the marketing navbar reads it: no session query, so
// the root 404 keeps supabase-js and zod off its bundle and stays static. A
// stale cookie shows the dashboard link, and the proxy (getUser()) sends that
// click to /login, so trusting the cookie here exposes nothing. The substring
// match covers a chunked cookie (`<name>.0`).
function readSignedIn(): boolean {
	return document.cookie.includes(SUPABASE_AUTH_COOKIE_NAME);
}

function readServerSignedIn(): boolean {
	return false;
}

/**
 * The 404's recovery button: "Back to Home" in the server HTML and for a
 * signed-out visitor, "Back to Dashboard" once hydration finds an auth cookie
 * (QA 2026-11-28 L-05, decision D7).
 */
export function NotFoundRecoveryLink({
	signedOut,
	signedIn,
}: NotFoundRecoveryLinkProps) {
	const isSignedIn = useSyncExternalStore(
		subscribe,
		readSignedIn,
		readServerSignedIn,
	);
	const target = isSignedIn ? signedIn : signedOut;
	return (
		<Button asChild variant="outline" className="w-full">
			<Link href={target.href}>
				<Home className="size-4 mr-2" />
				{target.label}
			</Link>
		</Button>
	);
}
