"use client";

import { usePathname } from "next/navigation";
import { useSyncExternalStore } from "react";
import { onAdNoticeChange, pendingAdNotice } from "#lib/analytics/ad-consent";
import {
	isMetaPixelConfigured,
	isMetaPixelPath,
} from "#lib/analytics/meta-pixel";

/**
 * The ad measurement notice this page owes the visitor, if any (LEGAL-02):
 * only on the pages Meta's pixel runs on. Null on the server and through
 * hydration, so the static pages stay the same for everyone.
 */
export function useAdNotice(): "ask" | "inform" | null {
	const pathname = usePathname();
	const pending = useSyncExternalStore(
		onAdNoticeChange,
		pendingAdNotice,
		() => null,
	);
	return isMetaPixelConfigured() && isMetaPixelPath(pathname) ? pending : null;
}
