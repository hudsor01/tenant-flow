/**
 * @vitest-environment jsdom
 *
 * `SignupAttributionClaim` (pre-campaign fix list P0-4 follow-up): on a new
 * account's first page load in the app, the owner shell hands this browser's
 * campaign record to `claim_signup_attribution` and asks `meta-capi` to
 * report the sign-up. An account created with Google sign-in gets neither
 * from the pricing page's dialog.
 *
 * Run for real: the attribution record (`#lib/analytics/attribution`), the
 * consent test (`#lib/analytics/ad-consent`) and the Meta report
 * (`reportSignedInRegistration` in `#lib/analytics/meta-pixel`), over jsdom's
 * storage. Stubbed: the cached user, the session, `fetch` and the logger.
 * The database's and the function's own rules are tested in
 * `src/lib/__tests__/claim-signup-attribution-migration.test.ts` and
 * `supabase/functions/__tests__/meta-capi-signed-in.test.ts`.
 */

import { render } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SignupAttributionClaim } from "#components/analytics/signup-attribution-claim";

const mocks = vi.hoisted(() => ({
	getCachedUser: vi.fn(),
	getSession: vi.fn(),
	warn: vi.fn(),
}));

vi.mock("#lib/supabase/get-cached-user", () => ({
	getCachedUser: mocks.getCachedUser,
}));
vi.mock("#lib/supabase/client", () => ({
	createClient: () => ({ auth: { getSession: mocks.getSession } }),
}));
vi.mock("#lib/frontend-logger", () => ({
	createLogger: () => ({ warn: mocks.warn }),
}));

const SUPABASE = "https://project-ref.supabase.co";
const RPC_URL = `${SUPABASE}/rest/v1/rpc/claim_signup_attribution`;
const CAPI_URL = `${SUPABASE}/functions/v1/meta-capi`;
const USER = "3f2504e0-4f89-41d3-9a0c-0305e82c3301";
const OTHER_USER = "9b2e4c1a-7d3f-4e8b-a6c2-1f0e9d8c7b6a";
const TOKEN = "session-token";
const MINUTE = 60_000;

const fetchMock = vi.fn();

/** The requests made to `url`, as [url, init] pairs. */
const callsTo = (url: string) =>
	fetchMock.mock.calls.filter(([called]) => called === url) as Array<
		[string, RequestInit]
	>;

/** A Google account created `ageMs` ago, with `metadata` as its user metadata. */
function account(ageMs: number, metadata: Record<string, unknown> = {}) {
	return {
		id: USER,
		email: "owner@example.com",
		created_at: new Date(Date.now() - ageMs).toISOString(),
		user_metadata: { full_name: "Example Owner", ...metadata },
	};
}

/** A campaign record as `captureAttribution` stores one. */
function storeRecord() {
	const touch = {
		utm_source: "facebook",
		utm_medium: "paid_social",
		utm_campaign: "launch",
		fbclid: "IwAR0abc",
		landing_path: "/pricing",
		referrer_host: "l.facebook.com",
		at: new Date(Date.now() - 5 * MINUTE).toISOString(),
	};
	window.localStorage.setItem(
		"tf-attribution",
		JSON.stringify({ first: touch, last: touch }),
	);
	return { first: touch, last: touch };
}

/** Renders the component and waits until its effect's work has settled. */
async function mountAndSettle() {
	render(<SignupAttributionClaim />);
	await vi.waitFor(() => expect(mocks.getCachedUser).toHaveBeenCalled());
	// The chain after the user is a handful of awaited steps; let them run.
	for (let turn = 0; turn < 20; turn += 1) await Promise.resolve();
	await new Promise((resolve) => setTimeout(resolve, 0));
}

