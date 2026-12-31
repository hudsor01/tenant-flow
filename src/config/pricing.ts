/**
 * Simple pricing configuration for TenantFlow subscription system
 */

// Simple types
export type StripePriceId = `price_${string}`;
export type PlanId = "trial" | "free" | "starter" | "growth" | "max";

/**
 * Single source of truth for the Max plan's displayed price. Rendered in the
 * pricing comparison table (`pricing-comparison-table.tsx`). Other surfaces
 * (`page.tsx` metadata description + JSON-LD product) hardcode the same number
 * because they are static strings, not React renders.
 *
 * Originally introduced as the Phase 1 (CRIT-03) "Custom" placeholder when the
 * Max tier had no published price. Phase 5 set the live value to $149 and
 * removed all "Custom pricing, contact sales" strings.
 */
export const MAX_PUBLIC_PRICE_DISPLAY = "$149" as const;

/**
 * What a feature line's limit or level applies to: properties, units, tenant
 * records, lease e-signs a month, document storage, the support level, or
 * the trial's length.
 */
export type PlanDimension =
	| "properties"
	| "units"
	| "tenants"
	| "esign"
	| "storage"
	| "support"
	| "trial";

/** One line of a plan's feature list. */
export interface PlanFeatureLine {
	readonly name: string;
	/**
	 * Set on a line that states a limit or level: the dimensions it covers.
	 * Max's "Unlimited properties, units, and lease e-signs" covers properties,
	 * units and esign. A higher tier's line replaces every lower tier's line
	 * that shares a dimension with it, so a plan's full feature set (the
	 * upgrade dialog's `includedFeatures`) states each limit once, at the
	 * plan's own level.
	 */
	readonly dims?: readonly PlanDimension[];
}

// Trial configuration interface
export interface TrialConfig {
	readonly trialPeriodDays?: number;
	readonly collectPaymentMethod?: boolean;
	readonly trialEndBehavior?: "cancel" | "pause" | "require_payment";
}

// Main pricing configuration interface
export interface PricingConfig {
	readonly id: string;
	readonly planId: PlanId;
	readonly name: string;
	readonly description: string;
	/**
	 * Short audience-targeting tagline for the social-proof badge on the
	 * featured pricing card (PR #725 cycle-1 review). Distinct from
	 * `description` (which is the longer subtitle next to the plan name)
	 * so the same string isn't echoed twice above the fold.
	 */
	readonly audienceTagline: string;
	readonly price: {
		readonly monthly: number;
		readonly annual: number;
	};
	readonly stripePriceIds: {
		readonly monthly: StripePriceId | null;
		readonly annual: StripePriceId | null;
	};
	readonly limits: {
		readonly properties: number;
		readonly units: number;
		/** Document storage in GB; -1 is unlimited. */
		readonly storage: number;
		/** Lease e-signature requests a month: 0 is none, -1 is unlimited. */
		readonly leaseESignsPerMonth: number;
	};
	readonly features: readonly PlanFeatureLine[];
	/** Optional "Everything in <lower tier>, plus:" lead-in rendered above the
	 *  feature list so higher tiers read as an additive progression. */
	readonly includesPrevious?: string;
	readonly support: string;
	readonly trial: boolean | TrialConfig;
}

