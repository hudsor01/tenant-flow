/**
 * The address a sign-up in this tab is waiting to confirm, handed from the
 * sign-up dialog to /auth/confirm-email. Kept in sessionStorage, not in the
 * page's address, so it reaches no log, history entry or referrer.
 */
const PENDING_CONFIRMATION_KEY = "tf-pending-confirmation-email";

export function storePendingConfirmationEmail(email: string): void {
	try {
		window.sessionStorage.setItem(PENDING_CONFIRMATION_KEY, email);
	} catch {
		// Storage is refused: the page asks for the address instead.
	}
}

export function readPendingConfirmationEmail(): string | null {
	try {
		return window.sessionStorage.getItem(PENDING_CONFIRMATION_KEY);
	} catch {
		return null;
	}
}