beforeEach(() => {
	window.localStorage.clear();
	vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", SUPABASE);
	vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "sb_publishable_test");
	vi.stubEnv("NEXT_PUBLIC_META_PIXEL_ID", "1234567890");
	fetchMock
		.mockReset()
		.mockImplementation(async (url: string) =>
			url === RPC_URL
				? new Response("true", { status: 200 })
				: new Response(null, { status: 204 }),
		);
	vi.stubGlobal("fetch", fetchMock);
	mocks.getCachedUser.mockReset().mockResolvedValue(account(2 * MINUTE));
	mocks.getSession
		.mockReset()
		.mockResolvedValue({ data: { session: { access_token: TOKEN } } });
	mocks.warn.mockReset();
});

afterEach(() => {
	Reflect.deleteProperty(navigator, "globalPrivacyControl");
	vi.unstubAllEnvs();
	vi.unstubAllGlobals();
});

describe("SignupAttributionClaim hands a new account's campaign record to the database", () => {
	it("calls the RPC once, with the record and the session's token, for an account minutes old", async () => {
		const record = storeRecord();
		await mountAndSettle();
		const calls = callsTo(RPC_URL);
		expect(calls).toHaveLength(1);
		const init = calls[0]?.[1];
		expect(init?.method).toBe("POST");
		expect(init?.headers).toEqual({
			"Content-Type": "application/json",
			apikey: "sb_publishable_test",
			Authorization: `Bearer ${TOKEN}`,
		});
		expect(JSON.parse(String(init?.body))).toEqual({ p_attribution: record });
		expect(window.localStorage.getItem("tf-attribution-claimed")).toBe(USER);
		expect(mocks.warn).not.toHaveBeenCalled();
	});

	it("asks nothing at all for an account more than an hour old", async () => {
		storeRecord();
		mocks.getCachedUser.mockResolvedValue(account(61 * MINUTE));
		await mountAndSettle();
		expect(fetchMock).not.toHaveBeenCalled();
		expect(mocks.getSession).not.toHaveBeenCalled();
		expect(window.localStorage.getItem("tf-attribution-claimed")).toBeNull();
	});

	it("asks nothing without a signed-in user", async () => {
		storeRecord();
		mocks.getCachedUser.mockResolvedValue(null);
		await mountAndSettle();
		expect(fetchMock).not.toHaveBeenCalled();
	});

	it("does not call the RPC when this browser holds no campaign record", async () => {
		await mountAndSettle();
		expect(callsTo(RPC_URL)).toHaveLength(0);
		expect(window.localStorage.getItem("tf-attribution-claimed")).toBeNull();
	});

	it("does not call the RPC twice: a second page load finds the account's flag", async () => {
		storeRecord();
		await mountAndSettle();
		await mountAndSettle();
		expect(callsTo(RPC_URL)).toHaveLength(1);
	});

	it("sets the flag whatever the answer, and claims again for another account", async () => {
		storeRecord();
		fetchMock.mockImplementation(async (url: string) =>
			url === RPC_URL
				? new Response("false", { status: 200 })
				: new Response(null, { status: 204 }),
		);
		await mountAndSettle();
		expect(window.localStorage.getItem("tf-attribution-claimed")).toBe(USER);
		mocks.getCachedUser.mockResolvedValue({
			...account(MINUTE),
			id: OTHER_USER,
		});
		await mountAndSettle();
		expect(callsTo(RPC_URL)).toHaveLength(2);
		expect(window.localStorage.getItem("tf-attribution-claimed")).toBe(
			OTHER_USER,
		);
	});

	it("keeps a thrown RPC to itself: logged once, never thrown, and the Meta report still goes", async () => {
		storeRecord();
		const unhandled = vi.fn();
		window.addEventListener("unhandledrejection", unhandled);
		fetchMock.mockImplementation(async (url: string) => {
			if (url === RPC_URL) throw new TypeError("Failed to fetch");
			return new Response(null, { status: 204 });
		});
		await mountAndSettle();
		window.removeEventListener("unhandledrejection", unhandled);
		expect(unhandled).not.toHaveBeenCalled();
		expect(mocks.warn).toHaveBeenCalledTimes(1);
		expect(mocks.warn).toHaveBeenCalledWith("Campaign record claim failed", {
			action: "claim_signup_attribution",
			metadata: { error: "TypeError" },
		});
		expect(callsTo(CAPI_URL)).toHaveLength(1);
		// A thrown request is no answer: the claim is given back, and the next
		// page load asks again.
		expect(window.localStorage.getItem("tf-attribution-claimed")).toBeNull();
		await mountAndSettle();
		expect(callsTo(RPC_URL)).toHaveLength(2);
	});

	it("logs a refused RPC by its status only", async () => {
		storeRecord();
		fetchMock.mockImplementation(async (url: string) =>
			url === RPC_URL
				? new Response('{"message":"x"}', { status: 404 })
				: new Response(null, { status: 204 }),
		);
		await mountAndSettle();
		expect(mocks.warn).toHaveBeenCalledWith("Campaign record claim refused", {
			action: "claim_signup_attribution",
			metadata: { status: 404 },
		});
	});

	it("asks again on the next page load after a refused RPC, until the function answers", async () => {
		storeRecord();
		let status = 404;
		fetchMock.mockImplementation(async (url: string) => {
			if (url !== RPC_URL) return new Response(null, { status: 204 });
			return status === 200
				? new Response("false", { status: 200 })
				: new Response('{"message":"x"}', { status });
		});
		await mountAndSettle();
		expect(window.localStorage.getItem("tf-attribution-claimed")).toBeNull();
		status = 401;
		await mountAndSettle();
		expect(callsTo(RPC_URL)).toHaveLength(2);
		expect(window.localStorage.getItem("tf-attribution-claimed")).toBeNull();
		status = 200;
		await mountAndSettle();
		expect(callsTo(RPC_URL)).toHaveLength(3);
		expect(window.localStorage.getItem("tf-attribution-claimed")).toBe(USER);
		await mountAndSettle();
		expect(callsTo(RPC_URL)).toHaveLength(3);
	});

	it("asks again after a 200 that is not the function's true or false", async () => {
		storeRecord();
		fetchMock.mockImplementation(async (url: string) =>
			url === RPC_URL
				? new Response('{"ok":1}', { status: 200 })
				: new Response(null, { status: 204 }),
		);
		await mountAndSettle();
		expect(window.localStorage.getItem("tf-attribution-claimed")).toBeNull();
		await mountAndSettle();
		expect(callsTo(RPC_URL)).toHaveLength(2);
	});

	it("without a session, asks nothing, logs nothing and keeps no flag of either kind", async () => {
		storeRecord();
		mocks.getSession.mockResolvedValue({ data: { session: null } });
		await mountAndSettle();
		expect(fetchMock).not.toHaveBeenCalled();
		expect(mocks.warn).not.toHaveBeenCalled();
		expect(window.localStorage.getItem("tf-attribution-claimed")).toBeNull();
		expect(window.localStorage.getItem("tf-meta-registration")).toBeNull();
		mocks.getSession.mockResolvedValue({
			data: { session: { access_token: TOKEN } },
		});
		await mountAndSettle();
		expect(callsTo(RPC_URL)).toHaveLength(1);
		expect(callsTo(CAPI_URL)).toHaveLength(1);
	});

	it("does not give back another account's claim", async () => {
		storeRecord();
		fetchMock.mockImplementation(async (url: string) => {
			if (url !== RPC_URL) return new Response(null, { status: 204 });
			// Another tab signs a second account in, and claims, mid-request.
			window.localStorage.setItem("tf-attribution-claimed", OTHER_USER);
			throw new TypeError("Failed to fetch");
		});
		await mountAndSettle();
		expect(window.localStorage.getItem("tf-attribution-claimed")).toBe(
			OTHER_USER,
		);
	});
});

