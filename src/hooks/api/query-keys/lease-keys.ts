/**
 * Lease Query Keys & Options
 * TanStack Query v5 queryOptions() factories for lease domain.
 */

import { queryOptions } from "@tanstack/react-query";
import { addDays } from "date-fns";
import { QUERY_CACHE_TIMES } from "#lib/constants/query-config";
import { DiagnosticError } from "#lib/diagnostic-error";
import { formatLocalYmd, parseLocalYmd } from "#lib/formatters/date";
import { handlePostgrestError } from "#lib/postgrest-error-handler";
import { escapeOrValue, normalizeSearchInput } from "#lib/sanitize-search";
import { requireSafeStorageObjectPath } from "#lib/storage-path";
import { createClient } from "#lib/supabase/client";
import { uuidSchema } from "#lib/validation/common";
import type { PaginatedResponse } from "#types/api-contracts";
import type { Lease, Property, Tenant, Unit } from "#types/core";
import {
	type ExpiringLeaseRow,
	mapExpiringLeaseRow,
} from "./expiring-leases-mapper";
import {
	LEASE_LIFECYCLE_TITLES,
	type LeaseLifecycleActivity,
	mapLeaseLifecycleActivityRow,
} from "./lease-history-mapper";

/** The most lifecycle rows one lease's timeline reads. */
const LEASE_HISTORY_LIMIT = 100;

/**
 * The detail's select: the lease's columns, its primary tenant and its unit
 * with the unit's property, each embedded through the lease's own foreign
 * key. No capped or filtered tenant or unit list can name a lease's 51st
 * tenant or unit, or a deleted one; the embed always does.
 */
const LEASE_DETAIL_SELECT =
	"*, tenants:primary_tenant_id(id, name, first_name, last_name, email), units(id, unit_number, bedrooms, bathrooms, square_feet, property_id, properties(name, address_line1, city, state))" as const;

type LeaseDetailTenant = Pick<
	Tenant,
	"id" | "name" | "first_name" | "last_name" | "email"
>;

type LeaseDetailProperty = Pick<
	Property,
	"name" | "address_line1" | "city" | "state"
>;

type LeaseDetailUnit = Pick<
	Unit,
	| "id"
	| "unit_number"
	| "bedrooms"
	| "bathrooms"
	| "square_feet"
	| "property_id"
> & { property: LeaseDetailProperty | null };

/**
 * A lease as its detail page and its edit form read it: the row, its primary
 * tenant and its unit with the unit's property, from the detail's own embeds
 * (each null with no row).
 */
export interface LeaseDetailRow extends Lease {
	tenant: LeaseDetailTenant | null;
	unit: LeaseDetailUnit | null;
}

/** The detail's embeds under the names its readers use. */
function mapLeaseDetailRow({
	tenants,
	units,
	...lease
}: Lease & {
	tenants: LeaseDetailTenant | null;
	units:
		| (Omit<LeaseDetailUnit, "property"> & {
				properties: LeaseDetailProperty | null;
		  })
		| null;
}): LeaseDetailRow {
	if (units === null) return { ...lease, tenant: tenants, unit: null };
	const { properties, ...unit } = units;
	return { ...lease, tenant: tenants, unit: { ...unit, property: properties } };
}

/**
 * The leases list's select (QA 2026-11-28 API-05: it was `*`, all 47 columns,
 * for up to 1,000 rows). Every column a list reader uses: the table's
 * transformLease (id, status, dates, rent), the renew and terminate dialogs
 * (id, end_date, rent_amount, and lease_status + tenant_signed_at for
 * isLeaseTermsLocked), the new-inspection form (id and the unit embed), and
 * the ids the filters match. A reader that needs another column adds it here
 * and to LeaseListRow, or reads leaseQueries.detail.
 */
const LEASE_LIST_SELECT =
	"id, unit_id, primary_tenant_id, owner_user_id, lease_status, start_date, end_date, rent_amount, tenant_signed_at, created_at, tenant:primary_tenant_id(id, name, first_name, last_name), unit:units(id, unit_number, bedrooms, bathrooms, square_feet, property:properties(id, name, address_line1))" as const;

