"use client";

import { useMutation } from "@tanstack/react-query";
import { ArrowRight, BadgeCheck, Loader2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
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

const logger = createLogger({ component: "PricingCardStandard" });

interface PricingPlan {
	id: string;
	name: string;
	description: string;
	/** Short audience-targeting badge string. Same shape as
	 *  PricingConfig in #config/pricing. PR #725 introduced this on the
	 *  featured card; PR #726 (Session 13 #2) brings it to standard
	 *  Starter/Max cards so all three tiers carry segment framing. */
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

interface PricingCardStandardProps {
	plan: PricingPlan;
	billingCycle: "monthly" | "yearly";
	className?: string;
}

export function PricingCardStandard({
	plan,
	billingCycle,
	className,
}: PricingCardStandardProps) {
	const [subscribeDialogOpen, setSubscribeDialogOpen] = useState(false);
	// A signed-in click goes straight to Stripe Checkout, which takes a
	// card, so "Start free" is for signed-out visitors only: their click opens
	// the signup dialog and the no-card trial.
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

		// Use getSession() — reads from local cookie cache, no network call.
		// Avoids the silent dialog-open path that hid CTA failures when
		// getUser() failed for a transient reason. If no local session, prompt
		// new-visitor signup; otherwise let the mutation hit the Edge Function
		// (which JWT-validates and surfaces a real error via toast on failure).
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

	return (
		<>
			<div
				className={cn(
					"h-full rounded-2xl border border-border/50 bg-card p-6 flex flex-col",
					className,
				)}
			>
				{/* Header */}
				<div className="mb-4">
					<h3 className="text-xl font-bold text-foreground mb-1">
						{plan.name}
					</h3>
					{/* Four lines at lg, where Starter and Max stand in one row: Max's
					    description takes four at 1024 and three from 1152 beside
					    Starter's two, and put its price 40 and 20px lower (66.2-39
					    fix round 4, Part 8c). */}
					<p className="text-sm text-muted-foreground lg:min-h-[4lh]">
						{plan.description}
					</p>
				</div>

				{/* Price — CONS-09: whitespace-nowrap keeps `$XX` + `/mo` on the
				    same line at narrow grid columns. */}
				<div className="mb-6">
					<div className="flex items-baseline justify-center gap-1 whitespace-nowrap">
						<span className="text-3xl font-bold text-foreground">
							{formatCurrency(currentPrice, {
								maximumFractionDigits: 0,
								minimumFractionDigits: 0,
							})}
						</span>
						<span className="text-sm text-muted-foreground">/mo</span>
					</div>
					{/* AUDIT-2 P2 (2026-05-18): show the explicit annual total
					    ($X/year) alongside the per-month-equivalent. The yearly
					    per-month rate is stored as `annual/12` (e.g. $15.83 for
					    Starter) and rendered via `formatCurrency({ maximumFractionDigits:
					    0 })` which rounds to `$16/mo`. Without `($190/year)` next
					    to it, "$16/mo" + "Save $38/year" reads as $16 × 12 = $192,
					    which doesn't match the canonical $190 — the savings + the
					    displayed monthly rate become arithmetically inconsistent.
					    The featured card has shipped this format since PR #725;
					    standard now matches. */}
					<p className="text-xs text-muted-foreground mt-1 mb-0">
						{billingCycle === "yearly"
							? `Billed annually (${formatCurrency(plan.annualTotal, { maximumFractionDigits: 0, minimumFractionDigits: 0 })}/year)`
							: `Billed monthly, or ${formatCurrency(plan.annualTotal, { maximumFractionDigits: 0, minimumFractionDigits: 0 })}/year billed annually`}
					</p>
					{/* CONS-10: per-card savings — via calculateAnnualSavings
					    (2 months free on annual). Phase 5 math: Starter $38 /
					    Max $298. formatCurrency so 4-digit savings render with
					    thousands separator (AUDIT-2 cycle-2 P3). */}
					{billingCycle === "yearly" && plan.price.monthly > 0 && (
						<p className="text-xs font-semibold text-success-text mt-1">
							Save{" "}
							{formatCurrency(calculateAnnualSavings(plan.price.monthly), {
								maximumFractionDigits: 0,
								minimumFractionDigits: 0,
							})}
							/year
						</p>
					)}
				</div>

				{/* Features */}
				<div className="space-y-2.5 mb-6 flex-1 text-left">
					{plan.includesPrevious && (
						<p className="text-sm font-medium text-foreground pb-1 text-center">
							{plan.includesPrevious}
						</p>
					)}
					{plan.features.map((feature) => (
						<div
							key={feature}
							className="flex items-start gap-2 text-sm text-muted-foreground"
						>
							<BadgeCheck className="size-4 text-success shrink-0 mt-0.5" />
							<span className="text-pretty">{feature}</span>
						</div>
					))}
				</div>

				{/* CTA */}
				<Button
					variant="outline"
					size="lg"
					className="w-full group transition-all duration-300 border-border hover:border-primary/50 hover:bg-primary/5 hover:text-primary-text dark:border-border dark:hover:bg-primary/5 dark:hover:text-primary-text"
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
