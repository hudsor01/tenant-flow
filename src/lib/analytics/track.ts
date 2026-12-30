/**
 * First-party funnel events (2026-11-24 SEO audit T1, roadmap PR 3a).
 *
 * `track()` posts one event to the `track-event` Edge Function, which writes
 * `public.analytics_events`. It never throws and never blocks: a lost event
 * costs a count, never a click. What it sends: the event and its props, the
 * page path, the referrer's host, and a random id for this visit kept in
 * sessionStorage (gone when the tab closes), plus the campaign tags of the
 * last tagged link that brought this browser here (the five `utm_*` tags,
 * from the attribution record `UtmCapture` keeps for 90 days), so a visit or
 * a signup can be traced to the ad, post or email that brought it (T3). In
 * Europe the id and the tags wait for the visitor's yes. No cookie. A signed-in owner's session token rides along
 * so the server can link the event to them.
 */

import { campaignStorageAllowed } from "#lib/analytics/ad-consent";
import {
	ATTRIBUTION_STORAGE_KEY,
	readAttribution,
} from "#lib/analytics/attribution";
import type { ClickEvent } from "#lib/analytics/cta-attributes";
import { hasSupabaseAuthCookie } from "#lib/supabase/has-auth-cookie";

/**
 * The funnel's events, in order. A closed list, copied in the
 * `analytics_events_name_check` constraint and in
 * `supabase/functions/_shared/track-event-payload.ts`; the parity test in
 * `supabase/functions/__tests__/track-event-payload.test.ts` holds the three
 * together.
 */
export type TrackEvent =
	| ClickEvent
	| { name: "signup_started"; props: { plan: string } }
	| { name: "signup_completed"; props: { plan: string; confirmed: boolean } }
	| { name: "signup_email_typed"; props: { plan: string } }
	| { name: "signup_password_typed"; props: { plan: string } }
	| { name: "signup_refused"; props: { plan: string; missing: string } }
	| { name: "signup_submitted"; props: { plan: string } }
	| { name: "signup_failed"; props: { plan: string; reason: string } }
	| {
			name: "signup_closed";
			props: { plan: string; step: string; missing: string };
	  }
	| { name: "checkout_started"; props: { plan: string } }
	| { name: "checkout_completed"; props: Record<string, never> }
	| { name: "faq_open"; props: { question: string; location: string } }
	| { name: "resource_print"; props: { resource: string } }
	| {
			name: "contact_submitted";
			props: { subject: string; referral_source: string };
	  }
	| { name: "contact_failed"; props: { subject: string } }
	| { name: "newsletter_subscribed"; props: { location: string } }
	| { name: "application_link_created"; props: Record<string, never> }
	| { name: "campaign_visit"; props: Record<string, never> }
	| {
			name: "landing_left";
			props: { seconds: number; scrolled: number; next: string };
	  };

/**
 * The campaign tags an event carries: all five a touch keeps, and never its
 * click id. With an event's own props they must stay within the server's
 * eight (`track-event-payload.ts`).
 */
const EVENT_UTM_KEYS = [
	"utm_source",
	"utm_medium",
	"utm_campaign",
	"utm_term",
	"utm_content",
] as const;

/** The server rejects a prop value longer than this. */
const MAX_PROP_LENGTH = 120;

/**
 * The campaign tags of this browser's last touch; empty when there is none,
 * it has expired, or storage is blocked.
 */
function campaignTags(): Record<string, string> {
	const last = readAttribution()?.last;
	if (!last) return {};
	const tags: Record<string, string> = {};
	for (const key of EVENT_UTM_KEYS) {
		const value = last[key];
		if (value) tags[key] = value.slice(0, MAX_PROP_LENGTH);
	}
	return tags;
}

const VISIT_KEY = "tf-visit-id";

/**
 * This tab's visit id, made on first use; null where storage is blocked, and
 * deleted where the visitor has to accept it first and has not.
 */
function visitId(): string | null {
	try {
		if (!campaignStorageAllowed()) {
			window.sessionStorage.removeItem(VISIT_KEY);
			return null;
		}
		const existing = window.sessionStorage.getItem(VISIT_KEY);
		if (existing) return existing;
		const created = window.crypto.randomUUID();
		window.sessionStorage.setItem(VISIT_KEY, created);
		return created;
	} catch {
		return null;
	}
}

/** Deletes the campaign record and this tab's visit id. */
export function forgetCampaign(): void {
	try {
		window.localStorage.removeItem(ATTRIBUTION_STORAGE_KEY);
		window.sessionStorage.removeItem(VISIT_KEY);
	} catch {
		// Storage is blocked: nothing is kept.
	}
}

/** The host the visitor arrived from, or null. */
function referrerHost(): string | null {
	try {
		return document.referrer ? new URL(document.referrer).hostname : null;
	} catch {
		return null;
	}
}

/**
 * A signed-in owner's access token, or null.
 *
 * The Supabase client is imported only when the browser holds a Supabase
 * auth cookie, so an anonymous visitor's marketing page never downloads
 * supabase-js to send a click (2026-11-24 SEO audit S1).
 */
async function sessionToken(): Promise<string | null> {
	if (!hasSupabaseAuthCookie()) return null;
	const { createClient } = await import("#lib/supabase/client");
	const { data } = await createClient().auth.getSession();
	return data.session?.access_token ?? null;
}

async function send(event: TrackEvent, path: string): Promise<void> {
	// Inlined at build time; read directly rather than through `#env`, whose
	// validator (zod) would otherwise ship to every marketing page.
	const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
	const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
	if (!supabaseUrl || !publishableKey) return;
	const token = await sessionToken();
	await fetch(`${supabaseUrl}/functions/v1/track-event`, {
		method: "POST",
		// Outlives a navigation, so a click that leaves the page still counts.
		keepalive: true,
		headers: {
			"Content-Type": "application/json",
			apikey: publishableKey,
			...(token ? { Authorization: `Bearer ${token}` } : {}),
		},
		body: JSON.stringify({
			name: event.name,
			props: { ...event.props, ...campaignTags() },
			path,
			referrer_host: referrerHost(),
			visit_id: visitId(),
		}),
	});
}

/**
 * Record a funnel event. Fire and forget: it never throws. `path` is the page
 * it happened on, where that is no longer the page in the address.
 */
export function track(event: TrackEvent, path?: string): void {
	if (typeof window === "undefined") return;
	send(event, path ?? window.location.pathname).catch(() => undefined);
}
