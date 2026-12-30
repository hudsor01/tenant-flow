/**
 * Campaign attribution kept in this browser (pre-campaign fix list P0-4).
 *
 * A visit that arrives by a tagged link (any `utm_*` tag, or Meta's `fbclid`)
 * is one touch. localStorage keeps two of them for 90 days: the FIRST, which
 * a later tagged visit never replaces while it is unexpired, and the LAST,
 * which each tagged visit replaces. `track()` attaches the last touch's
 * campaign tags to its funnel events, and both touches are saved with a new
 * account (`public.signup_attribution`): by the pricing page's sign-up, which
 * sends them as sign-up metadata (the `record_signup_attribution` trigger on
 * `auth.users` writes the row), and, for an account created with Google
 * sign-in, by the owner shell on that account's first page load
 * (`SignupAttributionClaim`, through the `claim_signup_attribution` RPC).
 *
 * A touch holds the tags, the click id, the landing page's path (never its
 * query), the host of the site that linked here when it is another site, and
 * the time. Nothing is recorded on `/sign/*` and `/apply/*`, whose paths are
 * tenants' and applicants' tokens. Every value is trimmed and capped, on
 * write and again on read, since anyone can edit their own storage.
 *
 * A visitor in the EEA, the UK or Switzerland has no record until they accept
 * (`campaignStorageAllowed`); reading it after a "no" deletes it.
 *
 * First-party only, and nothing here is sent to Meta. Two things leave the
 * browser: the last touch's five `utm_*` tags, never its click id,
 * ride on every `track()` event for as long as the touch is unexpired (a
 * direct return visit weeks later included), and the full record goes with
 * a sign-up, by either route. The privacy page says both. Storage that is blocked, full
 * or tampered with reads as "no attribution"; nothing here throws. No `#env`,
 * zod or supabase-js: every marketing page loads this file.
 *
 * The ad URL parameters this expects (Meta Ads Manager, "URL parameters"):
 * utm_source=facebook&utm_medium=paid_social&utm_campaign={{campaign.name}}&utm_term={{adset.name}}&utm_content={{ad.name}}
 * Meta appends `fbclid` itself.
 */

import { campaignStorageAllowed } from "#lib/analytics/ad-consent";

/** The localStorage key of the record. */
export const ATTRIBUTION_STORAGE_KEY = "tf-attribution";

/** A touch older than this is dropped when the record is read. */
const ATTRIBUTION_MAX_AGE_DAYS = 90;

/** The campaign tags a touch keeps, in the order the ad URL carries them. */
const ATTRIBUTION_UTM_KEYS = [
	"utm_source",
	"utm_medium",
	"utm_campaign",
	"utm_term",
	"utm_content",
] as const;

/** The longest a kept value may be; the database's CHECKs hold the same caps. */
const MAX_VALUE_LENGTH = 200;
const MAX_FBCLID_LENGTH = 500;

const DAY_MS = 24 * 60 * 60 * 1000;

/** A clock a day ahead of ours is skew; a touch dated later than that is not ours. */
const MAX_FUTURE_MS = DAY_MS;

/** Paths whose next segment is a signer's or an applicant's token. */
const TOKEN_PATH = /^\/(?:sign|apply)(?:\/|$)/;

export interface AttributionTouch {
	utm_source?: string;
	utm_medium?: string;
	utm_campaign?: string;
	utm_term?: string;
	utm_content?: string;
	/** Meta's click id, as the link carried it. */
	fbclid?: string;
	/** The landing page's path, without its query or hash. */
	landing_path: string;
	/** The host of the site that linked here; absent for our own pages. */
	referrer_host?: string;
	/** When the visit arrived, as an ISO timestamp. */
	at: string;
}

export interface AttributionRecord {
	first: AttributionTouch;
	last: AttributionTouch;
}

/** What the browser knows about a page load; `UtmCapture` reads it. */
export interface LandingVisit {
	/** `window.location.search`. */
	search: string;
	/** `window.location.pathname`. */
	pathname: string;
	/** `window.location.hostname`. */
	hostname: string;
	/** `document.referrer`. */
	referrer: string;
}

/** A trimmed, capped string, or undefined for anything else or nothing. */
function clean(value: unknown, max: number): string | undefined {
	if (typeof value !== "string") return undefined;
	const trimmed = value.trim().slice(0, max).trim();
	return trimmed === "" ? undefined : trimmed;
}

/** The host of another site that linked here, or undefined. */
function externalHost(referrer: string, ownHost: string): string | undefined {
	if (!referrer) return undefined;
	try {
		const host = new URL(referrer).hostname.toLowerCase();
		if (host === "" || host === ownHost.toLowerCase()) return undefined;
		return clean(host, MAX_VALUE_LENGTH);
	} catch {
		return undefined;
	}
}

