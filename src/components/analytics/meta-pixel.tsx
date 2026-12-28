"use client";

import { usePathname } from "next/navigation";
import { useLayoutEffect, useRef } from "react";
import { AD_CHOICE_EVENT, isAdChoiceChange } from "#lib/analytics/ad-consent";
import {
	applyAdChoiceFromElsewhere,
	discardPendingMetaEvents,
	isMetaPixelPath,
	resumeMetaPixel,
	sendMetaPageView,
	suspendMetaPixel,
} from "#lib/analytics/meta-pixel";

/**
 * Whether this document was opened from one of this site's excluded pages,
 * such as a link opened in a new tab from the app or from search results.
 * Meta's pixel sends `document.referrer` with every event, and a link within
 * the site passes the full address of the page it was on, query included. A
 * referrer that cannot be read as an address counts as such a page, as
 * unreadable storage counts as a "no".
 */
function referredFromExcludedPage(): boolean {
	const referrer = document.referrer;
	if (!referrer) return false;
	try {
		const from = new URL(referrer);
		return (
			from.origin === window.location.origin && !isMetaPixelPath(from.pathname)
		);
	} catch {
		return true;
	}
}

/**
 * Back and Forward move the address before `popstate`, and Next renders the
 * page they reach later, in a transition. On an excluded address this
 * suspends the pixel at once, as `MetaPixel`'s effect would, and records the
 * path as the last one seen: the router's render of it then changes nothing,
 * and the next public page resumes the pixel even if the router never
 * renders this one.
 */
function suspendOnExcludedAddress(lastSeenPath: { current: string }): void {
	const path = window.location.pathname;
	if (isMetaPixelPath(path)) return;
	lastSeenPath.current = path;
	discardPendingMetaEvents();
	suspendMetaPixel();
}

/**
 * Sends Meta a PageView for each public page a visitor opens (pre-campaign
 * fix list P0-1; `#lib/analytics/meta-pixel` says what the pixel sends and
 * when). Mounted once, in the root layout's body. Renders nothing.
 *
 * A document that started on an excluded path (the app, sign-in, a token
 * page, search), or was opened from one, never loads the pixel, even after a
 * client navigation to a public page. That start is read once from
 * `window.location`: the first `usePathname` value of a prerendered page
 * comes from the server and can differ from the browser's path under a
 * rewrite or the proxy (Next's `use-pathname` docs). Each later navigation is
 * read from `usePathname`. An excluded path suspends the pixel: the events
 * still waiting are dropped and consent is revoked. The next public page
 * drops what Meta's library kept meanwhile, resumes the pixel, and only then
 * sends its PageView.
 *
 * Both effects are layout effects. The first runs in the commit in which
 * Next writes the new address (HistoryUpdater's insertion effect), before
 * React lets any other task run. The second, on a document that started on a
 * public page, adds three listeners and removes them on unmount:
 * - `popstate`, in the capture phase, because on Back and Forward the address
 *   moves before Next renders anything;
 * - `storage`, so a choice made under Your Privacy Choices in another tab
 *   applies to this document's pixel too;
 * - `pageshow`, in the capture phase, so a document back from the
 *   back-forward cache applies a choice made while it was away before Meta's
 *   own `pageshow` listener asks for a PageView.
 */
export function MetaPixel() {
	const pathname = usePathname();
	const startedOnPublicPage = useRef<boolean | null>(null);
	const lastSeenPath = useRef("");

	useLayoutEffect(() => {
		if (startedOnPublicPage.current === null) {
			const start = window.location.pathname;
			startedOnPublicPage.current =
				isMetaPixelPath(start) && !referredFromExcludedPage();
			lastSeenPath.current = start;
			if (startedOnPublicPage.current) sendMetaPageView();
			return;
		}
		if (!startedOnPublicPage.current || pathname === lastSeenPath.current) {
			return;
		}
		const previous = lastSeenPath.current;
		lastSeenPath.current = pathname;
		if (!isMetaPixelPath(pathname)) {
			discardPendingMetaEvents();
			suspendMetaPixel();
			return;
		}
		if (!isMetaPixelPath(previous)) {
			discardPendingMetaEvents();
			resumeMetaPixel();
		}
		sendMetaPageView();
	}, [pathname]);

	// After the effect above, which has decided the start by now.
	useLayoutEffect(() => {
		if (!startedOnPublicPage.current) return;
		const onPopState = () => suspendOnExcludedAddress(lastSeenPath);
		const onStorage = (event: StorageEvent) => {
			if (isAdChoiceChange(event)) applyAdChoiceFromElsewhere();
		};
		const onPageShow = (event: PageTransitionEvent) => {
			if (event.persisted) applyAdChoiceFromElsewhere();
		};
		// A "yes" given on this page (LEGAL-02): the pixel was never created, so
		// the page's own PageView goes out now. Once it exists,
		// setAdTrackingAllowed grants or revokes it and this sends nothing.
		const onChoice = () => {
			if (!window.fbq && isMetaPixelPath(window.location.pathname)) {
				sendMetaPageView();
			}
		};
		window.addEventListener(AD_CHOICE_EVENT, onChoice);
		window.addEventListener("popstate", onPopState, { capture: true });
		window.addEventListener("storage", onStorage);
		window.addEventListener("pageshow", onPageShow, { capture: true });
		return () => {
			window.removeEventListener(AD_CHOICE_EVENT, onChoice);
			window.removeEventListener("popstate", onPopState, { capture: true });
			window.removeEventListener("storage", onStorage);
			window.removeEventListener("pageshow", onPageShow, { capture: true });
		};
	}, []);

	return null;
}