/** A lease as the list selects it (LEASE_LIST_SELECT). */
export interface LeaseListRow
	extends Pick<
		Lease,
		| "id"
		| "unit_id"
		| "primary_tenant_id"
		| "owner_user_id"
		| "lease_status"
		| "start_date"
		| "end_date"
		| "rent_amount"
		| "tenant_signed_at"
		| "created_at"
	> {
	tenant: Pick<Tenant, "id" | "name" | "first_name" | "last_name"> | null;
	unit:
		| (Pick<
				Unit,
				"id" | "unit_number" | "bedrooms" | "bathrooms" | "square_feet"
		  > & {
				property: Pick<Property, "id" | "name" | "address_line1"> | null;
		  })
		| null;
}

export interface LeaseFilters {
	unit_id?: string;
	tenant_id?: string;
	status?: string;
	/** Any of these statuses; takes the place of `status`. */
	statuses?: readonly string[];
	limit?: number;
	offset?: number;
}

/**
 * The command palette's lease search (E-02): a lease by its primary tenant's
 * name or its unit's number, embedded through the lease's own foreign keys.
 */
const LEASE_SEARCH_SELECT =
	"id, lease_status, tenant:primary_tenant_id(name, first_name, last_name), unit:units(unit_number, property:properties(name))" as const;

/** The most leases one palette search shows. */
const LEASE_SEARCH_LIMIT = 5;

/** The most tenants and units whose leases one palette search reads. */
const LEASE_SEARCH_MATCH_LIMIT = 25;

/** A lease as the command palette names it. */
export interface LeaseSearchRow {
	id: string;
	lease_status: Lease["lease_status"];
	/** The tenant's name, else first and last; null with neither or no row. */
	tenantName: string | null;
	unitNumber: string | null;
	propertyName: string | null;
}

interface LeaseSearchSelectRow {
	id: string;
	lease_status: Lease["lease_status"];
	tenant: Pick<Tenant, "name" | "first_name" | "last_name"> | null;
	unit:
		| (Pick<Unit, "unit_number"> & {
				property: Pick<Property, "name"> | null;
		  })
		| null;
}

function mapLeaseSearchRow(row: LeaseSearchSelectRow): LeaseSearchRow {
	const fullName = [row.tenant?.first_name, row.tenant?.last_name]
		.filter((part): part is string => !!part)
		.join(" ")
		.trim();
	return {
		id: row.id,
		lease_status: row.lease_status,
		tenantName: row.tenant?.name || fullName || null,
		unitNumber: row.unit?.unit_number ?? null,
		propertyName: row.unit?.property?.name ?? null,
	};
}

/** Signature status derived from DB columns: owner_signed_at, tenant_signed_at, sent_for_signature_at */
export interface SignatureStatus {
	lease_id: string;
	status: string;
	owner_signed: boolean;
	owner_signed_at: string | null;
	tenant_signed: boolean;
	tenant_signed_at: string | null;
	sent_for_signature_at: string | null;
	both_signed: boolean;
}

/**
 * The dashboard's "ending soon" window, in days: the expiring-leases card and
 * the Needs attention row both use it (2026-12-12 audit: they said 60 and 30).
 */
export const EXPIRING_LEASE_WINDOW_DAYS = 60;

