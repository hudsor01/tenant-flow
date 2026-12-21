/**
 * @vitest-environment jsdom
 *
 * The Meta pixel's browser half (pre-campaign fix list P0-1): what reaches
 * `fbq` and the `meta-capi` function, and what never does. jsdom fetches no
 * script, so every call stays in the stub's queue, where the test reads it.
 */

import { createHash } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	applyAdChoiceFromElsewhere,
	discardPendingMetaEvents,
	isMetaPixelPath,
	registrationReportKey,
	sendMetaPageView,
	setAdTrackingAllowed,
	trackRegistration,
} from "#lib/analytics/meta-pixel";
import { PRIVATE_ROUTE_PREFIXES } from "#lib/routes/private-routes";

const PIXEL_ID = "1221071196013437";
const SCRIPT_SRC = "https://connect.facebook.net/en_US/fbevents.js";
const USER = "3f2504e0-4f89-41d3-9a0c-0305e82c3301";
const FBP = "fb.1.1766253600000.1116446470";
/** A report key as the sign-up dialog makes one. */
const KEY = "a1".repeat(32);

const fetchMock = vi.fn();

const pixelScripts = () =>
	document.querySelectorAll(`script[src="${SCRIPT_SRC}"]`);
const queued = () => window.fbq?.queue ?? [];
const justNow = () => new Date(Date.now() - 5000).toISOString();
const sha256 = (text: string) =>
	createHash("sha256").update(text).digest("hex");
/**
 * One turn of the event loop. Node reports a rejection nothing handled once
 * the microtasks of the task it happened in have run, so by the next task it
 * has been reported or never will be.
 */
const nextTask = () => new Promise((resolve) => setTimeout(resolve, 0));

function setGpc(on: boolean) {
	Object.defineProperty(navigator, "globalPrivacyControl", {
		value: on,
		configurable: true,
	});
}

/** The request `trackRegistration` sent, once its async report has run. */
async function sent() {
	await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
	const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
	return {
		url,
		init,
		headers: init.headers as Record<string, string>,
		body: JSON.parse(String(init.body)) as Record<string, unknown>,
	};
}

beforeEach(() => {
	vi.stubEnv("NEXT_PUBLIC_META_PIXEL_ID", PIXEL_ID);
	fetchMock.mockReset().mockResolvedValue(new Response(null, { status: 204 }));
	vi.stubGlobal("fetch", fetchMock);
	delete window.fbq;
	delete window._fbq;
	for (const script of pixelScripts()) script.remove();
	window.localStorage.clear();
	window.history.replaceState(null, "", "/pricing");
});

afterEach(() => {
	Reflect.deleteProperty(navigator, "globalPrivacyControl");
	document.cookie = "_fbp=; Max-Age=0; Path=/";
	vi.unstubAllEnvs();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

describe("isMetaPixelPath", () => {
	it.each([
		...PRIVATE_ROUTE_PREFIXES,
		"/dashboard/x",
		"/login",
		"/auth/callback",
		"/auth/update-password",
		"/sign/x",
		"/apply/x",
		"/search",
	])("keeps the pixel off %s", (path) => {
		expect(isMetaPixelPath(path)).toBe(false);
	});

	it.each([
		"/",
		"/pricing",
		"/blog/a-post",
		"/signage",
		"/applying",
		"/searches",
	])(
		"allows it on %s (a path-segment boundary, not a prefix of the text)",
		(path) => {
			expect(isMetaPixelPath(path)).toBe(true);
		},
	);
});

describe("sendMetaPageView", () => {
	it("sets autoConfig off before init, disables history PageViews, then tracks the page", () => {
		sendMetaPageView();
		expect(queued()).toEqual([
			["set", "autoConfig", false, PIXEL_ID],
			["init", PIXEL_ID],
			["track", "PageView"],
		]);
		expect(window.fbq?.disablePushState).toBe(true);
		expect(window._fbq).toBe(window.fbq);
	});

	it("lets Meta's library send every PageView, not only a document's first", () => {
		// fbevents.js drops each PageView after a document's first unless
		// fbq.allowDuplicatePageViews is true; MetaPixel sends one per page.
		sendMetaPageView();
		expect(window.fbq?.allowDuplicatePageViews).toBe(true);
	});

	it("adds Meta's script once, at once when the page has already loaded", () => {
		expect(document.readyState).toBe("complete");
		sendMetaPageView();
		sendMetaPageView();
		expect(pixelScripts()).toHaveLength(1);
		expect((pixelScripts()[0] as HTMLScriptElement).async).toBe(true);
		expect(queued().filter((call) => call[0] === "init")).toHaveLength(1);
		expect(queued().filter((call) => call[1] === "PageView")).toHaveLength(2);
		// An fbq lost while its script stays (another script replaced it) does
		// not bring a second copy of Meta's library.
		delete window.fbq;
		sendMetaPageView();
		expect(pixelScripts()).toHaveLength(1);
	});

	it("waits for the load event while the page is still loading", () => {
		vi.spyOn(document, "readyState", "get").mockReturnValue("loading");
		sendMetaPageView();
		expect(pixelScripts()).toHaveLength(0);
		window.dispatchEvent(new Event("load"));
		expect(pixelScripts()).toHaveLength(1);
	});

	it.each([
		["no pixel id is set", () => vi.stubEnv("NEXT_PUBLIC_META_PIXEL_ID", "")],
		[
			"the pixel id is not a number",
			() => vi.stubEnv("NEXT_PUBLIC_META_PIXEL_ID", "pixel-1"),
		],
		["the browser sends Global Privacy Control", () => setGpc(true)],
		[
			"the visitor turned it off",
			() => window.localStorage.setItem("tf-ad-consent", "denied"),
		],
		[
			"storage cannot be read",
			() =>
				vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
					throw new Error("blocked");
				}),
		],
	])("loads nothing when %s", (_name, arrange) => {
		arrange();
		sendMetaPageView();
		expect(window.fbq).toBeUndefined();
		expect(pixelScripts()).toHaveLength(0);
	});
});

