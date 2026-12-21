/**
 * @vitest-environment jsdom
 *
 * Advertising measurement is US opt-out (pre-campaign fix list P0-1): on by
 * default, off under Global Privacy Control, off after the visitor says no,
 * and off where the browser cannot keep a choice at all.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	adTrackingAllowed,
	globalPrivacyControlOn,
	storeAdChoice,
} from "#lib/analytics/ad-consent";

function setGpc(on: boolean) {
	Object.defineProperty(navigator, "globalPrivacyControl", {
		value: on,
		configurable: true,
	});
}

describe("ad consent", () => {
	beforeEach(() => window.localStorage.clear());

	afterEach(() => {
		Reflect.deleteProperty(navigator, "globalPrivacyControl");
		vi.restoreAllMocks();
	});

	it("allows measurement until the visitor says no", () => {
		expect(adTrackingAllowed()).toBe(true);
		expect(storeAdChoice(false)).toBe(true);
		expect(window.localStorage.getItem("tf-ad-consent")).toBe("denied");
		expect(adTrackingAllowed()).toBe(false);
		expect(storeAdChoice(true)).toBe(true);
		expect(window.localStorage.getItem("tf-ad-consent")).toBe("granted");
		expect(adTrackingAllowed()).toBe(true);
	});

	it("lets Global Privacy Control override a stored yes", () => {
		storeAdChoice(true);
		setGpc(true);
		expect(globalPrivacyControlOn()).toBe(true);
		expect(adTrackingAllowed()).toBe(false);
		setGpc(false);
		expect(globalPrivacyControlOn()).toBe(false);
		expect(adTrackingAllowed()).toBe(true);
	});

	it("allows nothing where storage cannot be read, and says when a choice was not kept", () => {
		vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
			throw new Error("blocked");
		});
		vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
			throw new Error("blocked");
		});
		expect(adTrackingAllowed()).toBe(false);
		expect(storeAdChoice(false)).toBe(false);
	});
});
