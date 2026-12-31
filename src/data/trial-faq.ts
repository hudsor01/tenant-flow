/**
 * What the 14-day free trial includes, in the words of the trial's own rules
 * (src/config/pricing.ts FREETRIAL: 10 properties, 25 units; stripe-checkout
 * carries the remaining days into a chosen plan when more than two remain).
 * Lease e-sign needs a chosen plan (any of them): a trial without one
 * can't send for signature (tier-gate), so no copy may say the trial
 * includes it. Shown on the home page and the pricing page.
 */
export const TRIAL_FAQ = {
	question: "What's included in the free trial?",
	answer:
		"14 days, with no credit card required. The trial covers up to 10 properties and 25 units. Pick a plan at checkout while more than two days remain and the rest of the trial runs on that plan's limits and features, including lease e-sign. Checkout takes a card and charges nothing until the trial ends. If you don't pick a plan, you're never charged, and an account with up to 3 properties and 3 units moves to the Free plan when the trial ends.",
} as const;
