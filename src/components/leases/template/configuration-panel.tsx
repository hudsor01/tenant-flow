"use client";

import type {
	ComponentProps,
	Dispatch,
	InputHTMLAttributes,
	SetStateAction,
} from "react";
import { useId } from "react";
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "#components/ui/card";
import { Checkbox } from "#components/ui/checkbox";
import { Field, FieldDescription, FieldLabel } from "#components/ui/field";
import { Input } from "#components/ui/input";
import { DateInputWithYearMessage } from "#lib/forms/fields/date-input";
import { cn } from "#lib/utils";

export interface LeaseBuilderInputs {
	ownerName: string;
	ownerAddress: string;
	tenantNames: string;
	propertyAddress: string;
	rent_amount: string;
	security_deposit: string;
	rentDueDay: string;
	leasestart_date: string;
	leaseEndDate: string;
	late_fee_amount: string;
	gracePeriodDays: string;
}

interface ConfigurationPanelProps {
	builderInputs: LeaseBuilderInputs;
	onChange: Dispatch<SetStateAction<LeaseBuilderInputs>>;
	includeStateDisclosures: boolean;
	onToggleStateDisclosures: () => void;
	includeFederalDisclosures: boolean;
	onToggleFederalDisclosures: () => void;
}

export function ConfigurationPanel({
	builderInputs,
	onChange,
	includeStateDisclosures,
	onToggleStateDisclosures,
	includeFederalDisclosures,
	onToggleFederalDisclosures,
}: ConfigurationPanelProps) {
	return (
		<Card className="shadow-sm">
			<CardHeader>
				<CardTitle className="text-base">Lease Details</CardTitle>
				<CardDescription>
					Provide base information to personalize the clause text.
				</CardDescription>
			</CardHeader>
			<CardContent className="space-y-3 text-sm">
				<LabeledInput
					label="Owner name"
					value={builderInputs.ownerName}
					onChange={(event) =>
						onChange((prev) => ({ ...prev, ownerName: event.target.value }))
					}
				/>
				<LabeledInput
					label="Owner address"
					value={builderInputs.ownerAddress}
					onChange={(event) =>
						onChange((prev) => ({ ...prev, ownerAddress: event.target.value }))
					}
				/>
				<LabeledInput
					label="Tenant names"
					helpText="Separate multiple tenants with semicolons"
					value={builderInputs.tenantNames}
					onChange={(event) =>
						onChange((prev) => ({ ...prev, tenantNames: event.target.value }))
					}
				/>
				<LabeledInput
					label="Premises address"
					value={builderInputs.propertyAddress}
					onChange={(event) =>
						onChange((prev) => ({
							...prev,
							propertyAddress: event.target.value,
						}))
					}
				/>
				<div className="grid grid-cols-2 gap-3">
					<LabeledInput
						label="Rent (USD)"
						value={builderInputs.rent_amount}
						onChange={(event) =>
							onChange((prev) => ({ ...prev, rent_amount: event.target.value }))
						}
					/>
					<LabeledInput
						label="Deposit (USD)"
						value={builderInputs.security_deposit}
						onChange={(event) =>
							onChange((prev) => ({
								...prev,
								security_deposit: event.target.value,
							}))
						}
					/>
				</div>
				<div className="grid grid-cols-2 gap-3">
					<LabeledInput
						label="Rent due day"
						type="number"
						value={builderInputs.rentDueDay}
						onChange={(event) =>
							onChange((prev) => ({ ...prev, rentDueDay: event.target.value }))
						}
					/>
					<LabeledInput
						label="Grace period (days)"
						type="number"
						value={builderInputs.gracePeriodDays}
						onChange={(event) =>
							onChange((prev) => ({
								...prev,
								gracePeriodDays: event.target.value,
							}))
						}
					/>
				</div>
				<div className="grid grid-cols-2 gap-3">
					<LabeledDateInput
						label="Lease start"
						value={builderInputs.leasestart_date}
						onChange={(event) =>
							onChange((prev) => ({
								...prev,
								leasestart_date: event.target.value,
							}))
						}
					/>
					<LabeledDateInput
						label="Lease end"
						value={builderInputs.leaseEndDate}
						onChange={(event) =>
							onChange((prev) => ({
								...prev,
								leaseEndDate: event.target.value,
							}))
						}
					/>
				</div>
				<LabeledInput
					label="Late fee (USD)"
					value={builderInputs.late_fee_amount}
					onChange={(event) =>
						onChange((prev) => ({
							...prev,
							late_fee_amount: event.target.value,
						}))
					}
				/>

				<div className="flex flex-col gap-2 pt-4">
					<Field orientation="horizontal" className="gap-2">
						<Checkbox
							id="include-state-disclosures"
							checked={includeStateDisclosures}
							onCheckedChange={onToggleStateDisclosures}
						/>
						<FieldLabel htmlFor="include-state-disclosures">
							Include state notes and disclosure acknowledgment
						</FieldLabel>
					</Field>
					<Field orientation="horizontal" className="gap-2">
						<Checkbox
							id="include-federal-disclosures"
							checked={includeFederalDisclosures}
							onCheckedChange={onToggleFederalDisclosures}
						/>
						<FieldLabel htmlFor="include-federal-disclosures">
							Include federal notices
						</FieldLabel>
					</Field>
				</div>
			</CardContent>
		</Card>
	);
}

function LabeledInput(
	props: InputHTMLAttributes<HTMLInputElement> & {
		label: string;
		helpText?: string;
	},
) {
	const { label, helpText, ...inputProps } = props;
	const id = useId();
	return (
		<Field className="gap-1">
			<FieldLabel htmlFor={id} className="text-xs text-muted-foreground">
				{label}
			</FieldLabel>
			<Input
				id={id}
				{...inputProps}
				className={cn("text-sm", inputProps.className)}
			/>
			{helpText ? (
				<FieldDescription className="text-xs">{helpText}</FieldDescription>
			) : null}
		</Field>
	);
}

function LabeledDateInput({
	label,
	...inputProps
}: Omit<ComponentProps<typeof DateInputWithYearMessage>, "id"> & {
	label: string;
}) {
	const id = useId();
	return (
		<Field className="gap-1">
			<FieldLabel htmlFor={id} className="text-xs text-muted-foreground">
				{label}
			</FieldLabel>
			<DateInputWithYearMessage id={id} {...inputProps} className="text-sm" />
		</Field>
	);
}
