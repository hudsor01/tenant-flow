"use client";

import { Building2 } from "lucide-react";
import Link from "next/link";
import { type SubmitEvent, useState } from "react";
import { Button } from "#components/ui/button";
import { Field, FieldLabel } from "#components/ui/field";
import { Input } from "#components/ui/input";
import { useProfile } from "#hooks/api/use-profile";
import { useUpdateProfileMutation } from "#hooks/api/use-profile-mutations";

interface OnboardingStepWelcomeProps {
	onNext: () => void;
	onSkip: () => void;
}

/**
 * Welcome step. It asks for the owner's name when the account has none (an
 * email sign-up): leases and tenant notices print it as the landlord. The
 * name is optional and saves in the background, so it never holds setup up.
 */
export function OnboardingStepWelcome({
	onNext,
	onSkip,
}: OnboardingStepWelcomeProps) {
	const { data: profile } = useProfile();
	const updateProfile = useUpdateProfileMutation({ quiet: true });
	const [firstName, setFirstName] = useState("");
	const [lastName, setLastName] = useState("");
	const asksName =
		profile !== undefined && !profile.first_name && !profile.last_name;

	const handleSubmit = (event: SubmitEvent) => {
		event.preventDefault();
		const first = firstName.trim();
		const last = lastName.trim();
		if (asksName && (first || last)) {
			updateProfile.mutate({
				first_name: first,
				last_name: last,
				email: profile.email,
				// The write sets every field it is sent; the phone stays as it is.
				...(profile.phone ? { phone: profile.phone } : {}),
			});
		}
		onNext();
	};

	return (
		<form
			onSubmit={handleSubmit}
			className="flex flex-col items-center text-center gap-6 py-4"
		>
			<div className="flex items-center justify-center w-16 h-16 rounded-full bg-primary/10">
				<Building2 className="w-8 h-8 text-primary" aria-hidden="true" />
			</div>

			<div className="space-y-2">
				<h2 className="text-xl font-semibold">Let&apos;s get you set up</h2>
				<p className="mb-0 text-sm text-muted-foreground max-w-sm">
					Add a property, a unit and the tenant who lives there. You finish with
					a rent roll that shows who has paid.
				</p>
			</div>

			{asksName ? (
				<div className="grid w-full max-w-sm grid-cols-2 gap-3 text-left">
					<Field>
						<FieldLabel htmlFor="onboarding-first-name">
							Your first name
						</FieldLabel>
						<Input
							id="onboarding-first-name"
							value={firstName}
							onChange={(event) => setFirstName(event.target.value)}
							autoComplete="given-name"
							maxLength={100}
							className="h-11"
						/>
					</Field>
					<Field>
						<FieldLabel htmlFor="onboarding-last-name">Last name</FieldLabel>
						<Input
							id="onboarding-last-name"
							value={lastName}
							onChange={(event) => setLastName(event.target.value)}
							autoComplete="family-name"
							maxLength={100}
							className="h-11"
						/>
					</Field>
					<p className="col-span-2 mb-0 text-sm text-muted-foreground">
						Shown as the landlord on your leases and notices.
					</p>
				</div>
			) : null}

			<div className="flex flex-col gap-2 w-full max-w-xs">
				<Button type="submit" className="min-h-11 w-full">
					Get Started
				</Button>
				<Button asChild variant="outline" className="min-h-11 w-full">
					<Link href="/import" onClick={onSkip}>
						Import a spreadsheet
					</Link>
				</Button>
				<Button asChild variant="outline" className="min-h-11 w-full">
					<Link href="/rent-roll/sample">See a sample first</Link>
				</Button>
				<Button
					type="button"
					variant="ghost"
					onClick={onSkip}
					className="min-h-11 w-full text-muted-foreground"
				>
					Skip for now
				</Button>
			</div>
		</form>
	);
}
