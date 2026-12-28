"use client";

import { useEffect } from "react";
import { createLogger } from "#lib/frontend-logger";
import { PRIVACY_VERSION, TERMS_VERSION } from "#lib/legal/versions";
import { createClient } from "#lib/supabase/client";
import { getCachedUser } from "#lib/supabase/get-cached-user";

const logger = createLogger({ component: "LegalAcceptanceClaim" });

/** The account whose acceptance this browser has had answered. */
const RECORDED_KEY = "tf-legal-recorded";
const DAY_MS = 24 * 60 * 60 * 1000;

async function claimAcceptance(): Promise<void> {
	const user = await getCachedUser();
	if (!user || Date.now() - Date.parse(user.created_at) > DAY_MS) return;
	try {
		if (window.localStorage.getItem(RECORDED_KEY) === user.id) return;
	} catch {
		// Storage is unreadable: ask, and the database saves one row at most.
	}
	const { error } = await createClient().rpc("claim_legal_acceptance", {
		p_terms: TERMS_VERSION,
		p_privacy: PRIVACY_VERSION,
	});
	if (error) {
		logger.warn("Legal acceptance claim failed", {
			action: "claim_legal_acceptance",
			metadata: { code: error.code },
		});
		return;
	}
	try {
		window.localStorage.setItem(RECORDED_KEY, user.id);
	} catch {
		// The next page load asks again, which adds nothing.
	}
}

/**
 * Saves which Terms and Privacy Policy versions a Google sign-up accepted
 * (LEGAL-01). An email sign-up sends them with the form, so its claim adds
 * nothing. A failed claim is asked again on the next page load, for the
 * account's first day. Mounted once, in `AppShell`. Renders nothing.
 */
export function LegalAcceptanceClaim() {
	useEffect(() => {
		claimAcceptance().catch(() => undefined);
	}, []);
	return null;
}
