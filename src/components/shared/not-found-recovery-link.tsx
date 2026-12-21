"use client";

import { Home } from "lucide-react";
import Link from "next/link";
import { Button } from "#components/ui/button";
import { useHasAuthCookie } from "#hooks/use-has-auth-cookie";

interface RecoveryTarget {
	href: string;
	label: string;
}

interface NotFoundRecoveryLinkProps {
	signedOut: RecoveryTarget;
	signedIn: RecoveryTarget;
}

/**
 * The 404's recovery button: "Back to Home" in the server HTML and for a
 * signed-out visitor, "Back to Dashboard" once hydration finds an auth cookie
 * (QA 2026-11-28 L-05, decision D7). The cookie alone decides, so the root 404
 * keeps supabase-js and zod off its bundle and stays static.
 */
export function NotFoundRecoveryLink({
	signedOut,
	signedIn,
}: NotFoundRecoveryLinkProps) {
	const isSignedIn = useHasAuthCookie();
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
