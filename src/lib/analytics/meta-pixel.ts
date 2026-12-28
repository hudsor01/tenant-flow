/**
 * The Meta pixel on the public pages (pre-campaign fix list P0-1).
 *
 * What it sends, and when:
 * - PageView, from `MetaPixel` (`#components/analytics/meta-pixel`), for each
 *   public page a visitor opens, and never for a path in
 *   `META_PIXEL_EXCLUDED_PREFIXES` (the app, sign-in, `/auth`, the lease
 *   signing and rental application pages, search);
 * - CompleteRegistration, from the pricing page's sign-up dialog, once, for an
 *   account it has just created, with the server copy posted to the
 *   `meta-capi` Edge Function. The event name, its data, the "new account"
 *   rule and the event id come from `supabase/functions/_shared/meta-capi-event.ts`,
 *   which the function builds its copy from too, so Meta keeps one of the two.
 *   The report carries the key the dialog made for the account
 *   (`registrationReportKey`), so the function can tell it came from the
 *   browser that created the account.
 * - nothing in the app, where the pixel never runs. An account created with
 *   Google sign-in never passes the sign-up dialog, so its sign-up is
 *   reported by our server alone (`reportSignedInRegistration`): the owner
 *   shell asks `meta-capi` for it on the account's first page load, with the
 *   account's own session token and no browser event.
 * Nothing at all under Global Privacy Control, after the visitor turns it off
 * or before a visitor in Europe accepts it (`#lib/analytics/ad-consent`), or
 * while NEXT_PUBLIC_META_PIXEL_ID is unset.
 * Turning it off also drops the events still waiting in `fbq.queue`, so a
 * PageView called before Meta's library was ready does not go out after it.
 * A choice made in another tab, or while the page sat in the back-forward
 * cache, reaches this page too (A CHOICE MADE ELSEWHERE, below).
 *
 * The pixel is set to send only what this module asks for: `autoConfig` off
 * (no button-click or page-metadata collection) and `disablePushState` (no
 * PageView of its own when the URL changes, which would go out before
 * `MetaPixel` could stop one for an excluded path). Meta advises against
 * disablePushState for single-page apps in general. No advanced matching is
 * passed, and Automatic Advanced Matching is off in Events Manager, so no form
 * field is read. Meta's library sends only the first PageView of a document
 * unless `fbq.allowDuplicatePageViews` is true, so the stub sets it, and each
 * public page a visitor opens is a PageView of its own. That flag comes from
 * Meta's code (fbevents.js, read 2026-12-20), not from its documentation, so
 * the deploy acceptance checks it in Events Manager's Test Events.
 *
 * NEVER FROM AN EXCLUDED PATH. A document that started on an excluded path,
 * or was opened from one (its referrer, which the pixel sends, would be that
 * page's address and query), never loads the pixel (`MetaPixel`). A document
 * that loaded it on a public page keeps it through a client navigation into
 * the app, and a call that waits in `fbq.queue` takes the page address of
 * the moment it leaves the queue. So on each excluded path `MetaPixel`
 * suspends the pixel:
 * - `discardPendingMetaEvents` drops every event still waiting in
 *   `fbq.queue`. Calls wait there until Meta's library has loaded, and then
 *   until its configuration has, and a PageView called for the public page
 *   just left would otherwise go out with the excluded page's address.
 * - `suspendMetaPixel` revokes consent, once per stay. Meta documents revoke
 *   as pausing the pixel's sends; its library does it by keeping every call
 *   but `consent` in `fbq.queue` (fbevents.js, read 2026-12-20), its own
 *   automatic PageView after a back-forward cache restore included.
 * The suspension lands before Meta's library can act at the new address:
 * - On a client navigation, Next writes the address in an insertion effect
 *   of the commit that renders the new page (HistoryUpdater, Next 16.4.6),
 *   and `MetaPixel` suspends in a layout effect of the same commit. React
 *   runs the two in one synchronous pass, so no other task, such as Meta's
 *   configuration arriving, runs between them.
 * - On Back or Forward, the browser moves the address and then fires
 *   `popstate`, and Next renders the page later, in a transition.
 *   `MetaPixel`'s capture-phase `popstate` listener suspends the pixel in
 *   that event when the new address is an excluded path.
 * Two ways in are not covered, and the app uses neither. Code that calls
 * `history.pushState` or `replaceState` itself to move into an excluded path
 * reaches `MetaPixel` only when Next renders, a task or more later; the app's
 * one such call, on /dashboard, keeps the path. And under a
 * `<ViewTransition>`, React can hold the layout effects back after the
 * history write while fonts or images load.
 * On the next public page `MetaPixel` drops what the library kept, grants
 * consent again only if measurement is still allowed (`resumeMetaPixel`),
 * and then sends that page's PageView. `setAdTrackingAllowed(true)` grants
 * nothing while the pixel is suspended or the address is an excluded path;
 * the next public page does.
 *
 * A CHOICE MADE ELSEWHERE. Your Privacy Choices keeps one choice for the
 * whole browser, but the dialog applies it to its own document's pixel only.
 * So `MetaPixel` applies the stored choice to this document's pixel again
 * (`applyAdChoiceFromElsewhere`) when another tab changes it (a `storage`
 * event for its key, or for every key when storage was cleared) and when the
 * document comes back from the back-forward cache (`pageshow` with
 * `persisted`), where it missed any change made meanwhile. On that same
 * `pageshow`, Meta's library asks for a PageView of its own (fbevents.js,
 * read 2026-12-20). `MetaPixel` listens in the capture phase, which at the
 * window runs before Meta's listener whichever was added first, so after a
 * "no" the library holds that PageView instead of sending it (a later "yes"
 * in this document releases it, as a PageView of the page then shown). A
 * "yes" grants consent again as `setAdTrackingAllowed(true)` does. Nothing is
 * stored: the document that made the change has stored it.
 *
 * Meta's script loads after the page's own load event, so it never competes
 * with the page's content. There is no inline snippet and no nonce: the stub
 * below stands in for Meta's snippet, and only the static CSP (vercel.json)
 * allows Meta's hosts. `process.env.NEXT_PUBLIC_*` is read directly: `#env`'s
 * validator (zod) would otherwise ship to every public page.
 */

