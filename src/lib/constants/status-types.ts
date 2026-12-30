/**
 * APP-ONLY STATUS TYPES - Constants that are NOT database enums
 *
 * Database enum types (LeaseStatus, UnitStatus, PaymentStatus, MaintenanceStatus,
 * MaintenancePriority, PropertyStatus, NotificationType) are now defined in
 * PostgreSQL and exported from core.ts via supabase.ts.
 *
 * This file only contains app-level constants for business logic that don't
 * correspond to database enum columns, and the labels the owner sees for them
 * and for those columns.
 */

import type { LeaseStatus, PropertyStatus, UnitStatus } from "#types/core";
import type { VendorTrade } from "#types/domain";

/**
 * USER ROLES - App-level user type classification
 */
const USER_ROLES = {
	OWNER: "OWNER",
	MANAGER: "MANAGER",
	TENANT: "TENANT",
	ADMIN: "ADMIN",
} as const;

export type UserRole = (typeof USER_ROLES)[keyof typeof USER_ROLES];

/**
 * PROPERTY TYPE ENUMERATION - App-level property classification
 */
const PROPERTY_TYPES = {
	SINGLE_FAMILY: "SINGLE_FAMILY",
	MULTI_UNIT: "MULTI_UNIT",
	APARTMENT: "APARTMENT",
	COMMERCIAL: "COMMERCIAL",
	CONDO: "CONDO",
	TOWNHOUSE: "TOWNHOUSE",
	OTHER: "OTHER",
} as const;

export type PropertyType = (typeof PROPERTY_TYPES)[keyof typeof PROPERTY_TYPES];

/** The name the owner sees for each property type, in the form's order. */
export const PROPERTY_TYPE_LABELS: Readonly<Record<PropertyType, string>> = {
	SINGLE_FAMILY: "Single Family",
	MULTI_UNIT: "Multi Family",
	APARTMENT: "Apartment",
	COMMERCIAL: "Commercial",
	CONDO: "Condo",
	TOWNHOUSE: "Townhouse",
	OTHER: "Other",
};

function isPropertyType(value: string): value is PropertyType {
	return Object.hasOwn(PROPERTY_TYPE_LABELS, value);
}

/**
 * A stored property_type as the form's type, or null for a value outside the
 * set. properties.property_type is free text with no CHECK: the form writes the
 * upper-case values above, but rows written by other paths hold lower-case ones
 * ("single_family") and the older "multi_family" for MULTI_UNIT. So the match
 * ignores case and takes that alias. Null is never a guess: a reader shows the
 * value as written (propertyTypeLabel) and a filter matches no type with it.
 */
export function toPropertyType(value: string): PropertyType | null {
	const key = value.toUpperCase();
	const type = key === "MULTI_FAMILY" ? "MULTI_UNIT" : key;
	return isPropertyType(type) ? type : null;
}

/** A stored property_type as its label; a value outside the set as written. */
export function propertyTypeLabel(value: string): string {
	const type = toPropertyType(value);
	return type === null ? value : PROPERTY_TYPE_LABELS[type];
}

/** Every property type as a select option, in the form's order. */
export const PROPERTY_TYPE_OPTIONS: readonly {
	readonly value: PropertyType;
	readonly label: string;
}[] = Object.values(PROPERTY_TYPES).map((value) => ({
	value,
	label: PROPERTY_TYPE_LABELS[value],
}));

/**
 * The lease statuses an owner may delete (soft delete to 'inactive'): a lease
 * that is not running and not out for signature. An active lease is
 * terminated first and a pending one has its signing cancelled first, so a
 * delete never frees an occupied unit unseen or strands a signer.
 */
export const DELETABLE_LEASE_STATUSES: readonly LeaseStatus[] = [
	"draft",
	"ended",
	"terminated",
	"expired",
];

/**
 * The name the owner sees for each lease status, on every screen and export
 * (the leases and tenants pages, their CSVs, the lease form and detail). One
 * label per value: the tenant pages printed "Pending" where the leases pages
 * printed "Pending Signature" for the same lease.
 */
export const LEASE_STATUS_LABELS: Readonly<Record<LeaseStatus, string>> = {
	draft: "Draft",
	pending_signature: "Pending Signature",
	active: "Active",
	ended: "Ended",
	terminated: "Terminated",
	expired: "Expired",
};

/**
 * The leases page's pseudo-status: an active lease within
 * EXPIRING_LEASE_WINDOW_DAYS (60) of its end date (transformLease,
 * table/lease-utils.ts), never a stored lease_status.
 */
export const EXPIRING_LEASE_LABEL = "Expiring Soon";

