import { differenceInCalendarDays } from "date-fns";
import {
	Banknote,
	BookOpen,
	CalendarClock,
	CheckCircle,
	CircleMinus,
	Clock,
	FileText,
	type LucideIcon,
	PencilLine,
	PenLine,
	Receipt,
	RefreshCw,
	RotateCcw,
	Send,
	TriangleAlert,
	Undo2,
	XCircle,
} from "lucide-react";
import type { ComponentProps } from "react";
import { LEDGER_TYPE_LABELS } from "#components/ledger/ledger-table-row";
import type { Badge } from "#components/ui/badge";
import type {
	LeaseLifecycleActivity,
	LeaseLifecycleTitle,
} from "#hooks/api/query-keys/lease-history-mapper";
import type { LedgerEntryRow } from "#hooks/api/query-keys/rent-ledger-keys";
import {
	EXPIRING_LEASE_LABEL,
	LEASE_STATUS_LABELS,
} from "#lib/constants/status-types";
import { formatCount } from "#lib/formatters/count";
import { formatLocalYmd, parseLocalYmd } from "#lib/formatters/date";
import { eventTime } from "#lib/formatters/timeline-time";
import { formatCurrency } from "#lib/utils/currency";
import type { Lease } from "#types/core";

/** Timeline event for lease history display */
export interface LeaseTimelineEvent {
	id: string;
	type:
		| "created"
		| "sent_for_signature"
		| "owner_signed"
		| "tenant_signed"
		| "activated"
		| "renewed"
		| "terminated"
		| "expired"
		| "ended"
		| "signature_cancelled"
		| "end_date_changed"
		| "status_changed"
		| "ledger_started"
		| "payment_received"
		| "payment_reversed"
		| "charge_reversed"
		| "late_fee"
		| "credit"
		| "manual_charge";
	title: string;
	description: string;
	timestamp: string;
}

/**
 * A lease's timeline: its events, newest first, and whether ledger events
 * beyond the newest LEDGER_TIMELINE_LIMIT were left out (the tab then points
 * at the Ledger tab, which lists them all).
 */
export interface LeaseTimeline {
	events: LeaseTimelineEvent[];
	ledgerCapped: boolean;
}

/** The lease columns the timeline reads. */
export type LeaseTimelineSource = Pick<
	Lease,
	| "created_at"
	| "sent_for_signature_at"
	| "owner_signed_at"
	| "tenant_signed_at"
	| "lease_status"
	| "end_date"
	| "ledger_start_date"
>;

/** The most ledger events the timeline shows; the Ledger tab lists them all. */
export const LEDGER_TIMELINE_LIMIT = 20;

/**
 * How long after the second signature an activation row still counts as that
 * signing's own: the row is written in the signing transaction, so its time is
 * the transaction's, a little before or at the signature column's.
 */
const SIGNING_ROW_WINDOW_MS = 60_000;

type TimelineEventCopy = Pick<
	LeaseTimelineEvent,
	"type" | "title" | "description"
>;

/**
 * Each lifecycle activity row as its timeline event. A Record over the
 * trigger's title set, so a new title fails typecheck until it is mapped.
 */
const LIFECYCLE_EVENTS: Record<LeaseLifecycleTitle, TimelineEventCopy> = {
	"Lease renewed": {
		type: "renewed",
		title: "Lease Renewed",
		description: "Lease term extended",
	},
	"Lease terminated": {
		type: "terminated",
		title: "Lease Terminated",
		description: "Lease was terminated early",
	},
	"Lease expired": {
		type: "expired",
		title: "Lease Expired",
		description: "Lease lapsed at the end of its term",
	},
	"Lease ended": {
		type: "ended",
		title: "Lease Ended",
		description: "Lease reached its end date",
	},
	"Lease activated": {
		type: "activated",
		title: "Lease Activated",
		description: "Lease became active",
	},
	"Signature request cancelled": {
		type: "signature_cancelled",
		title: "Signature Request Cancelled",
		description: "Lease returned to draft and its signatures were cleared",
	},
	"Lease end date changed": {
		type: "end_date_changed",
		title: "End Date Changed",
		description: "Lease end date was edited",
	},
	"Lease status changed": {
		type: "status_changed",
		title: "Status Changed",
		description: "Lease status was edited",
	},
};

/**
 * Each end-of-lease status and its activity title. Its event falls back to the
 * lease's end_date when no activity row records it (leases older than the
 * lifecycle trigger); terminating sets end_date to the termination day.
 */
const END_STATUS_FALLBACKS = [
	["terminated", "Lease terminated"],
	["expired", "Lease expired"],
	["ended", "Lease ended"],
] as const satisfies ReadonlyArray<readonly [string, LeaseLifecycleTitle]>;