import { adTrackingAllowed, storeAdChoice } from "#lib/analytics/ad-consent";
import {
	META_PIXEL_EXCLUDED_PREFIXES,
	matchesAnyRoutePrefix,
} from "#lib/routes/private-routes";
import {
	isFirstHourAccount,
	isRecentAccount,
	newRegistrationReportKey,
	REGISTRATION_CUSTOM_DATA,
	REGISTRATION_EVENT_NAME,
	type RegistrationReportKey,
	registrationEventId,
} from "../../../supabase/functions/_shared/meta-capi-event";

/** Meta's pixel library. */
const PIXEL_SCRIPT_SRC = "https://connect.facebook.net/en_US/fbevents.js";

/** The cookies Meta's pixel sets on this site's own domain. */
const META_COOKIES = ["_fbp", "_fbc"] as const;

/** The site's registrable domain, where the pixel writes its cookies. */
const COOKIE_DOMAIN = "tenantflow.app";

/**
 * The localStorage key holding the account whose sign-up this browser has
 * reported, so a second submit of the dialog reports nothing more.
 */
const REGISTRATION_REPORTED_KEY = "tf-meta-registration";

/** The `fbq` methods that send an event. */
const EVENT_METHODS: readonly string[] = ["track", "trackCustom"];

/**
 * Meta's `fbq` as its snippet defines it: calls made before the library loads
 * wait in `queue`, and the library replays them through `callMethod`. While
 * it is locked, the library keeps calls in that same array as `arguments`
 * objects, so an entry is array-like, not always an array.
 */
interface MetaPixelFunction {
	(...args: unknown[]): void;
	callMethod?: (...args: unknown[]) => void;
	queue: ArrayLike<unknown>[];
	push?: MetaPixelFunction;
	loaded: boolean;
	version: string;
	disablePushState: boolean;
	allowDuplicatePageViews: boolean;
}

declare global {
	interface Window {
		fbq?: MetaPixelFunction;
		_fbq?: MetaPixelFunction;
	}
}

/** The pixel (dataset) id, when one is configured. */
function metaPixelId(): string | null {
	const id = process.env.NEXT_PUBLIC_META_PIXEL_ID?.trim();
	return id && /^\d+$/.test(id) ? id : null;
}

/** Whether a pixel id is configured, without which nothing is ever sent. */
export function isMetaPixelConfigured(): boolean {
	return metaPixelId() !== null;
}

/** Whether the pixel may run on `pathname`. */
export function isMetaPixelPath(pathname: string): boolean {
	return !matchesAnyRoutePrefix(pathname, META_PIXEL_EXCLUDED_PREFIXES);
}