/** A path without its query or hash, or undefined when it names a token page. */
function safePath(value: unknown): string | undefined {
	const path = clean(value, MAX_VALUE_LENGTH);
	if (!path?.startsWith("/")) return undefined;
	const bare = path.split(/[?#]/)[0] ?? "";
	if (bare === "" || TOKEN_PATH.test(bare)) return undefined;
	return bare;
}

/** The tags and click id of `source`, read by `get`; empty when it has none. */
function campaignFields(
	get: (key: string) => unknown,
): Omit<AttributionTouch, "landing_path" | "referrer_host" | "at"> {
	const fields: Omit<
		AttributionTouch,
		"landing_path" | "referrer_host" | "at"
	> = {};
	for (const key of ATTRIBUTION_UTM_KEYS) {
		const value = clean(get(key), MAX_VALUE_LENGTH);
		if (value) fields[key] = value;
	}
	const fbclid = clean(get("fbclid"), MAX_FBCLID_LENGTH);
	if (fbclid) fields.fbclid = fbclid;
	return fields;
}

/** The touch a page load makes, or null when its link carried no tag. */
function touchOf(visit: LandingVisit, now: Date): AttributionTouch | null {
	const landingPath = safePath(visit.pathname);
	if (!landingPath) return null;
	const query = new URLSearchParams(visit.search);
	const fields = campaignFields((key) => query.get(key));
	if (Object.keys(fields).length === 0) return null;
	const referrerHost = externalHost(visit.referrer, visit.hostname);
	return {
		...fields,
		landing_path: landingPath,
		...(referrerHost ? { referrer_host: referrerHost } : {}),
		at: now.toISOString(),
	};
}

/** A stored touch, cleaned again; null when malformed, untagged or expired. */
function storedTouch(value: unknown, now: Date): AttributionTouch | null {
	if (typeof value !== "object" || value === null) return null;
	const at = clean(Reflect.get(value, "at"), MAX_VALUE_LENGTH);
	const time = at ? Date.parse(at) : Number.NaN;
	if (!Number.isFinite(time)) return null;
	const age = now.getTime() - time;
	if (age > ATTRIBUTION_MAX_AGE_DAYS * DAY_MS || age < -MAX_FUTURE_MS)
		return null;
	const landingPath = safePath(Reflect.get(value, "landing_path"));
	if (!landingPath) return null;
	const fields = campaignFields((key) => Reflect.get(value, key));
	if (Object.keys(fields).length === 0) return null;
	const referrerHost = clean(
		Reflect.get(value, "referrer_host"),
		MAX_VALUE_LENGTH,
	);
	return {
		...fields,
		landing_path: landingPath,
		...(referrerHost ? { referrer_host: referrerHost } : {}),
		at: new Date(time).toISOString(),
	};
}

/**
 * This browser's attribution, or null when there is none.
 *
 * Each touch expires on its own. When only the first has expired, the last
 * is the oldest touch still known and stands in for it; when the last has
 * expired, so has the first.
 */
export function readAttribution(
	now: Date = new Date(),
): AttributionRecord | null {
	try {
		if (!campaignStorageAllowed()) {
			window.localStorage.removeItem(ATTRIBUTION_STORAGE_KEY);
			return null;
		}
		const raw = window.localStorage.getItem(ATTRIBUTION_STORAGE_KEY);
		if (!raw) return null;
		const parsed: unknown = JSON.parse(raw);
		if (typeof parsed !== "object" || parsed === null) return null;
		const last = storedTouch(Reflect.get(parsed, "last"), now);
		const first = storedTouch(Reflect.get(parsed, "first"), now) ?? last;
		const latest = last ?? first;
		if (!first || !latest) {
			window.localStorage.removeItem(ATTRIBUTION_STORAGE_KEY);
			return null;
		}
		return { first, last: latest };
	} catch {
		return null;
	}
}

/**
 * Record a page load's touch, when its link carried a tag. The first touch
 * stays while it is unexpired; the last is replaced. Never throws. Returns
 * whether it recorded one, which is what `campaign_visit` counts.
 */
export function captureAttribution(
	visit: LandingVisit,
	now: Date = new Date(),
): boolean {
	try {
		if (!campaignStorageAllowed()) return false;
		const touch = touchOf(visit, now);
		if (!touch) return false;
		const first = readAttribution(now)?.first ?? touch;
		const record: AttributionRecord = { first, last: touch };
		window.localStorage.setItem(
			ATTRIBUTION_STORAGE_KEY,
			JSON.stringify(record),
		);
		return true;
	} catch {
		// Storage blocked or full: this visit simply has no attribution.
		return false;
	}
}