/**
 * Shown where a lease's end date would be when it has none: a month-to-month
 * lease runs until the owner terminates it (QA 2026-11-29 F36).
 */
export const MONTH_TO_MONTH_LABEL = "Month-to-month";

function isLeaseStatus(value: string): value is LeaseStatus {
	return Object.hasOwn(LEASE_STATUS_LABELS, value);
}

/** A lease status as its label; a value outside the set as written. */
export function leaseStatusLabel(value: string): string {
	return isLeaseStatus(value) ? LEASE_STATUS_LABELS[value] : value;
}

/**
 * The name the owner sees for each property status (properties.status). The
 * property page printed it as stored ("active"); the bulk edit dialog offers
 * Active and Sold under these names.
 */
export const PROPERTY_STATUS_LABELS: Readonly<Record<PropertyStatus, string>> =
	{
		active: "Active",
		inactive: "Inactive",
		sold: "Sold",
	};

function isPropertyStatus(value: string): value is PropertyStatus {
	return Object.hasOwn(PROPERTY_STATUS_LABELS, value);
}

/** A property status as its label; a value outside the set as written. */
export function propertyStatusLabel(value: string): string {
	return isPropertyStatus(value) ? PROPERTY_STATUS_LABELS[value] : value;
}

/**
 * The name the owner sees for each unit status (units.status), everywhere a
 * unit's status is shown or chosen (C-06, D3). The stored value stays
 * `available`; it reads "Vacant", as the dashboard, the occupancy donut and the
 * unit forms said while the unit badges and KPIs said "Available".
 */
export const UNIT_STATUS_LABELS: Readonly<Record<UnitStatus, string>> = {
	available: "Vacant",
	occupied: "Occupied",
	maintenance: "Maintenance",
	reserved: "Reserved",
};

function isUnitStatus(value: string): value is UnitStatus {
	return Object.hasOwn(UNIT_STATUS_LABELS, value);
}

/** A unit status as its label; a value outside the set as written. */
export function unitStatusLabel(value: string): string {
	return isUnitStatus(value) ? UNIT_STATUS_LABELS[value] : value;
}

/**
 * The reasons "Mark as moved out" offers, by the slug it saves at the start of
 * `tenants.move_out_reason`, and the name the owner sees for each: in the
 * dialog's list and on the tenant's page.
 */
export const MOVE_OUT_REASON_LABELS = {
	lease_expired: "Lease Expired",
	early_termination: "Early Termination",
	eviction: "Eviction",
	purchase: "Purchased Property",
	relocation: "Relocation",
	other: "Other",
} as const;

type MoveOutReason = keyof typeof MOVE_OUT_REASON_LABELS;

function isMoveOutReason(value: string): value is MoveOutReason {
	return Object.hasOwn(MOVE_OUT_REASON_LABELS, value);
}

/** `tenants_move_out_reason_length_check` (20261109141151). */
const MOVE_OUT_REASON_MAX_LENGTH = 2000;

const MOVE_OUT_NOTES_SEPARATOR = ": ";

/**
 * The longest note the dialog takes: the longest slug, the separator and the
 * note stay within the column's limit whichever reason is chosen.
 */
export const MOVE_OUT_NOTES_MAX_LENGTH =
	MOVE_OUT_REASON_MAX_LENGTH -
	MOVE_OUT_NOTES_SEPARATOR.length -
	Math.max(...Object.keys(MOVE_OUT_REASON_LABELS).map((slug) => slug.length));

/** The reason the dialog saves: the slug, or the slug and the trimmed notes. */
export function moveOutReasonText(slug: string, notes: string): string {
	const trimmed = notes.trim();
	return trimmed ? `${slug}${MOVE_OUT_NOTES_SEPARATOR}${trimmed}` : slug;
}

/**
 * A saved reason as the tenant's page shows it: a known slug as its label,
 * with the notes after it; anything else whole, as written.
 */
export function readMoveOutReason(saved: string): {
	label: string;
	notes: string | null;
} {
	const at = saved.indexOf(MOVE_OUT_NOTES_SEPARATOR);
	const slug = at === -1 ? saved : saved.slice(0, at);
	if (!isMoveOutReason(slug)) return { label: saved, notes: null };
	const notes =
		at === -1 ? "" : saved.slice(at + MOVE_OUT_NOTES_SEPARATOR.length);
	return { label: MOVE_OUT_REASON_LABELS[slug], notes: notes || null };
}

