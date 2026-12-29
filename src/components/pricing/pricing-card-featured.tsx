"use client";

import { useMutation } from "@tanstack/react-query";
import {
	ArrowRight,
	BadgeCheck,
	CreditCard,
	Loader2,
	Shield,
	Sparkles,
} from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Badge } from "#components/ui/badge";
import { Button } from "#components/ui/button";
import { calculateAnnualSavings } from "#config/pricing";
import { useHasAuthCookie } from "#hooks/use-has-auth-cookie";
import { ctaTrackAttributes } from "#lib/analytics/cta-attributes";
import { DiagnosticError } from "#lib/diagnostic-error";
import { createLogger } from "#lib/frontend-logger";
import { handleMutationError } from "#lib/mutation-error-handler";
import { stripeRedirectUrl } from "#lib/safe-url";
import { checkoutRateLimiter } from "#lib/security";
import { cn } from "#lib/utils";
import { formatCurrency } from "#lib/utils/currency";
import { OwnerSubscribeDialog } from "./owner-subscribe-dialog";
import { completeSubscribeSignup } from "./subscribe-complete";

const logger = createLogger({ component: "PricingCardFeatured" });

interface PricingPlan {
	id: string;
	name: string;
	description: string;
	/** Distinct from description — used by the social-proof badge below
	 *  the price (PR #725 cycle-1 review). Same shape as PricingConfig
	 *  in #config/pricing. */
	audienceTagline: string;
	price: {
		monthly: number;
		yearly: number;
	};
	annualTotal: number;
	features: string[];
	includesPrevious?: string;
	popular: boolean;
	stripeMonthlyPriceId?: string | null;
	stripeAnnualPriceId?: string | null;
}

interface PricingCardFeaturedProps {
	plan: PricingPlan;
	billingCycle: "monthly" | "yearly";
	className?: string;
}

