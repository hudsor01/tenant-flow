/**
 * @vitest-environment jsdom
 *
 * Visitors from the EEA, the UK and Switzerland are asked before ad
 * measurement runs (LEGAL-02).
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	adTrackingAllowed,
	closeAdNotice,
	pendingAdNotice,
	storeAdChoice,
} from "#lib/analytics/ad-consent";
import { adOptInRequired, isOptInCountry } from "#lib/analytics/ad-region";

function inZone(timeZone: string) {
	const options = new Intl.DateTimeFormat().resolvedOptions();
	vi.spyOn(Intl.DateTimeFormat.prototype, "resolvedOptions").mockReturnValue({
		...options,
		timeZone,
	});
}

describe("where a visitor is asked first", () => {
	beforeEach(() => {
		window.localStorage.clear();
		inZone("America/Chicago");
	});
	afterEach(() => {
		document.cookie = "tf-ad-region=; Max-Age=0; Path=/";
		Reflect.deleteProperty(navigator, "globalPrivacyControl");
		vi.restoreAllMocks();
	});

	it("knows the countries", () => {
		for (const code of ["DE", "fr", "IE", "NO", "GB", "CH", "RE"]) {
			expect(isOptInCountry(code), code).toBe(true);
		}
		for (const code of ["US", "CA", "AU", "", null]) {
			expect(isOptInCountry(code), String(code)).toBe(false);
		}
	});

	it("goes by the proxy's cookie or the device's time zone", () => {
		expect(adOptInRequired()).toBe(false);
		document.cookie = "tf-ad-region=opt-in; Path=/";
		expect(adOptInRequired()).toBe(true);
		document.cookie = "tf-ad-region=; Max-Age=0; Path=/";
		inZone("Europe/Paris");
		expect(adOptInRequired()).toBe(true);
		inZone("Atlantic/Canary");
		expect(adOptInRequired()).toBe(true);
		inZone("Atlantic/Bermuda");
		expect(adOptInRequired()).toBe(false);
	});

	it("allows nothing in Europe until a yes, and asks until there is an answer", () => {
		inZone("Europe/Berlin");
		expect(adTrackingAllowed()).toBe(false);
		expect(pendingAdNotice()).toBe("ask");
		// Closing the US notice is not an answer.
		closeAdNotice();
		expect(adTrackingAllowed()).toBe(false);
		expect(pendingAdNotice()).toBe("ask");
		storeAdChoice(true);
		expect(adTrackingAllowed()).toBe(true);
		expect(pendingAdNotice()).toBeNull();
		storeAdChoice(false);
		expect(adTrackingAllowed()).toBe(false);
		expect(pendingAdNotice()).toBeNull();
	});

	it("tells US visitors once, and says nothing under Global Privacy Control", () => {
		expect(pendingAdNotice()).toBe("inform");
		Object.defineProperty(navigator, "globalPrivacyControl", {
			value: true,
			configurable: true,
		});
		expect(pendingAdNotice()).toBeNull();
		Reflect.deleteProperty(navigator, "globalPrivacyControl");
		closeAdNotice();
		expect(pendingAdNotice()).toBeNull();
		expect(adTrackingAllowed()).toBe(true);
	});
});