/**
 * A property's occupancy on the dashboard's portfolio, from its own occupied
 * and total units. The column read "Lease Status" and invented one from the
 * occupancy rate: 100% "Active", 80% or more "Expiring", less "Vacant", so a
 * property with every lease running for years read "Expiring" at 4 of 5
 * units. No lease date is in the row, so it states occupancy only.
 */
export type PortfolioOccupancy =
	| "occupied"
	| "partly-vacant"
	| "vacant"
	| "no-units";

export const PORTFOLIO_OCCUPANCY_LABELS: Readonly<
	Record<PortfolioOccupancy, string>
> = {
	occupied: "Occupied",
	"partly-vacant": "Partly vacant",
	vacant: "Vacant",
	"no-units": "No units",
};

/** Every unit occupied, some, none, or no unit at all. */
export function portfolioOccupancy(
	occupied: number,
	total: number,
): PortfolioOccupancy {
	if (total <= 0) return "no-units";
	if (occupied <= 0) return "vacant";
	return occupied >= total ? "occupied" : "partly-vacant";
}

/**
 * SINGLE-UNIT PROPERTY TYPES - Property types that usually have one unit.
 * With at most one unit, the property page shows a card in place of the units
 * table. Two units or more always show as the table (UX-5): the type is a
 * guess at the layout, never a limit. No unit is created for them.
 */
export const SINGLE_UNIT_PROPERTY_TYPES: readonly PropertyType[] = [
	PROPERTY_TYPES.SINGLE_FAMILY,
	PROPERTY_TYPES.CONDO,
	PROPERTY_TYPES.TOWNHOUSE,
] as const;

/**
 * MAINTENANCE CATEGORY ENUMERATION - App-level categorization
 */
const MAINTENANCE_CATEGORIES = {
	GENERAL: "GENERAL",
	PLUMBING: "PLUMBING",
	ELECTRICAL: "ELECTRICAL",
	HVAC: "HVAC",
	APPLIANCES: "APPLIANCES",
	SAFETY: "SAFETY",
	OTHER: "OTHER",
} as const;

export type MaintenanceCategory =
	(typeof MAINTENANCE_CATEGORIES)[keyof typeof MAINTENANCE_CATEGORIES];

/**
 * SUBSCRIPTION STATUS ENUMERATION - Stripe subscription states
 */
const SUBSCRIPTION_STATUS = {
	INCOMPLETE: "incomplete",
	INCOMPLETE_EXPIRED: "incomplete_expired",
	TRIALING: "trialing",
	ACTIVE: "active",
	PAST_DUE: "past_due",
	CANCELED: "canceled",
	UNPAID: "unpaid",
	PAUSED: "paused",
} as const;

export type SubscriptionStatus =
	(typeof SUBSCRIPTION_STATUS)[keyof typeof SUBSCRIPTION_STATUS];

/**
 * DOCUMENT TYPE ENUMERATION - App-level document classification
 */
const DOCUMENT_TYPES = {
	LEASE: "LEASE",
	INVOICE: "INVOICE",
	RECEIPT: "RECEIPT",
	PROPERTY_PHOTO: "PROPERTY_PHOTO",
	INSPECTION: "INSPECTION",
	MAINTENANCE: "maintenance",
	OTHER: "OTHER",
} as const;

export type DocumentType = (typeof DOCUMENT_TYPES)[keyof typeof DOCUMENT_TYPES];

/**
 * REQUEST/ACTION STATUS ENUMERATION - App-level request states
 */
const REQUEST_STATUS = {
	OPEN: "OPEN",
	IN_PROGRESS: "IN_PROGRESS",
	COMPLETED: "COMPLETED",
	CANCELED: "CANCELED",
	ON_HOLD: "ON_HOLD",
	CLOSED: "CLOSED",
} as const;

export type RequestStatus =
	(typeof REQUEST_STATUS)[keyof typeof REQUEST_STATUS];

/**
 * LEASE TYPE ENUMERATION - App-level lease classification
 */
const LEASE_TYPES = {
	FIXED_TERM: "FIXED_TERM",
	MONTH_TO_MONTH: "MONTH_TO_MONTH",
	WEEK_TO_WEEK: "WEEK_TO_WEEK",
} as const;

export type LeaseType = (typeof LEASE_TYPES)[keyof typeof LEASE_TYPES];

/**
 * LATE FEE TYPE ENUMERATION
 */
const LATE_FEE_TYPES = {
	FIXED: "FIXED",
	PERCENTAGE: "PERCENTAGE",
} as const;

export type LateFeeType = (typeof LATE_FEE_TYPES)[keyof typeof LATE_FEE_TYPES];

/**
 * REMINDER TYPES ENUMERATION
 */
