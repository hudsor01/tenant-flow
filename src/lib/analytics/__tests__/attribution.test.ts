/**
 * @vitest-environment jsdom
 *
 * The browser's campaign attribution record (pre-campaign fix list P0-4):
 * first and last touch in localStorage for 90 days, written only by a tagged
 * link, never on a token page, every value capped, and never an exception.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	captureAttribution,
	type LandingVisit,
	readAttribution,
} from "#lib/analytics/attribution";

const ATTRIBUTION_STORAGE_KEY = "tf-attribution";

const DAY_MS = 24 * 60 * 60 * 1000;
const NOW = new Date("2026-12-21T15:00:00.000Z");
const daysLater = (days: number) => new Date(NOW.getTime() + days * DAY_MS);

function visit(url: string, referrer = ""): LandingVisit {
	const parsed = new URL(url, "https://tenantflow.app");
	return {
		search: parsed.search,
		pathname: parsed.pathname,
		hostname: "tenantflow.app",
		referrer,
	};
}

const stored = (): unknown => {
	const raw = window.localStorage.getItem(ATTRIBUTION_STORAGE_KEY);
	return raw ? JSON.parse(raw) : null;
};

const AD_URL =
	"/pricing?utm_source=facebook&utm_medium=paid_social&utm_campaign=Launch&utm_term=Landlords+25-54&utm_content=Video+A&fbclid=IwAR0abc&gclid=other";

const AD_TOUCH = {
	utm_source: "facebook",
	utm_medium: "paid_social",
	utm_campaign: "Launch",
	utm_term: "Landlords 25-54",
	utm_content: "Video A",
	fbclid: "IwAR0abc",
	landing_path: "/pricing",
	referrer_host: "l.facebook.com",
	at: NOW.toISOString(),
};

describe("campaign attribution record", () => {
	beforeEach(() => window.localStorage.clear());
	afterEach(() => vi.restoreAllMocks());

	it("records a tagged visit as both the first and the last touch", () => {
		captureAttribution(
			visit(AD_URL, "https://l.facebook.com/l.php?u=secret"),
			NOW,
		);
		expect(stored()).toEqual({ first: AD_TOUCH, last: AD_TOUCH });
		expect(readAttribution(NOW)).toEqual({ first: AD_TOUCH, last: AD_TOUCH });
	});

	it("keeps the path only: no query, and no referrer path", () => {
		captureAttribution(
			visit(AD_URL, "https://l.facebook.com/l.php?u=secret"),
			NOW,
		);
		const text = JSON.stringify(stored());
		expect(text).not.toContain("?");
		expect(text).not.toContain("gclid");
		expect(text).not.toContain("l.php");
	});

	it("replaces only the last touch on a second tagged visit", () => {
		captureAttribution(visit(AD_URL, "https://l.facebook.com/"), NOW);
		const later = daysLater(3);
		captureAttribution(
			visit("/blog/a-post?utm_source=newsletter&utm_medium=email"),
			later,
		);
		expect(readAttribution(later)).toEqual({
			first: AD_TOUCH,
			last: {
				utm_source: "newsletter",
				utm_medium: "email",
				landing_path: "/blog/a-post",
				at: later.toISOString(),
			},
		});
	});

	it("records nothing for a visit without a tag, and keeps what it had", () => {
		captureAttribution(visit("/pricing?ref=y&gclid=z"), NOW);
		expect(stored()).toBeNull();
		captureAttribution(visit(AD_URL, "https://l.facebook.com/"), NOW);
		captureAttribution(visit("/features"), daysLater(1));
		expect(readAttribution(daysLater(1))).toEqual({
			first: AD_TOUCH,
			last: AD_TOUCH,
		});
	});

	it("records a click id alone", () => {
		captureAttribution(visit("/?fbclid=IwAR0abc"), NOW);
		expect(readAttribution(NOW)?.last).toEqual({
			fbclid: "IwAR0abc",
			landing_path: "/",
			at: NOW.toISOString(),
		});
	});

	it("leaves out a referrer on our own host, and one that is not a URL", () => {
		captureAttribution(
			visit("/?utm_source=x", "https://tenantflow.app/pricing"),
			NOW,
		);
		expect(readAttribution(NOW)?.last).not.toHaveProperty("referrer_host");
		window.localStorage.clear();
		captureAttribution(visit("/?utm_source=x", "not a url"), NOW);
		expect(readAttribution(NOW)?.last).not.toHaveProperty("referrer_host");
	});

	it("keeps a record for 90 days and drops it on the 91st", () => {
		captureAttribution(visit(AD_URL, "https://l.facebook.com/"), NOW);
		expect(readAttribution(daysLater(90))).toEqual({
			first: AD_TOUCH,
			last: AD_TOUCH,
		});
		expect(readAttribution(daysLater(91))).toBeNull();
		expect(stored()).toBeNull();
	});

	it("starts a new first touch once the old one has expired", () => {
		captureAttribution(visit(AD_URL, "https://l.facebook.com/"), NOW);
		const later = daysLater(91);
		captureAttribution(visit("/?utm_source=newsletter"), later);
		const fresh = {
			utm_source: "newsletter",
			landing_path: "/",
			at: later.toISOString(),
		};
		expect(readAttribution(later)).toEqual({ first: fresh, last: fresh });
	});

	it("lets an unexpired last touch stand in for an expired first", () => {
		captureAttribution(visit(AD_URL, "https://l.facebook.com/"), NOW);
		captureAttribution(visit("/?utm_source=newsletter"), daysLater(60));
		const last = {
			utm_source: "newsletter",
			landing_path: "/",
			at: daysLater(60).toISOString(),
		};
		expect(readAttribution(daysLater(100))).toEqual({ first: last, last });
	});

	it.each(["/sign/tok_abc123", "/apply/tok_abc123", "/sign", "/apply/"])(
		"never captures on the token page %s",
		(path) => {
			captureAttribution(
				visit(`${path}?utm_source=facebook&fbclid=IwAR0abc`),
				NOW,
			);
			expect(stored()).toBeNull();
		},
	);

	it("still captures on a page whose name only starts like a token page", () => {
		captureAttribution(visit("/signup-guide?utm_source=facebook"), NOW);
		expect(readAttribution(NOW)?.last.landing_path).toBe("/signup-guide");
	});

	it("trims every value and caps it: 200 characters, 500 for the click id", () => {
		const long = "x".repeat(900);
		captureAttribution(
			visit(
				`/${"p".repeat(400)}?utm_source=%20%20facebook%20&utm_medium=%20&utm_campaign=${long}&utm_term=${long}&utm_content=${long}&fbclid=${long}`,
				`https://${"h".repeat(60)}.${"h".repeat(60)}.${"h".repeat(60)}.${"h".repeat(60)}.example.com/`,
			),
			NOW,
		);
		const last = readAttribution(NOW)?.last;
		expect(last?.utm_source).toBe("facebook");
		expect(last).not.toHaveProperty("utm_medium");
		expect(last?.utm_campaign).toHaveLength(200);
		expect(last?.utm_term).toHaveLength(200);
		expect(last?.utm_content).toHaveLength(200);
		expect(last?.fbclid).toHaveLength(500);
		expect(last?.landing_path).toHaveLength(200);
		expect(last?.referrer_host).toHaveLength(200);
	});

	it("caps again on read, so an edited record cannot grow the sign-up", () => {
		window.localStorage.setItem(
			ATTRIBUTION_STORAGE_KEY,
			JSON.stringify({
				first: {
					utm_source: "y".repeat(5000),
					fbclid: "z".repeat(5000),
					landing_path: "/sign/tok_abc123",
					at: NOW.toISOString(),
				},
				last: {
					utm_source: "y".repeat(5000),
					fbclid: "z".repeat(5000),
					landing_path: "/pricing?token=abc#frag",
					referrer_host: 7,
					extra: "dropped",
					at: NOW.toISOString(),
				},
			}),
		);
		const last = {
			utm_source: "y".repeat(200),
			fbclid: "z".repeat(500),
			landing_path: "/pricing",
			at: NOW.toISOString(),
		};
		// The edited first touch names a token page, so the last stands in.
		expect(readAttribution(NOW)).toEqual({ first: last, last });
	});

	it.each([
		["not JSON", "{"],
		["not an object", "7"],
		["no touches", "{}"],
		[
			"a touch with no tag",
			'{"last":{"landing_path":"/","at":"2026-12-21T15:00:00.000Z"}}',
		],
		["a touch with no date", '{"last":{"utm_source":"x","landing_path":"/"}}'],
		[
			"a touch dated next year",
			'{"last":{"utm_source":"x","landing_path":"/","at":"2027-12-21T15:00:00.000Z"}}',
		],
	])("reads %s as no attribution", (_name, raw) => {
		window.localStorage.setItem(ATTRIBUTION_STORAGE_KEY, raw);
		expect(readAttribution(NOW)).toBeNull();
	});

	it("does not throw when storage throws, reading or writing", () => {
		vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
			throw new DOMException("blocked", "SecurityError");
		});
		vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
			throw new DOMException("full", "QuotaExceededError");
		});
		vi.spyOn(Storage.prototype, "removeItem").mockImplementation(() => {
			throw new DOMException("blocked", "SecurityError");
		});
		expect(() => captureAttribution(visit(AD_URL), NOW)).not.toThrow();
		expect(readAttribution(NOW)).toBeNull();
	});

	it("does not throw when only the write is refused", () => {
		const setItem = vi
			.spyOn(Storage.prototype, "setItem")
			.mockImplementation(() => {
				throw new DOMException("full", "QuotaExceededError");
			});
		expect(() => captureAttribution(visit(AD_URL), NOW)).not.toThrow();
		expect(setItem).toHaveBeenCalledTimes(1);
		expect(readAttribution(NOW)).toBeNull();
	});

	it("keeps nothing for a visitor in Europe until a yes, and nothing after a no", () => {
		document.cookie = "tf-ad-region=opt-in; Path=/";
		try {
			expect(captureAttribution(visit(AD_URL), NOW)).toBe(false);
			expect(stored()).toBeNull();

			window.localStorage.setItem("tf-ad-consent", "granted");
			expect(captureAttribution(visit(AD_URL), NOW)).toBe(true);
			expect(readAttribution(NOW)?.last.utm_campaign).toBe("Launch");

			window.localStorage.setItem("tf-ad-consent", "denied");
			expect(readAttribution(NOW)).toBeNull();
			expect(stored()).toBeNull();
		} finally {
			document.cookie = "tf-ad-region=; Max-Age=0; Path=/";
		}
	});

	it("keeps the record elsewhere, whatever the visitor chose about Meta", () => {
		window.localStorage.setItem("tf-ad-consent", "denied");
		expect(captureAttribution(visit(AD_URL), NOW)).toBe(true);
		expect(readAttribution(NOW)).not.toBeNull();
	});
});