// Simple pricing plans configuration - Updated with correct Stripe data
export const PRICING_PLANS: Record<string, PricingConfig> = {
	FREETRIAL: {
		id: "FREETRIAL",
		planId: "trial",
		name: "Free Trial",
		description:
			"Try TenantFlow free for 14 days, with up to 10 properties and 25 units",
		audienceTagline: "14-day free trial",
		price: {
			monthly: 0,
			annual: 0,
		},
		stripePriceIds: {
			monthly: "price_1RgguDP3WCR53Sdo1lJmjlD5" as StripePriceId,
			annual: null,
		},
		limits: {
			properties: 10,
			units: 25,
			storage: 1,
			leaseESignsPerMonth: 0,
		},
		// No e-sign and no renewal or late-rent emails here: a trial with no plan
		// chosen has no subscription_plan; e-sign needs a chosen plan, the
		// emails need Growth or Max.
		features: [
			{ name: "Up to 10 properties", dims: ["properties"] },
			{ name: "Up to 25 units", dims: ["units"] },
			{ name: "Maintenance tracking" },
			{ name: "Tenant records" },
			{ name: "Rent tracking with a monthly rent roll" },
			{ name: "In-app late-rent alerts" },
			{ name: "Bank statement import" },
			{ name: "Security deposit records" },
			{ name: "Expenses and financial reports" },
			{ name: "Rental applications by link" },
			{ name: "1GB document storage", dims: ["storage"] },
			{ name: "Email support", dims: ["support"] },
			{ name: "14-day trial period", dims: ["trial"] },
		],
		support: "Email",
		trial: {
			trialPeriodDays: 14,
			collectPaymentMethod: false,
			trialEndBehavior: "cancel",
		},
	},
	// Where an owner lands when a trial or a paid plan ends and the account is
	// this size (`move_ended_plan_to_free` in the database); nobody buys it, so
	// it has no price ids. No plan is chosen, so no e-sign and none of the
	// Growth and Max emails or PDFs.
	FREE: {
		id: "FREE",
		planId: "free",
		name: "Free",
		description: "For landlords with up to 3 properties and 3 units",
		audienceTagline: "For 1–3 rentals",
		price: {
			monthly: 0,
			annual: 0,
		},
		stripePriceIds: {
			monthly: null,
			annual: null,
		},
		limits: {
			properties: 3,
			units: 3,
			storage: 1,
			leaseESignsPerMonth: 0,
		},
		features: [
			{ name: "Up to 3 properties", dims: ["properties"] },
			{ name: "Up to 3 units", dims: ["units"] },
			{ name: "Maintenance tracking" },
			{ name: "Tenant records" },
			{ name: "Rent tracking with a monthly rent roll" },
			{ name: "In-app late-rent alerts" },
			{ name: "Bank statement import" },
			{ name: "Security deposit records" },
			{ name: "Expenses and financial reports" },
			{ name: "Rental applications by link" },
			{ name: "1GB document storage", dims: ["storage"] },
			{ name: "Email support", dims: ["support"] },
		],
		support: "Email",
		trial: false,
	},
	STARTER: {
		id: "STARTER",
		planId: "starter",
		name: "Starter",
		description: "Ideal for landlords with 1–10 rentals",
		audienceTagline: "Built for portfolios of 1–10 rentals",
		price: {
			monthly: 15,
			annual: 144,
		},
		stripePriceIds: {
			monthly: "price_1UrpahP3WCR53SdoLF4KEzF2" as StripePriceId,
			annual: "price_1UrpaiP3WCR53SdoHN8pF03O" as StripePriceId,
		},
		limits: {
			properties: 10,
			units: 25,
			storage: 10,
			leaseESignsPerMonth: 5,
		},
		// The rent ledger, the rent roll and the in-app late-rent alert check no
		// plan, so every plan has them; Growth and Max inherit these lines.
		features: [
			{ name: "Up to 10 properties", dims: ["properties"] },
			{ name: "Up to 25 units", dims: ["units"] },
			{ name: "5 lease e-signs per month", dims: ["esign"] },
			{ name: "Unlimited tenant records", dims: ["tenants"] },
			{ name: "Rent tracking with a monthly rent roll" },
			{ name: "In-app late-rent alerts" },
			{ name: "Bank statement import" },
			{ name: "Security deposit records" },
			{ name: "Expenses and financial reports" },
			{ name: "Rental applications by link" },
			{ name: "Document vault with global search" },
			{ name: "Maintenance tracking" },
			{ name: "Lease template builder with PDF download" },
			{ name: "10GB document storage", dims: ["storage"] },
			{ name: "Email support", dims: ["support"] },
		],
		support: "Email",
		trial: false,
	},
	GROWTH: {
		id: "GROWTH",
		planId: "growth",
		name: "Growth",
		description:
			"For growing portfolios that need more room and year-end tax exports",
		audienceTagline: "Built for portfolios of 11–20 rentals",
		price: {
			monthly: 49,
			annual: 490,
		},
		stripePriceIds: {
			monthly: "price_1TVTaIP3WCR53SdoqnUe1Inv" as StripePriceId,
			annual: "price_1TVTaMP3WCR53SdoN4kufrVn" as StripePriceId,
		},
		limits: {
			properties: 20,
			units: 100,
			storage: 50,
			leaseESignsPerMonth: 25,
		},
		includesPrevious: "Everything in Starter, plus:",
		features: [
			{ name: "20 properties and 100 units", dims: ["properties", "units"] },
			{ name: "25 lease e-signs per month", dims: ["esign"] },
			// Both emails go to the owner through one gate (owner-email-gate.ts:
			// Growth or Max, active or trialing); the in-app renewal and
			// key date reminders and late-rent alert reach every plan.
			{ name: "Renewal, key date and late-rent reminders by email" },
			{ name: "Late rent notices emailed to your tenants" },
			{ name: "Year-end and tax-document PDF exports" },
			{ name: "50GB document storage", dims: ["storage"] },
			{ name: "Priority email support", dims: ["support"] },
		],
		support: "Priority email",
		trial: false,
	},
	TENANTFLOW_MAX: {
		id: "TENANTFLOW_MAX",
		planId: "max",
		name: "Max",
		description:
			"For landlords with 21+ rentals — unlimited properties, units, and e-signs",
		audienceTagline: "Built for portfolios of 21+ rentals",
		price: {
			monthly: 149,
			annual: 1490,
		},
		stripePriceIds: {
			monthly: "price_1TVTaQP3WCR53Sdo22VAYfhp" as StripePriceId,
			annual: "price_1TVTaUP3WCR53Sdo5mnmSAmF" as StripePriceId,
		},
		limits: {
			properties: -1,
			units: -1,
			storage: -1,
			leaseESignsPerMonth: -1,
		},
		includesPrevious: "Everything in Growth, plus:",
		// No support line: Max's support is Growth's (no code routes support by
		// plan), so Max carries "Priority email support" through its lead-in.
		features: [
			{
				name: "Unlimited properties, units, and lease e-signs",
				dims: ["properties", "units", "esign"],
			},
			{ name: "Unlimited document storage", dims: ["storage"] },
		],
		support: "Priority email",
		trial: false,
	},
};