const REMINDER_TYPES = {
	RENT_REMINDER: "RENT_REMINDER",
	LEASE_EXPIRATION: "LEASE_EXPIRATION",
	MAINTENANCE_DUE: "MAINTENANCE_DUE",
	PAYMENT_OVERDUE: "PAYMENT_OVERDUE",
} as const;

export type ReminderType = (typeof REMINDER_TYPES)[keyof typeof REMINDER_TYPES];

/**
 * REMINDER STATUS ENUMERATION
 */
const REMINDER_STATUS = {
	PENDING: "pending",
	SENT: "SENT",
	FAILED: "FAILED",
	DELIVERED: "DELIVERED",
	OPENED: "OPENED",
} as const;

export type ReminderStatus =
	(typeof REMINDER_STATUS)[keyof typeof REMINDER_STATUS];

/**
 * CUSTOMER INVOICE STATUS ENUMERATION
 */
const CUSTOMER_INVOICE_STATUS = {
	DRAFT: "draft",
	SENT: "SENT",
	VIEWED: "VIEWED",
	PAID: "paid",
	OVERDUE: "OVERDUE",
	CANCELLED: "CANCELLED",
} as const;

export type CustomerInvoiceStatus =
	(typeof CUSTOMER_INVOICE_STATUS)[keyof typeof CUSTOMER_INVOICE_STATUS];

/**
 * PLAN TYPE ENUMERATION
 */
const PLAN_TYPES = {
	FREETRIAL: "FREETRIAL",
	STARTER: "STARTER",
	GROWTH: "GROWTH",
	TENANTFLOW_MAX: "TENANTFLOW_MAX",
} as const;

export type PlanType = (typeof PLAN_TYPES)[keyof typeof PLAN_TYPES];

/**
 * ACTIVITY ENTITY TYPE ENUMERATION
 */
const ACTIVITY_ENTITY_TYPES = {
	PROPERTY: "PROPERTY",
	TENANT: "TENANT",
	MAINTENANCE: "maintenance",
	PAYMENT: "PAYMENT",
	LEASE: "LEASE",
	UNIT: "UNIT",
} as const;

export type ActivityEntityType =
	(typeof ACTIVITY_ENTITY_TYPES)[keyof typeof ACTIVITY_ENTITY_TYPES];

/**
 * PERMISSION TYPES ENUMERATION
 */
const PERMISSION_TYPES = {
	CREATE: "create",
	READ: "read",
	UPDATE: "update",
	DELETE: "delete",
} as const;

export type PermissionType =
	(typeof PERMISSION_TYPES)[keyof typeof PERMISSION_TYPES];

/**
 * ENTITY TYPES ENUMERATION
 */
const ENTITY_TYPES = {
	PROPERTY: "properties",
	UNIT: "units",
	TENANT: "tenants",
	LEASE: "leases",
	MAINTENANCE: "maintenance",
} as const;

export type EntityType = (typeof ENTITY_TYPES)[keyof typeof ENTITY_TYPES];

/**
 * ACTION TYPES ENUMERATION
 */
const ACTION_TYPES = {
	CREATE: "create",
	UPDATE: "update",
	DELETE: "delete",
	VIEW: "view",
} as const;

export type ActionType = (typeof ACTION_TYPES)[keyof typeof ACTION_TYPES];

/**
 * PERMISSION STRING UNION TYPE
 */
export type Permission = `${EntityType}:${ActionType}`;

/**
 * STATUS STRING UNION TYPE
 */
export type Status = "idle" | "loading" | "success" | "error";

/**
 * UPLOAD STATUS STRING UNION TYPE
 */
export type UploadStatus = "idle" | "uploading" | "success" | "error";

/**
 * PROCESS STATUS STRING UNION TYPE
 */
export type ProcessStatus = "pending" | "processing" | "completed" | "failed";

/**
 * TIME PERIOD ENUMERATION
 */
const TIME_PERIODS = {
	TODAY: "today",
	YESTERDAY: "yesterday",
	LAST7DAYS: "last7days",
	LAST30DAYS: "last30days",
	THIS_MONTH: "thisMonth",
	LAST_MONTH: "lastMonth",
	THIS_YEAR: "thisYear",
	LAST_YEAR: "lastYear",
	CUSTOM: "custom",
} as const;

export type TimePeriod = (typeof TIME_PERIODS)[keyof typeof TIME_PERIODS];

/**
 * SORT DIRECTIONS ENUMERATION
 */
const SORT_DIRECTIONS = {
	ASC: "asc",
	DESC: "desc",
} as const;

export type SortDirection =
	(typeof SORT_DIRECTIONS)[keyof typeof SORT_DIRECTIONS];

