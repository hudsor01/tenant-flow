"use client";

import { ArrowDown, ArrowUp, Check, Loader2, X } from "lucide-react";
import { useState } from "react";
import type { Plan, PlanFeature } from "#components/billing/plan-card";
import { Button } from "#components/ui/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "#components/ui/dialog";
import { cn } from "#lib/utils";
import { formatCurrency } from "#lib/utils/currency";

interface UpgradeDialogProps {
	targetPlan: Plan | null;
	currentPlan: Plan | null;
	/**
	 * Every plan on offer. A plan that reads "Everything in <lower tier>,
	 * plus:" (`includesPrevious`) lists only its own lines, so the dialog
	 * reads the lower tiers' lines from here to list a plan's full set.
	 */
	plans: readonly Plan[];
	/**
	 * True when the owner has a live Stripe subscription. Distinguishes a
	 * brand-new subscription (`currentPlan === null && !hasActiveSubscription`)
	 * from a live subscriber whose stored plan can't be matched to PRICING_PLANS
	 * (legacy/comp price id, or the RPC-fallback null price) — the latter is a
	 * portal-routed plan switch, never a first subscription.
	 */
	hasActiveSubscription?: boolean;
	isOpen: boolean;
	onClose: () => void;
	onConfirm: (plan: Plan) => Promise<void>;
}

/** A line of a plan's full set, with the tier whose own list it is on. */
interface IncludedLine {
	feature: PlanFeature;
	tier: number;
}

/** True when the two lines state a limit or level of the same thing. */
function sharesDimension(a: PlanFeature, b: PlanFeature): boolean {
	return a.dims?.some((dim) => b.dims?.includes(dim)) ?? false;
}

/**
 * A plan's full feature set, lowest tier first. A plan with
 * `includesPrevious` ("Everything in Starter, plus:") lists only its own
 * lines, so the walk starts at the lowest tier it builds on and adds each
 * tier's own lines in turn (Max: Starter's, Growth's, then its own). A
 * tier's line drops every line from below that shares one of its dimensions
 * ("Unlimited document storage" drops "50GB document storage", which dropped
 * "10GB document storage"), so the set states each limit once, at the plan's
 * own level.
 */
function includedFeatures(plan: Plan, plans: readonly Plan[]): IncludedLine[] {
	const tiers = [plan];
	let tier = plan;
	while (tier.includesPrevious) {
		const below = tier.tier;
		const next = plans
			.filter((candidate) => candidate.tier < below)
			.sort((a, b) => b.tier - a.tier)[0];
		if (!next) break;
		tiers.unshift(next);
		tier = next;
	}
	let lines: IncludedLine[] = [];
	for (const t of tiers) {
		const own = t.features.filter((f) => f.included);
		lines = [
			...lines.filter(
				(line) => !own.some((f) => sharesDimension(f, line.feature)),
			),
			...own.map((feature) => ({ feature, tier: t.tier })),
		];
	}
	return lines;
}

/**
 * True when the other plan's set has a higher tier's line on one of this
 * line's dimensions: that line, not this one, is the change. From Starter to
 * Growth, "20 properties and 100 units" is gained and "Up to 10 properties" is
 * not lost; from Growth back to Starter, "20 properties and 100 units" is
 * lost and "Up to 10 properties" is not gained.
 */
function outranked(
	line: IncludedLine,
	other: readonly IncludedLine[],
): boolean {
	return other.some(
		(o) => o.tier > line.tier && sharesDimension(o.feature, line.feature),
	);
}