/** Meta's snippet, without the inline script: the queueing `fbq` stub. */
function createPixelStub(): MetaPixelFunction {
	const queue: ArrayLike<unknown>[] = [];
	const fbq: MetaPixelFunction = Object.assign(
		(...args: unknown[]): void => {
			if (fbq.callMethod) fbq.callMethod(...args);
			else queue.push(args);
		},
		{
			queue,
			loaded: true,
			version: "2.0",
			disablePushState: true,
			allowDuplicatePageViews: true,
		},
	);
	fbq.push = fbq;
	return fbq;
}

function injectPixelScript(): void {
	if (document.querySelector(`script[src="${PIXEL_SCRIPT_SRC}"]`)) return;
	const script = document.createElement("script");
	script.async = true;
	script.src = PIXEL_SCRIPT_SRC;
	document.head.append(script);
}

/**
 * The page's `fbq`, created and initialised on first use. Meta's script is
 * added once the page has loaded: at once when that has already happened
 * (the usual case, since this runs after hydration), else on the load event.
 */
function ensurePixel(pixelId: string): MetaPixelFunction {
	const existing = window.fbq;
	if (existing) return existing;
	const fbq = createPixelStub();
	window.fbq = fbq;
	window._fbq ??= fbq;
	fbq("set", "autoConfig", false, pixelId);
	fbq("init", pixelId);
	if (document.readyState === "complete") injectPixelScript();
	else window.addEventListener("load", injectPixelScript, { once: true });
	return fbq;
}

/** Sends a PageView for the current page, when the pixel is configured and allowed. */
export function sendMetaPageView(): void {
	const pixelId = metaPixelId();
	if (!pixelId || !adTrackingAllowed()) return;
	ensurePixel(pixelId)("track", "PageView");
}

/** Removes, in place, every call in `queue` to one of `methods`. */
function removeQueuedCalls(
	queue: ArrayLike<unknown>[],
	methods: readonly string[],
): void {
	for (let index = queue.length - 1; index >= 0; index -= 1) {
		const method = queue[index]?.[0];
		if (typeof method === "string" && methods.includes(method)) {
			queue.splice(index, 1);
		}
	}
}

/**
 * Drops every event still waiting in the pixel's queue (its `track` and
 * `trackCustom` calls), whether or not Meta's library has loaded: the library
 * keeps calls in the same array while it waits for its configuration or for
 * consent. The array is edited in place, never replaced, because the stub and
 * the library both push into it.
 */
export function discardPendingMetaEvents(): void {
	const fbq = window.fbq;
	if (fbq) removeQueuedCalls(fbq.queue, EVENT_METHODS);
}

/**
 * Hands the pixel a consent call, first removing any consent call still in
 * the queue. Meta's library acts on a consent call at once, even while it
 * keeps other calls waiting, so a consent call in the queue is one the stub
 * put there before the library ran, and the new call supersedes it. Left
 * there, it would be replayed late. The library replays the stub's queue
 * only until `init` takes its configuration lock, so the rest of the queue
 * waits for the configuration even once `callMethod` is installed. A stale
 * revoke replayed then stops the replay and holds back every call after it,
 * and a grant handed over before that releases nothing, since consent is not
 * locked yet (fbevents.js, read 2026-12-20).
 */
function sendConsent(fbq: MetaPixelFunction, action: "grant" | "revoke"): void {
	removeQueuedCalls(fbq.queue, ["consent"]);
	fbq("consent", action);
}

/**
 * The `fbq` that `suspendMetaPixel` revoked, until `resumeMetaPixel`. Module
 * state, not a store: it belongs to this document's pixel, and sign-out
 * (`reset-all-stores.ts`) must not clear it. It is held as that `fbq` rather
 * than as a flag, so it says nothing about any other one.
 */
let suspendedPixel: MetaPixelFunction | null = null;

/**
 * Suspends the pixel while the address is an excluded path: revokes its
 * consent, once per stay, so Meta's library keeps what it would send there.
 * `MetaPixel` drops the events already waiting first.
 */
export function suspendMetaPixel(): void {
	const fbq = window.fbq;
	if (!fbq || suspendedPixel === fbq) return;
	suspendedPixel = fbq;
	sendConsent(fbq, "revoke");
}

/**
 * Ends a suspension on the next public page: grants consent again, only when
 * measurement is still allowed. `MetaPixel` drops what the library kept
 * first, and sends the page's PageView after.
 */
export function resumeMetaPixel(): void {
	suspendedPixel = null;
	const fbq = window.fbq;
	if (fbq && adTrackingAllowed()) sendConsent(fbq, "grant");
}

