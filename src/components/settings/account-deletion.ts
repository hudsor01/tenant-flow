import { callStripeCancelSubscription } from "#hooks/api/use-billing-mutations";
import { createClient } from "#lib/supabase/client";
import { getCachedUser } from "#lib/supabase/get-cached-user";

/** Statuses of a paid subscription that Stripe will not charge again. */
const ENDED = new Set(["canceled", "expired", "incomplete_expired", "free"]);

/**
 * Asks for the account's deletion, after stopping a paid plan from renewing:
 * the nightly job deletes the sign-in, and nobody may be charged for an
 * account they can no longer open. If the plan cannot be stopped, nothing is
 * requested. `anonymize_deleted_user` refuses while a plan is set to renew.
 */
export async function requestAccountDeletion(): Promise<void> {
	const supabase = createClient();
	const user = await getCachedUser();
	if (!user) throw new Error("Not authenticated");
	const { data, error: readError } = await supabase
		.from("users")
		.select(
			"subscription_id, subscription_status, subscription_cancel_at_period_end",
		)
		.eq("id", user.id)
		.single();
	if (readError) throw readError;
	if (
		data.subscription_id &&
		!data.subscription_cancel_at_period_end &&
		!ENDED.has(data.subscription_status ?? "")
	) {
		await callStripeCancelSubscription("cancel");
	}
	const { error } = await supabase.rpc("request_account_deletion");
	if (error) throw error;
}
