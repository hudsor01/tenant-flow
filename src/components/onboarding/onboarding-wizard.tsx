"use client";

/**
 * Onboarding Wizard
 *
 * Multi-step wizard dialog that guides new landlords through setup:
 * 1. Welcome, with the owner's name when the account has none
 * 2. Property
 * 3. Unit and its rent
 * 4. Tenant, active lease and rent tracking
 * 5. Complete, which opens the rent roll
 *
 * Each step saves as it is finished, so closing the dialog keeps what is in.
 * A skipped property or unit ends setup: the next step has nothing to add to.
 *
 * Auto-shows when onboarding_status is null or 'not_started'.
 * Marks onboarding complete or skipped on close.
 */

import { VisuallyHidden } from "radix-ui";
import { useState } from "react";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from "#components/ui/dialog";
import { cn } from "#lib/utils";
import { OnboardingStepComplete } from "./onboarding-step-complete";
import {
	type OnboardingProperty,
	OnboardingStepProperty,
} from "./onboarding-step-property";
import { OnboardingStepTenant } from "./onboarding-step-tenant";
import {
	OnboardingStepUnit,
	type OnboardingUnit,
} from "./onboarding-step-unit";
import { OnboardingStepWelcome } from "./onboarding-step-welcome";
import { useOnboarding } from "./use-onboarding";

type FormStep = "property" | "unit" | "tenant";
type WizardStep = "welcome" | FormStep | "complete";

const FORM_STEPS: readonly { key: FormStep; label: string }[] = [
	{ key: "property", label: "Property" },
	{ key: "unit", label: "Unit" },
	{ key: "tenant", label: "Tenant and lease" },
];

/** One bar per form step; the bars up to the current step are filled. */
function StepIndicator({ current }: { current: number }) {
	return (
		<div
			className="flex items-center gap-1.5"
			role="group"
			aria-label="Setup progress"
		>
			{FORM_STEPS.map(({ key, label }, index) => (
				<div
					key={key}
					title={label}
					className={cn(
						"h-1.5 w-6 rounded-full",
						index <= current ? "bg-primary" : "border border-muted-foreground",
					)}
				/>
			))}
		</div>
	);
}

export function OnboardingWizard() {
	const { showWizard, isLoading, completeOnboarding, skipOnboarding } =
		useOnboarding();

	const [currentStep, setCurrentStep] = useState<WizardStep>("welcome");
	const [property, setProperty] = useState<OnboardingProperty | undefined>();
	const [unit, setUnit] = useState<OnboardingUnit | undefined>();
	const [hasLease, setHasLease] = useState(false);
	const [isDismissed, setIsDismissed] = useState(false);

	const isOpen = !isLoading && showWizard && !isDismissed;
	const finish = () => setCurrentStep("complete");

	const handleDone = () => {
		completeOnboarding();
		setIsDismissed(true);
	};

	const handleOpenChange = (open: boolean) => {
		if (!open) {
			skipOnboarding();
			setIsDismissed(true);
		}
	};

	const formStep = FORM_STEPS.findIndex(({ key }) => key === currentStep);

	return (
		<Dialog open={isOpen} onOpenChange={handleOpenChange}>
			<DialogContent showCloseButton={true}>
				<DialogHeader>
					{/* The right padding keeps the bars clear of the close button. */}
					<div className="flex items-center justify-between gap-4 pr-10">
						<DialogTitle className="text-base">
							{currentStep === "welcome" && "Getting Started"}
							{currentStep === "complete" && "Setup Complete"}
							{formStep >= 0 && (
								<span>
									Step {formStep + 1} of {FORM_STEPS.length}
								</span>
							)}
						</DialogTitle>
						{formStep >= 0 && <StepIndicator current={formStep} />}
					</div>
					<VisuallyHidden.Root asChild>
						<DialogDescription>
							Set up your TenantFlow account by adding a property, a unit and
							its tenant. Each step saves as you go. Skip a step, or close the
							dialog to finish later.
						</DialogDescription>
					</VisuallyHidden.Root>
				</DialogHeader>

				{currentStep === "welcome" && (
					<OnboardingStepWelcome
						onNext={() => setCurrentStep("property")}
						onSkip={() => handleOpenChange(false)}
					/>
				)}

				{currentStep === "property" && (
					<OnboardingStepProperty
						onNext={(created) => {
							setProperty(created);
							setCurrentStep("unit");
						}}
						onSkip={finish}
					/>
				)}

				{currentStep === "unit" && property && (
					<OnboardingStepUnit
						property={property}
						onNext={(created) => {
							setUnit(created);
							setCurrentStep("tenant");
						}}
						onSkip={finish}
					/>
				)}

				{currentStep === "tenant" && unit && (
					<OnboardingStepTenant
						unit={unit}
						onNext={() => {
							setHasLease(true);
							finish();
						}}
						onSkip={finish}
					/>
				)}

				{currentStep === "complete" && (
					<OnboardingStepComplete
						onDone={handleDone}
						propertyId={property?.id}
						unitId={unit?.id}
						hasLease={hasLease}
					/>
				)}
			</DialogContent>
		</Dialog>
	);
}
