/**
 * The owner email gate's pure decisions (66.5-03, D-14).
 *
 * A dependency-free leaf, like `tier-gate-decision.ts`: no import statement
 * and no runtime global, so `__tests__/owner-email-gate-decision.test.ts`
 * imports and runs it under Vitest. `owner-email-gate.ts`, which reads the
 * suppression tables and captures errors through Sentry, cannot be imported
 * from Node. Do not add an import here.
 *
 * Every owner notification email (lease reminders, late-rent alerts,
 * key dates, maintenance) passes one gate; maintenance and the monthly
 * summary skip the tier, since every plan gets them. Its two in-memory layers live here: the tier (an admitted status
 * AND an entitled plan) and the per-owner settings row (the global email
 * switch AND the category's own column). The category is the settings column
 * name, so muting one category never mutes another.
 */

/** The owner email categories; each is also its `notification_settings` column. */
export const OWNER_EMAIL_CATEGORIES = [
	"leases",
	"rent_late",
	"maintenance",
	"key_dates",
	"monthly_summary",
] as const;

export type OwnerEmailCategory = (typeof OWNER_EMAIL_CATEGORIES)[number];

/**
 * Subscription statuses the email tier admits. Mirrors the ACTIVE_SUB_STATUSES
 * set inlined in tier-gate.ts: a batch drain reuses the entitled plan list but
 * must NOT call the per-request tier-gate helper, which needs a request and
 * writes a gate_events row.
 */
const EMAIL_ACTIVE_SUB_STATUSES: ReadonlySet<string> = new Set([
	"active",
	"trialing",
]);

/** Tier layer: an admitted subscription status AND an entitled plan (D-02). */
export function isEmailEntitled(
	status: string | null,
	plan: string | null,
	entitledPlans: ReadonlySet<string>,
): boolean {
	return (
		EMAIL_ACTIVE_SUB_STATUSES.has(status ?? "") &&
		entitledPlans.has(plan ?? "")
	);
}

/** The `notification_settings` columns the gate reads. */
export interface OwnerEmailSettingsRow {
	email: boolean;
	leases: boolean;
	rent_late: boolean;
	maintenance: boolean;
	key_dates: boolean;
	monthly_summary: boolean;
}

/**
 * Settings layer: an absent row means the defaults, which send. Otherwise the
 * global email switch and the category's own column must both be on.
 */
export function settingsAllowEmail(
	row: Partial<OwnerEmailSettingsRow> | null,
	category: OwnerEmailCategory,
): boolean {
	if (row === null) return true;
	if (row.email === false) return false;
	if (row[category] === false) return false;
	return true;
}
