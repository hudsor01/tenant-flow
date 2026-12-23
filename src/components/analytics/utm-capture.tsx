"use client";

import { useEffect } from "react";
import { captureAttribution } from "#lib/analytics/attribution";
import { track } from "#lib/analytics/track";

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
 */
export function UtmCapture() {
	useEffect(() => {
		const recorded = captureAttribution({
			search: window.location.search,
			pathname: window.location.pathname,
			hostname: window.location.hostname,
			referrer: document.referrer,
		});
		if (recorded) track({ name: "campaign_visit", props: {} });
	}, []);
	return null;
}