describe("discardPendingMetaEvents", () => {
	it("drops every waiting event, the library's array-like entries too, and keeps the rest in the same array", () => {
		sendMetaPageView();
		const queue = window.fbq?.queue ?? [];
		// Meta's library keeps a call made while it is locked as its
		// `arguments` object: array-like, not an array.
		queue.push({ 0: "trackCustom", 1: "PageView", length: 2 });
		queue.push({ 0: "consent", 1: "revoke", length: 2 });
		queue.push(["track", "CompleteRegistration"]);
		discardPendingMetaEvents();
		// The same array: the stub and the library both push into it.
		expect(window.fbq?.queue).toBe(queue);
		expect(queue.map((call) => Array.from(call))).toEqual([
			["set", "autoConfig", false, PIXEL_ID],
			["init", PIXEL_ID],
			["consent", "revoke"],
		]);
	});

	it("does nothing when there is no pixel", () => {
		expect(() => discardPendingMetaEvents()).not.toThrow();
		expect(window.fbq).toBeUndefined();
	});
});

describe("trackRegistration", () => {
	beforeEach(() => sendMetaPageView());

	it("sends the browser event and the server report under the account's event id", async () => {
		// Values unlike unit-setup's defaults and unlike every other origin and
		// key the module reads, so the report's host and key are its own.
		vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://project-ref.supabase.co");
		vi.stubEnv(
			"NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
			"sb_publishable_sentinel",
		);
		document.cookie = `_fbp=${FBP}; Path=/`;
		trackRegistration({
			userId: USER,
			createdAt: justNow(),
			accessToken: null,
			reportKey: KEY,
		});
		const { url, init, headers, body } = await sent();
		const eventId = createHash("sha256")
			.update(`registration:${USER}`)
			.digest("hex");
		expect(queued()).toContainEqual([
			"track",
			"CompleteRegistration",
			{ status: true, content_name: "trial_started" },
			{ eventID: eventId },
		]);
		expect(url).toBe("https://project-ref.supabase.co/functions/v1/meta-capi");
		expect(init.method).toBe("POST");
		expect(init.keepalive).toBe(true);
		expect(headers.apikey).toBe("sb_publishable_sentinel");
		expect(headers.Authorization).toBeUndefined();
		// The server derives the event id itself; the report carries none.
		expect(body).toEqual({
			user_id: USER,
			report_key: KEY,
			event_source_url: `${window.location.origin}/pricing`,
			fbp: FBP,
			fbc: null,
		});
	});

	it("sends no report key when the dialog made none", async () => {
		trackRegistration({
			userId: USER,
			createdAt: justNow(),
			accessToken: "new-owner-jwt",
			reportKey: null,
		});
		expect((await sent()).body).not.toHaveProperty("report_key");
	});

	it("sends the sign-up's own token when it has one", async () => {
		trackRegistration({
			userId: USER,
			createdAt: justNow(),
			accessToken: "new-owner-jwt",
			reportKey: KEY,
		});
		expect((await sent()).headers.Authorization).toBe("Bearer new-owner-jwt");
	});

	it("reports an account once per browser", async () => {
		trackRegistration({
			userId: USER,
			createdAt: justNow(),
			accessToken: null,
			reportKey: KEY,
		});
		await sent();
		const digest = vi.spyOn(crypto.subtle, "digest");
		trackRegistration({
			userId: USER,
			createdAt: justNow(),
			accessToken: null,
			reportKey: KEY,
		});
		// The report's first await is its event id's digest, and the repeat
		// is refused before it: a report that has not asked for one by now
		// has already returned.
		expect(digest).not.toHaveBeenCalled();
		expect(fetchMock).toHaveBeenCalledTimes(1);
		expect(
			queued().filter((call) => call[1] === "CompleteRegistration"),
		).toHaveLength(1);
	});

	it.each([
		[
			"the account is older than ten minutes",
			{ createdAt: new Date(Date.now() - 11 * 60_000).toISOString() },
			(): void => undefined,
		],
		[
			"the account has no creation time",
			{ createdAt: undefined },
			(): void => undefined,
		],
		["the browser sends Global Privacy Control", {}, () => setGpc(true)],
		[
			"the visitor turned it off",
			{},
			() => window.localStorage.setItem("tf-ad-consent", "denied"),
		],
		[
			"no pixel id is set",
			{},
			() => vi.stubEnv("NEXT_PUBLIC_META_PIXEL_ID", ""),
		],
		[
			"storage cannot be read",
			{},
			() =>
				vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
					throw new Error("blocked");
				}),
		],
	])("sends nothing when %s", async (_name, overrides, arrange) => {
		arrange();
		const digest = vi.spyOn(crypto.subtle, "digest");
		trackRegistration({
			userId: USER,
			createdAt: justNow(),
			accessToken: null,
			reportKey: KEY,
			...overrides,
		});
		// The report's first await is its event id's digest, and every refusal
		// returns before it: a report that has not asked for one by now has
		// already returned, and can send nothing later.
		expect(digest).not.toHaveBeenCalled();
		expect(fetchMock).not.toHaveBeenCalled();
		expect(queued().some((call) => call[1] === "CompleteRegistration")).toBe(
			false,
		);
	});

	it("never throws, even when the request fails", async () => {
		// A rejection nothing handles would surface on the page as an
		// uncaught error; catch one here so this test, not only the run, fails.
		const unhandled = vi.fn();
		process.on("unhandledRejection", unhandled);
		try {
			fetchMock.mockRejectedValue(new Error("offline"));
			expect(() =>
				trackRegistration({
					userId: USER,
					createdAt: justNow(),
					accessToken: null,
					reportKey: KEY,
				}),
			).not.toThrow();
			await sent();
			await nextTask();
			expect(unhandled).not.toHaveBeenCalled();
		} finally {
			process.off("unhandledRejection", unhandled);
		}
	});
});

