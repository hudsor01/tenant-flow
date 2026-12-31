"use client";

import { Check, ChevronDown, Minus } from "lucide-react";
import { useState } from "react";
import { Button } from "#components/ui/button";
import {
	Collapsible,
	CollapsibleContent,
	CollapsibleTrigger,
} from "#components/ui/collapsible";
import {
	PLAN_FEATURES,
	type PlanFeatureCategory,
	type PlanFeatureValue,
} from "#config/plan-features";
import { MAX_PUBLIC_PRICE_DISPLAY } from "#config/pricing";
import { cn } from "#lib/utils";

/** The feature's name, then one column a plan. */
const COLUMNS =
	"grid grid-cols-[minmax(0,1.7fr)_repeat(4,minmax(0,1fr))] items-center px-6";

interface PricingComparisonTableProps {
	className?: string;
}

function FeatureCell({
	value,
	highlight = false,
}: {
	value: PlanFeatureValue;
	highlight?: boolean;
}) {
	// The icon is the cell's only visible content, so the value it draws is
	// restated as text a screen reader announces (WCAG 1.1.1).
	if (typeof value === "boolean") {
		return value ? (
			<>
				<Check
					aria-hidden="true"
					className={cn(
						"size-5 mx-auto",
						highlight ? "text-primary" : "text-success-text",
					)}
				/>
				<span className="sr-only">Included</span>
			</>
		) : (
			<>
				<Minus
					aria-hidden="true"
					className="size-5 text-muted-foreground mx-auto"
				/>
				<span className="sr-only">Not included</span>
			</>
		);
	}
	return (
		<span
			className={cn(
				"text-sm font-medium",
				highlight ? "text-primary-text" : "text-foreground",
			)}
		>
			{value}
		</span>
	);
}

function CategorySection({
	category,
	features,
	defaultOpen = false,
}: PlanFeatureCategory) {
	const [isOpen, setIsOpen] = useState(defaultOpen);

	return (
		<Collapsible open={isOpen} onOpenChange={setIsOpen}>
			<CollapsibleTrigger asChild>
				<Button
					variant="ghost"
					className="w-full justify-between py-4 px-6 h-auto rounded-none border-b border-border/50 hover:bg-muted/50 dark:hover:bg-muted/50"
				>
					<span className="font-semibold text-foreground">{category}</span>
					<ChevronDown
						className={cn(
							"size-5 text-muted-foreground transition-transform duration-200",
							isOpen && "rotate-180",
						)}
					/>
				</Button>
			</CollapsibleTrigger>
			{/* Closed categories stay in the HTML, hidden, so the full comparison
			    is indexed (2026-11-24 SEO audit P2). */}
			<CollapsibleContent forceMount className="data-[state=closed]:hidden">
				{features.map((feature, idx) => (
					<div
						key={feature.name}
						className={cn(
							COLUMNS,
							"py-3",
							idx % 2 === 0 ? "bg-muted/20" : "bg-transparent",
						)}
					>
						<div className="text-sm text-foreground">{feature.name}</div>
						<div className="text-center">
							<FeatureCell value={feature.free} />
						</div>
						<div className="text-center">
							<FeatureCell value={feature.starter} />
						</div>
						{/* Stretched to the row, so the Growth band runs unbroken past
						    a feature name that wraps to a second line. */}
						<div className="self-stretch flex items-center justify-center text-center bg-primary/5 -my-3 py-3 border-x border-primary/10">
							<FeatureCell value={feature.growth} highlight />
						</div>
						<div className="text-center">
							<FeatureCell value={feature.max} />
						</div>
					</div>
				))}
			</CollapsibleContent>
		</Collapsible>
	);
}

export function PricingComparisonTable({
	className,
}: PricingComparisonTableProps) {
	return (
		<div className={cn("w-full", className)}>
			<div className="text-center mb-8">
				<h2 className="text-2xl font-bold text-foreground mb-2">
					Compare All Features
				</h2>
				<p className="text-muted-foreground">
					See exactly what you get with each plan
				</p>
			</div>

			{/* The box draws the border and clips to its corners, and the table
			    scrolls inside it. The right-edge fade is the scroll box's
			    sibling, not its child, so it stays at the edge while the table
			    scrolls: inside the scroll box it moved with the columns and
			    painted a stripe over them mid-scroll. The scroll box keeps its
			    own bg-card, so its text and translucent row stripes render as
			    before: on a transparent scroller Chrome draws them a level or
			    two off. */}
			<div className="relative overflow-hidden rounded-xl border border-border/50 bg-card">
				<div className="overflow-x-auto bg-card">
					<div className="min-w-160">
						{/* Sticky header */}
						<div
							className={cn(
								COLUMNS,
								"py-4 bg-muted/70 backdrop-blur-sm border-b border-border sticky top-0 z-10 shadow-sm",
							)}
						>
							<div className="text-sm font-medium text-muted-foreground">
								Features
							</div>
							<div className="text-center">
								<div className="text-sm font-semibold text-foreground">
									Free
								</div>
								<div className="text-xs text-muted-foreground">$0</div>
							</div>
							<div className="text-center">
								<div className="text-sm font-semibold text-foreground">
									Starter
								</div>
								<div className="text-xs text-muted-foreground">$15/mo</div>
							</div>
							<div className="text-center bg-primary/5 -my-4 py-4 border-x border-primary/10">
								<div className="text-sm font-semibold text-primary-text">
									Growth
								</div>
								<div className="text-xs text-primary-text">$49/mo</div>
							</div>
							<div className="text-center">
								<div className="text-sm font-semibold text-foreground">Max</div>
								<div className="text-xs text-muted-foreground">
									{MAX_PUBLIC_PRICE_DISPLAY}/mo
								</div>
							</div>
						</div>

						{/* Category sections */}
						{PLAN_FEATURES.map((category) => (
							<CategorySection key={category.category} {...category} />
						))}
					</div>
				</div>
				<div
					className="pointer-events-none absolute inset-y-0 right-0 z-20 w-8 bg-linear-to-l from-card to-transparent md:hidden"
					aria-hidden="true"
				/>
			</div>
		</div>
	);
}
