/**
 * @vitest-environment jsdom
 *
 * `UtmCapture` hands each page load to the attribution record
 * (`#lib/analytics/attribution`, pre-campaign fix list P0-4): the link's
 * query, the page's path and host, and the referrer. The record's rules are
 * tested in `src/lib/analytics/__tests__/attribution.test.ts`. A page load
 * that made a record is also counted, once, as a `campaign_visit`.
 */

import { render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { track } = vi.hoisted(() => ({ track: vi.fn() }));
vi.mock("#lib/analytics/track", () => ({ track }));

import { UtmCapture } from "#components/analytics/utm-capture";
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
});
