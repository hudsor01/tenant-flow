import { addMonths, format, parseISO } from "date-fns";
import { Calendar, Info, TrendingUp } from "lucide-react";
import { Button } from "#components/ui/button";
import { Field, FieldLabel } from "#components/ui/field";
import { Input } from "#components/ui/input";
import { MONTH_TO_MONTH_LABEL } from "#lib/constants/status-types";
import { formatFixed } from "#lib/formatters/signed";
import { DateInput } from "#lib/forms/fields/date-input";
import { formatLeaseMoney } from "#lib/utils/currency";

interface CurrentLeaseInfoProps {
	currentRent: number;
	endDate: string | null;
}

export function CurrentLeaseInfo({
	currentRent,
	endDate,
}: CurrentLeaseInfoProps) {
	return (
		<div className="rounded-lg border border-border bg-muted p-4">
			<h4 className="text-sm font-semibold text-foreground mb-2">
				Current Lease
			</h4>
			<div className="space-y-1 text-sm text-muted-foreground">
				<div className="flex justify-between">
					<span>Current Rent:</span>
					<span className="font-medium text-foreground">
						{formatLeaseMoney(currentRent)}/mo
					</span>
				</div>
				{/* A month-to-month lease has no end date (QA 2026-11-29 F36);
				    renewing it sets one, a fixed term from today. */}
				<div className="flex justify-between">
					<span>Ends:</span>
					<span className="font-medium text-foreground">
						{endDate
							? format(parseISO(endDate), "MMM d, yyyy")
							: `${MONTH_TO_MONTH_LABEL} (no end date)`}
					</span>
				</div>
			</div>
		</div>
	);
}

interface DateSelectorProps {
	newEndDate: string;
	leaseEndDate: string | null;
	onDateChange: (date: string) => void;
	onQuickDate: (months: number) => void;
}

export function DateSelector({
	newEndDate,
	leaseEndDate,
	onDateChange,
	onQuickDate,
}: DateSelectorProps) {
	return (
		<Field>
			<FieldLabel
				htmlFor="end-date"
				className="text-muted-foreground text-xs font-medium uppercase tracking-[0.01em]"
			>
				New End Date
			</FieldLabel>
			<div className="flex items-center gap-4">
				<Calendar className="size-5 text-muted-foreground shrink-0" />
				<DateInput
					id="end-date"
					value={newEndDate}
					onChange={(e) => onDateChange(e.target.value)}
					min={
						leaseEndDate
							? format(addMonths(parseISO(leaseEndDate), 1), "yyyy-MM-dd")
							: undefined
					}
					className="flex-1"
				/>
			</div>
			{/* The presets wrap: at 320-352 the three did not fit the dialog and
			    +24 months sat past the viewport, to 354.33px (66.2-39 fix round 4,
			    Part 8e). */}
			{leaseEndDate && (
				<div className="flex flex-wrap gap-2">
					<Button
						type="button"
						variant="outline"
						size="sm"
						onClick={() => onQuickDate(6)}
					>
						+6 months
					</Button>
					<Button
						type="button"
						variant="outline"
						size="sm"
						onClick={() => onQuickDate(12)}
					>
						+12 months
					</Button>
					<Button
						type="button"
						variant="outline"
						size="sm"
						onClick={() => onQuickDate(24)}
					>
						+24 months
					</Button>
				</div>
			)}
		</Field>
	);
}

interface RentAdjustmentProps {
	showRentIncrease: boolean;
	currentRent: number;
	newRentAmount: string;
	onToggle: () => void;
	onRentChange: (value: string) => void;
	/** Terms locked (signed / pending signature) — rent cannot be adjusted. */
	disabled?: boolean;
}

