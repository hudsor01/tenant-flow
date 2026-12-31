"use client";

import { ArrowLeft, Settings } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import {
	type Plan,
	PlanCard,
	type PlanFeature,
} from "#components/billing/plan-card";
import { UpgradeDialog } from "#components/billing/upgrade-dialog";
import { Button } from "#components/ui/button";
import { Skeleton } from "#components/ui/skeleton";
import {
	getPaidPricingPlans,
	type PlanFeatureLine,
	type PricingConfig,
} from "#config/pricing";
import { useSubscriptionStatus } from "#hooks/api/use-billing";
import { handleMutationError } from "#lib/mutation-error-handler";
import { stripeRedirectUrl } from "#lib/safe-url";
import {
	createCheckoutSession,
	createCustomerPortalSession,
} from "#lib/stripe/stripe-client";
import { cn } from "#lib/utils";
import { formatCurrency } from "#lib/utils/currency";

const TIER_BY_PLAN_ID: Record<PricingConfig["planId"], number> = {
	trial: 0,
	free: 0,
	starter: 1,
	growth: 2,
	max: 3,
};

// Each line keeps its dimensions, which the upgrade dialog's full feature
// sets read.
function toPlanFeatures(features: readonly PlanFeatureLine[]): PlanFeature[] {
	return features.map((line) => ({ ...line, included: true }));
}

function toBillingPlan(config: PricingConfig): Plan {
	return {
		id: config.planId,
		name: config.name,
		description: config.description,
		price: config.price.monthly,
		priceId: config.stripePriceIds.monthly,
		tier: TIER_BY_PLAN_ID[config.planId],
		features: toPlanFeatures(config.features),
		...(config.includesPrevious && {
			includesPrevious: config.includesPrevious,
		}),
	};
}

// The trial and Free are DB-managed and deliberately excluded from
// ALLOWED_CHECKOUT_PRICE_IDS, so a card for either only produces a guaranteed
// "price_id not allowed" rejection (BILL-08). Every card carries an allowlisted
// price id.
const PLANS: Plan[] = getPaidPricingPlans().map(toBillingPlan);

// A live Stripe subscription still exists on the customer even in
// past_due/unpaid/paused/incomplete — it must be managed via the billing
// portal, never via a second checkout (which would mint a duplicate
// subscription and double-bill). Mirrors the server-side guard set in
// `stripe-checkout/index.ts` (BILL-05) — keep the two sets in lockstep.
const LIVE_SUBSCRIPTION_STATUSES = new Set([
	"active",
	"trialing",
	"past_due",
	"unpaid",
	"paused",
	"incomplete",
]);

