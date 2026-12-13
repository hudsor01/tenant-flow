"use client";

import { CheckCircle2 } from "lucide-react";
import Link from "next/link";
import { Button } from "#components/ui/button";

interface OnboardingStepCompleteProps {
	onDone: () => void;
	/** The property the wizard created; absent when its step was skipped. */
	propertyId?: string | undefined;
}

/**
 * Complete step: hands the owner on to the dashboard's setup checklist's next
 * step (dashboard audit 2026-12-12), so the wizard, the checklist and the
 * tour read as one path: the property's units when the wizard made one, the
 * property form when its step was skipped.
 */
export function OnboardingStepComplete({
	onDone,
	propertyId,
}: OnboardingStepCompleteProps) {
	const next = propertyId
		? {
				href: `/units/new?property=${encodeURIComponent(propertyId)}`,
				label: "Add its units",
				copy: "Your property is in. Next, add its units, then a tenant and a lease. Your dashboard keeps a checklist of what's left.",
			}
		: {
				href: "/properties/new",
				label: "Add a property",
				copy: "Start with a property, then its units, a tenant and a lease. Your dashboard keeps a checklist of what's left.",
			};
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
