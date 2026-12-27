/** What a property key date is called, how often it repeats, how soon it is. */

import { differenceInCalendarDays } from "date-fns";
import type { PropertyKeyDate } from "#hooks/api/query-keys/property-key-date-keys";
import { formatCount } from "#lib/formatters/count";
import { parseLocalYmd } from "#lib/formatters/date";

export const KEY_DATE_KIND_LABELS: Record<PropertyKeyDate["kind"], string> = {
	insurance: "Insurance",
	license: "License or registration",
	property_tax: "Property tax",
	inspection: "Inspection",
	other: "Other",
};

export const REPEAT_LABELS: Record<string, string> = {
	none: "Does not repeat",
	"1": "Every month",
	"3": "Every 3 months",
	"6": "Every 6 months",
	"12": "Every year",
	"24": "Every 2 years",
	"36": "Every 3 years",
};

export function keyDateName(
	date: Pick<PropertyKeyDate, "kind" | "label">,
): string {
	return date.label ?? KEY_DATE_KIND_LABELS[date.kind];
}

export function repeatLabel(repeatMonths: number | null): string {
	return (
		REPEAT_LABELS[repeatMonths === null ? "none" : `${repeatMonths}`] ?? ""
	);
}

/** "Today", "5 days", "3 days overdue"; `tone` is its text colour. */
export function dueIn(
	dueDate: string,
	today: string,
): { text: string; tone: string } {
	const due = parseLocalYmd(dueDate);
	const now = parseLocalYmd(today);
	const days = due && now ? differenceInCalendarDays(due, now) : 0;
	if (days < 0) {
		return {
			text: `${formatCount(-days, "day")} overdue`,
			tone: "text-destructive-text",
		};
	}
	const text = days === 0 ? "Today" : formatCount(days, "day");
	if (days <= 7) return { text, tone: "text-destructive-text" };
	if (days <= 30) return { text, tone: "text-warning-text" };
	return { text, tone: "text-muted-foreground" };
}
