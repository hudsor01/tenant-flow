"use client";

import { useEffect } from "react";
import { adTrackingAllowed, isAdChoiceChange } from "#lib/analytics/ad-consent";
import { createLogger } from "#lib/frontend-logger";
import { createClient } from "#lib/supabase/client";
import { getCachedUser } from "#lib/supabase/get-cached-user";

const logger = createLogger({ component: "AdChoiceSync" });

/**
 * Turns the account's saved yes to ad measurement into a no when this browser
 * refuses it. Our server reports a trial or a first payment to Meta from the
 * account's saved choice, weeks after sign-up and with no browser to ask, so a
 * later "no" has to reach the account. It never turns a no into a yes.
 */
async function saveRefusal(): Promise<void> {
	if (adTrackingAllowed()) return;
	const user = await getCachedUser();
	if (user?.user_metadata?.ad_measurement !== true) return;
	const { error } = await createClient().auth.updateUser({
		data: { ad_measurement: false },
	});
	if (error) {
		logger.warn("Ad measurement choice not saved", {
			action: "save_ad_refusal",
			metadata: { status: error.status },
		});
	}
}

/** Mounted once, in `AppShell`. Renders nothing. */
export function AdChoiceSync() {
	useEffect(() => {
		const save = () => {
			saveRefusal().catch(() => undefined);
		};
		const onStorage = (event: StorageEvent) => {
			if (isAdChoiceChange(event)) save();
		};
		save();
		window.addEventListener("storage", onStorage);
		return () => window.removeEventListener("storage", onStorage);
	}, []);
	return null;
}