/** A ledger entry as its timeline event, or null for one the timeline omits. */
function ledgerEvent(entry: LedgerEntryRow): LeaseTimelineEvent | null {
	const amount = formatCurrency(Math.abs(entry.amount));
	const base = { id: `ledger-${entry.id}`, timestamp: entry.entryDate };
	// A reversal happened when it was written: a charge reversal's entryDate
	// is the reversed charge's own date, and a receipt reversal's is the UTC
	// day it was made. A missing or unparseable createdAt keeps the entryDate,
	// so the reversal still shows.
	const reversedAt = {
		...base,
		timestamp:
			entry.createdAt !== null && !Number.isNaN(eventTime(entry.createdAt))
				? entry.createdAt
				: entry.entryDate,
	};
	if (entry.kind === "receipt") {
		if (entry.reversesId !== null) {
			return {
				...reversedAt,
				type: "payment_reversed",
				title: "Payment Reversed",
				description: `${amount} receipt reversed`,
			};
		}
		const method = entry.method?.trim();
		return {
			...base,
			type: "payment_received",
			title: "Payment Received",
			description: method ? `${amount} by ${method}` : amount,
		};
	}
	if (entry.reversesId !== null) {
		const label = LEDGER_TYPE_LABELS[entry.type] ?? "Charge";
		return {
			...reversedAt,
			type: "charge_reversed",
			title: "Charge Reversed",
			description: `${label} of ${amount} reversed`,
		};
	}
	switch (entry.type) {
		case "late_fee":
			return {
				...base,
				type: "late_fee",
				title: "Late Fee Charged",
				description: amount,
			};
		case "credit":
			return {
				...base,
				type: "credit",
				title: "Credit Applied",
				description: amount,
			};
		case "manual_charge":
			return {
				...base,
				type: "manual_charge",
				title: "Other Charge Added",
				description: amount,
			};
		// Monthly rent charges are the ledger's routine: the Ledger tab lists
		// them. The opening balance is folded into Rent Tracking Started.
		default:
			return null;
	}
}

/**
 * Generates a lease's timeline from three sources: the lease row (creation and
 * the signature columns, never lease_status, which the edit form can hand-set),
 * its lifecycle activity rows, and its ledger entries. Leases older than the
 * lifecycle trigger have no rows, so activation and the end-of-lease statuses
 * fall back to the lease columns; a row always wins over its fallback.
 */
