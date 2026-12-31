/**
 * Subscription Query Keys & Options
 * Extracted from billing-keys.ts for the 300-line file size rule.
 *
 * Contains:
 * - subscriptionStatusKey: cache key for SaaS subscription status
 * - subscriptionStatusQuery: SaaS subscription status check
 *
 * Note: Legacy rent-subscription factories (tenants paying rent via Stripe
 * subscriptions on leases) were removed with the landlord-only refactor —
 * the leases.stripe_subscription_* columns are gone.
 */

import { queryOptions } from "@tanstack/react-query";
import { createLogger } from "#lib/frontend-logger";
import { handlePostgrestError } from "#lib/postgrest-error-handler";
import { createClient } from "#lib/supabase/client";
import { getCachedUser } from "#lib/supabase/get-cached-user";
import type { SubscriptionStatusResponse } from "#types/api-contracts";

const logger = createLogger({ component: "SubscriptionKeys" });

// The real writer set (see SubscriptionStatusResponse in api-contracts.ts):
// Stripe webhooks write Stripe's spellings; `expire_trials()` writes 'expired';
// `move_ended_plan_to_free` turns an ended status into 'free'.
const KNOWN_SUBSCRIPTION_STATUSES = new Set<string>([
	"active",
	"trialing",
	"canceled",
	"past_due",
	"unpaid",
	"incomplete",
	"incomplete_expired",
	"paused",
	"expired",
	"free",
]);

// Validated mapper at the PostgREST/RPC boundary (CLAUDE.md mapper rule):
// never launder an unvalidated DB/RPC string into the status union via `as`.
// Anything outside the known set fails to the "No Subscription" state rather
// than fabricating a status the UI can't handle.
export function mapSubscriptionStatus(
	raw: unknown,
): SubscriptionStatusResponse["subscriptionStatus"] {
	if (raw === null || raw === undefined) return null;
	if (typeof raw === "string" && KNOWN_SUBSCRIPTION_STATUSES.has(raw)) {
		return raw as SubscriptionStatusResponse["subscriptionStatus"];
	}
	logger.warn("Unknown subscription status; treating as no subscription", {
		status: raw,
	});
	return null;
}

/** The caller's users columns the status is read from. */
const SUBSCRIPTION_STATUS_COLUMNS =
	"stripe_customer_id, trial_ends_at, subscription_status, subscription_plan, subscription_current_period_end, subscription_cancel_at_period_end";

interface SubscriptionStatusRow {
	stripe_customer_id: string | null;
	trial_ends_at: string | null;
	subscription_status: string | null;
	subscription_plan: string | null;
	subscription_current_period_end: string | null;
	subscription_cancel_at_period_end: boolean | null;
}

/**
 * The response for the caller's users row. The plan, period end and
 * cancel flag describe a Stripe subscription, so they are read only once a
 * Stripe customer exists (as the RPC this replaced was only called then);
 * without one the status is the DB-managed trial's or none. On Free they are
 * the ended subscription's leftovers, which the webhook keeps.
 */
function mapSubscriptionStatusRow(
	row: SubscriptionStatusRow | null,
): SubscriptionStatusResponse {
	const stripeCustomerId = row?.stripe_customer_id ?? null;
	const subscriptionStatus = mapSubscriptionStatus(row?.subscription_status);
	const hasPlan = stripeCustomerId !== null && subscriptionStatus !== "free";
	return {
		subscriptionStatus,
		stripeCustomerId,
		stripePriceId: hasPlan ? (row?.subscription_plan ?? null) : null,
		currentPeriodEnd: hasPlan
			? (row?.subscription_current_period_end ?? null)
			: null,
		cancelAtPeriodEnd: hasPlan
			? (row?.subscription_cancel_at_period_end ?? false)
			: false,
		trialEndsAt: row?.trial_ends_at ?? null,
	};
}

/**
 * Subscription status key lives here (colocated with its query factory).
 * Exported so mutation hooks (cancel/reactivate) can write/invalidate the same cache entry.
 */
export const subscriptionStatusKey = [
	"billing",
	"subscription-status",
] as const;

export const subscriptionStatusQuery = {
	subscriptionStatus: (options?: { enabled?: boolean }) =>
		queryOptions({
			queryKey: subscriptionStatusKey,
			queryFn: async (): Promise<SubscriptionStatusResponse> => {
				const supabase = createClient();
				const user = await getCachedUser();
				if (!user) {
					logger.warn("Subscription status check: no user");
					throw new Error("Not authenticated");
				}

				// One read of the caller's own row (QA 2026-11-28 API-01). The
				// get_subscription_status RPC this used to call next re-read the
				// same row's subscription_* columns (the canonical subscription
				// state the webhooks write), so every load cost two round trips.
				const { data: row, error } = await supabase
					.from("users")
					.select(SUBSCRIPTION_STATUS_COLUMNS)
					.eq("id", user.id)
					.single();

				if (error) handlePostgrestError(error, "users");

				return mapSubscriptionStatusRow(row);
			},
			staleTime: 5 * 60 * 1000,
			gcTime: 10 * 60 * 1000,
			enabled: options?.enabled ?? true,
		}),
};
