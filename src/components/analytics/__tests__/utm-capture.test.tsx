/**
 * @vitest-environment jsdom
 *
 * `UtmCapture` hands each page load to the attribution record
 * (`#lib/analytics/attribution`, pre-campaign fix list P0-4): the link's
 * query, the page's path and host, and the referrer. The record's rules are
 * tested in `src/lib/analytics/__tests__/attribution.test.ts`. A page load
 * that made a record is also counted, once, as a `campaign_visit`.
 */

import { act, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { track } = vi.hoisted(() => ({ track: vi.fn() }));
vi.mock("#lib/analytics/track", async (original) => ({
	...(await original<typeof import("#lib/analytics/track")>()),
	track,
}));
const { pathname } = vi.hoisted(() => ({ pathname: { now: "" } }));
vi.mock("next/navigation", () => ({
	usePathname: () => pathname.now || window.location.pathname,
}));

import { UtmCapture } from "#components/analytics/utm-capture";
import { storeAdChoice } from "#lib/analytics/ad-consent";
import { readAttribution } from "#lib/analytics/attribution";

const ATTRIBUTION_STORAGE_KEY = "tf-attribution";

function arriveFrom(referrer: string) {
	Object.defineProperty(document, "referrer", {
		value: referrer,
		configurable: true,
	});
}

describe("UtmCapture", () => {
	beforeEach(() => {
		window.localStorage.clear();
		window.sessionStorage.clear();
		arriveFrom("");
		track.mockReset();
		pathname.now = "";
	});

	afterEach(() => {
		Reflect.deleteProperty(document, "referrer");
		vi.restoreAllMocks();
	});

	it("records the landing link's tags, click id, path and referring site", () => {
		arriveFrom("https://l.facebook.com/l.php?u=x");
		window.history.replaceState(
			null,
			"",
			"/blog/a-post?utm_source=facebook&utm_campaign=launch&utm_term=x&fbclid=IwAR0abc&ref=y",
		);
		render(<UtmCapture />);
		const record = readAttribution();
		expect(record?.last).toEqual({
			utm_source: "facebook",
			utm_campaign: "launch",
			utm_term: "x",
			fbclid: "IwAR0abc",
			landing_path: "/blog/a-post",
			referrer_host: "l.facebook.com",
			at: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/),
		});
		expect(record?.first).toEqual(record?.last);
		expect(track).toHaveBeenCalledExactlyOnceWith({
			name: "campaign_visit",
			props: {},
		});
	});

	it("keeps the first touch and replaces the last when a later page load carries other tags", () => {
		window.history.replaceState(null, "", "/?utm_source=facebook");
		render(<UtmCapture />);
		window.history.replaceState(null, "", "/pricing?utm_source=newsletter");
		render(<UtmCapture />);
		const record = readAttribution();
		expect(record?.first).toMatchObject({
			utm_source: "facebook",
			landing_path: "/",
		});
		expect(record?.last).toMatchObject({
			utm_source: "newsletter",
			landing_path: "/pricing",
		});
	});

	it("counts one visit per page load, however often it renders", () => {
		window.history.replaceState(null, "", "/pricing?utm_source=facebook");
		const { rerender } = render(<UtmCapture />);
		rerender(<UtmCapture />);
		expect(track).toHaveBeenCalledTimes(1);
	});

	it("saves and counts nothing for a visit without tags, even with a record kept", () => {
		window.history.replaceState(null, "", "/pricing");
		render(<UtmCapture />);
		expect(window.localStorage.getItem(ATTRIBUTION_STORAGE_KEY)).toBeNull();
		expect(track).not.toHaveBeenCalled();
		window.history.replaceState(null, "", "/pricing?utm_source=facebook");
		render(<UtmCapture />);
		track.mockReset();
		window.history.replaceState(null, "", "/pricing");
		render(<UtmCapture />);
		expect(readAttribution()).not.toBeNull();
		expect(track).not.toHaveBeenCalled();
	});

	it.each(["/sign/tok_abc123", "/apply/tok_abc123"])(
		"saves and counts nothing on the token page %s",
		(path) => {
			window.history.replaceState(null, "", `${path}?utm_source=facebook`);
			render(<UtmCapture />);
			expect(window.localStorage.getItem(ATTRIBUTION_STORAGE_KEY)).toBeNull();
			expect(track).not.toHaveBeenCalled();
		},
	);

	it("writes nothing to sessionStorage any more", () => {
		window.history.replaceState(null, "", "/?utm_source=facebook");
		render(<UtmCapture />);
		expect(window.sessionStorage).toHaveLength(0);
	});

	it("renders, and does not throw, where storage is blocked", () => {
		vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
			throw new DOMException("blocked", "SecurityError");
		});
		vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
			throw new DOMException("blocked", "SecurityError");
		});
		window.history.replaceState(null, "", "/?utm_source=facebook");
		expect(() => render(<UtmCapture />)).not.toThrow();
		expect(track).not.toHaveBeenCalled();
	});

	describe("how the visit left the page the link opened (CAMP-06)", () => {
		const left = () =>
			track.mock.calls.filter(([event]) => event.name === "landing_left");
		const seen = (scrollY: number) => {
			vi.spyOn(document.documentElement, "scrollHeight", "get").mockReturnValue(
				4000,
			);
			vi.stubGlobal("innerHeight", 1000);
			vi.stubGlobal("scrollY", scrollY);
			window.dispatchEvent(new Event("scroll"));
		};
		const hide = (state: DocumentVisibilityState) => {
			vi.spyOn(document, "visibilityState", "get").mockReturnValue(state);
			document.dispatchEvent(new Event("visibilitychange"));
		};
		beforeEach(() => {
			vi.useFakeTimers();
			pathname.now = "/pricing";
			window.history.replaceState(null, "", "/pricing?utm_source=facebook");
		});
		afterEach(() => {
			vi.useRealTimers();
			vi.unstubAllGlobals();
		});

		it("says once how long it took and the furthest point seen", () => {
			render(<UtmCapture />);
			seen(2000);
			seen(0);
			vi.advanceTimersByTime(12_400);
			hide("visible");
			expect(left()).toEqual([]);
			hide("hidden");
			window.dispatchEvent(new Event("pagehide"));
			expect(left()).toEqual([
				[
					{
						name: "landing_left",
						props: { seconds: 12, scrolled: 75, next: "none" },
					},
					"/pricing",
				],
			]);
		});

		it("names the page opened next, against the page it left", () => {
			const { rerender } = render(<UtmCapture />);
			vi.advanceTimersByTime(3000);
			pathname.now = "/features";
			rerender(<UtmCapture />);
			pathname.now = "/";
			rerender(<UtmCapture />);
			expect(left()).toEqual([
				[
					{
						name: "landing_left",
						props: expect.objectContaining({ seconds: 3, next: "/features" }),
					},
					"/pricing",
				],
			]);
		});

		it("says nothing for a visit no campaign link brought", () => {
			window.history.replaceState(null, "", "/pricing");
			const { rerender } = render(<UtmCapture />);
			pathname.now = "/features";
			rerender(<UtmCapture />);
			window.dispatchEvent(new Event("pagehide"));
			expect(track).not.toHaveBeenCalled();
		});
	});
});

