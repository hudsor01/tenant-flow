/**
 * @vitest-environment jsdom
 *
 * `MetaPixel` sends a PageView for each public page a visitor opens, and
 * nothing for a document that started on an excluded path or was opened from
 * one (pre-campaign fix list P0-1). The start is read from window.location,
 * not from the first usePathname value, which on a prerendered page comes
 * from the server. A later excluded path suspends the pixel: no event still
 * waiting in its queue goes out, and consent is revoked until the next public
 * page, which grants it again only if measurement is still allowed. It
 * suspends in the commit that moves the address, and on Back or Forward as
 * soon as the address is an excluded path, before the router renders it.
 *
 * A choice made under Your Privacy Choices in another tab (a `storage`
 * event), or while the page sat in the back-forward cache (a `pageshow` that
 * restores it), applies to this page's pixel too, before Meta's own
 * `pageshow` listener asks for a PageView.
 *
 * jsdom runs no Meta script, so every call stays in the stub's queue unless a
 * test stands in for Meta's library: `loadMetaLibrary` once its configuration
 * is in, `loadMetaLibraryAwaitingConfiguration` before, or a bare `callMethod`
 * that keeps every call queued. Until its configuration is in, the library
 * keeps every call in the queue but a consent call, which it acts on at once.
 */

import { render } from "@testing-library/react";
import { type ReactElement, StrictMode, useLayoutEffect } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { usePathnameMock } = vi.hoisted(() => ({ usePathnameMock: vi.fn() }));

vi.mock("next/navigation", () => ({
	usePathname: () => usePathnameMock(),
}));

import { MetaPixel } from "#components/analytics/meta-pixel";
import { setAdTrackingAllowed } from "#lib/analytics/meta-pixel";

const SCRIPT_SRC = "https://connect.facebook.net/en_US/fbevents.js";

/** The calls still waiting in the pixel's queue, as arrays. */
const queued = () => (window.fbq?.queue ?? []).map((call) => Array.from(call));
/** Whether a call sends an event. */
const isEvent = ([method]: unknown[]) =>
	method === "track" || method === "trackCustom";
/** The waiting calls that send an event. */
const queuedEvents = () => queued().filter(isEvent);
const isPageView = (call: unknown[]) =>
	call[0] === "track" && call[1] === "PageView";
const pageViews = () => queued().filter(isPageView).length;
const pixelScripts = () =>
	document.querySelectorAll(`script[src="${SCRIPT_SRC}"]`).length;

/** Starts the document at `path`, as a hard load does. */
function startAt(path: string) {
	window.history.replaceState(null, "", path);
	usePathnameMock.mockReturnValue(path);
}

/** A client navigation: the URL and the router's pathname both move. */
function navigate(path: string, rerender: (ui: ReactElement) => void) {
	window.history.pushState(null, "", path);
	usePathnameMock.mockReturnValue(path);
	rerender(<MetaPixel />);
}

/**
 * A history traversal (Back or Forward): the browser moves the address, then
 * fires popstate. The router has rendered nothing for it yet.
 */
function historyTraversalTo(path: string) {
	window.history.replaceState(null, "", path);
	window.dispatchEvent(new PopStateEvent("popstate", { state: null }));
}

/**
 * Another tab stores `value` under Your Privacy Choices: the browser fires
 * `storage` in this document, which made no change itself.
 */
function choiceMadeInAnotherTab(value: "denied" | "granted") {
	window.localStorage.setItem("tf-ad-consent", value);
	window.dispatchEvent(
		new StorageEvent("storage", { key: "tf-ad-consent", newValue: value }),
	);
}

/** The page comes back from the back-forward cache, as on Back after leaving the site. */
function restoredFromBackForwardCache() {
	window.dispatchEvent(
		new PageTransitionEvent("pageshow", { persisted: true }),
	);
}

/** The `pageshow` listeners the stand-in library added, removed after each test. */
const libraryPageShowListeners: Array<(event: PageTransitionEvent) => void> =
	[];