export const leaseQueries = {
	all: () => ["leases"] as const,
	lists: () => [...leaseQueries.all(), "list"] as const,

	list: (filters?: LeaseFilters) =>
		queryOptions({
			queryKey: [...leaseQueries.lists(), filters ?? {}],
			queryFn: async (): Promise<PaginatedResponse<LeaseListRow>> => {
				const supabase = createClient();
				const limit = filters?.limit ?? 50;
				const offset = filters?.offset ?? 0;
				let q = supabase
					.from("leases")
					.select(LEASE_LIST_SELECT, { count: "exact" })
					.order("created_at", { ascending: false });
				if (filters?.statuses) {
					q = q.in("lease_status", filters.statuses);
				} else if (filters?.status) {
					q = q.eq("lease_status", filters.status);
				} else {
					q = q.neq("lease_status", "inactive");
				}
				if (filters?.unit_id) q = q.eq("unit_id", filters.unit_id);
				if (filters?.tenant_id)
					q = q.eq("primary_tenant_id", filters.tenant_id);
				q = q.range(offset, offset + limit - 1);
				const { data, error, count } = await q;
				if (error) handlePostgrestError(error, "leases");
				const total = count ?? 0;
				const rows: LeaseListRow[] = data ?? [];
				return {
					data: rows,
					total,
					pagination: {
						page: Math.floor(offset / limit) + 1,
						limit,
						total,
						totalPages: Math.ceil(total / limit),
					},
				};
			},
			...QUERY_CACHE_TIMES.LIST,
		}),

	/**
	 * Leases whose primary tenant's name or unit's number contains `term`
	 * (E-02). PostgREST cannot OR across two embeds, so the tenants and units
	 * that match are read first (deleted ones excluded), then their leases.
	 */
	search: (term: string) =>
		queryOptions({
			queryKey: [...leaseQueries.all(), "search", term],
			queryFn: async (): Promise<LeaseSearchRow[]> => {
				const safe = escapeOrValue(term);
				const unitTerm = normalizeSearchInput(term);
				if (!safe || !unitTerm) return [];
				const supabase = createClient();
				const [tenants, units] = await Promise.all([
					supabase
						.from("tenants")
						.select("id")
						.neq("status", "inactive")
						.or(
							`name.ilike."%${safe}%",first_name.ilike."%${safe}%",last_name.ilike."%${safe}%"`,
						)
						.limit(LEASE_SEARCH_MATCH_LIMIT),
					supabase
						.from("units")
						.select("id")
						.neq("status", "inactive")
						.ilike("unit_number", `%${unitTerm}%`)
						.limit(LEASE_SEARCH_MATCH_LIMIT),
				]);
				if (tenants.error) handlePostgrestError(tenants.error, "tenants");
				if (units.error) handlePostgrestError(units.error, "units");
				// Row ids from the database, so the in-lists need no escaping.
				const matches = [
					...(tenants.data?.length
						? [
								`primary_tenant_id.in.(${tenants.data.map((row) => row.id).join(",")})`,
							]
						: []),
					...(units.data?.length
						? [`unit_id.in.(${units.data.map((row) => row.id).join(",")})`]
						: []),
				];
				if (matches.length === 0) return [];
				const { data, error } = await supabase
					.from("leases")
					.select(LEASE_SEARCH_SELECT)
					.neq("lease_status", "inactive")
					.or(matches.join(","))
					.order("created_at", { ascending: false })
					.limit(LEASE_SEARCH_LIMIT);
				if (error) handlePostgrestError(error, "leases");
				const rows: LeaseSearchSelectRow[] = data ?? [];
				return rows.map(mapLeaseSearchRow);
			},
			...QUERY_CACHE_TIMES.LIST,
		}),

	details: () => [...leaseQueries.all(), "detail"] as const,

	/**
	 * Prefix of the dashboard's ending-soon queries (expiringCount and
	 * expiringEnriched). A lease write that can change status, end_date, unit
	 * or tenant invalidates it: neither sits under lists(), so invalidating
	 * lists() alone left both stale until staleTime (dashboard audit F1).
	 */
	expiring: () => [...leaseQueries.all(), "expiring"] as const,

	detail: (id: string) =>
		queryOptions({
			queryKey: [...leaseQueries.details(), id],
			queryFn: async (): Promise<LeaseDetailRow> => {
				const supabase = createClient();
				const { data, error } = await supabase
					.from("leases")
					.select(LEASE_DETAIL_SELECT)
					.eq("id", id)
					.single();
				if (error) handlePostgrestError(error, "leases");
				return mapLeaseDetailRow(data);
			},
			...QUERY_CACHE_TIMES.DETAIL,
			enabled: !!id,
		}),

	/**
	 * A lease's lifecycle changes, newest first: the activity rows
	 * log_lease_lifecycle_activity() writes (migration *_lease_lifecycle_activity),
	 * the owner's own by RLS (activity_select_own). Keyed under the lease's
	 * detail, so the renew, terminate, sign, cancel and send invalidations of
	 * the detail refresh it too. Changes before that trigger were never
	 * recorded, so an older lease may have none.
	 */
	history: (id: string) =>
		queryOptions({
			queryKey: [...leaseQueries.details(), id, "history"],
			queryFn: async (): Promise<LeaseLifecycleActivity[]> => {
				const supabase = createClient();
				const { data, error } = await supabase
					.from("activity")
					.select("id, title, created_at")
					.eq("entity_type", "lease")
					.eq("entity_id", id)
					.in("title", [...LEASE_LIFECYCLE_TITLES])
					.not("created_at", "is", null)
					.order("created_at", { ascending: false })
					.limit(LEASE_HISTORY_LIMIT);
				if (error) handlePostgrestError(error, "activity");
				return (data ?? []).map(mapLeaseLifecycleActivityRow);
			},
			...QUERY_CACHE_TIMES.DETAIL,
			// A UUID only, as rentLedgerQueries gates its RPC: a bogus route
			// param would fail the uuid comparison (22P02) and be retried.
			enabled: uuidSchema.safeParse(id).success,
		}),

	/**
	 * How many active leases end in the next `days` (the owner's local day,
	 * as expiringEnriched). That list stops at five rows, so a count of its
	 * rows said "5 leases expiring" for eight (dashboard audit 2026-12-12).
	 * The Needs attention card and the expiring-leases card both read it, so
	 * the dashboard states one window and one number. Leases on a deleted
	 * unit or property are left out (the inner joins), as
	 * get_dashboard_data_v2 and expiringEnriched leave them out.
	 */
	expiringCount: (today: string, days: number = EXPIRING_LEASE_WINDOW_DAYS) =>
		queryOptions({
			queryKey: [...leaseQueries.expiring(), "count", days, today],
			queryFn: async (): Promise<number> => {
				const supabase = createClient();
				const from = parseLocalYmd(today);
				if (!from) throw new DiagnosticError(`Invalid owner day: ${today}`);
				const until = formatLocalYmd(addDays(from, days));

				const { count, error } = await supabase
					.from("leases")
					.select(
						"id, units:unit_id!inner(status, properties:property_id!inner(status))",
						{ count: "exact", head: true },
					)
					.eq("lease_status", "active")
					.neq("units.status", "inactive")
					.neq("units.properties.status", "inactive")
					.lte("end_date", until)
					.gte("end_date", today);

				if (error) handlePostgrestError(error, "leases");

				return count ?? 0;
			},
			staleTime: 5 * 60 * 1000,
		}),

	/**
	 * The units whose active lease ends in the next `days` (the owner's local
	 * day, as expiringCount), by unit id: the application links list offers
	 * these beside the vacant units (P1-5). Under expiring(), so every lease
	 * write that refreshes the dashboard's ending-soon queries refreshes it.
	 * An owner has far fewer than PostgREST's 1000-row cap ending in one
	 * window; the limit states the bound.
	 */
	endingSoonUnitIds: (
		today: string,
		days: number = EXPIRING_LEASE_WINDOW_DAYS,
	) =>
		queryOptions({
			queryKey: [...leaseQueries.expiring(), "unit-ids", days, today],
			queryFn: async (): Promise<string[]> => {
				const supabase = createClient();
				const from = parseLocalYmd(today);
				if (!from) throw new DiagnosticError(`Invalid owner day: ${today}`);
				const until = formatLocalYmd(addDays(from, days));

				const { data, error } = await supabase
					.from("leases")
					.select("unit_id")
					.eq("lease_status", "active")
					.lte("end_date", until)
					.gte("end_date", today)
					.limit(1000);

				if (error) handlePostgrestError(error, "leases");

				return (data ?? []).map((row) => row.unit_id);
			},
			staleTime: 5 * 60 * 1000,
		}),

	/**
	 * Enriched expiring-lease list joined with tenant + unit + property for
	 * the dashboard widget. Uses PostgREST FK join; limits to the next `days`.
	 * A lease on a deleted unit or property is not listed: the unit and
	 * property joins are inner, filtered off 'inactive' (QA 2026-12-13).
	 * `today` is the owner's local day (66.3.1): end_date is a date, so an
	 * instant here would be cast to its UTC day, and after 18:00 CST a lease
	 * ending today would drop off. The day is in the key, so it refetches at
	 * the owner's midnight.
	 */
	expiringEnriched: (
		today: string,
		days: number = EXPIRING_LEASE_WINDOW_DAYS,
	) =>
		queryOptions({
			queryKey: [...leaseQueries.expiring(), "enriched", days, today],
			queryFn: async (): Promise<ExpiringLeaseRow[]> => {
				const supabase = createClient();
				const from = parseLocalYmd(today);
				if (!from) throw new DiagnosticError(`Invalid owner day: ${today}`);
				const until = formatLocalYmd(addDays(from, days));

				const { data, error } = await supabase
					.from("leases")
					.select(`
						id,
						end_date,
						rent_amount,
						lease_status,
						tenant_signed_at,
						tenants:primary_tenant_id (name),
						units:unit_id!inner (
							unit_number,
							status,
							properties:property_id!inner (name, status)
						)
					`)
					.eq("lease_status", "active")
					.neq("units.status", "inactive")
					.neq("units.properties.status", "inactive")
					.lte("end_date", until)
					.gte("end_date", today)
					.order("end_date", { ascending: true })
					.limit(5);

				if (error) handlePostgrestError(error, "leases");

				return (data ?? []).map((row) => mapExpiringLeaseRow(row));
			},
			staleTime: 5 * 60 * 1000,
		}),

	signedDocument: (leaseId: string, enabled = true) =>
		queryOptions({
			queryKey: [...leaseQueries.all(), leaseId, "signed-document"],
			queryFn: async (): Promise<{
				document_url: string | null;
				finalizing: boolean;
			}> => {
				const supabase = createClient();
				const { data, error } = await supabase
					.from("leases")
					.select("signed_document_path, owner_signed_at, tenant_signed_at")
					.eq("id", leaseId)
					.single();
				if (error) handlePostgrestError(error, "leases");
				const path = data?.signed_document_path ?? null;
				if (!path) {
					// Both parties signed but the PDF pointer isn't written yet — the
					// out-of-band finalize step is still running (or briefly retrying).
					const finalizing =
						!!data?.owner_signed_at && !!data?.tenant_signed_at;
					return { document_url: null, finalizing };
				}
				// The finalized signed PDF lives in the private tenant-documents
				// bucket (owner-scoped RLS); mint a short-lived signed URL on demand.
				// Surface a storage failure (vs. a missing document) so the download
				// button can distinguish "failing" from "not available yet". Owners
				// can write signed_document_path, so a value that fails the storage
				// path check throws here as that same failure.
				const { data: signed, error: signError } = await supabase.storage
					.from("tenant-documents")
					.createSignedUrl(requireSafeStorageObjectPath(path), 60 * 60);
				if (signError) throw signError;
				return { document_url: signed?.signedUrl ?? null, finalizing: false };
			},
			enabled: enabled && !!leaseId,
			staleTime: 5 * 60 * 1000,
			// Poll while the signed PDF is still being finalized so the download
			// surfaces without a manual reload. Bounded (~2 min / 30 polls) so a
			// permanently-stuck finalize doesn't spin forever — the button then
			// offers a manual re-check. Stops once the URL (or no-doc) settles.
			refetchInterval: (query) =>
				query.state.data?.finalizing && query.state.dataUpdateCount < 30
					? 4000
					: false,
		}),

	signatureStatus: (id: string) =>
		queryOptions({
			queryKey: [...leaseQueries.all(), "signature-status", id],
			queryFn: async (): Promise<SignatureStatus> => {
				const supabase = createClient();
				const { data, error } = await supabase
					.from("leases")
					.select(
						"id, lease_status, owner_signed_at, tenant_signed_at, sent_for_signature_at",
					)
					.eq("id", id)
					.single();
				if (error) handlePostgrestError(error, "leases");
				const row = data as {
					id: string;
					lease_status: string;
					owner_signed_at: string | null;
					tenant_signed_at: string | null;
					sent_for_signature_at: string | null;
				};
				const owner_signed = row.owner_signed_at !== null;
				const tenant_signed = row.tenant_signed_at !== null;
				return {
					lease_id: row.id,
					status: row.lease_status,
					owner_signed,
					owner_signed_at: row.owner_signed_at,
					tenant_signed,
					tenant_signed_at: row.tenant_signed_at,
					sent_for_signature_at: row.sent_for_signature_at,
					both_signed: owner_signed && tenant_signed,
				};
			},
			...QUERY_CACHE_TIMES.DETAIL,
			enabled: !!id,
		}),
};
