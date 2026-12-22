"use client";

import { Building2 } from "lucide-react";
import { useState } from "react";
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
import { OnboardingStepActions, OnboardingStepHeader } from "./step-parts";

/** The property the step added. */
export interface OnboardingProperty {
	id: string;
	type: PropertyType;
}

interface OnboardingStepPropertyProps {
	/** With the new property, which the next step adds a unit to. */
	onNext: (property: OnboardingProperty) => void;
	onSkip: () => void;
}

/**
 * Property step - simplified property creation form in the onboarding wizard
 */
export function OnboardingStepProperty({
	onNext,
	onSkip,
}: OnboardingStepPropertyProps) {
	const createProperty = useCreatePropertyMutation({ quiet: true });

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
				onNext({ id: created.id, type: propertyType });
			},
		});
	};

	return (
		<div className="flex flex-col gap-4">
			<OnboardingStepHeader
				icon={Building2}
				title="Add your first property"
				description="Its name and address."
			/>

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

				<OnboardingStepActions
					label="Save property"
					isPending={createProperty.isPending}
					onSkip={onSkip}
				/>
			</form>
		</div>
	);
}