export function PricingCardFeatured({
	plan,
	billingCycle,
	className,
}: PricingCardFeaturedProps) {
	const [subscribeDialogOpen, setSubscribeDialogOpen] = useState(false);
	// A signed-in click goes straight to Stripe Checkout, which takes a
	// card (a trialing owner's remaining trial carries over, an expired one is
	// charged at once), so the free-start copy is for signed-out visitors only:
	// their click opens the signup dialog and the no-card trial.
	const hasAuthCookie = useHasAuthCookie();

	const subscriptionMutation = useMutation({
		mutationFn: async (overrides?: {
			customerEmail?: string;
			tenant_id?: string;
		}) => {
			if (!checkoutRateLimiter.canMakeRequest()) {
				throw new Error(
					"Too many requests. Please wait a moment before trying again.",
				);
			}

			const stripePriceId =
				billingCycle === "yearly"
					? plan.stripeAnnualPriceId
					: plan.stripeMonthlyPriceId;

			if (!stripePriceId) {
				throw new DiagnosticError(
					`No ${billingCycle} price configured for ${plan.name}`,
				);
			}

			toast.loading("Creating checkout session...", { id: "checkout" });

			// Loaded on click, with supabase-js behind it (SEO audit S1).
			const { createCheckoutSession } = await import(
				"#lib/stripe/stripe-client"
			);
			const result = await createCheckoutSession({
				priceId: stripePriceId,
				planName: plan.name,
				...(overrides?.customerEmail && {
					customerEmail: overrides.customerEmail,
				}),
				...(overrides?.tenant_id && { tenant_id: overrides.tenant_id }),
			});

			if (!result.url) {
				throw new Error("Failed to create checkout session");
			}

			window.location.assign(stripeRedirectUrl(result.url));
			return { success: true };
		},
		onError: (error: Error) => {
			logger.error("Checkout failed", {
				metadata: { error: error.message },
			});
			handleMutationError(error, "Start checkout");
		},
		onSettled: () => {
			toast.dismiss("checkout");
		},
	});

	const handleSubscribe = async () => {
		if (subscriptionMutation.isPending) return;

		// Use getSession() — reads from local cookie cache, no network call,
		// no silent dialog-open when getUser() returns false due to a transient
		// auth-server hiccup. If a local session exists, attempt checkout; the
		// Edge Function validates the JWT and surfaces a real error via toast
		// if the session is rejected. If no local session, prompt new-visitor
		// signup via the dialog.
		const { createClient } = await import("#lib/supabase/client");
		const supabase = createClient();
		const {
			data: { session },
		} = await supabase.auth.getSession();

		if (!session) {
			setSubscribeDialogOpen(true);
			return;
		}

		// mutate, not mutateAsync: onError already shows the toast, and a
		// rejection here would escape the click handler unhandled.
		subscriptionMutation.mutate({});
	};

	const currentPrice = plan.price[billingCycle];
	const monthlyEquivalent = plan.price.monthly;

	return (
		<>
			<div
				className={cn(
					"relative h-full rounded-2xl p-0.5 bg-linear-to-br from-primary via-accent-main to-primary",
					className,
				)}
			>
				{/* Our recommendation, not a sales count: TenantFlow has no
				    customers to count (HONEST-05). CONS-05: top-0 + -translate-y-1/2 keeps the
				    badge cleanly centered on the card's top edge across all
				    breakpoints (was `-top-4` which created ~12px overhang on
				    narrow viewports). */}
				<div className="absolute top-0 left-1/2 -translate-x-1/2 -translate-y-1/2 z-10">
					<Badge className="bg-primary text-primary-foreground shadow-lg px-4 py-1.5 text-sm font-semibold">
						<Sparkles className="size-3.5 mr-1.5" />
						Recommended
					</Badge>
				</div>

				<div className="relative h-full rounded-[14px] bg-card/95 backdrop-blur-sm p-8 flex flex-col">
					{/* Header */}
					<div className="text-center mb-6">
						<h3 className="text-2xl font-bold text-foreground mb-2">
							{plan.name}
						</h3>
						<p className="text-muted-foreground">{plan.description}</p>
					</div>

					{/* Price */}
					<div className="text-center mb-6">
						{billingCycle === "yearly" && (
							<div className="text-muted-foreground line-through text-lg mb-1">
								{formatCurrency(monthlyEquivalent, {
									maximumFractionDigits: 0,
									minimumFractionDigits: 0,
								})}
								/mo
							</div>
						)}
						<div className="flex items-baseline justify-center gap-1 whitespace-nowrap">
							<span className="text-5xl font-bold text-foreground inline-flex items-baseline whitespace-nowrap">
								{formatCurrency(currentPrice, {
									maximumFractionDigits: 0,
									minimumFractionDigits: 0,
								})}
							</span>
							<span className="text-muted-foreground font-medium">/mo</span>
						</div>
						<p className="text-sm text-muted-foreground mt-1 mb-0">
							{billingCycle === "yearly"
								? `Billed annually (${formatCurrency(plan.annualTotal, { maximumFractionDigits: 0, minimumFractionDigits: 0 })}/year)`
								: `Billed monthly, or ${formatCurrency(plan.annualTotal, { maximumFractionDigits: 0, minimumFractionDigits: 0 })}/year billed annually`}
						</p>
						{/* CONS-10: per-card savings — via calculateAnnualSavings
						    (2 months free on annual). Phase 5 math: Growth $98.
						    formatCurrency so future tiers crossing $1000 annual
						    savings render with thousands separator (AUDIT-2
						    cycle-2 P3). */}
						{billingCycle === "yearly" && plan.price.monthly > 0 && (
							<p className="text-sm font-semibold text-success-text mt-1">
								Save{" "}
								{formatCurrency(
									calculateAnnualSavings({
										monthly: plan.price.monthly,
										annual: plan.annualTotal,
									}),
									{
										maximumFractionDigits: 0,
										minimumFractionDigits: 0,
									},
								)}
								/year
							</p>
						)}
					</div>

					{/* Features - single column on mobile, 2 columns from sm up */}
					<div className="mb-8 flex-1">
						{plan.includesPrevious && (
							<p className="text-sm font-medium text-foreground mb-3">
								{plan.includesPrevious}
							</p>
						)}
						<div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-3 text-left">
							{plan.features.map((feature) => (
								<div
									key={feature}
									className="flex items-start gap-2 text-sm text-muted-foreground"
								>
									<BadgeCheck className="size-4 text-primary shrink-0 mt-0.5" />
									<span className="text-pretty">{feature}</span>
								</div>
							))}
						</div>
					</div>

					{/* CTA */}
					<div className="space-y-3">
						<Button
							size="lg"
							className="w-full group relative overflow-hidden shadow-xl shadow-primary/25 hover:shadow-2xl hover:shadow-primary/40 hover:scale-[1.02] transition-all duration-300"
							disabled={subscriptionMutation.isPending}
							onClick={handleSubscribe}
							{...ctaTrackAttributes(`pricing-card-${plan.id}`)}
						>
							{subscriptionMutation.isPending ? (
								<>
									<Loader2 className="mr-2 size-4 animate-spin" />
									Processing...
								</>
							) : (
								<>
									{hasAuthCookie ? `Choose ${plan.name}` : "Start free"}
									<ArrowRight className="ml-2 size-4 transition-transform group-hover:translate-x-1" />
								</>
							)}
						</Button>
						<div className="flex items-center justify-center gap-4 text-xs text-muted-foreground">
							{hasAuthCookie ? (
								<span className="flex items-center gap-1">
									<CreditCard className="size-3" />
									Checkout takes a card
								</span>
							) : (
								<span className="flex items-center gap-1">
									<Shield className="size-3" />
									No credit card required
								</span>
							)}
							<span>Cancel anytime</span>
						</div>
					</div>
				</div>
			</div>

			<OwnerSubscribeDialog
				open={subscribeDialogOpen}
				onOpenChange={setSubscribeDialogOpen}
				planName={plan.name}
				planCta="Start free trial"
				onComplete={(payload) =>
					completeSubscribeSignup(payload, {
						startCheckout: (o) => subscriptionMutation.mutateAsync(o),
						closeDialog: () => setSubscribeDialogOpen(false),
					})
				}
			/>
		</>
	);
}