describe("UtmCapture for a visitor in Europe", () => {
	const answer = (allowed: boolean) =>
		act(() => {
			storeAdChoice(allowed);
		});

	beforeEach(() => {
		window.localStorage.clear();
		window.sessionStorage.clear();
		track.mockReset();
		pathname.now = "";
		document.cookie = "tf-ad-region=opt-in; Path=/";
		window.history.replaceState(null, "", "/pricing?utm_source=facebook");
	});
	afterEach(() => {
		document.cookie = "tf-ad-region=; Max-Age=0; Path=/";
	});

	it("records the visit once they accept, and not before", () => {
		render(<UtmCapture />);
		expect(window.localStorage).toHaveLength(0);
		expect(track).not.toHaveBeenCalled();

		answer(true);
		expect(readAttribution()?.last.utm_source).toBe("facebook");
		expect(track).toHaveBeenCalledExactlyOnceWith({
			name: "campaign_visit",
			props: {},
		});
	});

	it("still knows the link when they accept on a later page", () => {
		const page = render(<UtmCapture />);
		window.history.replaceState(null, "", "/features");
		pathname.now = "/features";
		page.rerender(<UtmCapture />);
		answer(true);
		expect(readAttribution()?.last).toMatchObject({
			utm_source: "facebook",
			landing_path: "/pricing",
		});
		expect(track).toHaveBeenCalledTimes(1);
	});

	it("records nothing after a no, and a later no deletes what a yes kept", () => {
		render(<UtmCapture />);
		answer(false);
		expect(track).not.toHaveBeenCalled();
		expect(window.localStorage.getItem(ATTRIBUTION_STORAGE_KEY)).toBeNull();

		answer(true);
		window.sessionStorage.setItem("tf-visit-id", "an-id");
		expect(window.localStorage.getItem(ATTRIBUTION_STORAGE_KEY)).not.toBeNull();
		answer(false);
		expect(window.localStorage.getItem(ATTRIBUTION_STORAGE_KEY)).toBeNull();
		expect(window.sessionStorage.getItem("tf-visit-id")).toBeNull();
	});
});

it("counts a visit once outside Europe, whatever they then choose about Meta", () => {
	window.localStorage.clear();
	track.mockReset();
	pathname.now = "";
	window.history.replaceState(null, "", "/pricing?utm_source=facebook");
	render(<UtmCapture />);
	act(() => {
		storeAdChoice(false);
		storeAdChoice(true);
	});
	expect(track).toHaveBeenCalledTimes(1);
	expect(readAttribution()).not.toBeNull();
});