/**
 * Applies to this document's pixel a choice that another document stored:
 * another tab's, or one made while this document sat in the back-forward
 * cache. A "no" drops the events still waiting and revokes consent; a "yes"
 * grants it again, except while the pixel is suspended or the address is an
 * excluded path, where `MetaPixel` grants it on the next public page. Stores
 * nothing, and deletes no cookie: the document that made the choice did both.
 */
export function applyAdChoiceFromElsewhere(): void {
	const fbq = window.fbq;
	if (!fbq) return;
	if (!adTrackingAllowed()) {
		discardPendingMetaEvents();
		sendConsent(fbq, "revoke");
	} else if (
		suspendedPixel !== fbq &&
		isMetaPixelPath(window.location.pathname)
	) {
		sendConsent(fbq, "grant");
	}
}

/**
 * Records the visitor's choice under Your Privacy Choices and applies it to
 * this page at once: turning measurement off drops the events still waiting,
 * so none of them goes out after the "no", then revokes the pixel's consent
 * and deletes Meta's cookies; turning it back on grants it again, except
 * while the pixel is suspended or the address is an excluded path, where
 * `MetaPixel` grants it on the next public page. Returns false when the
 * browser refused to keep the choice.
 */
export function setAdTrackingAllowed(allowed: boolean): boolean {
	const stored = storeAdChoice(allowed);
	const fbq = window.fbq;
	if (!allowed) {
		discardPendingMetaEvents();
		if (fbq) sendConsent(fbq, "revoke");
		for (const name of META_COOKIES) {
			// Written for the registrable domain (an `fb.1.` value), with a
			// host-only copy for any other host.
			document.cookie = `${name}=; Max-Age=0; Path=/; Domain=${COOKIE_DOMAIN}`;
			document.cookie = `${name}=; Max-Age=0; Path=/`;
		}
	} else if (
		fbq &&
		adTrackingAllowed() &&
		suspendedPixel !== fbq &&
		isMetaPixelPath(window.location.pathname)
	) {
		sendConsent(fbq, "grant");
	}
	return stored;
}

function cookieValue(name: string): string | null {
	const prefix = `${name}=`;
	const part = document.cookie
		.split("; ")
		.find((entry) => entry.startsWith(prefix));
	return part ? part.slice(prefix.length) : null;
}

/**
 * Claims the report of `userId`'s sign-up for this browser: false when it
 * has already been made. Where storage refuses the write (when it is full,
 * say), nothing can remember the report, so it goes ahead each time; the
 * `meta-capi` function still sends at most two server copies per account.
 * Where storage cannot be read, `adTrackingAllowed()` is false and nothing is
 * reported, so this is never asked.
 */
function claimRegistrationReport(userId: string): boolean {
	try {
		if (window.localStorage.getItem(REGISTRATION_REPORTED_KEY) === userId) {
			return false;
		}
		window.localStorage.setItem(REGISTRATION_REPORTED_KEY, userId);
	} catch {
		// The write was refused: nothing can remember the report, so it goes
		// ahead.
	}
	return true;
}

/**
 * Gives `userId`'s claim back after a report that `meta-capi` did not answer,
 * so the account's next page load asks again. Another account's claim is left
 * alone.
 */
function releaseRegistrationReport(userId: string): void {
	try {
		if (window.localStorage.getItem(REGISTRATION_REPORTED_KEY) === userId) {
			window.localStorage.removeItem(REGISTRATION_REPORTED_KEY);
		}
	} catch {
		// Storage is unreadable: there is no claim to give back.
	}
}

/**
 * A report key for the sign-up the dialog is about to make. The dialog saves
 * the key's hash with the new account and hands the key itself to
 * `trackRegistration`. The key is kept nowhere, and neither it nor its hash
 * goes to Meta. Null where ad measurement is off (nothing will be reported)
 * or where the browser cannot make one (no `crypto.subtle` outside a secure
 * context): the sign-up goes ahead either way, and `meta-capi` refuses a
 * report without a key unless the account's own session token comes with it.
 */
export async function registrationReportKey(): Promise<RegistrationReportKey | null> {
	if (!adTrackingAllowed()) return null;
	try {
		return await newRegistrationReportKey();
	} catch {
		return null;
	}
}

