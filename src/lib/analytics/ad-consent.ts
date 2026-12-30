/**
 * Whether this visitor allows advertising measurement (pre-campaign fix list
 * P0-1). In the US the model is opt-out: allowed unless the browser sends
 * Global Privacy Control or the visitor turned it off under Your Privacy
 * Choices (`#components/analytics/privacy-choices-dialog`). In the EEA, the UK
 * and Switzerland it is opt-in: refused until the visitor accepts
 * (`#lib/analytics/ad-region`, LEGAL-02). `AdNotice`
 * (`#components/analytics/ad-notice`) tells the first and asks the second.
 *
 * The choice is kept in localStorage, not a store: sign-out resets the app's
 * stores (`reset-all-stores.ts`) and must not undo it, so it lasts until the
 * visitor clears this site's data. Where storage cannot be read, nothing is
 * allowed: a browser that blocks site data cannot keep a "no" either.
 *
 * No Meta specifics live here; `#lib/analytics/meta-pixel` asks these
 * questions and applies a change to the pixel and its cookies.
 */

import { adOptInRequired } from "#lib/analytics/ad-region";

declare global {
	interface Navigator {
		/** Global Privacy Control (https://privacycg.github.io/gpc-spec/); absent where unsupported. */
		globalPrivacyControl?: boolean;
	}
}

/** The localStorage key of the visitor's choice: "denied" or "granted". */
const AD_CHOICE_KEY = "tf-ad-consent";

/** The localStorage key saying this visitor closed the US notice. */
const AD_NOTICE_KEY = "tf-ad-notice";

/**
 * Fired on `window` when this document stores a choice or closes the notice.
 * A browser fires `storage` only in its other documents.
 */
export const AD_CHOICE_EVENT = "tf-ad-choice";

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
		const choice = window.localStorage.getItem(AD_CHOICE_KEY);
		return adOptInRequired() ? choice === "granted" : choice !== "denied";
	} catch {
		return false;
	}
}

/**
 * Whether this browser may keep our own campaign record and visit ID. In the
 * EEA, the UK and Switzerland they wait for the same yes as the pixel, since
 * the law there is about storing on the visitor's device, whoever reads it.
 * Elsewhere they are kept whatever the visitor chose about Meta.
 */
export function campaignStorageAllowed(): boolean {
	return !adOptInRequired() || adTrackingAllowed();
}

/**
 * What the page still has to say to this visitor: `ask` where measurement
 * waits for a yes, `inform` where it runs until a no, null once they have
 * answered or closed the notice, or where measurement cannot run at all
 * (Global Privacy Control, unreadable storage).
 */
export function pendingAdNotice(): "ask" | "inform" | null {
	if (globalPrivacyControlOn()) return null;
	try {
		if (window.localStorage.getItem(AD_CHOICE_KEY)) return null;
		if (adOptInRequired()) return "ask";
		return window.localStorage.getItem(AD_NOTICE_KEY) ? null : "inform";
	} catch {
		return null;
	}
}

/** Remembers that the visitor closed the US notice. It is not a "yes". */
export function closeAdNotice(): void {
	try {
		window.localStorage.setItem(AD_NOTICE_KEY, "closed");
	} catch {
		// The write was refused: the notice comes back on the next page load.
	}
	window.dispatchEvent(new Event(AD_CHOICE_EVENT));
}

/** Calls `listener` when the choice or the notice changes, in this tab or another. */
export function onAdNoticeChange(listener: () => void): () => void {
	window.addEventListener(AD_CHOICE_EVENT, listener);
	window.addEventListener("storage", listener);
	return () => {
		window.removeEventListener(AD_CHOICE_EVENT, listener);
		window.removeEventListener("storage", listener);
	};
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
		window.dispatchEvent(new Event(AD_CHOICE_EVENT));
		return true;
	} catch {
		return false;
	}
}
