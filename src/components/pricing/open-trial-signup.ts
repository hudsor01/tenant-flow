"use client";

import { createContext, useContext } from "react";
import { DiagnosticError } from "#lib/diagnostic-error";

/** Opens the page's sign-up form; null outside a `TrialSignupProvider`. */
export const OpenTrialSignup = createContext<(() => void) | null>(null);

/** How a button opens the page's sign-up form. */
export function useOpenTrialSignup(): () => void {
	const openTrialSignup = useContext(OpenTrialSignup);
	if (!openTrialSignup) {
		throw new DiagnosticError(
			"useOpenTrialSignup needs a TrialSignupProvider above it",
		);
	}
	return openTrialSignup;
}