interface NewAccount {
	userId: string;
	/** The account's `created_at`, as Supabase Auth returned it. */
	createdAt: string | undefined;
	/** The sign-up's own session token, when confirmation is off and there is one. */
	accessToken: string | null;
	/** The key whose hash the dialog saved with the account, or null when it made none. */
	reportKey: string | null;
}

async function reportRegistration(account: NewAccount): Promise<void> {
	const pixelId = metaPixelId();
	const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
	const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
	if (!pixelId || !supabaseUrl || !publishableKey) return;
	if (!adTrackingAllowed()) return;
	if (!isRecentAccount(account.createdAt, Date.now())) return;
	if (!claimRegistrationReport(account.userId)) return;
	const eventId = await registrationEventId(account.userId);
	window.fbq?.(
		"track",
		REGISTRATION_EVENT_NAME,
		{ ...REGISTRATION_CUSTOM_DATA },
		{ eventID: eventId },
	);
	await fetch(`${supabaseUrl}/functions/v1/meta-capi`, {
		method: "POST",
		// Outlives the dialog's move to Stripe Checkout.
		keepalive: true,
		headers: {
			"Content-Type": "application/json",
			apikey: publishableKey,
			...(account.accessToken
				? { Authorization: `Bearer ${account.accessToken}` }
				: {}),
		},
		body: JSON.stringify({
			user_id: account.userId,
			...(account.reportKey ? { report_key: account.reportKey } : {}),
			event_source_url: `${window.location.origin}${window.location.pathname}`,
			fbp: cookieValue("_fbp"),
			fbc: cookieValue("_fbc"),
		}),
	});
}

/**
 * Reports a sign-up the dialog has just made: the browser event through the
 * pixel and the server copy through `meta-capi`, both under the event id the
 * account derives, the server copy with the account's report key. Fire and
 * forget: it never throws and never waits.
 */
export function trackRegistration(account: NewAccount): void {
	if (typeof window === "undefined") return;
	reportRegistration(account).catch(() => undefined);
}

interface SignedInAccount {
	userId: string;
	/** The account's `created_at`, as Supabase Auth returned it. */
	createdAt: string | undefined;
	/**
	 * Whether the sign-up dialog saved a report key with the account
	 * (`meta_report_key_hash` in its user metadata): the dialog reported that
	 * sign-up, and `meta-capi` would refuse this report.
	 */
	reportedAtSignUp: boolean;
	/** The session's access token, asked for only when a report will be sent. */
	accessToken: () => Promise<string | null>;
}

/**
 * Asks `meta-capi` to report the sign-up of an account created with Google
 * sign-in, from that account's first signed-in page load (the owner shell's
 * `SignupAttributionClaim`). SERVER ONLY: the pixel never runs in the app
 * (`META_PIXEL_EXCLUDED_PREFIXES`), so no browser event is sent and `fbq` is
 * not touched. The function derives the same event id the dialog's report
 * carries, and takes the account from the session token, never the body.
 *
 * Nothing is asked for while ad measurement is off (Global Privacy Control
 * or Your Privacy Choices, the pixel's own test), for an account past its
 * first hour, for one the dialog reported, or twice in this browser (the
 * dialog's own once-per-account key). The page address is not sent: the
 * function uses the sign-in page's. Rejects when the request fails; the
 * caller logs it.
 *
 * The once-per-account key is taken only once there is a session token to
 * send, and given back when the function did not answer (the request failed,
 * or the reply is not a 2xx: a deployment older than this mode answers 400),
 * so the account's next page load inside the hour asks again.
 */
export async function reportSignedInRegistration(
	account: SignedInAccount,
): Promise<void> {
	const pixelId = metaPixelId();
	const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
	const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
	if (!pixelId || !supabaseUrl || !publishableKey) return;
	if (account.reportedAtSignUp) return;
	if (!adTrackingAllowed()) return;
	if (!isFirstHourAccount(account.createdAt, Date.now())) return;
	const accessToken = await account.accessToken();
	if (!accessToken) return;
	if (!claimRegistrationReport(account.userId)) return;
	let answered = false;
	try {
		const response = await fetch(`${supabaseUrl}/functions/v1/meta-capi`, {
			method: "POST",
			keepalive: true,
			headers: {
				"Content-Type": "application/json",
				apikey: publishableKey,
				Authorization: `Bearer ${accessToken}`,
			},
			body: JSON.stringify({
				ad_measurement: true,
				fbp: cookieValue("_fbp"),
				fbc: cookieValue("_fbc"),
			}),
		});
		answered = response.ok;
	} finally {
		if (!answered) releaseRegistrationReport(account.userId);
	}
}
