"use client";

/**
 * The rent roll's month picker (66.5 UI-03, D-06): Previous, a Select of
 * every month from the owner's current month back to the earliest ledger
 * month (newest first), Next. Previous stops at the floor, Next at the
 * current month; with no tracked lease ever (`earliestMonth` null) the Select
 * holds only the current month and both arrows are off. An arrow at its
 * bound is aria-disabled, not disabled: the arrow just pressed keeps focus
 * when the month it reaches is the last one, rather than dropping it to the
 * page (the reports' export buttons do the same).
 *
 * Months are `YYYY-MM` text and step on integers (`rent-roll-month.ts`), so
 * `YYYY-MM` strings also compare in calendar order. The trigger's name leads
 * with the month it shows (WCAG 2.5.3, the cash-flow header precedent).
 */

import { ChevronLeft, ChevronRight } from "lucide-react";
import { UNAVAILABLE_OUTLINE_BUTTON_CLASSES } from "#components/shared/unavailable-outline-button";
import { IconButton } from "#components/ui/icon-button";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "#components/ui/select";
import {
	rentRollMonthLabel,
	rentRollMonthOptions,
	shiftRentRollMonth,
} from "./rent-roll-month";

interface MonthPickerProps {
	/** The month shown, `YYYY-MM`, already validated by the page. */
	month: string;
	/** The owner's current month, `YYYY-MM`: the newest the roll offers. */
	currentMonth: string;
	/** The earliest ledger month, `YYYY-MM`, or null when nothing is tracked. */
	earliestMonth: string | null;
	onChange: (month: string) => void;
}

export function MonthPicker({
	month,
	currentMonth,
	earliestMonth,
	onChange,
}: MonthPickerProps) {
	const options = rentRollMonthOptions(currentMonth, earliestMonth);
	const floor = options[options.length - 1] ?? currentMonth;
	const monthLabel = rentRollMonthLabel(month);
	const atFloor = month <= floor;
	const atCurrent = month >= currentMonth;

	return (
		<div role="group" aria-label="Month" className="flex items-center gap-2">
			<IconButton
				variant="outline"
				label="Previous month"
				aria-disabled={atFloor || undefined}
				className={UNAVAILABLE_OUTLINE_BUTTON_CLASSES}
				onClick={() => {
					if (!atFloor) onChange(shiftRentRollMonth(month, -1));
				}}
			>
				<ChevronLeft className="size-4" aria-hidden="true" />
			</IconButton>
			<Select value={month} onValueChange={onChange}>
				<SelectTrigger className="w-40" aria-label={`${monthLabel} (month)`}>
					<SelectValue />
				</SelectTrigger>
				<SelectContent>
					{options.map((option) => (
						<SelectItem key={option} value={option}>
							{rentRollMonthLabel(option)}
						</SelectItem>
					))}
				</SelectContent>
			</Select>
			<IconButton
				variant="outline"
				label="Next month"
				aria-disabled={atCurrent || undefined}
				className={UNAVAILABLE_OUTLINE_BUTTON_CLASSES}
				onClick={() => {
					if (!atCurrent) onChange(shiftRentRollMonth(month, 1));
				}}
			>
				<ChevronRight className="size-4" aria-hidden="true" />
			</IconButton>
		</div>
	);
}
