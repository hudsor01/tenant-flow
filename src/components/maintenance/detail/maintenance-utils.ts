import {
	AlertTriangle,
	CheckCircle,
	Clock,
	RotateCcw,
	UserCheck,
	XCircle,
} from "lucide-react";
import type { ComponentProps, ReactNode } from "react";
import { createElement } from "react";
import type { Badge } from "#components/ui/badge";
import type { ExpenseCardRow } from "#hooks/api/query-keys/expense-keys";
import type { MaintenanceStatusActivity } from "#hooks/api/query-keys/maintenance-mappers";
import { formatCount } from "#lib/formatters/count";
import { formatDate } from "#lib/formatters/date";
import { eventTime } from "#lib/formatters/timeline-time";
import { formatCurrency } from "#lib/utils/currency";
import {
	maintenancePrioritySchema,
	maintenanceStatusSchema,
} from "#lib/validation/maintenance";
import type { MaintenancePriority, MaintenanceStatus } from "#types/core";
import type { TimelineEvent } from "#types/sections/maintenance";
import { expenseCategoryLabel } from "../../../../supabase/functions/_shared/expense-categories";

type BadgeVariant = NonNullable<ComponentProps<typeof Badge>["variant"]>;

// Status configuration: one Badge variant per status, read by the request
// table, the kanban card and the detail header (QA 2026-11-28 C-09).
export const STATUS_CONFIG: Record<
	MaintenanceStatus,
	{ label: string; variant: BadgeVariant; icon: ReactNode }
> = {
	open: {
		label: "Open",
		variant: "warning",
		icon: createElement(Clock, { className: "size-3.5" }),
	},
	assigned: {
		label: "Assigned",
		variant: "info",
		icon: createElement(UserCheck, { className: "size-3.5" }),
	},
	in_progress: {
		label: "In Progress",
		variant: "info",
		icon: createElement(AlertTriangle, { className: "size-3.5" }),
	},
	needs_reassignment: {
		label: "Needs Reassignment",
		variant: "warning",
		icon: createElement(RotateCcw, { className: "size-3.5" }),
	},
	completed: {
		label: "Completed",
		variant: "success",
		icon: createElement(CheckCircle, { className: "size-3.5" }),
	},
	on_hold: {
		label: "On Hold",
		variant: "secondary",
		icon: createElement(Clock, { className: "size-3.5" }),
	},
	cancelled: {
		label: "Cancelled",
		variant: "secondary",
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
	{ label: string; variant: BadgeVariant }
> = {
	low: { label: "Low", variant: "secondary" },
	normal: { label: "Normal", variant: "info" },
	medium: { label: "Medium", variant: "info" },
	high: { label: "High", variant: "warning" },
	urgent: { label: "Urgent", variant: "danger" },
};

/**
 * Whether a request is closed: completed or cancelled, the two statuses of
 * maintenance_requests_status_check (20260221120000) with no work left, so
 * nothing more is scheduled (QA 2026-11-29 F42).
 */
export function isClosedMaintenanceStatus(status: string): boolean {
	return status === "completed" || status === "cancelled";
}

/**
 * How long a request has been open, as a label and a Badge variant: up to 3
 * days success, up to 14 warning, past that danger.
 */
export function maintenanceAging(
	timestamp: string | null | undefined,
	now: Date = new Date(),
): { label: string; variant: BadgeVariant } {
	const days = timestamp
		? Math.floor(
				(now.getTime() - new Date(timestamp).getTime()) / (1000 * 60 * 60 * 24),
			)
		: 0;
	const label = days === 0 ? "Today" : formatCount(days, "day");
	if (days <= 3) return { label, variant: "success" };
	if (days <= 14) return { label, variant: "warning" };
	return { label, variant: "danger" };
}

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
		ExpenseCardRow,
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
 * A request's expenses summed, in dollars: the Expenses card's total and the
 * work order's (66.4-22 review cycle 25: each summed the rows itself).
 */
export function expensesTotal(
	expenses: readonly Pick<ExpenseCardRow, "amount">[],
): number {
	return expenses.reduce((sum, e) => sum + e.amount, 0);
}

/**
 * A request's spend to date, as get_maintenance_analytics counts total_cost
 * (20261110123122): its expenses (the query already leaves out soft-deleted
 * ones) dated through `today` (YYYY-MM-DD); one dated ahead is not spent yet.
 * Dollars. `actual_cost` is not in it: nothing writes that column.
 */
export function spendToDate(
	expenses: readonly Pick<ExpenseCardRow, "amount" | "expense_date">[],
	today: string,
): number {
	return expensesTotal(expenses.filter((e) => e.expense_date <= today));
}

/** A request's expense as its exports list it (`expenseLines`). */
export interface ExpenseLine {
	date: string;
	category: string;
	/** The payee (`vendor_name`), under the key the JSON export always had. */
	vendor: string | null;
	description: string | null;
	amount: number;
}

/**
 * A request's expenses as its exports list them, the JSON export as is and
 * the work order formatted (`workOrderExpenses`): each with what its
 * Expenses card shows, the category by its label (66.4-22 review cycles 28
 * to 32: each export had its own projection, and each cycle fixed one).
 */
export function expenseLines(
	expenses: readonly ExpenseCardRow[],
): ExpenseLine[] {
	return expenses.map((e) => ({
		date: e.expense_date,
		category: expenseCategoryLabel(e.category),
		vendor: e.vendor_name,
		description: e.description,
		amount: e.amount,
	}));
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
