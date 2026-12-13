"use client";

import { Building2 } from "lucide-react";
import { useState } from "react";
import { Button } from "#components/ui/button";
import { Field, FieldLabel } from "#components/ui/field";
import { Input } from "#components/ui/input";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "#components/ui/select";
import { useCreatePropertyMutation } from "#hooks/api/use-property-mutations";
import {
	PROPERTY_TYPE_OPTIONS,
	type PropertyType,
	toPropertyType,
} from "#lib/constants/status-types";
import type { PropertyCreate } from "#lib/validation/properties";

interface OnboardingStepPropertyProps {
	/** With the new property's id, for the next step's "Add its units". */
	onNext: (propertyId?: string) => void;
	onSkip: () => void;
}

/**
 * Property step - simplified property creation form in the onboarding wizard
 */
export function OnboardingStepProperty({
	onNext,
	onSkip,
}: OnboardingStepPropertyProps) {
	const createProperty = useCreatePropertyMutation();

	const [name, setName] = useState("");
	const [addressLine1, setAddressLine1] = useState("");
	const [city, setCity] = useState("");
	const [state, setState] = useState("");
	const [postalCode, setPostalCode] = useState("");
	const [propertyType, setPropertyType] =
		useState<PropertyType>("SINGLE_FAMILY");

	const handleSubmit = async (e: React.SubmitEvent) => {
		e.preventDefault();

		if (
			!name.trim() ||
			!addressLine1.trim() ||
			!city.trim() ||
			!state.trim() ||
			!postalCode.trim()
		) {
			return;
		}

		const propertyData: PropertyCreate = {
			name: name.trim(),
			address_line1: addressLine1.trim(),
			city: city.trim(),
			state: state.trim().toUpperCase(),
			postal_code: postalCode.trim(),
			country: "US",
			property_type: propertyType,
			status: "active",
		};

		createProperty.mutate(propertyData, {
			onSuccess: (created) => {
				onNext(created?.id);
			},
		});
	};

	return (
		<div className="flex flex-col gap-4">
			<div className="flex items-center gap-3">
				<div className="flex items-center justify-center w-10 h-10 rounded-full bg-primary/10 shrink-0">
					<Building2 className="w-5 h-5 text-primary" aria-hidden="true" />
				</div>
				<div>
					<h3 className="font-semibold">Add Your First Property</h3>
					<p className="mb-0 text-sm text-muted-foreground">
						Enter basic details to get started.
					</p>
				</div>
			</div>

			<form onSubmit={handleSubmit} className="flex flex-col gap-3">
				<Field>
					<FieldLabel htmlFor="onboarding-property-name">
						Property Name
					</FieldLabel>
					<Input
						id="onboarding-property-name"
						value={name}
						onChange={(e) => setName(e.target.value)}
						placeholder="e.g. Maple Street House"
						required
						className="h-11"
					/>
				</Field>

				<Field>
					<FieldLabel htmlFor="onboarding-property-type">
						Property Type
					</FieldLabel>
					<Select
						value={propertyType}
						onValueChange={(val) => {
							const type = toPropertyType(val);
							if (type !== null) setPropertyType(type);
						}}
					>
						<SelectTrigger id="onboarding-property-type" className="h-11">
							<SelectValue placeholder="Select type" />
						</SelectTrigger>
						<SelectContent>
							{PROPERTY_TYPE_OPTIONS.map((type) => (
								<SelectItem key={type.value} value={type.value}>
									{type.label}
								</SelectItem>
							))}
						</SelectContent>
					</Select>
				</Field>

				<Field>
					<FieldLabel htmlFor="onboarding-property-address">
						Street Address
					</FieldLabel>
					<Input
						id="onboarding-property-address"
						value={addressLine1}
						onChange={(e) => setAddressLine1(e.target.value)}
						placeholder="e.g. 123 Maple Street"
						required
						className="h-11"
					/>
				</Field>

				<div className="grid grid-cols-3 gap-3">
					<Field>
						<FieldLabel htmlFor="onboarding-property-city">City</FieldLabel>
						<Input
							id="onboarding-property-city"
							value={city}
							onChange={(e) => setCity(e.target.value)}
							placeholder="Austin"
							required
							className="h-11"
						/>
					</Field>
					<Field>
						<FieldLabel htmlFor="onboarding-property-state">State</FieldLabel>
						<Input
							id="onboarding-property-state"
							value={state}
							onChange={(e) => setState(e.target.value)}
							placeholder="TX"
							maxLength={2}
							required
							className="h-11"
						/>
					</Field>
					<Field>
						<FieldLabel htmlFor="onboarding-property-zip">ZIP</FieldLabel>
						<Input
							id="onboarding-property-zip"
							value={postalCode}
							onChange={(e) => setPostalCode(e.target.value)}
							placeholder="78701"
							maxLength={10}
							required
							className="h-11"
						/>
					</Field>
				</div>

				<div className="flex gap-2 pt-2">
					<Button
						type="submit"
						disabled={createProperty.isPending}
						className="min-h-11 flex-1"
					>
						{createProperty.isPending ? "Saving..." : "Add Property"}
					</Button>
					<Button
						type="button"
						variant="outline"
						onClick={onSkip}
						className="min-h-11"
					>
						Skip
					</Button>
				</div>
			</form>
		</div>
	);
}