export function generateTimelineEvents(
	lease: LeaseTimelineSource,
	ledgerEntries: readonly LedgerEntryRow[] = [],
	lifecycle: readonly LeaseLifecycleActivity[] = [],
): LeaseTimeline {
	const leaseEvents: LeaseTimelineEvent[] = [];
	const recorded = new Set<LeaseTimelineEvent["type"]>();
	for (const row of lifecycle) {
		const copy = LIFECYCLE_EVENTS[row.title];
		recorded.add(copy.type);
		leaseEvents.push({
			id: `activity-${row.id}`,
			...copy,
			timestamp: row.created_at,
		});
	}

	// A lease both parties signed became active at the later signature (the
	// second signature activates it atomically), whatever its status is now:
	// one signed before the trigger and since terminated, expired or set back
	// to draft by hand keeps its activation (cancelling a send clears the
	// signatures, so a lease never signed has none). Only an activation row
	// from that signing (written in its transaction, so at or before it,
	// within SIGNING_ROW_WINDOW_MS) replaces the fallback; a later row is a
	// reactivation, beside it. A lease set active by hand has no signatures
	// and so no fallback.
	if (lease.owner_signed_at && lease.tenant_signed_at) {
		const ownerTime = eventTime(lease.owner_signed_at);
		const tenantTime = eventTime(lease.tenant_signed_at);
		const signedTime = Math.max(ownerTime, tenantTime);
		const signingRowRecorded = lifecycle.some(
			(row) =>
				LIFECYCLE_EVENTS[row.title].type === "activated" &&
				eventTime(row.created_at) <= signedTime + SIGNING_ROW_WINDOW_MS,
		);
		if (
			!signingRowRecorded &&
			!Number.isNaN(ownerTime) &&
			!Number.isNaN(tenantTime)
		) {
			leaseEvents.push({
				id: "activated",
				type: "activated",
				title: "Lease Activated",
				description: "Lease became active after both parties signed",
				timestamp:
					ownerTime >= tenantTime
						? lease.owner_signed_at
						: lease.tenant_signed_at,
			});
		}
	}

	for (const [status, title] of END_STATUS_FALLBACKS) {
		if (
			!recorded.has(status) &&
			lease.lease_status === status &&
			lease.end_date
		) {
			const copy = LIFECYCLE_EVENTS[title];
			leaseEvents.push({ id: status, ...copy, timestamp: lease.end_date });
		}
	}

	// The lease's own columns, newest step first: on a tie (an activation
	// row is written in the transaction that records the second signature) the
	// stable sort keeps the change above the step that caused it.
	if (lease.tenant_signed_at) {
		leaseEvents.push({
			id: "tenant_signed",
			type: "tenant_signed",
			title: "Tenant Signed",
			description: "Lease signed by tenant",
			timestamp: lease.tenant_signed_at,
		});
	}

	if (lease.owner_signed_at) {
		leaseEvents.push({
			id: "owner_signed",
			type: "owner_signed",
			title: "Owner Signed",
			description: "Lease signed by property owner",
			timestamp: lease.owner_signed_at,
		});
	}

	if (lease.sent_for_signature_at) {
		leaseEvents.push({
			id: "sent",
			type: "sent_for_signature",
			title: "Sent for Signature",
			description: "Lease sent to tenant for signing",
			timestamp: lease.sent_for_signature_at,
		});
	}

	if (lease.created_at) {
		leaseEvents.push({
			id: "created",
			type: "created",
			title: "Lease Created",
			description: "Lease record created",
			timestamp: lease.created_at,
		});
	}

	let ledgerEvents: LeaseTimelineEvent[] = [];
	let ledgerCapped = false;
	if (lease.ledger_start_date) {
		// The opening line, unless a later entry reversed it: a voided opening
		// balance is out of the Ledger tab's balance, so it is out of here too.
		const reversedIds = new Set(
			ledgerEntries.flatMap((entry) =>
				entry.reversesId === null ? [] : [entry.reversesId],
			),
		);
		const opening = ledgerEntries.find(
			(entry) =>
				entry.kind === "charge" &&
				entry.type === "opening" &&
				entry.reversesId === null &&
				!reversedIds.has(entry.id),
		);
		leaseEvents.push({
			id: "ledger-started",
			type: "ledger_started",
			title:
				lease.ledger_start_date > formatLocalYmd(new Date())
					? "Rent Tracking Starts"
					: "Rent Tracking Started",
			// A negative opening line is money the tenant had paid ahead (the
			// track-since form takes one), so it reads as a credit, never as owed;
			// a zero line (tracking started with nothing owed) is no figure.
			description:
				opening && opening.amount < 0
					? `Opening credit ${formatCurrency(-opening.amount)}`
					: opening && opening.amount > 0
						? `Opening balance ${formatCurrency(opening.amount)}`
						: "Rent charges are tracked from this date",
			timestamp: lease.ledger_start_date,
		});

		// get_lease_ledger returns the stream oldest first; reversed, entries
		// with the same date keep the newest first through the stable sort. A
		// reversal sorts by its own createdAt (above the entry it reverses, made
		// earlier), not by that tie.
		const eligible = [...ledgerEntries]
			.reverse()
			.map(ledgerEvent)
			.filter(
				(event): event is LeaseTimelineEvent =>
					event !== null && !Number.isNaN(eventTime(event.timestamp)),
			)
			.sort((a, b) => eventTime(b.timestamp) - eventTime(a.timestamp));
		ledgerEvents = eligible.slice(0, LEDGER_TIMELINE_LIMIT);
		ledgerCapped = eligible.length > LEDGER_TIMELINE_LIMIT;
	}

	// Newest first; a date-only value sorts at its local midnight. On equal
	// times lease events lead ledger events, then source order (stable sort).
	const events = [
		...leaseEvents.map((event) => ({ event, rank: 0 })),
		...ledgerEvents.map((event) => ({ event, rank: 1 })),
	]
		.map((ranked) => ({ ...ranked, time: eventTime(ranked.event.timestamp) }))
		.filter((ranked) => !Number.isNaN(ranked.time))
		.sort((a, b) => b.time - a.time || a.rank - b.rank)
		.map((ranked) => ranked.event);

	return { events, ledgerCapped };
}

/** Get icon for timeline event type */
export function getTimelineIcon(type: LeaseTimelineEvent["type"]) {
	const iconMap: Record<LeaseTimelineEvent["type"], LucideIcon> = {
		created: FileText,
		sent_for_signature: Send,
		owner_signed: PenLine,
		tenant_signed: PenLine,
		activated: CheckCircle,
		renewed: RefreshCw,
		terminated: XCircle,
		expired: Clock,
		ended: Clock,
		signature_cancelled: RotateCcw,
		end_date_changed: CalendarClock,
		status_changed: PencilLine,
		ledger_started: BookOpen,
		payment_received: Banknote,
		payment_reversed: Undo2,
		charge_reversed: Undo2,
		late_fee: TriangleAlert,
		credit: CircleMinus,
		manual_charge: Receipt,
	};
	return iconMap[type];
}