export function RentAdjustment({
	showRentIncrease,
	currentRent,
	newRentAmount,
	onToggle,
	onRentChange,
	disabled = false,
}: RentAdjustmentProps) {
	const newRent = newRentAmount ? Number(newRentAmount) : currentRent;
	const rentIncreaseAmount = newRent - currentRent;
	// The change as it prints, to the cent: a "+" only above zero (and
	// formatLeaseMoney's "-" only below), so a change under half a cent reads
	// "$0 (0.0%)", never "+$0" or "-$0" (-0 folded), as the statements' zero
	// figures do. Rent is whole dollars, so a whole change prints without
	// cents ("+$100"), and one a typed fraction makes keeps them ("-$0.01")
	// (QA 2026-11-29 F30). The percent and the color are the printed
	// change's: a decrease is destructive, and zero an increase's success, as
	// the statements color a zero net figure. A percent that rounds to zero
	// reads "0.0%" (formatFixed), a cent's decrease included.
	const changeCents = Math.round(rentIncreaseAmount * 100);
	const shownChange = changeCents === 0 ? 0 : changeCents / 100;
	const rentIncreasePercent =
		currentRent > 0 ? (shownChange / currentRent) * 100 : 0;

	if (disabled) {
		return (
			<div className="space-y-3">
				{/* A caption, not a label: locked terms render no rent input. */}
				<div className="flex-between">
					<span className="text-muted-foreground text-xs leading-none font-medium uppercase tracking-[0.01em] select-none">
						Rent Adjustment
					</span>
					<Button
						type="button"
						variant="outline"
						size="sm"
						disabled
						aria-label="Adjust Rent: locked because the lease has been sent for signature or signed"
					>
						Adjust Rent
					</Button>
				</div>
				<div className="flex items-start gap-2 rounded-lg bg-muted p-3">
					<Info className="size-4 text-accent-main shrink-0 mt-0.5" />
					<p className="mb-0 text-xs text-muted-foreground">
						Rent cannot be changed after a lease has been sent for signature or
						signed. You can still extend the end date.
					</p>
				</div>
			</div>
		);
	}

	return (
		<Field>
			<div className="flex-between">
				<FieldLabel
					htmlFor="new-rent"
					className="text-muted-foreground text-xs font-medium uppercase tracking-[0.01em]"
				>
					Rent Adjustment
				</FieldLabel>
				<Button type="button" variant="outline" size="sm" onClick={onToggle}>
					{showRentIncrease ? "Keep Same" : "Adjust Rent"}
				</Button>
			</div>
			{showRentIncrease && (
				<div className="space-y-3">
					<div className="relative">
						<span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">
							$
						</span>
						<Input
							id="new-rent"
							type="number"
							min="0"
							step="1"
							value={newRentAmount}
							onChange={(e) => onRentChange(e.target.value)}
							placeholder={currentRent.toString()}
							className="pl-7"
						/>
					</div>
					{newRentAmount && Number(newRentAmount) !== currentRent && (
						<div className="rounded-lg bg-muted p-3">
							<div className="flex items-center gap-2 mb-2">
								<TrendingUp className="size-4 text-accent-main" />
								<span className="typography-small text-foreground">
									Rent Change
								</span>
							</div>
							<div className="space-y-1 text-sm">
								<div className="flex justify-between">
									<span className="text-muted-foreground">Current:</span>
									<span className="font-medium text-foreground">
										{formatLeaseMoney(currentRent)}/mo
									</span>
								</div>
								<div className="flex justify-between">
									<span className="text-muted-foreground">New:</span>
									<span className="font-medium text-foreground">
										{formatLeaseMoney(newRent)}/mo
									</span>
								</div>
								<div className="flex justify-between pt-1 mt-1 border-t border-border">
									<span className="text-muted-foreground">Change:</span>
									<span
										className={`font-semibold ${shownChange < 0 ? "text-destructive-text" : "text-success-text"}`}
									>
										{shownChange > 0 ? "+" : ""}
										{formatLeaseMoney(shownChange)} (
										{formatFixed(rentIncreasePercent, 1)}%)
									</span>
								</div>
							</div>
						</div>
					)}
				</div>
			)}
			{!showRentIncrease && (
				<div className="flex items-start gap-2 rounded-lg bg-muted p-3">
					<Info className="size-4 text-accent-main shrink-0 mt-0.5" />
					<p className="mb-0 text-xs text-muted-foreground">
						New lease will maintain current rent of{" "}
						{formatLeaseMoney(currentRent)}/month
					</p>
				</div>
			)}
		</Field>
	);
}
