"use client";

import { CheckCircle2 } from "lucide-react";
import Link from "next/link";
import { Button } from "#components/ui/button";

interface OnboardingStepCompleteProps {
	onDone: () => void;
	/** What the wizard added; a step that was skipped is absent. */
	propertyId?: string | undefined;
	unitId?: string | undefined;
	hasLease?: boolean;
}

/** Where setup goes next: the first step that was skipped, or the rent roll. */
function nextStep({
	propertyId,
	unitId,
	hasLease,
}: Omit<OnboardingStepCompleteProps, "onDone">) {
	if (hasLease) {
		return {
			href: "/rent-roll",
			label: "See your rent roll",
			copy: "Your property, unit, tenant and lease are in. Your rent roll shows what is due and what has been paid each month.",
		};
	}
	if (propertyId && unitId) {
		const params = new URLSearchParams({ property: propertyId, unit: unitId });
		return {
			href: `/leases/new?${params.toString()}`,
			label: "Add a lease",
			copy: "Your property and unit are in. When you have a tenant, add their lease and your rent roll starts.",
		};
	}
	if (propertyId) {
		return {
			href: `/units/new?property=${encodeURIComponent(propertyId)}`,
			label: "Add its units",
			copy: "Your property is in. Next, add its units, then a tenant and a lease. Your dashboard keeps a checklist of what's left.",
		};
	}
	return {
		href: "/properties/new",
		label: "Add a property",
		copy: "Start with a property, then its units, a tenant and a lease. Your dashboard keeps a checklist of what's left.",
	};
}

/**
 * Complete step: hands the owner on to their rent roll, or to the first step
 * they skipped, so the wizard and the dashboard's setup checklist read as one
 * path (dashboard audit 2026-12-12).
 */
export function OnboardingStepComplete({
	onDone,
	...added
}: OnboardingStepCompleteProps) {
	const next = nextStep(added);
	return (
		<div className="flex flex-col items-center text-center gap-6 py-4">
			<div className="flex items-center justify-center w-16 h-16 rounded-full bg-success/10">
				<CheckCircle2 className="w-8 h-8 text-success" aria-hidden="true" />
			</div>

			<div className="space-y-2">
				<h2 className="text-xl font-semibold">You are all set!</h2>
				<p className="mb-0 text-sm text-muted-foreground max-w-sm">
					{next.copy}
				</p>
			</div>

			<div className="flex w-full max-w-xs flex-col gap-2">
				<Button asChild className="min-h-11 w-full">
					<Link href={next.href} onClick={onDone}>
						{next.label}
					</Link>
				</Button>
				<Button
					type="button"
					variant="ghost"
					onClick={onDone}
					className="min-h-11 w-full"
				>
					Go to Dashboard
				</Button>
			</div>
		</div>
	);
}
