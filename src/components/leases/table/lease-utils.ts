import { differenceInCalendarDays } from "date-fns";
import {
	EXPIRING_LEASE_WINDOW_DAYS,
	type LeaseListRow,
} from "#hooks/api/query-keys/lease-keys";
import { parseLocalYmd } from "#lib/formatters/date";

export type SortField =
	| "tenant"
	| "property"
	| "startDate"
	| "endDate"
	| "rent"
	| "status";

export type SortDirection = "asc" | "desc";

export interface LeaseDisplay {
	id: string;
	tenantName: string;
	propertyName: string;
	unitNumber: string;
	status: string;
	startDate: string;
	/** null for a month-to-month lease, which never expires (QA 2026-11-29 F36). */
	endDate: string | null;
	rentAmount: number;
	original: LeaseListRow;
}

export function transformLease(lease: LeaseListRow): LeaseDisplay {
	const tenant = lease.tenant;
	const unit = lease.unit;

	// Tenants are records with their own name columns, never auth users, so
	// there is no linked user to fall back to.
	const tenantName =
		tenant?.name ||
		(tenant?.first_name || tenant?.last_name
			? `${tenant?.first_name ?? ""} ${tenant?.last_name ?? ""}`.trim()
			: null) ||
		"Unassigned";

	// Parse the date-only end_date in the local frame and diff by calendar day
	// (mirrors getDaysUntilExpiry in lease-detail-utils.ts). `new Date(ymd)` is
	// UTC midnight and shifted the expiring boundary a day for US users (COMP-12).
	const end = lease.end_date ? parseLocalYmd(lease.end_date) : undefined;
	const daysUntilExpiry = end
		? differenceInCalendarDays(end, new Date())
		: null;
	// The dashboard's window (its Needs attention row and expiring-leases
	// card), so "ending soon" names the same leases on both pages.
	const isExpiring =
		daysUntilExpiry !== null &&
		daysUntilExpiry >= 0 &&
		daysUntilExpiry <= EXPIRING_LEASE_WINDOW_DAYS &&
		lease.lease_status === "active";

	return {
		id: lease.id,
		tenantName,
		propertyName:
			unit?.property?.name || unit?.property?.address_line1 || "No Property",
		unitNumber: unit?.unit_number || "N/A",
		status: isExpiring ? "expiring" : lease.lease_status,
		startDate: lease.start_date || "",
		endDate: lease.end_date || null,
		rentAmount: lease.rent_amount || 0,
		original: lease,
	};
}

/**
 * An active lease, one ending soon included (P1-4): `status` reads "expiring"
 * for an active lease inside the window, a subset of Active and never a
 * status of its own. The dashboard counts the same leases as active.
 */
export function isActiveLease(lease: LeaseDisplay): boolean {
	return lease.original.lease_status === "active";
}

/**
 * Whether the table's status filter keeps a lease. "active" keeps every
 * active lease, the ones ending soon too, as the Active card counts them;
 * every other filter matches the display status.
 */
export function matchesLeaseStatusFilter(
	lease: LeaseDisplay,
	filter: string,
): boolean {
	if (filter === "all") return true;
	if (filter === "active") return isActiveLease(lease);
	return lease.status === filter;
}
