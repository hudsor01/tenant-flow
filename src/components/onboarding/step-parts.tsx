"use client";

import type { LucideIcon } from "lucide-react";
import { Button } from "#components/ui/button";

/** A setup form step's icon, title and one line of help. */
export function OnboardingStepHeader({
	icon: Icon,
	title,
	description,
}: {
	icon: LucideIcon;
	title: string;
	description: string;
}) {
	return (
		<div className="flex items-center gap-3">
			<div className="flex items-center justify-center w-10 h-10 rounded-full bg-primary/10 shrink-0">
				<Icon className="w-5 h-5 text-primary" aria-hidden="true" />
			</div>
			<div>
				<h3 className="font-semibold">{title}</h3>
				<p className="mb-0 text-sm text-muted-foreground">{description}</p>
			</div>
		</div>
	);
}

/** A setup form step's Save and Skip buttons. */
export function OnboardingStepActions({
	label,
	isPending,
	onSkip,
}: {
	label: string;
	isPending: boolean;
	onSkip: () => void;
}) {
	return (
		<div className="flex gap-2 pt-2">
			<Button type="submit" disabled={isPending} className="min-h-11 flex-1">
				{isPending ? "Saving..." : label}
			</Button>
			<Button
				type="button"
				variant="outline"
				onClick={onSkip}
				disabled={isPending}
				className="min-h-11"
			>
				Skip
			</Button>
		</div>
	);
}
