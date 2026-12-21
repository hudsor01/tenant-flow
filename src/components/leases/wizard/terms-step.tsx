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
import { DateInput } from "#lib/forms/fields/date-input";
import { cn } from "#lib/utils";
import type { TermsStepData } from "#lib/validation/lease-wizard.schemas";

/**
 * Duration preset: a fixed term in months, or month-to-month. null = custom
 * (no preset).
 */
export type DurationPreset = "month-to-month" | 6 | 12 | 24 | null;

const DURATION_PRESETS: {
	label: string;
	value: Exclude<DurationPreset, null>;
}[] = [
	// QA 2026-11-29 F36: month-to-month has no end date. The preset set the
	// start date plus one month, so the lease expired after its first month.
	{ label: "Month-to-month (no end date)", value: "month-to-month" },
	{ label: "6 months", value: 6 },
	{ label: "12 months", value: 12 },
	{ label: "24 months", value: 24 },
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

	// A null end date is month-to-month (QA 2026-11-29 F36): the End Date
	// field is disabled and empty until a fixed term is chosen.
	const isMonthToMonth = data.end_date === null;

	const handlePresetSelect = (preset: Exclude<DurationPreset, null>) => {
		onDurationChange(preset);
		if (preset === "month-to-month") {
			onChange({ ...data, end_date: null });
			return;
		}
		if (data.start_date) {
			onChange({
				...data,
				end_date: calculateEndDate(data.start_date, preset),
			});
		} else if (isMonthToMonth) {
			// Leaving month-to-month with no start date: the end date is unset,
			// not "no end date".
			const { end_date: _monthToMonth, ...rest } = data;
			onChange(rest);
		}
	};

	const handleStartDateChange = (startDate: string) => {
		const updates: Partial<TermsStepData> = { ...data, start_date: startDate };
		if (typeof selectedDuration === "number" && startDate && !isMonthToMonth) {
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
					{DURATION_PRESETS.map((preset) => {
						const pressed =
							preset.value === "month-to-month"
								? isMonthToMonth
								: !isMonthToMonth && selectedDuration === preset.value;
						return (
							<Button
								key={preset.value}
								type="button"
								variant={pressed ? "default" : "outline"}
								size="sm"
								aria-pressed={pressed}
								className={cn(
									"transition-colors",
									pressed && "ring-2 ring-ring ring-offset-1",
								)}
								onClick={() => handlePresetSelect(preset.value)}
							>
								{preset.label}
							</Button>
						);
					})}
				</div>

				{/* Dates */}
				<div className="grid grid-cols-1 gap-4 @min-[24rem]/terms-step:grid-cols-2">
					<Field data-invalid={Boolean(errors?.start_date)}>
						<FieldLabel htmlFor="start_date">Start Date *</FieldLabel>
						<DateInput
							id="start_date"
							aria-invalid={Boolean(errors?.start_date)}
							value={data.start_date ?? ""}
							onChange={(e) => handleStartDateChange(e.target.value)}
						/>
						{errors?.start_date ? (
							<FieldError>{errors.start_date}</FieldError>
						) : null}
					</Field>
					<Field
						data-invalid={Boolean(errors?.end_date)}
						data-disabled={isMonthToMonth}
					>
						<FieldLabel htmlFor="end_date">
							{isMonthToMonth ? "End Date" : "End Date *"}
						</FieldLabel>
						<DateInput
							id="end_date"
							aria-invalid={Boolean(errors?.end_date)}
							value={data.end_date ?? ""}
							disabled={isMonthToMonth}
							onChange={(e) => handleEndDateChange(e.target.value)}
						/>
						{isMonthToMonth ? (
							<FieldDescription>
								No end date: runs month to month until terminated
							</FieldDescription>
						) : typeof selectedDuration === "number" ? (
							<FieldDescription>Auto-calculated from preset</FieldDescription>
						) : null}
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