/**
 * Stands in for Meta's library from the moment it loads, following
 * fbevents.js's lock rules (read 2026-12-20). A consent call is acted on at
 * once, lock or no lock: a revoke takes the consent lock and a grant releases
 * it. Any other call made while a lock is held waits in the stub's queue.
 * Unless the configuration is already in, `init` takes the configuration lock
 * until `configurationLoaded`. The queue is replayed in order when the
 * library loads and when the last lock held is released, each time until a
 * lock is taken again, so a replayed revoke stops the replay. Once it has
 * sent its first event, the library adds a `pageshow` listener of its own,
 * without capture, which asks for an automatic PageView (a `trackCustom`
 * call) when the page comes back from the back-forward cache.
 */
function standInForMetaLibrary(configurationIn: boolean) {
	const fbq = window.fbq;
	if (!fbq) throw new Error("no pixel was created");
	const handled: unknown[][] = [];
	const locks = new Set<string>();
	let listening = false;
	const replay = () => {
		while (locks.size === 0 && fbq.queue.length > 0) {
			const call = fbq.queue.shift();
			if (call) act(Array.from(call));
		}
	};
	const release = (lock: string) => {
		if (locks.delete(lock) && locks.size === 0) replay();
	};
	const listenForRestores = () => {
		listening = true;
		const onPageShow = (event: PageTransitionEvent) => {
			if (event.persisted) fbq("trackCustom", "PageView");
		};
		libraryPageShowListeners.push(onPageShow);
		window.addEventListener("pageshow", onPageShow);
	};
	const act = (call: unknown[]) => {
		if (locks.size > 0 && call[0] !== "consent") {
			fbq.queue.push(call);
			return;
		}
		handled.push(call);
		if (!listening && isEvent(call)) listenForRestores();
		if (call[0] === "init" && !configurationIn) locks.add("configuration");
		if (call[0] === "consent" && call[1] === "revoke") locks.add("consent");
		if (call[0] === "consent" && call[1] === "grant") release("consent");
	};
	fbq.callMethod = (...args: unknown[]) => act(args);
	replay();
	return { handled, configurationLoaded: () => release("configuration") };
}

/** The automatic PageViews Meta's library sent on a restore. */
const automaticPageViews = (handled: unknown[][]) =>
	handled.filter(
		([method, event]) => method === "trackCustom" && event === "PageView",
	);

/** Meta's library, its configuration in. Returns the calls it has acted on. */
function loadMetaLibrary(): unknown[][] {
	return standInForMetaLibrary(true).handled;
}

/**
 * Meta's library while its configuration is loading: `init` holds the
 * configuration lock until `configurationLoaded` is called.
 */
function loadMetaLibraryAwaitingConfiguration() {
	return standInForMetaLibrary(false);
}

/** The queue as `RecordsQueueInLayoutEffect` found it, one entry per commit. */
const queueAtLayoutEffect: unknown[][][] = [];

/**
 * Rendered after `MetaPixel`: React runs its layout effect after
 * `MetaPixel`'s layout effects of the same commit, and before any passive
 * effect of that commit.
 */
function RecordsQueueInLayoutEffect() {
	useLayoutEffect(() => {
		queueAtLayoutEffect.push(queued());
	});
	return null;
}

/** The calls `handled` received after the pixel's consent was revoked, or null if it never was. */
function afterRevoke(handled: unknown[][]): unknown[][] | null {
	const at = handled.findIndex(
		([method, action]) => method === "consent" && action === "revoke",
	);
	return at === -1 ? null : handled.slice(at + 1);
}

