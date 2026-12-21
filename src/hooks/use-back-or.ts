"use client";

import { useRouter } from "next/navigation";

/**
 * Whether Back stays in the app. The Navigation API lists only this site's
 * own entries, so a page opened by its URL in a used tab reads false; a
 * browser without it falls back to the tab's whole history.
 */
function canGoBack(): boolean {
	const navigation: Navigation | undefined = window.navigation;
	return navigation?.canGoBack ?? window.history.length > 1;
}

/**
 * Returns a callback that goes back, or opens `fallbackHref` when there is
 * nothing to go back to: on a page opened by its URL, `router.back()` alone
 * does nothing (fix list 2026-12 UX-6, Edit Property's Cancel).
 */
export function useBackOr(fallbackHref: string): () => void {
	const router = useRouter();
	return () => {
		if (canGoBack()) router.back();
		else router.push(fallbackHref);
	};
}