const MUTED = "text-muted-foreground bg-muted";
const INFO = "text-info-text bg-info/10";
const SUCCESS = "text-success-text bg-success/10";
const WARNING = "text-warning-text bg-warning/10";
const DESTRUCTIVE = "text-destructive-text bg-destructive/10";

/**
 * The text color and tint of a timeline event's icon. The History tab paints
 * the tint on a layer inside an opaque `bg-card` disc: a tint alone lets the
 * rail behind the discs show through.
 */
export function getTimelineColor(type: LeaseTimelineEvent["type"]) {
	const colorMap: Record<LeaseTimelineEvent["type"], string> = {
		created: MUTED,
		sent_for_signature: INFO,
		owner_signed: SUCCESS,
		tenant_signed: SUCCESS,
		activated: SUCCESS,
		renewed: INFO,
		terminated: DESTRUCTIVE,
		expired: WARNING,
		ended: MUTED,
		signature_cancelled: MUTED,
		end_date_changed: INFO,
		status_changed: MUTED,
		ledger_started: MUTED,
		payment_received: SUCCESS,
		payment_reversed: WARNING,
		charge_reversed: MUTED,
		late_fee: WARNING,
		credit: INFO,
		manual_charge: MUTED,
	};
	return colorMap[type];
}

/**
 * Status badge configuration: a Badge variant, never a hand-rolled tint, so the
 * lease list and the lease header draw the soft status chips every other
 * domain draws (QA 2026-11-28 C-09).
 */
export interface StatusConfig {
	variant: NonNullable<ComponentProps<typeof Badge>["variant"]>;
	label: string;
}

/** Get status badge configuration */
export function getStatusConfig(status: string): StatusConfig {
	const config: Record<string, StatusConfig> = {
		draft: {
			variant: "secondary",
			label: LEASE_STATUS_LABELS.draft,
		},
		pending_signature: {
			variant: "warning",
			label: LEASE_STATUS_LABELS.pending_signature,
		},
		active: {
			variant: "success",
			label: LEASE_STATUS_LABELS.active,
		},
		ended: {
			variant: "secondary",
			label: LEASE_STATUS_LABELS.ended,
		},
		expired: {
			variant: "secondary",
			label: LEASE_STATUS_LABELS.expired,
		},
		terminated: {
			variant: "danger",
			label: LEASE_STATUS_LABELS.terminated,
		},
		// Pseudo-status produced by transformLease (table/lease-utils.ts) for an
		// active lease within EXPIRING_LEASE_WINDOW_DAYS (60) of its end date.
		// Not a stored lease_status.
		expiring: {
			variant: "warning",
			label: EXPIRING_LEASE_LABEL,
		},
	};

	return (
		config[status] ?? {
			variant: "secondary",
			label: status,
		}
	);
}

/**
 * Calendar days from today to a date-only column, read in the local frame
 * (parseLocalYmd, never `new Date(ymd)`'s UTC midnight); null when unset.
 */
function getDaysUntil(ymd: string | null): number | null {
	if (!ymd) return null;
	const date = parseLocalYmd(ymd);
	if (!date) return null;
	return differenceInCalendarDays(date, new Date());
}

/** Calculate days until expiry */
export function getDaysUntilExpiry(endDate: string | null): number | null {
	return getDaysUntil(endDate);
}

/** Whether the lease's start date is today or past (true with no start date). */
export function hasLeaseStarted(startDate: string | null): boolean {
	return (getDaysUntil(startDate) ?? 0) <= 0;
}

/**
 * The lease period's status line: "Starts in 2 days" before the start date
 * (QA 2026-11-29 F31: a lease starting Dec 1 read "366 days remaining"),
 * then the days left, "Expires today" on the end date, "Expired" after it.
 * Once started, null with no end date: a month-to-month lease never expires
 * (QA 2026-11-29 F36).
 */
export function leasePeriodStatus(
	startDate: string | null,
	endDate: string | null,
): string | null {
	const daysUntilStart = getDaysUntil(startDate);
	if (daysUntilStart !== null && daysUntilStart > 0) {
		return `Starts in ${formatCount(daysUntilStart, "day")}`;
	}
	const daysUntilEnd = getDaysUntil(endDate);
	if (daysUntilEnd === null) return null;
	if (daysUntilEnd > 0) return `${formatCount(daysUntilEnd, "day")} remaining`;
	return daysUntilEnd === 0 ? "Expires today" : "Expired";
}
