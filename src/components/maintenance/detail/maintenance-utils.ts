import {
	AlertTriangle,
	CheckCircle,
	Clock,
	RotateCcw,
	UserCheck,
	XCircle,
} from "lucide-react";
import type { ReactNode } from "react";
import { createElement } from "react";
import type { MaintenanceStatusActivity } from "#hooks/api/query-keys/maintenance-mappers";
import { formatDate, parseLocalYmd } from "#lib/formatters/date";
import { formatCurrency } from "#lib/utils/currency";
import {
	maintenancePrioritySchema,
	maintenanceStatusSchema,
} from "#lib/validation/maintenance";
import type {
	ExpenseRecord,
	MaintenancePriority,
	MaintenanceStatus,
} from "#types/core";
import type { TimelineEvent } from "#types/sections/maintenance";

// Status configuration
export const STATUS_CONFIG: Record<
	MaintenanceStatus,
	{ label: string; className: string; icon: ReactNode }
> = {
	open: {
		label: "Open",
		className: "bg-warning/10 text-warning-text",
		icon: createElement(Clock, { className: "size-3.5" }),
	},
	assigned: {
		label: "Assigned",
		className: "bg-primary/10 text-primary-text",
		icon: createElement(UserCheck, { className: "size-3.5" }),
	},
	in_progress: {
		label: "In Progress",
		className: "bg-primary/10 text-primary-text",
		icon: createElement(AlertTriangle, { className: "size-3.5" }),
	},
	needs_reassignment: {
		label: "Needs Reassignment",
		className: "bg-warning/10 text-warning-text",
		icon: createElement(RotateCcw, { className: "size-3.5" }),
	},
	completed: {
		label: "Completed",
		className: "bg-success/10 text-success-text",
		icon: createElement(CheckCircle, { className: "size-3.5" }),
	},
	on_hold: {
		label: "On Hold",
		className: "bg-muted text-muted-foreground",
		icon: createElement(Clock, { className: "size-3.5" }),
	},
	cancelled: {
		label: "Cancelled",
		className: "bg-muted text-muted-foreground",
		icon: createElement(XCircle, { className: "size-3.5" }),
	},
};

/** A maintenance status as its label; a value outside the set as written. */
export function maintenanceStatusLabel(status: string): string {
	const parsed = maintenanceStatusSchema.safeParse(status);
	return parsed.success ? STATUS_CONFIG[parsed.data].label : status;
}

// Priority configuration
export const PRIORITY_CONFIG: Record<
	MaintenancePriority,
	{ label: string; className: string }
> = {
	low: { label: "Low", className: "bg-muted text-muted-foreground" },
	normal: { label: "Normal", className: "bg-primary/10 text-primary-text" },
	medium: { label: "Medium", className: "bg-primary/10 text-primary-text" },
	high: {
		label: "High",
		className: "bg-warning/10 text-warning-text",
	},
	urgent: {
		label: "Urgent",
		className: "bg-destructive/10 text-destructive-text",
	},
};

/** The status a status-change row names (`<title> is now <Label>`), if any. */
function statusNamedBy(description: string | null): MaintenanceStatus | null {
	if (!description) return null;
	for (const status of maintenanceStatusSchema.options) {
		if (description.endsWith(` is now ${STATUS_CONFIG[status].label}`)) {
			return status;
		}
	}
	return null;
}

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

/** When an event happened, in ms: a date-only value at its local midnight. */
function eventTime(timestamp: string): number {
	if (DATE_ONLY.test(timestamp)) {
		return parseLocalYmd(timestamp)?.getTime() ?? Number.NaN;
	}
	return new Date(timestamp).getTime();
}

/**
 * A timeline event's time as the app writes dates: "Nov 28, 2026, 1:29 PM",
 * and a date-only value (a scheduled date) as its calendar day, "Dec 3, 2026",
 * never shifted to the evening before.
 */