describe("registrationReportKey", () => {
	it("makes a key, and the SHA-256 the account keeps of it", async () => {
		const made = await registrationReportKey();
		expect(made?.key).toMatch(/^[0-9a-f]{64}$/);
		expect(made?.hash).toBe(sha256(made?.key ?? ""));
	});

	it.each([
		[
			"the browser sends Global Privacy Control",
			() => {
				setGpc(true);
			},
		],
		[
			"the visitor turned measurement off",
			() => window.localStorage.setItem("tf-ad-consent", "denied"),
		],
		[
			"the browser cannot hash (no crypto.subtle outside a secure context)",
			() => {
				vi.spyOn(crypto.subtle, "digest").mockRejectedValue(
					new TypeError("crypto.subtle is undefined"),
				);
			},
		],
	])("makes none when %s", async (_name, arrange) => {
		arrange();
		expect(await registrationReportKey()).toBeNull();
	});
});

describe("setAdTrackingAllowed", () => {
	it("turned off: stores the choice, revokes the pixel's consent and deletes Meta's cookies", () => {
		sendMetaPageView();
		const cookieWrites = vi.spyOn(document, "cookie", "set");
		expect(setAdTrackingAllowed(false)).toBe(true);
		expect(window.localStorage.getItem("tf-ad-consent")).toBe("denied");
		expect(queued()).toContainEqual(["consent", "revoke"]);
		// jsdom runs on localhost, so it cannot hold a tenantflow.app cookie:
		// the strings written are what is checked.
		expect(cookieWrites.mock.calls.map(([value]) => value)).toEqual([
			"_fbp=; Max-Age=0; Path=/; Domain=tenantflow.app",
			"_fbp=; Max-Age=0; Path=/",
			"_fbc=; Max-Age=0; Path=/; Domain=tenantflow.app",
			"_fbc=; Max-Age=0; Path=/",
		]);
	});

	it("turned back on: stores the choice and grants the pixel's consent again", () => {
		sendMetaPageView();
		setAdTrackingAllowed(false);
		expect(setAdTrackingAllowed(true)).toBe(true);
		expect(window.localStorage.getItem("tf-ad-consent")).toBe("granted");
		expect(queued().at(-1)).toEqual(["consent", "grant"]);
	});

	it("does not grant consent while Global Privacy Control is on", () => {
		sendMetaPageView();
		setGpc(true);
		setAdTrackingAllowed(true);
		expect(queued()).not.toContainEqual(["consent", "grant"]);
	});

	it("does not grant consent while the address is an excluded path", () => {
		sendMetaPageView();
		setAdTrackingAllowed(false);
		// The address has moved to search before MetaPixel's effect for it ran.
		window.history.replaceState(null, "", "/search");
		expect(setAdTrackingAllowed(true)).toBe(true);
		expect(queued()).not.toContainEqual(["consent", "grant"]);
		expect(queued()).toContainEqual(["consent", "revoke"]);
	});

	it("keeps one consent call queued before Meta's library has run: the latest", () => {
		// Replaying the queue, Meta's library stops after a revoke until it is
		// handed a consent call directly, so a grant queued behind a revoke
		// would never be replayed.
		sendMetaPageView();
		const consentCalls = () => queued().filter((call) => call[0] === "consent");
		setAdTrackingAllowed(false);
		setAdTrackingAllowed(true);
		expect(consentCalls()).toEqual([["consent", "grant"]]);
		setAdTrackingAllowed(false);
		expect(consentCalls()).toEqual([["consent", "revoke"]]);
		// A "no" drops the events still waiting: replayed ahead of the revoke,
		// the page's PageView would otherwise go out after it.
		expect(queued().filter((call) => call[1] === "PageView")).toHaveLength(0);
	});

	it("reports a choice the browser refused to store, and still applies a 'no'", () => {
		sendMetaPageView();
		vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
			throw new Error("blocked");
		});
		expect(setAdTrackingAllowed(false)).toBe(false);
		expect(queued()).toContainEqual(["consent", "revoke"]);
	});
});

