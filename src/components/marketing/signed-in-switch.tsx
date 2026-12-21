"use client";

import type { ReactNode } from "react";
import { useHasAuthCookie } from "#hooks/use-has-auth-cookie";

interface SignedInSwitchProps {
	signedOut: ReactNode;
	signedIn: ReactNode;
}

/**
 * Copy that depends on whether the visitor is signed in, for server-rendered
 * marketing sections. The server HTML carries `signedOut`; `signedIn` replaces
 * it after hydration when the browser holds an auth cookie.
 */
export function SignedInSwitch({ signedOut, signedIn }: SignedInSwitchProps) {
	return useHasAuthCookie() ? signedIn : signedOut;
}
