"use client";

import { DoorOpen } from "lucide-react";
import { useCreateUnitMutation } from "#hooks/api/use-unit";
import {
	type PropertyType,
	SINGLE_UNIT_PROPERTY_TYPES,
} from "#lib/constants/status-types";
import { useAppForm } from "#lib/forms/form-hook";
import { createLogger } from "#lib/frontend-logger";
import { optionalNumber, unitFormFieldSchemas } from "#lib/validation/units";
import { OnboardingStepActions, OnboardingStepHeader } from "./step-parts";

const logger = createLogger({ component: "OnboardingStepUnit" });

/** The unit the step added, which the next step's lease is for. */
export interface OnboardingUnit {
	id: string;
	rentAmount: number;
}

interface OnboardingStepUnitProps {
	property: { id: string; type: PropertyType };
	onNext: (unit: OnboardingUnit) => void;
	onSkip: () => void;
}

/** Unit step: one unit with its rent; the property page adds the others. */
export function OnboardingStepUnit({
	property,
	onNext,
	onSkip,
}: OnboardingStepUnitProps) {
	const createUnit = useCreateUnitMutation();
	const single = SINGLE_UNIT_PROPERTY_TYPES.includes(property.type);

	const form = useAppForm({
		defaultValues: {
			// A house has one unit, and its owner no number for it.
			unit_number: single ? "Main House" : "",
			rent_amount: "",
			bedrooms: "",
			bathrooms: "",
		},
		onSubmit: async ({ value }) => {
			try {
				const unit = await createUnit.mutateAsync({
					property_id: property.id,
					unit_number: value.unit_number.trim(),
					rent_amount: Number(value.rent_amount),
					bedrooms: optionalNumber(value.bedrooms),
					bathrooms: optionalNumber(value.bathrooms),
					rent_currency: "USD",
					rent_period: "monthly",
					status: "available",
				});
				onNext({ id: unit.id, rentAmount: unit.rent_amount });
			} catch (error) {
				// The mutation's onError owns the toast.
				logger.error("Setup could not add the unit", {
					error: error instanceof Error ? error.message : String(error),
				});
			}
		},
	});

	return (
		<div className="flex flex-col gap-4">
			<OnboardingStepHeader
				icon={DoorOpen}
				title={single ? "Add its rent" : "Add a unit"}
				description={
					single
						? "What the home rents for each month."
						: "Start with one. You can add the others later."
				}
			/>
			<form
				noValidate
				onSubmit={(event) => {
					event.preventDefault();
					void form.handleSubmit();
				}}
				className="flex flex-col gap-3"
			>
				<form.AppField
					name="unit_number"
					validators={{ onChange: unitFormFieldSchemas.unit_number }}
				>
					{(field) => (
						<field.TextField
							label="Unit number or name"
							placeholder="e.g. 1A"
							className="h-11"
						/>
					)}
				</form.AppField>
				<form.AppField
					name="rent_amount"
					validators={{ onChange: unitFormFieldSchemas.rent_amount }}
				>
					{(field) => (
						<field.TextField
							label="Monthly rent ($)"
							placeholder="1500"
							inputMode="numeric"
							className="h-11"
						/>
					)}
				</form.AppField>
				<div className="grid grid-cols-2 gap-3">
					<form.AppField
						name="bedrooms"
						validators={{ onChange: unitFormFieldSchemas.bedrooms }}
					>
						{(field) => (
							<field.TextField
								label="Bedrooms (optional)"
								inputMode="numeric"
								className="h-11"
							/>
						)}
					</form.AppField>
					<form.AppField
						name="bathrooms"
						validators={{ onChange: unitFormFieldSchemas.bathrooms }}
					>
						{(field) => (
							<field.TextField
								label="Bathrooms (optional)"
								inputMode="decimal"
								className="h-11"
							/>
						)}
					</form.AppField>
				</div>
				<OnboardingStepActions
					label="Save unit"
					isPending={createUnit.isPending}
					onSkip={onSkip}
				/>
			</form>
		</div>
	);
}