export default function BillingPlansPage() {
	const [isLoading, setIsLoading] = useState(false);
	const [loadingPlanId, setLoadingPlanId] = useState<string | null>(null);
	const [dialogOpen, setDialogOpen] = useState(false);
	const [selectedPlan, setSelectedPlan] = useState<Plan | null>(null);
	const searchParams = useSearchParams();
	const source = searchParams?.get("source") ?? undefined;

	const { data: subscriptionStatus, isLoading: subscriptionLoading } =
		useSubscriptionStatus();
	const status = subscriptionStatus?.subscriptionStatus ?? null;
	// Portal-vs-checkout routing keys on "does a live Stripe subscription
	// exist", NOT on a successful price-id→plan match. The `stripeCustomerId`
	// clause keeps DB-managed trials (trialing with no Stripe customer) on the
	// checkout path. For trialing users it is NOT sufficient on its own:
	// stripe-checkout persists `stripe_customer_id` BEFORE creating the checkout
	// session, so a DB-trial owner who abandons checkout keeps a customer id with
	// no live subscription. Require a webhook-synced `currentPeriodEnd` as proof
	// of a real Stripe subscription for the trialing case (mirrors the same
	// evidence check in subscription-cancel-section.tsx) so those abandoners stay
	// on the checkout path where BILL-05's server guard can run.
	const hasLiveSubscription =
		status !== null &&
		LIVE_SUBSCRIPTION_STATUSES.has(status) &&
		subscriptionStatus?.stripeCustomerId != null &&
		(status !== "trialing" || subscriptionStatus?.currentPeriodEnd != null);
	// `subscription_plan` can be a Stripe price_id OR a tier slug (per the
	// Stripe webhook handler: `tier ?? planLookup ?? priceId`). Match both.
	// Gated on `hasLiveSubscription` (not just "active") so the "Current Plan"
	// info card still renders for a past_due/unpaid owner.
	const currentPlan =
		hasLiveSubscription && subscriptionStatus?.stripePriceId
			? (PLANS.find((p) => p.priceId === subscriptionStatus.stripePriceId) ??
				PLANS.find((p) => p.id === subscriptionStatus.stripePriceId) ??
				null)
			: null;
	// Decoupled from `currentPlan`: a live subscriber whose stored plan doesn't
	// match PRICING_PLANS (legacy/comp price id) must still route to the portal,
	// never into a second checkout.
	const hasSubscription = hasLiveSubscription;

	const handlePlanSelect = (plan: Plan) => {
		setSelectedPlan(plan);
		setDialogOpen(true);
	};

	const handleConfirmPlanChange = async (plan: Plan) => {
		setLoadingPlanId(plan.id);
		setIsLoading(true);

		try {
			if (hasSubscription) {
				const returnUrl = `${window.location.origin}/billing/plans`;
				const { url } = await createCustomerPortalSession(returnUrl);
				window.location.assign(stripeRedirectUrl(url));
			} else {
				if (!plan.priceId) {
					toast.error("This plan is not available for purchase");
					setDialogOpen(false);
					return;
				}

				toast.loading("Creating checkout session...", { id: "checkout" });

				const { url } = await createCheckoutSession({
					priceId: plan.priceId,
					planName: plan.name,
					description: plan.description,
					...(source ? { source } : {}),
				});

				toast.dismiss("checkout");

				// stripe-checkout answers a live subscriber with a Portal URL, so
				// the guard accepts either Stripe host; a missing URL throws too.
				window.location.assign(stripeRedirectUrl(url));
			}
		} catch (error) {
			handleMutationError(error, "Start checkout");
			setDialogOpen(false);
		} finally {
			setIsLoading(false);
			setLoadingPlanId(null);
		}
	};

	const handleManageSubscription = async () => {
		setIsLoading(true);

		try {
			const returnUrl = `${window.location.origin}/billing/plans`;
			const { url } = await createCustomerPortalSession(returnUrl);
			window.location.assign(stripeRedirectUrl(url));
		} catch (error) {
			handleMutationError(error, "Open billing portal");
		} finally {
			setIsLoading(false);
		}
	};

	const handleDialogClose = () => {
		if (!isLoading) {
			setDialogOpen(false);
			setSelectedPlan(null);
		}
	};

	if (subscriptionLoading) {
		return (
			<div className="container max-w-7xl py-8">
				<Skeleton className="h-96 w-full" />
			</div>
		);
	}

	return (
		<div className="container max-w-7xl py-8">
			<div className="mb-8">
				{/* Billing settings, not the dashboard: an owner whose plan has
				    lapsed reaches this page and Settings, and the proxy sends the
				    dashboard to /pricing (66.2-39 fix round 4, Part 8l). */}
				<Link
					href="/settings?tab=billing"
					className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground mb-4 min-h-11"
				>
					<ArrowLeft className="size-4" />
					Back to Billing Settings
				</Link>

				<div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
					<div>
						<h1 className="typography-h1">Subscription Plans</h1>
						{/* A known plan is named with its status beside it: past_due,
						    unpaid, paused and incomplete read "You are currently on the
						    Growth plan" as an active one did (main session, 66.2-39 fix
						    round 4, Part 8m). */}
						<p className="mb-0 text-muted-foreground mt-1">
							{hasSubscription
								? status === "active" || status === "trialing"
									? currentPlan
										? `You are currently on the ${currentPlan.name} plan`
										: "You have an active subscription"
									: `Your ${currentPlan ? `${currentPlan.name} ` : ""}subscription is ${status?.replace(/_/g, " ")}`
								: status === "free"
									? "You are currently on the Free plan: up to 3 properties and 3 units"
									: "Choose a plan that fits your needs"}
						</p>
					</div>

					{hasSubscription && (
						<Button
							variant="outline"
							size="lg"
							className="min-h-11"
							onClick={handleManageSubscription}
							disabled={isLoading}
						>
							<Settings className="mr-2 size-4" />
							Manage Subscription
						</Button>
					)}
				</div>
			</div>

			{hasSubscription && currentPlan && (
				<div className="mb-8 p-4 rounded-lg border border-primary/20 bg-primary/5">
					<div className="flex items-center gap-3">
						<div className="size-10 rounded-full bg-primary/10 flex items-center justify-center">
							<Settings className="size-5 text-primary" />
						</div>
						<div>
							<p className="font-medium text-foreground">
								Current Plan: {currentPlan.name}
							</p>
							<p className="mb-0 text-sm text-muted-foreground">
								{currentPlan.price === 0
									? "Free"
									: `${formatCurrency(currentPlan.price, { minimumFractionDigits: 0, maximumFractionDigits: 0 })}/month`}
							</p>
						</div>
					</div>
				</div>
			)}

			<div
				className={cn(
					"grid gap-6",
					"grid-cols-1 sm:grid-cols-2 lg:grid-cols-3",
				)}
			>
				{PLANS.map((plan) => (
					<PlanCard
						key={plan.id}
						plan={plan}
						isCurrentPlan={plan.id === currentPlan?.id}
						isMostPopular={plan.id === "growth"}
						currentTier={currentPlan?.tier ?? null}
						onSelect={handlePlanSelect}
						isLoading={loadingPlanId === plan.id}
					/>
				))}
			</div>

			<div className="mt-12 text-center">
				<p className="mb-0 text-sm text-muted-foreground">
					Need help choosing a plan?{" "}
					<Link
						href="/contact"
						className="text-primary-text hover:underline underline-offset-4"
					>
						Contact us
					</Link>
				</p>
				<p className="text-xs text-muted-foreground mt-2 mb-0">
					Choosing a plan takes a card. Cancel anytime. When a trial or a plan
					ends, an account with up to 3 properties and 3 units moves to the Free
					plan, and a larger one needs a plan here.
				</p>
			</div>

			<UpgradeDialog
				targetPlan={selectedPlan}
				currentPlan={currentPlan}
				plans={PLANS}
				hasActiveSubscription={hasSubscription}
				isOpen={dialogOpen}
				onClose={handleDialogClose}
				onConfirm={handleConfirmPlanChange}
			/>
		</div>
	);
}
