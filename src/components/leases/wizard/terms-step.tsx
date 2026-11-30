"use client";

/**
 * Lease Creation Wizard - Step 2: Terms
 * Dates and financial details with duration presets
 *
 * Note: Validation is handled by Zod schemas in #lib/validation/lease-wizard.schemas.ts
 * This component only handles display/input - uses type="text" with inputMode for mobile keyboards
 */
import { Button } from "#components/ui/button";
import {
	Field,
	FieldDescription,
	FieldError,
	FieldGroup,
	FieldLabel,
} from "#components/ui/field";
import { Input } from "#components/ui/input";
import { formatLocalYmd, parseLocalYmd } from "#lib/formatters/date";
import { cn } from "#lib/utils";
import type { TermsStepData } from "#lib/validation/lease-wizard.schemas";

/** Duration preset in months. null = custom (no preset). */
export type DurationPreset = 1 | 6 | 12 | 24 | null;

const DURATION_PRESETS: {
	label: string;
	months: Exclude<DurationPreset, null>;
}[] = [
	{ label: "Month-to-month", months: 1 },
	{ label: "6 months", months: 6 },
	{ label: "12 months", months: 12 },
	{ label: "24 months", months: 24 },
];

/**
 * Calculate lease end date from start date + N months.
 * Advances by N months, then subtracts 1 day (e.g. Jan 1 + 12 months = Dec 31).
 */
function calculateEndDate(startDate: string, months: number): string {
	const date = parseLocalYmd(startDate);
	if (!date) return startDate;
	date.setMonth(date.getMonth() + months);
	date.setDate(date.getDate() - 1);
	return formatLocalYmd(date);
}

interface TermsStepProps {
	data: Partial<TermsStepData>;
	onChange: (data: Partial<TermsStepData>) => void;
	selectedDuration: DurationPreset;
	onDurationChange: (duration: DurationPreset) => void;
	/** Per-field validation messages surfaced on a failed step advance (FORM-09). */
	errors?: Partial<Record<string, string>>;
}

