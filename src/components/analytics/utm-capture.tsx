"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import {
	campaignStorageAllowed,
	onAdNoticeChange,
} from "#lib/analytics/ad-consent";
import { captureAttribution } from "#lib/analytics/attribution";
import { forgetCampaign, track } from "#lib/analytics/track";

/** The page a campaign link opened, until the visitor first leaves it. */
interface Landing {
	path: string;
	since: number;
	/** The furthest point seen, as a share of the page's height. */
	scrolled: number;
}

/** How much of the page has been on screen, in percent. */
function shareSeen(): number {
	const { scrollHeight } = document.documentElement;
	if (scrollHeight === 0) return 0;
	const seen = (window.scrollY + window.innerHeight) / scrollHeight;
	return Math.min(100, Math.round(seen * 100));
}

/**
 * Records the campaign touch of the link a visit arrived by (its `utm_*`
 * tags and Meta's `fbclid`) in this browser's attribution record, for
 * `track()` to attach to its events (2026-11-24 SEO audit T3) and for the
 * sign-up to save with a new account (pre-campaign fix list P0-4), and counts
 * the visit itself, so a visitor who clicks nothing still leaves a record of
 * the ad that brought them (phase 66.8). The rules
 * (first and last touch, 90 days, no token pages) are in
 * `#lib/analytics/attribution`. Runs once per page load: later internal
 * links carry no tags. The values are never shown on the page.
 *
 * Such a visit also says, once, how the landing page went (CAMP-06): the
 * seconds until the visitor first left it, how much of it they saw, and the
 * page they opened next, or none. Switching to another app or tab counts as
 * leaving, because a phone may never report anything later.
 *
 * A visitor in Europe has neither until they accept (`campaignStorageAllowed`);
 * the link is then recorded from memory. A "no" deletes what was kept.
 */
export function UtmCapture() {
	const pathname = usePathname();
	const landing = useRef<Landing | null>(null);

	useEffect(() => {
		const visit = {
			search: window.location.search,
			pathname: window.location.pathname,
			hostname: window.location.hostname,
			referrer: document.referrer,
		};
		const since = Date.now();
		let recorded = false;
		const record = () => {
			if (recorded || !captureAttribution(visit)) return;
			recorded = true;
			track({ name: "campaign_visit", props: {} });
			// Accepted on a later page: the landing page was left before.
			if (window.location.pathname !== visit.pathname) return;
			landing.current = {
				path: visit.pathname,
				since,
				scrolled: shareSeen(),
			};
		};
		record();
		const stopListening = onAdNoticeChange(() => {
			if (campaignStorageAllowed()) return record();
			forgetCampaign();
			landing.current = null;
			recorded = false;
		});
		const scrolled = () => {
			const page = landing.current;
			if (page) page.scrolled = Math.max(page.scrolled, shareSeen());
		};
		const hidden = () => {
			if (document.visibilityState === "hidden") leaveLanding(landing, "none");
		};
		const gone = () => leaveLanding(landing, "none");
		window.addEventListener("scroll", scrolled, { passive: true });
		document.addEventListener("visibilitychange", hidden);
		window.addEventListener("pagehide", gone);
		return () => {
			stopListening();
			window.removeEventListener("scroll", scrolled);
			document.removeEventListener("visibilitychange", hidden);
			window.removeEventListener("pagehide", gone);
		};
	}, []);

	useEffect(() => {
		if (landing.current && pathname !== landing.current.path)
			leaveLanding(landing, pathname);
	}, [pathname]);

	return null;
}

function leaveLanding(landing: { current: Landing | null }, next: string) {
	const page = landing.current;
	if (!page) return;
	landing.current = null;
	track(
		{
			name: "landing_left",
			props: {
				seconds: Math.round((Date.now() - page.since) / 1000),
				scrolled: page.scrolled,
				next: next.slice(0, 120),
			},
		},
		page.path,
	);
}
