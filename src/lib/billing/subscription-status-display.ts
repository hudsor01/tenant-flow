/**
 * How a subscription status reads in the app (Settings > Billing's badge, the
 * profile's plan status). One map so the two never disagree (QA 2026-11-28 B-01:
 * the profile said "Account Status: Active" while Billing said "Trial Expired").
 */

export interface SubscriptionStatusVariant {
	label: string;
	className: string;
}

const SUBSCRIPTION_STATUS_VARIANTS = {
	active: {
		label: "Active",
		className: "bg-success/10 text-success-text",
	},
	free: {
		label: "Free",
		className: "bg-success/10 text-success-text",
	},
	trialing: {
		label: "Trial",
		className: "bg-info/10 text-info-text",
	},
	past_due: {
		label: "Past Due",
		className: "bg-warning/10 text-warning-text",
	},
	unpaid: {
		label: "Unpaid",
		className: "bg-warning/10 text-warning-text",
	},
	canceled: {
		label: "Canceled",
		className: "bg-destructive/10 text-destructive-text",
	},
	incomplete: {
		label: "Incomplete",
		className: "bg-muted text-muted-foreground",
	},
	incomplete_expired: {
		label: "Expired",
		className: "bg-destructive/10 text-destructive-text",
	},
	paused: { label: "Paused", className: "bg-muted text-muted-foreground" },
	// Written by `expire_trials()` when a DB-managed trial lapses — the cohort
	// that most needs the resubscribe treatment (BILL-11).
	expired: {
		label: "Trial Expired",
		className: "bg-destructive/10 text-destructive-text",
	},
} as const satisfies Record<string, SubscriptionStatusVariant>;

const NO_SUBSCRIPTION_VARIANT = {
	label: "No Subscription",
	className: "bg-muted text-muted-foreground",
} as const;

/**
 * The label and AA-safe pill colours for `users.subscription_status`, as the
 * Billing settings badge and the profile show it. Any status outside the known
 * set (or none) reads "No Subscription".
 */
export function getSubscriptionStatusVariant(
	status: string | null | undefined,
): SubscriptionStatusVariant {
	// Own keys only: `in` would also accept "toString" and return undefined.
	if (status && Object.hasOwn(SUBSCRIPTION_STATUS_VARIANTS, status)) {
		return SUBSCRIPTION_STATUS_VARIANTS[
			status as keyof typeof SUBSCRIPTION_STATUS_VARIANTS
		];
	}
	return NO_SUBSCRIPTION_VARIANT;
}