/**
 * CACHE INVALIDATION REASONS ENUMERATION
 */
const CACHE_INVALIDATION_REASONS = {
	TTL_EXPIRED: "ttl_expired",
	MANUAL: "manual",
	CIRCUIT_BREAKER_OPENED: "circuit_breaker_opened",
	MEMORY_PRESSURE: "memory_pressure",
	TAG_INVALIDATION: "tag_invalidation",
} as const;

export type CacheInvalidationReason =
	(typeof CACHE_INVALIDATION_REASONS)[keyof typeof CACHE_INVALIDATION_REASONS];

/**
 * CACHEABLE ENTITY TYPES ENUMERATION
 */
const CACHEABLE_ENTITY_TYPES = {
	PROPERTY: "properties",
	UNIT: "units",
	TENANT: "tenants",
	LEASE: "leases",
	MAINTENANCE: "maintenance",
} as const;

export type CacheableEntityType =
	(typeof CACHEABLE_ENTITY_TYPES)[keyof typeof CACHEABLE_ENTITY_TYPES];

/**
 * ERROR SEVERITY ENUMERATION
 */
const ERROR_SEVERITIES = {
	LOW: "low",
	MEDIUM: "medium",
	HIGH: "high",
	CRITICAL: "critical",
} as const;

export type ErrorSeverity =
	(typeof ERROR_SEVERITIES)[keyof typeof ERROR_SEVERITIES];

/**
 * MAINTENANCE PRIORITY OPTIONS - UI options matching DB enum
 * DB enum values: 'low' | 'normal' | 'medium' | 'high' | 'urgent'
 */
export const MAINTENANCE_PRIORITY_OPTIONS = [
	{ value: "low", label: "Low" },
	{ value: "normal", label: "Normal" },
	{ value: "high", label: "High" },
	{ value: "urgent", label: "Urgent" },
] as const;

/**
 * Vendor trades and their labels, in the order the pickers list them: the nine
 * values of the DB CHECK vendors_trade_check (VendorTrade, #types/domain).
 */
export const VENDOR_TRADE_OPTIONS = [
	{ value: "plumbing", label: "Plumbing" },
	{ value: "electrical", label: "Electrical" },
	{ value: "hvac", label: "HVAC" },
	{ value: "carpentry", label: "Carpentry" },
	{ value: "painting", label: "Painting" },
	{ value: "landscaping", label: "Landscaping" },
	{ value: "appliance", label: "Appliance Repair" },
	{ value: "general", label: "General Contractor" },
	{ value: "other", label: "Other" },
] as const satisfies ReadonlyArray<{ value: VendorTrade; label: string }>;

/** A vendor trade's label; the value itself for one outside the list. */
export function vendorTradeLabel(trade: string): string {
	return (
		VENDOR_TRADE_OPTIONS.find((option) => option.value === trade)?.label ??
		trade
	);
}

/**
 * SECURITY EVENT TYPES ENUMERATION
 */
const SECURITY_EVENT_TYPES = {
	UNAUTHORIZED_ACCESS: "unauthorized_access",
	RATE_LIMIT_EXCEEDED: "rate_limit_exceeded",
	SUSPICIOUS_PATTERN: "suspicious_pattern",
	SQL_INJECTION_ATTEMPT: "sql_injection_attempt",
	XSS_ATTEMPT: "xss_attempt",
	CSRF_VIOLATION: "csrf_violation",
	AUTHENTICATION_FAILURE: "authentication_failure",
	AUTHORIZATION_FAILURE: "authorization_failure",
	DATA_BREACH_ATTEMPT: "data_breach_attempt",
	BRUTE_FORCE_ATTEMPT: "brute_force_attempt",
	SESSION_HIJACK_ATTEMPT: "session_hijack_attempt",
	API_ABUSE: "api_abuse",
	MALFORMED_REQUEST: "malformed_request",
	FILE_UPLOAD_VIOLATION: "file_upload_violation",
	CORS_VIOLATION: "cors_violation",
	MALICIOUS_REQUEST: "malicious_request",
	SUSPICIOUS_ACTIVITY: "suspicious_activity",
	ACCOUNT_TAKEOVER: "account_takeover",
	AUTH_FAILURE: "auth_failure",
} as const;

export type SecurityMonitoringEventType =
	(typeof SECURITY_EVENT_TYPES)[keyof typeof SECURITY_EVENT_TYPES];

/**
 * RESULT TYPE - Performance-optimized union type for success/failure patterns
 */
export type Result<T = void, E = string> =
	| { success: true; value: T; error?: never }
	| { success: false; error: E; value?: never };
