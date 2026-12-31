"use client";

import { createContext, useContext } from "react";

/** Opens the page's sign-up form; null on a page that holds none. */
export const OpenTrialSignup = createContext<(() => void) | null>(null);

/**
 * For the site menu, which shows on every marketing page: it opens the form
 * where there is one and links to the plans where there is not.
 */
export function useOpenTrialSignup(): (() => void) | null {
	return useContext(OpenTrialSignup);
}
