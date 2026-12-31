"use client";

import { TrialSignupButton } from "#components/pricing/trial-signup";
import { getPricingPlan } from "#config/pricing";
import { useHasAuthCookie } from "#hooks/use-has-auth-cookie";
import { formatCount } from "#lib/formatters/count";
import { cn } from "#lib/utils";

const FREE = getPricingPlan("free");

/**
 * The Free plan, above the paid cards. A band and not a fourth card: nobody
 * picks it at checkout. An account this size moves to it when its trial ends.
 */
export function FreePlanBand({ className }: { className?: string }) {
	const hasAuthCookie = useHasAuthCookie();
	if (!FREE) return null;
	return (
		<div
			className={cn(
				"flex flex-col gap-5 rounded-2xl border border-border/50 bg-card p-6 text-left lg:flex-row lg:items-center lg:gap-10",
				className,
			)}
		>
			<div className="shrink-0">
				<h3 className="mb-1 text-lg font-semibold text-foreground">
					{FREE.name}
				</h3>
				<p className="mb-0 text-3xl font-bold tabular-nums text-foreground">
					$0
				</p>
			</div>
			<div className="flex-1">
				<p className="mb-1 font-medium text-foreground">
					Up to {formatCount(FREE.limits.properties, "property", "properties")}{" "}
					and {formatCount(FREE.limits.units, "unit")}, for as long as you want
				</p>
				<p className="mb-0 text-sm text-muted-foreground">
					Rent tracking, tenants, repairs, expenses and reports.{" "}
					{hasAuthCookie
						? "An account this size moves here by itself when its trial or plan ends."
						: "You start on the 14-day trial. When it ends, an account this size stays free, with no card."}{" "}
					Lease e-sign and email reminders are on the paid plans.
				</p>
			</div>
			{/* Signed in, there is no trial left to start, and the plans take a card. */}
			{hasAuthCookie ? null : (
				<TrialSignupButton
					location="pricing-free"
					variant="outline"
					className="shrink-0 self-start lg:self-center"
				/>
			)}
		</div>
	);
}