describe("applyAdChoiceFromElsewhere", () => {
	it("applies a 'no' another document stored: drops the events still waiting and revokes consent, and stores and deletes nothing", () => {
		sendMetaPageView();
		window.localStorage.setItem("tf-ad-consent", "denied");
		const storageWrites = vi.spyOn(Storage.prototype, "setItem");
		const cookieWrites = vi.spyOn(document, "cookie", "set");
		applyAdChoiceFromElsewhere();
		expect(queued().filter((call) => call[0] === "track")).toEqual([]);
		expect(queued()).toContainEqual(["consent", "revoke"]);
		expect(storageWrites).not.toHaveBeenCalled();
		expect(cookieWrites).not.toHaveBeenCalled();
	});

	it("applies a 'yes' another document stored: grants consent again, and stores nothing", () => {
		sendMetaPageView();
		setAdTrackingAllowed(false);
		window.localStorage.setItem("tf-ad-consent", "granted");
		const storageWrites = vi.spyOn(Storage.prototype, "setItem");
		applyAdChoiceFromElsewhere();
		expect(queued().filter((call) => call[0] === "consent")).toEqual([
			["consent", "grant"],
		]);
		expect(storageWrites).not.toHaveBeenCalled();
	});

	it("grants nothing while the address is an excluded path", () => {
		sendMetaPageView();
		setAdTrackingAllowed(false);
		window.localStorage.setItem("tf-ad-consent", "granted");
		window.history.replaceState(null, "", "/dashboard");
		applyAdChoiceFromElsewhere();
		expect(queued()).not.toContainEqual(["consent", "grant"]);
		expect(queued()).toContainEqual(["consent", "revoke"]);
	});

	it("does nothing when there is no pixel", () => {
		window.localStorage.setItem("tf-ad-consent", "denied");
		expect(() => applyAdChoiceFromElsewhere()).not.toThrow();
		expect(window.fbq).toBeUndefined();
	});
});