describe("SignupAttributionClaim asks the server to report a Google sign-up to Meta", () => {
	it("asks once, after the RPC, with the session token, the browser's yes and no account id or page", async () => {
		storeRecord();
		document.cookie = "_fbp=fb.1.1766253600000.1116446470; Path=/";
		await mountAndSettle();
		document.cookie = "_fbp=; Max-Age=0; Path=/";
		const urls = fetchMock.mock.calls.map(([url]) => url);
		expect(urls).toEqual([RPC_URL, CAPI_URL]);
		const init = callsTo(CAPI_URL)[0]?.[1];
		expect(init?.headers).toEqual({
			"Content-Type": "application/json",
			apikey: "sb_publishable_test",
			Authorization: `Bearer ${TOKEN}`,
		});
		expect(JSON.parse(String(init?.body))).toEqual({
			ad_measurement: true,
			fbp: "fb.1.1766253600000.1116446470",
			fbc: null,
		});
		expect(window.localStorage.getItem("tf-meta-registration")).toBe(USER);
	});

	it("asks without a campaign record too: every Google sign-up is a sign-up", async () => {
		await mountAndSettle();
		expect(callsTo(RPC_URL)).toHaveLength(0);
		expect(callsTo(CAPI_URL)).toHaveLength(1);
	});

	it("does not ask after a no under Your Privacy Choices, and still saves the record", async () => {
		storeRecord();
		window.localStorage.setItem("tf-ad-consent", "denied");
		await mountAndSettle();
		expect(callsTo(CAPI_URL)).toHaveLength(0);
		expect(callsTo(RPC_URL)).toHaveLength(1);
		expect(window.localStorage.getItem("tf-meta-registration")).toBeNull();
	});

	it("does not ask under Global Privacy Control", async () => {
		Object.defineProperty(navigator, "globalPrivacyControl", {
			value: true,
			configurable: true,
		});
		await mountAndSettle();
		expect(callsTo(CAPI_URL)).toHaveLength(0);
	});

	it("does not ask for a sign-up the pricing page's dialog reported", async () => {
		mocks.getCachedUser.mockResolvedValue(
			account(2 * MINUTE, { meta_report_key_hash: "a1".repeat(32) }),
		);
		await mountAndSettle();
		expect(callsTo(CAPI_URL)).toHaveLength(0);
	});

	it("does not ask twice once the function has answered", async () => {
		await mountAndSettle();
		await mountAndSettle();
		expect(callsTo(CAPI_URL)).toHaveLength(1);
		expect(window.localStorage.getItem("tf-meta-registration")).toBe(USER);
	});

	it("logs a failed request, never throws it, and asks again on the next page load", async () => {
		fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));
		await mountAndSettle();
		expect(callsTo(CAPI_URL)).toHaveLength(1);
		expect(mocks.warn).toHaveBeenCalledTimes(1);
		expect(mocks.warn).toHaveBeenCalledWith("Sign-up report request failed", {
			action: "meta_capi_signed_in",
			metadata: { error: "TypeError" },
		});
		expect(window.localStorage.getItem("tf-meta-registration")).toBeNull();
		await mountAndSettle();
		expect(callsTo(CAPI_URL)).toHaveLength(2);
	});

	it("asks again after a reply that is not the function's: a deployment older than this mode answers 400", async () => {
		let status = 400;
		fetchMock.mockImplementation(async () => new Response(null, { status }));
		await mountAndSettle();
		expect(window.localStorage.getItem("tf-meta-registration")).toBeNull();
		status = 204;
		await mountAndSettle();
		expect(callsTo(CAPI_URL)).toHaveLength(2);
		expect(window.localStorage.getItem("tf-meta-registration")).toBe(USER);
		await mountAndSettle();
		expect(callsTo(CAPI_URL)).toHaveLength(2);
	});

	it("asks each once under StrictMode's double effect", async () => {
		storeRecord();
		render(
			<StrictMode>
				<SignupAttributionClaim />
			</StrictMode>,
		);
		await vi.waitFor(() => expect(callsTo(CAPI_URL)).toHaveLength(1));
		for (let turn = 0; turn < 20; turn += 1) await Promise.resolve();
		await new Promise((resolve) => setTimeout(resolve, 0));
		expect(callsTo(RPC_URL)).toHaveLength(1);
		expect(callsTo(CAPI_URL)).toHaveLength(1);
	});

	it("renders nothing", () => {
		const { container } = render(<SignupAttributionClaim />);
		expect(container.innerHTML).toBe("");
	});
});
