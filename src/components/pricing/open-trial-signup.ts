"use client";

import { createContext, useContext } from "react";

/** Opens the page's sign-up form; null on a page that holds none. */
export const OpenTrialSignup = createContext<(() => void) | null>(null);

/** How the site menu opens the form: the page's own, or the one it brings. */
export function useOpenTrialSignup(): (() => void) | null {
	return useContext(OpenTrialSignup);
}
