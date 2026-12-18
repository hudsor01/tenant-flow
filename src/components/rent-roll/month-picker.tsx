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
 *
 * The three are one joined ButtonGroup. From sm the Select is 160px; below sm
 * the group takes the header's row and the Select fills what the two 44px
 * arrows leave, with px-2: at a 320px viewport the page's content box is
 * 240px, and separate controls with their gaps left the longest label
 * ("September YYYY", 103px of Roboto) no room, so the picker ran past the
 * content box (a fixed-width trigger does not shrink in the wrapping row).
 */

import { ChevronLeft, ChevronRight } from "lucide-react";
import { UNAVAILABLE_OUTLINE_BUTTON_CLASSES } from "#components/shared/unavailable-outline-button";
import { ButtonGroup } from "#components/ui/button-group";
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

/**
 * The arrows' outline takes the Select's border-input in both themes (the
 * outline variant draws a lighter border in light mode), so the joined group
 * reads as one control.
 */
const ARROW_CLASSES = `${UNAVAILABLE_OUTLINE_BUTTON_CLASSES} border-input`;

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
		<ButtonGroup aria-label="Month" className="w-full sm:w-fit">
			<IconButton
				variant="outline"
				label="Previous month"
				aria-disabled={atFloor || undefined}
				className={ARROW_CLASSES}
				onClick={() => {
					if (!atFloor) onChange(shiftRentRollMonth(month, -1));
				}}
			>
				<ChevronLeft className="size-4" aria-hidden="true" />
			</IconButton>
			<Select value={month} onValueChange={onChange}>
				<SelectTrigger
					className="min-w-0 flex-1 px-2 sm:w-40 sm:flex-none sm:px-3"
					aria-label={`${monthLabel} (month)`}
				>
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
				className={ARROW_CLASSES}
				onClick={() => {
					if (!atCurrent) onChange(shiftRentRollMonth(month, 1));
				}}
			>
				<ChevronRight className="size-4" aria-hidden="true" />
			</IconButton>
		</ButtonGroup>
	);
}
