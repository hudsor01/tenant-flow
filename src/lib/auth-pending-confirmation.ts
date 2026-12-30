/**
 * The sign-up in this tab that is waiting to be confirmed, handed from the
 * sign-up dialog to /auth/confirm-email: its address, and its account id, which
 * that page asks the server about. Kept in sessionStorage, not in the page's
 * address, so neither reaches a log, history entry or referrer.
 */
const PENDING_EMAIL_KEY = "tf-pending-confirmation-email";
const PENDING_USER_KEY = "tf-pending-confirmation-user";

const listeners = new Set<() => void>();

export function storePendingConfirmationEmail(
	email: string,
	userId?: string,
): void {
	try {
		window.sessionStorage.setItem(PENDING_EMAIL_KEY, email);
		if (userId) window.sessionStorage.setItem(PENDING_USER_KEY, userId);
		else window.sessionStorage.removeItem(PENDING_USER_KEY);
	} catch {
		// Storage is refused: the page asks for the address instead.
	}
	for (const listener of listeners) listener();
}

/** For `useSyncExternalStore`: the page can sign up again while it is open. */
export function subscribeToPendingConfirmation(
	listener: () => void,
): () => void {
	listeners.add(listener);
	return () => {
		listeners.delete(listener);
	};
}

function read(key: string): string | null {
	try {
		return window.sessionStorage.getItem(key);
	} catch {
		return null;
	}
}

export const readPendingConfirmationEmail = (): string | null =>
	read(PENDING_EMAIL_KEY);

export const readPendingConfirmationUserId = (): string | null =>
	read(PENDING_USER_KEY);
