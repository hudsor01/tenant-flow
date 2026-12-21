/**
 * Whether this visitor allows advertising measurement (pre-campaign fix list
 * P0-1). The model is US opt-out: allowed unless the browser sends Global
 * Privacy Control or the visitor turned it off under Your Privacy Choices
 * (`#components/analytics/privacy-choices-dialog`).
 *
 * The choice is kept in localStorage, not a store: sign-out resets the app's
 * stores (`reset-all-stores.ts`) and must not undo it, so it lasts until the
 * visitor clears this site's data. Where storage cannot be read, nothing is
 * allowed: a browser that blocks site data cannot keep a "no" either.
 *
 * No Meta specifics live here; `#lib/analytics/meta-pixel` asks these
 * questions and applies a change to the pixel and its cookies.
 */

declare global {
	interface Navigator {
		/** Global Privacy Control (https://privacycg.github.io/gpc-spec/); absent where unsupported. */
		globalPrivacyControl?: boolean;
	}
}

/** The localStorage key of the visitor's choice: "denied" or "granted". */
const AD_CHOICE_KEY = "tf-ad-consent";

/** Whether the browser sends Global Privacy Control, which turns measurement off whatever was chosen. */
export function globalPrivacyControlOn(): boolean {
	return (
		typeof navigator !== "undefined" && navigator.globalPrivacyControl === true
	);
}

/** Whether advertising measurement may run for this visitor now. */
export function adTrackingAllowed(): boolean {
	if (globalPrivacyControlOn()) return false;
	try {
		return window.localStorage.getItem(AD_CHOICE_KEY) !== "denied";
	} catch {
		return false;
	}
}

/**
 * Whether a `storage` event, which a browser fires in its other documents,
 * may have changed the visitor's choice: another tab stored it, or cleared
 * this site's storage (a null key).
 */
export function isAdChoiceChange(event: StorageEvent): boolean {
	return event.key === null || event.key === AD_CHOICE_KEY;
}

/** Keeps the visitor's choice; false when the browser refused to store it. */
export function storeAdChoice(allowed: boolean): boolean {
	try {
		window.localStorage.setItem(AD_CHOICE_KEY, allowed ? "granted" : "denied");
		return true;
	} catch {
		return false;
	}
}
