/**
 * @vitest-environment jsdom
 *
 * `track()` posts one funnel event to the `track-event` Edge Function and
 * never throws (2026-11-24 SEO audit T1).
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { getSession } = vi.hoisted(() => ({ getSession: vi.fn() }));
vi.mock("#lib/supabase/client", () => ({
	createClient: () => ({ auth: { getSession } }),
}));

import { track } from "#lib/analytics/track";
import { SUPABASE_AUTH_COOKIE_NAME } from "#lib/supabase/cookie-name";

const ATTRIBUTION_STORAGE_KEY = "tf-attribution";

const fetchMock = vi.fn();

/** The request `track()` made, once its async send has run. */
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

/** A touch as `#lib/analytics/attribution` stores it, dated now. */
function touch(tags: Record<string, string>) {
	return { ...tags, landing_path: "/pricing", at: new Date().toISOString() };
}

function saveAttribution(record: { first: unknown; last: unknown }) {
	window.localStorage.setItem(ATTRIBUTION_STORAGE_KEY, JSON.stringify(record));
}

describe("track", () => {
	beforeEach(() => {
		fetchMock
			.mockReset()
			.mockResolvedValue(new Response(null, { status: 204 }));
		vi.stubGlobal("fetch", fetchMock);
		getSession.mockResolvedValue({ data: { session: null } });
		window.sessionStorage.clear();
		window.localStorage.clear();
		window.history.replaceState(null, "", "/features");
	});

	afterEach(() => vi.unstubAllGlobals());

	it("posts the event, page and visit to the track-event function", async () => {
		track({ name: "cta_start_free", props: { location: "home-hero" } });
		const { url, init, headers, body } = await sent();
		expect(url).toMatch(/\/functions\/v1\/track-event$/);
		expect(init.method).toBe("POST");
		expect(init.keepalive).toBe(true);
		expect(headers.Authorization).toBeUndefined();
		expect(body).toMatchObject({
			name: "cta_start_free",
			props: { location: "home-hero" },
			path: "/features",
		});
		expect(body.visit_id).toMatch(/^[0-9a-f-]{36}$/);
	});

	it("keeps one visit id for the tab", async () => {
		track({ name: "checkout_completed", props: {} });
		const first = (await sent()).body.visit_id;
		fetchMock.mockClear();
		track({ name: "checkout_completed", props: {} });
		expect((await sent()).body.visit_id).toBe(first);
	});

	it("sends a signed-in owner's session token, so the server can link them", async () => {
		document.cookie = `${SUPABASE_AUTH_COOKIE_NAME}=chunked`;
		getSession.mockResolvedValue({
			data: { session: { access_token: "owner-jwt" } },
		});
		try {
			track({ name: "checkout_started", props: { plan: "Growth" } });
			expect((await sent()).headers.Authorization).toBe("Bearer owner-jwt");
		} finally {
			document.cookie = `${SUPABASE_AUTH_COOKIE_NAME}=; max-age=0`;
		}
	});

	it("never loads the Supabase client for a visitor with no auth cookie (S1)", async () => {
		track({ name: "cta_start_free", props: { location: "home-hero" } });
		expect((await sent()).headers.Authorization).toBeUndefined();
		expect(getSession).not.toHaveBeenCalled();
	});

	it("attaches the last touch's campaign tags to the event's props", async () => {
		// Kept by UtmCapture in the 90-day attribution record (P0-4). An event
		// carries all five tags of the last touch, and not its click id: the link
		// that brought this visit, not the one that first found the visitor.
		saveAttribution({
			first: touch({ utm_source: "facebook", utm_campaign: "launch" }),
			last: touch({
				utm_source: "lifecycle",
				utm_campaign: "trial_ending",
				utm_medium: "email",
				utm_term: "day 10",
				utm_content: "button",
				fbclid: "not-sent",
			}),
		});
		track({ name: "checkout_started", props: { plan: "Growth" } });
		expect((await sent()).body.props).toEqual({
			plan: "Growth",
			utm_source: "lifecycle",
			utm_medium: "email",
			utm_campaign: "trial_ending",
			utm_term: "day 10",
			utm_content: "button",
		});
	});

	it("attaches no campaign tags once the record has expired", async () => {
		const old = new Date(Date.now() - 91 * 24 * 60 * 60 * 1000).toISOString();
		const expired = { ...touch({ utm_source: "facebook" }), at: old };
		saveAttribution({ first: expired, last: expired });
		track({ name: "checkout_started", props: { plan: "Growth" } });
		expect((await sent()).body.props).toEqual({ plan: "Growth" });
	});

	it("trims a long campaign tag to the server's 120 characters", async () => {
		const long = touch({ utm_campaign: "x".repeat(300) });
		saveAttribution({ first: long, last: long });
		track({ name: "checkout_completed", props: {} });
		const props = (await sent()).body.props as Record<string, string>;
		expect(props.utm_campaign).toHaveLength(120);
	});

	it("never throws, even when the request fails", async () => {
		fetchMock.mockRejectedValue(new Error("offline"));
		expect(() =>
			track({ name: "signup_started", props: { plan: "Growth" } }),
		).not.toThrow();
		await sent();
	});

	it("sends no visit id or campaign tags for a visitor in Europe before a yes", async () => {
		document.cookie = "tf-ad-region=opt-in; Path=/";
		window.sessionStorage.setItem("tf-visit-id", "left-from-before");
		saveAttribution({
			first: touch({ utm_source: "facebook" }),
			last: touch({ utm_source: "facebook" }),
		});
		try {
			track({ name: "checkout_completed", props: {} });
			const { body } = await sent();
			expect(body.visit_id).toBeNull();
			expect(body.props).toEqual({});
			expect(window.sessionStorage.getItem("tf-visit-id")).toBeNull();

			fetchMock.mockClear();
			window.localStorage.setItem("tf-ad-consent", "granted");
			track({ name: "checkout_completed", props: {} });
			expect((await sent()).body.visit_id).toEqual(expect.any(String));
		} finally {
			document.cookie = "tf-ad-region=; Max-Age=0; Path=/";
		}
	});
});
