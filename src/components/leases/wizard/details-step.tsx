"use client";

import { AlertTriangle } from "lucide-react";
import { Checkbox } from "#components/ui/checkbox";
import {
	Field,
	FieldError,
	FieldGroup,
	FieldLabel,
	FieldLegend,
	FieldSet,
} from "#components/ui/field";
import { Input } from "#components/ui/input";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "#components/ui/select";
import { Switch } from "#components/ui/switch";
import { Textarea } from "#components/ui/textarea";
import { stateNames } from "#lib/templates/lease-template";
import {
	type LeaseDetailsStepData,
	usStateSchema,
} from "#lib/validation/lease-wizard.schemas";
import { UTILITY_OPTIONS } from "./utility-options";

interface DetailsStepProps {
	data: Partial<LeaseDetailsStepData>;
	onChange: (data: Partial<LeaseDetailsStepData>) => void;
	/** Per-field validation messages surfaced on a failed step advance (FORM-09). */
	errors?: Partial<Record<string, string>>;
}

// Every code the lease schema accepts (50 states and DC), by name.
const US_STATES = usStateSchema.options
	.map((code) => ({ value: code, label: stateNames[code] }))
	.sort((a, b) => a.label.localeCompare(b.label));

export function DetailsStep({ data, onChange, errors }: DetailsStepProps) {
	const handleChange = <K extends keyof LeaseDetailsStepData>(
		field: K,
		value: LeaseDetailsStepData[K],
	) => {
		onChange({ ...data, [field]: value });
	};

	// B-06: a utility is either included in rent or the tenant's, never both.
	// Checking it in one list removes it from the other (the schema rejects an
	// overlap too, for data that reaches it any other way).
	const toggleUtility = (
		field: "utilities_included" | "tenant_responsible_utilities",
		utility: string,
	) => {
		const other =
			field === "utilities_included"
				? "tenant_responsible_utilities"
				: "utilities_included";
		const current = data[field] || [];
		if (current.includes(utility)) {
			handleChange(
				field,
				current.filter((u) => u !== utility),
			);
			return;
		}
		onChange({
			...data,
			[field]: [...current, utility],
			[other]: (data[other] || []).filter((u) => u !== utility),
		});
	};

	const dollarsToDisplay = (value: number | undefined) =>
		value === undefined ? "" : value.toString();

	// Pet deposit/rent map to integer columns — round to whole dollars so a stray
	// cents entry can never reach the insert (the input also uses step="1").
	const parseDollars = (value: string): number | undefined => {
		if (value === "") return undefined;
		const num = Number.parseFloat(value);
		return Number.isNaN(num) ? undefined : Math.round(num);
	};

	return (
		<div className="space-y-6">
			<div>
				<h3 className="text-lg font-medium mb-4">Lease Details</h3>
				<p className="text-muted-foreground text-sm mb-6">
					Configure occupancy limits, pet policy, utilities, and required
					disclosures.
				</p>
			</div>

			<div className="space-y-4">
				<h4 className="font-medium">Occupancy</h4>
				<div className="grid grid-cols-2 gap-4">
					<Field data-invalid={Boolean(errors?.max_occupants)}>
						<FieldLabel htmlFor="max_occupants">Maximum Occupants</FieldLabel>
						<Input
							id="max_occupants"
							aria-invalid={Boolean(errors?.max_occupants)}
							type="number"
							min="1"
							max="20"
							placeholder="e.g. 2"
							value={data.max_occupants || ""}
							onChange={(e) =>
								handleChange(
									"max_occupants",
									parseInt(e.target.value, 10) || undefined,
								)
							}
						/>
						{errors?.max_occupants ? (
							<FieldError>{errors.max_occupants}</FieldError>
						) : null}
					</Field>
					<Field>
						<FieldLabel htmlFor="governing_state">Governing State</FieldLabel>
						<Select
							value={data.governing_state || "TX"}
							onValueChange={(value) =>
								handleChange(
									"governing_state",
									value as LeaseDetailsStepData["governing_state"],
								)
							}
						>
							<SelectTrigger id="governing_state">
								<SelectValue placeholder="Select state" />
							</SelectTrigger>
							<SelectContent>
								{US_STATES.map((state) => (
									<SelectItem key={state.value} value={state.value}>
										{state.label}
									</SelectItem>
								))}
							</SelectContent>
						</Select>
					</Field>
				</div>
			</div>

			<div className="space-y-4">
				<div className="flex items-center justify-between">
					<h4 className="font-medium">Pet Policy</h4>
					<Field orientation="horizontal" className="w-auto gap-2">
						<Switch
							id="pets_allowed"
							checked={data.pets_allowed || false}
							onCheckedChange={(checked) =>
								handleChange("pets_allowed", checked)
							}
						/>
						<FieldLabel htmlFor="pets_allowed">Pets Allowed</FieldLabel>
					</Field>
				</div>

				{data.pets_allowed && (
					<div className="grid grid-cols-2 gap-4 pl-4 border-l-2 border-muted">
						<Field data-invalid={Boolean(errors?.pet_deposit)}>
							<FieldLabel htmlFor="pet_deposit">Pet Deposit ($)</FieldLabel>
							<Input
								id="pet_deposit"
								aria-invalid={Boolean(errors?.pet_deposit)}
								type="number"
								step="1"
								min="0"
								placeholder="0"
								value={dollarsToDisplay(data.pet_deposit ?? undefined)}
								onChange={(e) =>
									handleChange("pet_deposit", parseDollars(e.target.value))
								}
							/>
							{errors?.pet_deposit ? (
								<FieldError>{errors.pet_deposit}</FieldError>
							) : null}
						</Field>
						<Field data-invalid={Boolean(errors?.pet_rent)}>
							<FieldLabel htmlFor="pet_rent">Monthly Pet Rent ($)</FieldLabel>
							<Input
								id="pet_rent"
								aria-invalid={Boolean(errors?.pet_rent)}
								type="number"
								step="1"
								min="0"
								placeholder="0"
								value={dollarsToDisplay(data.pet_rent ?? undefined)}
								onChange={(e) =>
									handleChange("pet_rent", parseDollars(e.target.value))
								}
							/>
							{errors?.pet_rent ? (
								<FieldError>{errors.pet_rent}</FieldError>
							) : null}
						</Field>
					</div>
				)}
			</div>

			<div className="space-y-4">
				<h4 className="font-medium">Utilities</h4>
				{/* Each list's checkboxes share their labels with the other's, so a
				    checkbox is named by its utility and its list ("Water Included in
				    Rent"), not by the utility alone. */}
				<div className="grid grid-cols-2 gap-6">
					<FieldSet>
						<FieldLegend id="utilities-included-legend" variant="label">
							Included in Rent
						</FieldLegend>
						<FieldGroup
							data-slot="checkbox-group"
							className="data-[slot=checkbox-group]:gap-2"
						>
							{UTILITY_OPTIONS.map((utility) => (
								<Field
									key={utility.value}
									orientation="horizontal"
									className="gap-2"
								>
									<Checkbox
										id={`included-${utility.value}`}
										aria-labelledby={`included-${utility.value}-label utilities-included-legend`}
										checked={(data.utilities_included || []).includes(
											utility.value,
										)}
										onCheckedChange={() =>
											toggleUtility("utilities_included", utility.value)
										}
									/>
									<FieldLabel
										id={`included-${utility.value}-label`}
										htmlFor={`included-${utility.value}`}
										className="font-normal"
									>
										{utility.label}
									</FieldLabel>
								</Field>
							))}
						</FieldGroup>
					</FieldSet>
					<FieldSet>
						<FieldLegend id="utilities-tenant-legend" variant="label">
							Tenant Responsible
						</FieldLegend>
						<FieldGroup
							data-slot="checkbox-group"
							className="data-[slot=checkbox-group]:gap-2"
						>
							{UTILITY_OPTIONS.map((utility) => (
								<Field
									key={utility.value}
									orientation="horizontal"
									className="gap-2"
									data-invalid={Boolean(errors?.tenant_responsible_utilities)}
								>
									<Checkbox
										id={`tenant-${utility.value}`}
										aria-labelledby={`tenant-${utility.value}-label utilities-tenant-legend`}
										aria-invalid={Boolean(errors?.tenant_responsible_utilities)}
										checked={(data.tenant_responsible_utilities || []).includes(
											utility.value,
										)}
										onCheckedChange={() =>
											toggleUtility(
												"tenant_responsible_utilities",
												utility.value,
											)
										}
									/>
									<FieldLabel
										id={`tenant-${utility.value}-label`}
										htmlFor={`tenant-${utility.value}`}
										className="font-normal"
									>
										{utility.label}
									</FieldLabel>
								</Field>
							))}
						</FieldGroup>
						{errors?.tenant_responsible_utilities ? (
							<FieldError>{errors.tenant_responsible_utilities}</FieldError>
						) : null}
					</FieldSet>
				</div>
			</div>

			<Field data-invalid={Boolean(errors?.property_rules)}>
				<FieldLabel htmlFor="property_rules">Property Rules</FieldLabel>
				<Textarea
					id="property_rules"
					aria-invalid={Boolean(errors?.property_rules)}
					placeholder="Enter any additional property rules or restrictions..."
					rows={4}
					maxLength={5000}
					value={data.property_rules || ""}
					onChange={(e) => handleChange("property_rules", e.target.value)}
				/>
				{errors?.property_rules ? (
					<FieldError>{errors.property_rules}</FieldError>
				) : null}
			</Field>

			<div className="space-y-4 p-4 border rounded-lg bg-muted/50">
				<div className="flex items-start gap-3">
					<AlertTriangle className="h-5 w-5 text-warning-text mt-0.5" />
					<div className="space-y-3 flex-1">
						<h4 className="font-medium">Lead-Based Paint Disclosure</h4>
						<p className="text-sm text-muted-foreground">
							Federal law requires disclosure of known lead-based paint hazards
							for housing built before 1978.
						</p>

						<Field orientation="horizontal" className="gap-2">
							<Checkbox
								id="property_built_before_1978"
								checked={data.property_built_before_1978 || false}
								onCheckedChange={(checked) =>
									handleChange("property_built_before_1978", !!checked)
								}
							/>
							<FieldLabel
								htmlFor="property_built_before_1978"
								className="font-normal"
							>
								Property was built before 1978
							</FieldLabel>
						</Field>

						{data.property_built_before_1978 && (
							<Field
								orientation="horizontal"
								className="gap-2 pl-6"
								data-invalid={Boolean(
									errors?.lead_paint_disclosure_acknowledged,
								)}
							>
								<Checkbox
									id="lead_paint_disclosure_acknowledged"
									aria-invalid={Boolean(
										errors?.lead_paint_disclosure_acknowledged,
									)}
									checked={data.lead_paint_disclosure_acknowledged || false}
									onCheckedChange={(checked) =>
										handleChange(
											"lead_paint_disclosure_acknowledged",
											!!checked,
										)
									}
								/>
								<FieldLabel
									htmlFor="lead_paint_disclosure_acknowledged"
									className="font-normal text-sm"
								>
									I acknowledge that lead-based paint disclosure has been
									provided to the tenant *
								</FieldLabel>
							</Field>
						)}

						{errors?.lead_paint_disclosure_acknowledged ? (
							<FieldError>
								{errors.lead_paint_disclosure_acknowledged}
							</FieldError>
						) : null}
					</div>
				</div>
			</div>
		</div>
	);
}