describe("MetaPixel", () => {
	beforeEach(() => {
		vi.stubEnv("NEXT_PUBLIC_META_PIXEL_ID", "1221071196013437");
		delete window.fbq;
		delete window._fbq;
		for (const script of document.querySelectorAll(
			`script[src="${SCRIPT_SRC}"]`,
		))
			script.remove();
		window.localStorage.clear();
	});

	afterEach(() => {
		for (const listener of libraryPageShowListeners.splice(0)) {
			window.removeEventListener("pageshow", listener);
		}
		Reflect.deleteProperty(navigator, "globalPrivacyControl");
		document.cookie = "_fbp=; Max-Age=0; Path=/";
		document.cookie = "_fbc=; Max-Age=0; Path=/";
		vi.unstubAllEnvs();
		vi.restoreAllMocks();
	});

	it("sends a PageView on a public page and loads Meta's script", () => {
		startAt("/pricing");
		render(<MetaPixel />);
		expect(pageViews()).toBe(1);
		expect(pixelScripts()).toBe(1);
	});

	it("does nothing on a document that starts in the app", () => {
		startAt("/dashboard");
		render(<MetaPixel />);
		expect(window.fbq).toBeUndefined();
		expect(pixelScripts()).toBe(0);
	});

	it("never loads on a document that started on /login, even after a navigation to a public page", () => {
		startAt("/login");
		const { rerender } = render(<MetaPixel />);
		navigate("/pricing", rerender);
		navigate("/features", rerender);
		expect(window.fbq).toBeUndefined();
		expect(pixelScripts()).toBe(0);
	});

	it("sends one PageView per public page and none for an excluded one", () => {
		startAt("/");
		const { rerender } = render(<MetaPixel />);
		const handled = loadMetaLibrary();
		const sentPageViews = () => handled.filter(isPageView).length;
		navigate("/pricing", rerender);
		navigate("/login", rerender);
		navigate("/sign/abc123", rerender);
		expect(sentPageViews()).toBe(2);
		navigate("/features", rerender);
		expect(sentPageViews()).toBe(3);
	});

	it("decides the start from window.location when the first pathname is the server's", () => {
		// A prerendered page's first usePathname value can be the server's,
		// which a rewrite or the proxy can make differ from the browser's.
		window.history.replaceState(null, "", "/pricing");
		usePathnameMock.mockReturnValue("/dashboard");
		const { rerender } = render(<MetaPixel />);
		expect(pageViews()).toBe(1);
		// The router settles on the browser's path: the same page, no repeat.
		usePathnameMock.mockReturnValue("/pricing");
		rerender(<MetaPixel />);
		expect(pageViews()).toBe(1);
	});

	it("sends one PageView when Strict Mode runs the effect twice", () => {
		startAt("/pricing");
		render(
			<StrictMode>
				<MetaPixel />
			</StrictMode>,
		);
		expect(pageViews()).toBe(1);
	});

	it("sends nothing after the visitor turned measurement off", () => {
		window.localStorage.setItem("tf-ad-consent", "denied");
		startAt("/pricing");
		render(<MetaPixel />);
		expect(window.fbq).toBeUndefined();
	});

	it("under Global Privacy Control, loads nothing and leaves Meta's cookies set before it as they are", () => {
		// Privacy section 8: the signal turns the sharing off but deletes no
		// cookie Meta set before it.
		document.cookie = "_fbp=fb.1.1700000000000.1234567890; Path=/";
		document.cookie = "_fbc=fb.1.1700000000000.IwAR0test; Path=/";
		Object.defineProperty(navigator, "globalPrivacyControl", {
			value: true,
			configurable: true,
		});
		const cookieWrites = vi.spyOn(document, "cookie", "set");
		startAt("/pricing");
		render(<MetaPixel />);
		expect(window.fbq).toBeUndefined();
		expect(cookieWrites).not.toHaveBeenCalled();
		expect(document.cookie).toContain("_fbp=fb.1.1700000000000.1234567890");
		expect(document.cookie).toContain("_fbc=fb.1.1700000000000.IwAR0test");
	});

	describe("a document opened from another page", () => {
		// Meta's pixel sends document.referrer with every event; a link within
		// the site passes the full address it was on, query included.
		const openedFrom = (referrer: string) =>
			vi.spyOn(document, "referrer", "get").mockReturnValue(referrer);

		it("loads nothing when opened from an excluded page of the site, such as a vault search", () => {
			openedFrom(`${window.location.origin}/documents/vault?q=x`);
			startAt("/help");
			render(<MetaPixel />);
			expect(window.fbq).toBeUndefined();
			expect(pixelScripts()).toBe(0);
		});

		it("still loads when opened from a public page of the site", () => {
			openedFrom(`${window.location.origin}/pricing`);
			startAt("/help");
			render(<MetaPixel />);
			expect(pageViews()).toBe(1);
			expect(pixelScripts()).toBe(1);
		});

		it("still loads when opened from another site, whatever its path", () => {
			openedFrom("https://example.com/documents/vault?q=x");
			startAt("/help");
			render(<MetaPixel />);
			expect(pageViews()).toBe(1);
			expect(pixelScripts()).toBe(1);
		});

		it("loads nothing when the referrer cannot be read as an address", () => {
			openedFrom("not an address");
			startAt("/help");
			render(<MetaPixel />);
			expect(window.fbq).toBeUndefined();
			expect(pixelScripts()).toBe(0);
		});
	});

	describe("suspends the pixel on an excluded path", () => {
		it("drops the events still waiting and revokes consent", () => {
			startAt("/");
			const { rerender } = render(<MetaPixel />);
			expect(queuedEvents()).toEqual([["track", "PageView"]]);
			navigate("/dashboard", rerender);
			expect(queuedEvents()).toEqual([]);
			expect(queued()).toContainEqual(["consent", "revoke"]);
		});

		it("suspends in the commit that moves the address, before React runs any passive effect", () => {
			// Next writes the address in an insertion effect of that commit.
			// A passive effect would run only after React had let other tasks
			// run, Meta's configuration arriving among them.
			startAt("/");
			queueAtLayoutEffect.length = 0;
			const page = () => (
				<>
					<MetaPixel />
					<RecordsQueueInLayoutEffect />
				</>
			);
			const { rerender } = render(page());
			window.history.pushState(null, "", "/dashboard");
			usePathnameMock.mockReturnValue("/dashboard");
			rerender(page());
			const atCommit = queueAtLayoutEffect.at(-1) ?? [];
			expect(atCommit.filter(isEvent)).toEqual([]);
			expect(atCommit).toContainEqual(["consent", "revoke"]);
		});

		it("drops them while Meta's library holds them too, before its configuration is in", () => {
			startAt("/");
			const { rerender } = render(<MetaPixel />);
			// Loaded and locked: the library has taken callMethod and keeps
			// each call in the same queue.
			const fbq = window.fbq;
			if (fbq) fbq.callMethod = (...args: unknown[]) => fbq.queue.push(args);
			navigate("/pricing", rerender);
			expect(queuedEvents()).toHaveLength(2);
			navigate("/dashboard", rerender);
			expect(queuedEvents()).toEqual([]);
		});

		it("revokes once per stay, however many excluded pages it spans", () => {
			startAt("/");
			const { rerender } = render(<MetaPixel />);
			const handled = loadMetaLibrary();
			navigate("/dashboard", rerender);
			navigate("/tenants", rerender);
			navigate("/leases", rerender);
			expect(handled.filter(([method]) => method === "consent")).toEqual([
				["consent", "revoke"],
			]);
		});

		it("on the next public page, grants consent again, then sends that page's one PageView", () => {
			startAt("/");
			const { rerender } = render(<MetaPixel />);
			const handled = loadMetaLibrary();
			navigate("/dashboard", rerender);
			navigate("/pricing", rerender);
			expect(afterRevoke(handled)).toEqual([
				["consent", "grant"],
				["track", "PageView"],
			]);
		});

		it("drops what Meta's library kept while suspended, its own PageView included, before granting again", () => {
			startAt("/");
			const { rerender } = render(<MetaPixel />);
			const handled = loadMetaLibrary();
			navigate("/dashboard", rerender);
			// Meta's own PageView after a back-forward cache restore, which the
			// library keeps while consent is revoked, as its arguments object.
			window.fbq?.queue.push({ 0: "trackCustom", 1: "PageView", length: 2 });
			navigate("/pricing", rerender);
			expect(afterRevoke(handled)).toEqual([
				["consent", "grant"],
				["track", "PageView"],
			]);
		});

		it("on the next public page, grants nothing and sends nothing once measurement is off", () => {
			startAt("/");
			const { rerender } = render(<MetaPixel />);
			const handled = loadMetaLibrary();
			navigate("/dashboard", rerender);
			window.localStorage.setItem("tf-ad-consent", "denied");
			navigate("/pricing", rerender);
			expect(afterRevoke(handled)).toEqual([]);
		});

		it("lets a 'yes' under Your Privacy Choices grant nothing while suspended; the next public page grants", () => {
			startAt("/");
			const { rerender } = render(<MetaPixel />);
			const handled = loadMetaLibrary();
			navigate("/dashboard", rerender);
			// The address can reach a public page before MetaPixel's effect for
			// it runs, so the suspension, not the address, decides here.
			window.history.pushState(null, "", "/pricing");
			setAdTrackingAllowed(true);
			expect(afterRevoke(handled)).toEqual([]);
			usePathnameMock.mockReturnValue("/pricing");
			rerender(<MetaPixel />);
			expect(afterRevoke(handled)).toEqual([
				["consent", "grant"],
				["track", "PageView"],
			]);
		});

		it("after a trip into the app and back before Meta's script has run, the library sends the new page's PageView and nothing from before", () => {
			startAt("/");
			const { rerender } = render(<MetaPixel />);
			navigate("/login", rerender);
			navigate("/pricing", rerender);
			const handled = loadMetaLibrary();
			expect(handled.filter(isPageView)).toHaveLength(1);
			expect(handled.at(-1)).toEqual(["track", "PageView"]);
		});

		it("after a trip into the app before Meta's script has run and back before its configuration is in, sends every later PageView", () => {
			startAt("/");
			const { rerender } = render(<MetaPixel />);
			navigate("/login", rerender);
			const library = loadMetaLibraryAwaitingConfiguration();
			// init holds the configuration lock, so the revoke queued before
			// the script ran still waits when /pricing grants through
			// callMethod.
			expect(queued()).toEqual([["consent", "revoke"]]);
			navigate("/pricing", rerender);
			library.configurationLoaded();
			navigate("/features", rerender);
			expect(library.handled.filter(isPageView)).toHaveLength(2);
			expect(
				library.handled.filter(([method]) => method === "consent"),
			).toEqual([["consent", "grant"]]);
		});
	});

	describe("a choice under Your Privacy Choices made while Meta's library loads", () => {
		it("after a 'no' before Meta's script has run and a 'yes' before its configuration is in, sends every later PageView and none from before the 'no'", () => {
			startAt("/");
			const { rerender } = render(<MetaPixel />);
			setAdTrackingAllowed(false);
			const library = loadMetaLibraryAwaitingConfiguration();
			setAdTrackingAllowed(true);
			library.configurationLoaded();
			navigate("/features", rerender);
			expect(library.handled.filter(isPageView)).toHaveLength(1);
			expect(library.handled.at(-1)).toEqual(["track", "PageView"]);
		});
	});

	describe("on Back or Forward, before the router renders the page", () => {
		it("suspends at once when the address is an excluded path", () => {
			startAt("/");
			render(<MetaPixel />);
			expect(queuedEvents()).toEqual([["track", "PageView"]]);
			historyTraversalTo("/dashboard");
			expect(queuedEvents()).toEqual([]);
			expect(queued()).toContainEqual(["consent", "revoke"]);
		});

		it("leaves the pixel as it is when the address is a public page", () => {
			startAt("/");
			render(<MetaPixel />);
			historyTraversalTo("/pricing");
			expect(queuedEvents()).toEqual([["track", "PageView"]]);
			expect(queued().filter(([method]) => method === "consent")).toEqual([]);
		});

		it("resumes on the next public page, even when the router never renders the excluded one", () => {
			startAt("/");
			const { rerender } = render(<MetaPixel />);
			const handled = loadMetaLibrary();
			historyTraversalTo("/dashboard");
			navigate("/pricing", rerender);
			expect(afterRevoke(handled)).toEqual([
				["consent", "grant"],
				["track", "PageView"],
			]);
		});

		it("suspends before any popstate listener added without capture runs, even one added before it", () => {
			// At the target, capture listeners run first: whoever added a
			// listener, nothing acts on the event while the pixel is still
			// active at the new address.
			const seenByEarlierListener: unknown[][][] = [];
			const earlierListener = () => {
				seenByEarlierListener.push(queued());
			};
			window.addEventListener("popstate", earlierListener);
			try {
				startAt("/");
				render(<MetaPixel />);
				historyTraversalTo("/dashboard");
				expect(seenByEarlierListener).toHaveLength(1);
				expect(seenByEarlierListener[0]?.filter(isEvent)).toEqual([]);
				expect(seenByEarlierListener[0]).toContainEqual(["consent", "revoke"]);
			} finally {
				window.removeEventListener("popstate", earlierListener);
			}
		});

		it("stops listening once unmounted", () => {
			startAt("/");
			const { unmount } = render(<MetaPixel />);
			unmount();
			historyTraversalTo("/dashboard");
			expect(queuedEvents()).toEqual([["track", "PageView"]]);
			expect(queued()).not.toContainEqual(["consent", "revoke"]);
		});

		it("still listens after Strict Mode has run the effects twice", () => {
			startAt("/");
			render(
				<StrictMode>
					<MetaPixel />
				</StrictMode>,
			);
			historyTraversalTo("/dashboard");
			expect(queuedEvents()).toEqual([]);
			expect(queued()).toContainEqual(["consent", "revoke"]);
		});

		it("listens only on a document that started on a public page", () => {
			const added = vi.spyOn(window, "addEventListener");
			startAt("/login");
			render(<MetaPixel />);
			expect(
				added.mock.calls.filter(([type]) =>
					["popstate", "storage", "pageshow"].includes(type),
				),
			).toEqual([]);
		});
	});

	describe("a choice made in another tab, or while the page sat in the back-forward cache", () => {
		it("applies another tab's 'no' at once: drops the events still waiting and revokes consent", () => {
			startAt("/");
			render(<MetaPixel />);
			const library = loadMetaLibraryAwaitingConfiguration();
			expect(queuedEvents()).toEqual([["track", "PageView"]]);
			choiceMadeInAnotherTab("denied");
			expect(queuedEvents()).toEqual([]);
			expect(library.handled).toContainEqual(["consent", "revoke"]);
			library.configurationLoaded();
			expect(library.handled.filter(isEvent)).toEqual([]);
		});

		it("lets the next public page's PageView go out after another tab's 'no' and then 'yes'", () => {
			startAt("/");
			const { rerender } = render(<MetaPixel />);
			const handled = loadMetaLibrary();
			choiceMadeInAnotherTab("denied");
			choiceMadeInAnotherTab("granted");
			navigate("/pricing", rerender);
			expect(afterRevoke(handled)).toEqual([
				["consent", "grant"],
				["track", "PageView"],
			]);
		});

		it("counts storage cleared in another tab as no choice: measurement allowed", () => {
			startAt("/");
			const { rerender } = render(<MetaPixel />);
			const handled = loadMetaLibrary();
			setAdTrackingAllowed(false);
			window.localStorage.clear();
			window.dispatchEvent(new StorageEvent("storage", { key: null }));
			navigate("/pricing", rerender);
			expect(afterRevoke(handled)).toEqual([
				["consent", "grant"],
				["track", "PageView"],
			]);
		});

		it("does nothing for a change to another key", () => {
			startAt("/");
			render(<MetaPixel />);
			const handled = loadMetaLibrary();
			// Stored without the event that would announce it, so only a
			// listener that reads every change could act on it.
			window.localStorage.setItem("tf-ad-consent", "denied");
			window.dispatchEvent(
				new StorageEvent("storage", {
					key: "tenantflow-theme-mode",
					newValue: "dark",
				}),
			);
			expect(handled.filter(([method]) => method === "consent")).toEqual([]);
		});

		it("grants nothing on another tab's 'yes' while suspended; the next public page grants", () => {
			startAt("/");
			const { rerender } = render(<MetaPixel />);
			const handled = loadMetaLibrary();
			navigate("/dashboard", rerender);
			choiceMadeInAnotherTab("denied");
			// The address can reach a public page before MetaPixel's effect for
			// it runs, so the suspension, not the address, decides here.
			window.history.pushState(null, "", "/pricing");
			choiceMadeInAnotherTab("granted");
			expect(handled).not.toContainEqual(["consent", "grant"]);
			usePathnameMock.mockReturnValue("/pricing");
			rerender(<MetaPixel />);
			expect(handled.slice(-2)).toEqual([
				["consent", "grant"],
				["track", "PageView"],
			]);
		});

		it("holds Meta's own PageView on a return from the back-forward cache after a 'no' made while the page was away", () => {
			startAt("/");
			render(<MetaPixel />);
			const handled = loadMetaLibrary();
			// Another document of this tab said no while this one was cached,
			// so no storage event reached it.
			window.localStorage.setItem("tf-ad-consent", "denied");
			restoredFromBackForwardCache();
			expect(afterRevoke(handled)).toEqual([]);
			expect(automaticPageViews(handled)).toEqual([]);
		});

		it("grants consent again on a return from the back-forward cache after this page's own 'no' and a 'yes' made while it was away", () => {
			startAt("/");
			const { rerender } = render(<MetaPixel />);
			const handled = loadMetaLibrary();
			setAdTrackingAllowed(false);
			window.localStorage.setItem("tf-ad-consent", "granted");
			restoredFromBackForwardCache();
			expect(afterRevoke(handled)).toEqual([
				["consent", "grant"],
				["trackCustom", "PageView"],
			]);
			navigate("/pricing", rerender);
			expect(handled.at(-1)).toEqual(["track", "PageView"]);
		});

		it("does nothing on a pageshow that is not a return from the back-forward cache", () => {
			startAt("/");
			render(<MetaPixel />);
			window.localStorage.setItem("tf-ad-consent", "denied");
			window.dispatchEvent(
				new PageTransitionEvent("pageshow", { persisted: false }),
			);
			expect(queuedEvents()).toEqual([["track", "PageView"]]);
			expect(queued()).not.toContainEqual(["consent", "revoke"]);
		});

		it("acts on a return before any pageshow listener added without capture runs, even one added before it", () => {
			// Meta's library listens without capture; at the target, capture
			// listeners run first, whoever added a listener first.
			const seenByEarlierListener: unknown[][][] = [];
			const earlierListener = () => {
				seenByEarlierListener.push(queued());
			};
			window.addEventListener("pageshow", earlierListener);
			try {
				startAt("/");
				render(<MetaPixel />);
				window.localStorage.setItem("tf-ad-consent", "denied");
				restoredFromBackForwardCache();
				expect(seenByEarlierListener).toHaveLength(1);
				expect(seenByEarlierListener[0]?.filter(isEvent)).toEqual([]);
				expect(seenByEarlierListener[0]).toContainEqual(["consent", "revoke"]);
			} finally {
				window.removeEventListener("pageshow", earlierListener);
			}
		});

		it("stops listening for both once unmounted", () => {
			startAt("/");
			const { unmount } = render(<MetaPixel />);
			unmount();
			choiceMadeInAnotherTab("denied");
			restoredFromBackForwardCache();
			expect(queuedEvents()).toEqual([["track", "PageView"]]);
			expect(queued()).not.toContainEqual(["consent", "revoke"]);
		});

		it("still listens for both after Strict Mode has run the effects twice", () => {
			startAt("/");
			render(
				<StrictMode>
					<MetaPixel />
				</StrictMode>,
			);
			choiceMadeInAnotherTab("denied");
			expect(queuedEvents()).toEqual([]);
			expect(queued()).toContainEqual(["consent", "revoke"]);
			window.localStorage.setItem("tf-ad-consent", "granted");
			restoredFromBackForwardCache();
			expect(queued().filter(([method]) => method === "consent")).toEqual([
				["consent", "grant"],
			]);
		});
	});
});