export function formatTimelineTime(timestamp: string): string {
	if (DATE_ONLY.test(timestamp)) return formatDate(timestamp);
	return formatDate(timestamp, {
		formatOptions: {
			month: "short",
			day: "numeric",
			year: "numeric",
			hour: "numeric",
			minute: "2-digit",
		},
	});
}

/**
 * A request's timeline, oldest first, from what was recorded and when: its
 * creation, its schedule, each status change (its activity rows), each expense
 * (when it was added) and its completion. Nothing gets a time that was not
 * recorded: a status change before status history existed has no event.
 */
export function generateTimeline(
	request: {
		created_at: string | null;
		scheduled_date: string | null;
		completed_at: string | null;
	},
	expenses: readonly Pick<
		ExpenseRecord,
		"id" | "amount" | "vendor_name" | "expense_date" | "created_at"
	>[] = [],
	statusChanges: readonly MaintenanceStatusActivity[] = [],
): TimelineEvent[] {
	const events: TimelineEvent[] = [];

	if (request.created_at) {
		events.push({
			id: "created",
			type: "created",
			title: "Request Created",
			description: "Maintenance request was submitted",
			timestamp: request.created_at,
		});
	}

	if (request.scheduled_date) {
		events.push({
			id: "scheduled",
			type: "scheduled",
			title: "Work Scheduled",
			description: `Scheduled for ${formatDate(request.scheduled_date)}`,
			timestamp: request.scheduled_date,
		});
	}

	let completionRecorded = false;
	for (const change of statusChanges) {
		const status = statusNamedBy(change.description);
		if (status === "completed") completionRecorded = true;
		events.push({
			id: `status-${change.id}`,
			type:
				status === "completed"
					? "completed"
					: status === "assigned"
						? "assigned"
						: "status_change",
			title:
				status === null
					? "Status Changed"
					: `Status Changed to ${STATUS_CONFIG[status].label}`,
			...(status === null && change.description
				? { description: change.description }
				: {}),
			timestamp: change.created_at,
		});
	}

	for (const expense of expenses) {
		const timestamp = expense.created_at ?? expense.expense_date;
		if (!timestamp) continue;
		const amount = formatCurrency(expense.amount ?? 0);
		events.push({
			id: `expense-${expense.id}`,
			type: "expense_added",
			title: "Expense Added",
			description: expense.vendor_name
				? `${amount}, ${expense.vendor_name}`
				: amount,
			timestamp,
		});
	}

	// A completion its status history records is already an event.
	if (request.completed_at && !completionRecorded) {
		events.push({
			id: "completed",
			type: "completed",
			title: "Request Completed",
			description: "Maintenance work has been completed",
			timestamp: request.completed_at,
		});
	}

	return events.sort((a, b) => eventTime(a.timestamp) - eventTime(b.timestamp));
}

/** A maintenance priority as its label; a value outside the set as written. */
export function maintenancePriorityLabel(priority: string): string {
	const parsed = maintenancePrioritySchema.safeParse(priority);
	return parsed.success ? PRIORITY_CONFIG[parsed.data].label : priority;
}

/**
 * A request's spend to date, as get_maintenance_analytics counts total_cost
 * (20261110123122): its expenses (the query already leaves out soft-deleted
 * ones) dated through `today` (YYYY-MM-DD); one dated ahead is not spent yet.
 * Dollars. `actual_cost` is not in it: nothing writes that column.
 */
export function spendToDate(
	expenses: readonly { amount: number | null; expense_date: string | null }[],
	today: string,
): number {
	return expenses
		.filter((e) => e.expense_date !== null && e.expense_date <= today)
		.reduce((sum, e) => sum + (e.amount ?? 0), 0);
}

/** A tel: link for a phone number as typed: its digits and a leading +. */
export function telHref(phone: string | null): string | undefined {
	if (!phone) return undefined;
	const dialable = phone.replace(/[^\d+]/g, "");
	return dialable === "" ? undefined : `tel:${dialable}`;
}

/** A mailto: link for an email address. */
export function mailtoHref(email: string | null): string | undefined {
	return email ? `mailto:${email}` : undefined;
}