export function UpgradeDialog({
	targetPlan,
	currentPlan,
	plans,
	hasActiveSubscription = false,
	isOpen,
	onClose,
	onConfirm,
}: UpgradeDialogProps) {
	const [isLoading, setIsLoading] = useState(false);

	if (!targetPlan) return null;

	const isNewSubscription = currentPlan === null && !hasActiveSubscription;
	// Live subscriber with an unresolved current plan: neither a new signup nor a
	// computable up/downgrade — confirm and route to the billing portal.
	const isManagedSwitch = currentPlan === null && hasActiveSubscription;
	const isUpgrade =
		!isManagedSwitch &&
		(isNewSubscription || targetPlan.tier > (currentPlan?.tier ?? 0));
	const isDowngrade =
		currentPlan !== null && targetPlan.tier < currentPlan.tier;

	const getPriceDifference = () => {
		if (!currentPlan) return targetPlan.price;
		return targetPlan.price - currentPlan.price;
	};

	const priceDifference = getPriceDifference();

	const getFeatureChanges = (): {
		gained: PlanFeature[];
		lost: PlanFeature[];
	} => {
		const target = includedFeatures(targetPlan, plans);
		// A new subscription, or a live one whose plan is unknown: the target
		// plan's full set, as "What you get".
		if (!currentPlan) {
			return { gained: target.map((line) => line.feature), lost: [] };
		}

		const current = includedFeatures(currentPlan, plans);
		const currentNames = new Set(current.map((line) => line.feature.name));
		const targetNames = new Set(target.map((line) => line.feature.name));

		const gained = target.filter(
			(line) =>
				!currentNames.has(line.feature.name) && !outranked(line, current),
		);
		const lost = current.filter(
			(line) => !targetNames.has(line.feature.name) && !outranked(line, target),
		);

		return {
			gained: gained.map((line) => line.feature),
			lost: lost.map((line) => line.feature),
		};
	};

	const { gained, lost } = getFeatureChanges();

	const handleConfirm = async () => {
		setIsLoading(true);
		try {
			await onConfirm(targetPlan);
		} finally {
			setIsLoading(false);
		}
	};

	const getDialogTitle = () => {
		if (isNewSubscription) return `Subscribe to ${targetPlan.name}`;
		if (isManagedSwitch) return `Switch to ${targetPlan.name}`;
		if (isUpgrade) return `Upgrade to ${targetPlan.name}`;
		if (isDowngrade) return `Downgrade to ${targetPlan.name}`;
		return `Switch to ${targetPlan.name}`;
	};

	const getDialogDescription = () => {
		if (isNewSubscription) {
			return "Start your subscription to use every feature this plan includes.";
		}
		if (isManagedSwitch) {
			return "Review and manage your subscription in the billing portal.";
		}
		// An upgrade or a downgrade is made in the portal: Confirm opens it, and
		// the owner picks the plan there. The portal's subscription_update
		// settings decide what is charged or credited and when (read 2026-12-20:
		// an active subscription's change is invoiced at once; in a Stripe trial
		// the trial continues and nothing is charged until it ends), so the
		// dialog leaves what is charged or credited, and when, to the portal.
		// Growth to Max adds only higher limits, so an upgrade no longer reads
		// "more features".
		return "Review the change here, then make it in Stripe's billing portal.";
	};

	const getConfirmButtonText = () => {
		if (isLoading) return "Processing...";
		if (isNewSubscription) return "Start Subscription";
		if (isManagedSwitch) return "Continue to Billing Portal";
		if (isUpgrade) return "Confirm Upgrade";
		return "Confirm Downgrade";
	};

	return (
		<Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
			<DialogContent>
				<DialogHeader>
					<DialogTitle className="flex items-center gap-2">
						{isUpgrade ? (
							<ArrowUp className="size-5 text-success" />
						) : isDowngrade ? (
							<ArrowDown className="size-5 text-warning" />
						) : null}
						{getDialogTitle()}
					</DialogTitle>
					{/* text-pretty, as on the feature lines: without it the
					    plan-change description ended in "portal." alone at
					    416-459px. */}
					<DialogDescription className="mb-0 text-pretty">
						{getDialogDescription()}
					</DialogDescription>
				</DialogHeader>

				<div className="space-y-4 py-4">
					{/* Price Information */}
					<div className="rounded-lg border bg-muted/50 p-4">
						<div className="flex items-center justify-between">
							<span className="text-sm text-muted-foreground">New price</span>
							<span className="text-lg font-bold">
								{targetPlan.price === 0
									? "Free"
									: `${formatCurrency(targetPlan.price, { minimumFractionDigits: 0, maximumFractionDigits: 0 })}/mo`}
							</span>
						</div>
						{currentPlan && (
							<div className="mt-2 flex items-center justify-between border-t pt-2">
								<span className="text-sm text-muted-foreground">
									Price difference
								</span>
								<span
									className={cn(
										"text-sm font-medium",
										priceDifference > 0 && "text-warning-text",
										priceDifference < 0 && "text-success-text",
										priceDifference === 0 && "text-muted-foreground",
									)}
								>
									{priceDifference === 0
										? "No change"
										: `${priceDifference > 0 ? "+" : ""}${formatCurrency(priceDifference, { minimumFractionDigits: 0, maximumFractionDigits: 0 })}/mo`}
								</span>
							</div>
						)}
					</div>

					{/* Features Gained */}
					{gained.length > 0 && (
						<div>
							{/* With no current plan to compare, the list is the target
							    plan's full set: what a new or managed subscription gets. */}
							<h4 className="text-sm font-medium text-foreground mb-2">
								{currentPlan ? "Features you gain" : "What you get"}
							</h4>
							<ul className="flex flex-col gap-1.5 pl-0 mt-0 mb-0 [&>li]:mb-0">
								{gained.map((feature) => (
									<li
										key={feature.name}
										className="flex items-start gap-2 text-sm text-success-text"
									>
										<Check className="size-4 shrink-0 mt-0.5" />
										<span className="text-pretty">{feature.name}</span>
									</li>
								))}
							</ul>
						</div>
					)}

					{/* Features Lost */}
					{lost.length > 0 && (
						<div>
							<h4 className="text-sm font-medium text-foreground mb-2">
								Features you lose
							</h4>
							<ul className="flex flex-col gap-1.5 pl-0 mt-0 mb-0 [&>li]:mb-0">
								{lost.map((feature) => (
									<li
										key={feature.name}
										className="flex items-start gap-2 text-sm text-destructive-text"
									>
										<X className="size-4 shrink-0 mt-0.5" />
										<span className="text-pretty">{feature.name}</span>
									</li>
								))}
							</ul>
						</div>
					)}

					{/* For an existing subscriber: what the portal shows before the
					    owner confirms there. The portal's settings decide when the
					    change is charged or credited (see the description), so the
					    note gives no time of its own. text-pretty: without it the
					    upgrade note ended in "charged." alone at 429-477px and the
					    downgrade note in "credit." at 482-518px. */}
					{currentPlan && (
						<p className="mb-0 text-pretty text-xs text-muted-foreground">
							{isUpgrade
								? "Before you confirm, the portal shows the new price and when it is charged."
								: "Before you confirm, the portal shows when the change takes effect and any credit."}
						</p>
					)}
				</div>

				<DialogFooter className="gap-2 sm:gap-0">
					<Button
						variant="outline"
						onClick={onClose}
						disabled={isLoading}
						className="min-h-11"
					>
						Cancel
					</Button>
					<Button
						variant={isDowngrade ? "outline" : "default"}
						onClick={handleConfirm}
						disabled={isLoading}
						className="min-h-11"
					>
						{isLoading && <Loader2 className="mr-2 size-4 animate-spin" />}
						{getConfirmButtonText()}
					</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}