export function TermsStep({
	data,
	onChange,
	selectedDuration,
	onDurationChange,
	errors,
}: TermsStepProps) {
	const handleChange = (field: keyof TermsStepData, value: string | number) => {
		onChange({ ...data, [field]: value });
	};

	// Display the dollar value as a string (empty when 0/undefined)
	const dollarsToDisplay = (value: number | undefined): string => {
		if (value === undefined || value === 0) return "";
		return value.toString();
	};

	// Parse a dollar input (strips non-numeric except decimal), 0 when empty/NaN
	const parseDollars = (value: string): number => {
		const cleaned = value.replace(/[^0-9.]/g, "");
		const num = Number.parseFloat(cleaned);
		return Number.isNaN(num) ? 0 : num;
	};

	// Parse integer input (strips non-numeric)
	const parseInteger = (value: string): number => {
		const cleaned = value.replace(/[^0-9]/g, "");
		const num = parseInt(cleaned, 10);
		return isNaN(num) ? 0 : num;
	};

	const handlePresetSelect = (months: Exclude<DurationPreset, null>) => {
		onDurationChange(months);
		if (data.start_date) {
			onChange({
				...data,
				end_date: calculateEndDate(data.start_date, months),
			});
		}
	};

	const handleStartDateChange = (startDate: string) => {
		const updates: Partial<TermsStepData> = { ...data, start_date: startDate };
		if (selectedDuration && startDate) {
			updates.end_date = calculateEndDate(startDate, selectedDuration);
		}
		onChange(updates);
	};

	const handleEndDateChange = (endDate: string) => {
		onDurationChange(null);
		onChange({ ...data, end_date: endDate });
	};

	// The field grids step on the step's own width, never the viewport's: at
	// 320 three fixed columns left a field 52.67px, and the late fee's
	// "Optional, defaults to $0" ran 2.3px past it. One column until two
	// fields of 11.5rem fit, three once three do (66.2-39 fix round 4, Part 8e).
	// mb-0 on each description: a flex item of its Field, it kept the base
	// paragraph margin (16px) under it, past the field's own gap.
	return (
		<div className="@container/terms-step space-y-6">
			<div>
				<h3 className="text-lg font-medium mb-4">Lease Terms</h3>
				<p className="text-muted-foreground text-sm mb-6">
					Set the lease duration and financial terms.
				</p>
			</div>

			{/* Duration Presets */}
			<FieldGroup>
				<h4 className="font-medium">Lease Duration</h4>
				<div className="flex flex-wrap gap-2">
					{DURATION_PRESETS.map((preset) => (
						<Button
							key={preset.months}
							type="button"
							variant={
								selectedDuration === preset.months ? "default" : "outline"
							}
							size="sm"
							className={cn(
								"transition-colors",
								selectedDuration === preset.months &&
									"ring-2 ring-ring ring-offset-1",
							)}
							onClick={() => handlePresetSelect(preset.months)}
						>
							{preset.label}
						</Button>
					))}
				</div>

				{/* Dates */}
				<div className="grid grid-cols-1 gap-4 @min-[24rem]/terms-step:grid-cols-2">
					<Field data-invalid={Boolean(errors?.start_date)}>
						<FieldLabel htmlFor="start_date">Start Date *</FieldLabel>
						<Input
							id="start_date"
							aria-invalid={Boolean(errors?.start_date)}
							type="date"
							value={data.start_date ?? ""}
							onChange={(e) => handleStartDateChange(e.target.value)}
						/>
						{errors?.start_date ? (
							<FieldError>{errors.start_date}</FieldError>
						) : null}
					</Field>
					<Field data-invalid={Boolean(errors?.end_date)}>
						<FieldLabel htmlFor="end_date">End Date *</FieldLabel>
						<Input
							id="end_date"
							aria-invalid={Boolean(errors?.end_date)}
							type="date"
							value={data.end_date ?? ""}
							onChange={(e) => handleEndDateChange(e.target.value)}
						/>
						{selectedDuration && (
							<FieldDescription>Auto-calculated from preset</FieldDescription>
						)}
						{errors?.end_date ? (
							<FieldError>{errors.end_date}</FieldError>
						) : null}
					</Field>
				</div>
			</FieldGroup>

			{/* Financial Terms */}
			<FieldGroup>
				<h4 className="font-medium">Financial Terms</h4>
				<div className="grid grid-cols-1 gap-4 @min-[24rem]/terms-step:grid-cols-2">
					<Field data-invalid={Boolean(errors?.rent_amount)}>
						<FieldLabel htmlFor="rent_amount">Monthly Rent ($) *</FieldLabel>
						<Input
							id="rent_amount"
							aria-invalid={Boolean(errors?.rent_amount)}
							type="text"
							inputMode="numeric"
							placeholder="e.g. 1500"
							value={dollarsToDisplay(data.rent_amount)}
							onChange={(e) =>
								handleChange("rent_amount", parseDollars(e.target.value))
							}
						/>
						{errors?.rent_amount ? (
							<FieldError>{errors.rent_amount}</FieldError>
						) : null}
					</Field>
					<Field data-invalid={Boolean(errors?.security_deposit)}>
						<FieldLabel htmlFor="security_deposit">
							Security Deposit ($)
						</FieldLabel>
						<Input
							id="security_deposit"
							aria-invalid={Boolean(errors?.security_deposit)}
							type="text"
							inputMode="numeric"
							placeholder="0"
							value={dollarsToDisplay(data.security_deposit)}
							onChange={(e) =>
								handleChange("security_deposit", parseDollars(e.target.value))
							}
						/>
						<FieldDescription>Optional, defaults to $0</FieldDescription>
						{errors?.security_deposit ? (
							<FieldError>{errors.security_deposit}</FieldError>
						) : null}
					</Field>
				</div>

				<div className="grid grid-cols-1 gap-4 @min-[24rem]/terms-step:grid-cols-2 @min-[36rem]/terms-step:grid-cols-3">
					<Field data-invalid={Boolean(errors?.payment_day)}>
						<FieldLabel htmlFor="payment_day">Monthly Due Date *</FieldLabel>
						<Input
							id="payment_day"
							aria-invalid={Boolean(errors?.payment_day)}
							type="text"
							inputMode="numeric"
							placeholder="1"
							value={data.payment_day}
							onChange={(e) =>
								handleChange("payment_day", parseInteger(e.target.value))
							}
						/>
						<FieldDescription>Day rent is due (1-31)</FieldDescription>
						{errors?.payment_day ? (
							<FieldError>{errors.payment_day}</FieldError>
						) : null}
					</Field>
					<Field data-invalid={Boolean(errors?.grace_period_days)}>
						<FieldLabel htmlFor="grace_period_days">
							Grace Period (days)
						</FieldLabel>
						<Input
							id="grace_period_days"
							aria-invalid={Boolean(errors?.grace_period_days)}
							type="text"
							inputMode="numeric"
							placeholder="3"
							value={data.grace_period_days ?? ""}
							onChange={(e) =>
								handleChange("grace_period_days", parseInteger(e.target.value))
							}
						/>
						<FieldDescription>Days before late fee</FieldDescription>
						{errors?.grace_period_days ? (
							<FieldError>{errors.grace_period_days}</FieldError>
						) : null}
					</Field>
					<Field data-invalid={Boolean(errors?.late_fee_amount)}>
						<FieldLabel htmlFor="late_fee_amount">Late Fee ($)</FieldLabel>
						<Input
							id="late_fee_amount"
							aria-invalid={Boolean(errors?.late_fee_amount)}
							type="text"
							inputMode="numeric"
							placeholder="0"
							value={dollarsToDisplay(data.late_fee_amount)}
							onChange={(e) =>
								handleChange("late_fee_amount", parseDollars(e.target.value))
							}
						/>
						<FieldDescription>Optional, defaults to $0</FieldDescription>
						{errors?.late_fee_amount ? (
							<FieldError>{errors.late_fee_amount}</FieldError>
						) : null}
					</Field>
				</div>
			</FieldGroup>
		</div>
	);
}
