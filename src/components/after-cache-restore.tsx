"use client";

import { useIsRestoring } from "@tanstack/react-query";
import type { ReactNode } from "react";

/**
 * Renders a page's content once the persisted query cache has been restored,
 * and `fallback` until then: on the server, through hydration, and for the
 * IndexedDB read after it.
 *
 * Why: the page segment hydrates after the shell around it (its own Suspense
 * boundary, waiting on its chunks), while the restore starts in the provider's
 * effect once the shell has hydrated. The read is quick, so the restored data
 * was often in the cache before the page hydrated, and the page rendered rows
 * where the server had rendered none (React error #418, QA 2026-11-28 S-10).
 * The server never holds the owner's data (it all loads in the browser), so
 * the content renders client-side, from the restored cache when it has the
 * page's data and from a fetch when not, and never shows an empty state that
 * the restore was about to replace.
 */
export function AfterCacheRestore({
	children,
	fallback,
}: {
	children: ReactNode;
	fallback: ReactNode;
}) {
	return useIsRestoring() ? fallback : children;
}