export function getPricingPlan(planId: PlanId): PricingConfig | undefined {
	return Object.values(PRICING_PLANS).find((plan) => plan.planId === planId);
}

export function getAllPricingPlans(): PricingConfig[] {
	return Object.values(PRICING_PLANS);
}

/** The plans checkout sells: not the trial, and not Free. */
export function getPaidPricingPlans(): PricingConfig[] {
	return getAllPricingPlans().filter((plan) => plan.price.monthly > 0);
}

// Resolve a plan from the `subscription_plan` column. The Stripe webhook
// handlers write `subscription_plan: tier ?? planLookup ?? priceId`, so the
// stored value can be a tier slug ("max", "growth", "starter", "trial"), a
// Stripe price_id ("price_1TVT..."), or the raw price_id from Stripe — in
// roughly that order of preference. Match all three forms so the Billing UI
// never falls through to "No plan" just because the column happens to hold a
// slug instead of a price_id (battle-test Session 10/11 P1: a paid user
// with `subscription_plan = "max"` was mislabeled as "No plan" because the
// lookup only recognized price_ids).
export function findPlanByIdentifier(identifier: string | null): {
	plan: PricingConfig | null;
	period: "monthly" | "annual" | null;
} {
	if (!identifier) return { plan: null, period: null };
	for (const plan of getAllPricingPlans()) {
		if (plan.stripePriceIds.monthly === identifier) {
			return { plan, period: "monthly" };
		}
		if (plan.stripePriceIds.annual === identifier) {
			return { plan, period: "annual" };
		}
		// Tier-slug match. We don't know the period (slug doesn't encode
		// month vs annual); leave it null and let downstream code render
		// the plan name without a period qualifier.
		if (plan.planId === identifier) {
			return { plan, period: null };
		}
	}
	return { plan: null, period: null };
}

export interface UsageMetrics {
	properties: number;
	units: number;
	storage: number;
}

export function checkPlanLimits(
	usage: UsageMetrics,
	planId: PlanId,
): { exceeded: boolean; limits: string[] } {
	const plan = getPricingPlan(planId);
	if (!plan) {
		return { exceeded: false, limits: [] };
	}

	const limits: string[] = [];
	let exceeded = false;

	if (plan.limits.properties > 0 && usage.properties > plan.limits.properties) {
		limits.push(`Properties: ${usage.properties}/${plan.limits.properties}`);
		exceeded = true;
	}
	if (plan.limits.units > 0 && usage.units > plan.limits.units) {
		limits.push(`Units: ${usage.units}/${plan.limits.units}`);
		exceeded = true;
	}
	if (plan.limits.storage > 0 && usage.storage > plan.limits.storage) {
		limits.push(`Storage: ${usage.storage}GB/${plan.limits.storage}GB`);
		exceeded = true;
	}

	return { exceeded, limits };
}

export function getRecommendedUpgrade(
	usage: UsageMetrics,
	currentPlanId: PlanId,
): PlanId | null {
	const plans: PlanId[] = ["trial", "free", "starter", "growth", "max"];
	const currentIndex = plans.indexOf(currentPlanId);

	for (let i = currentIndex + 1; i < plans.length; i++) {
		const planId = plans[i];
		if (!planId) continue;

		const plan = getPricingPlan(planId);
		if (!plan) continue;

		const { exceeded } = checkPlanLimits(usage, planId);
		if (!exceeded) {
			return planId;
		}
	}

	return "max";
}

export function calculateAnnualSavings(price: PricingConfig["price"]): number {
	return price.monthly * 12 - price.annual;
}

export function getTrialConfig(config: PricingConfig): TrialConfig | null {
	if (typeof config.trial === "boolean") {
		return config.trial
			? {
					trialPeriodDays: 14,
					collectPaymentMethod: false,
					trialEndBehavior: "cancel",
				}
			: null;
	}
	return config.trial;
}

export function hasTrial(config: PricingConfig): boolean {
	return typeof config.trial === "boolean" ? config.trial : true;
}

export function getStripePriceId(
	planId: PlanId,
	period: "monthly" | "annual",
): StripePriceId | null {
	const plan = getPricingPlan(planId);
	if (!plan) return null;

	return period === "monthly"
		? plan.stripePriceIds.monthly
		: plan.stripePriceIds.annual;
}
