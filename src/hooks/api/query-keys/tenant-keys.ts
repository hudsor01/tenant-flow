/**
 * Tenant Query Keys & Options
 * Extracted to avoid circular dependencies with mutation hooks
 *
 * TanStack Query v5 patterns:
 * - queryOptions() for type-safe query configuration
 * - Query key factory for consistent cache management
 * - PostgREST direct via supabase-js (no apiRequest calls)
 *
 * Schema notes:
 * - tenants table: id, owner_user_id, name, email, phone, emergency_contact_*, identity_verified, ssn_last_four, move_out_date, move_out_reason
 * - Landlord-only model: tenants are owner-managed records, not authenticated users
 */

import { queryOptions } from "@tanstack/react-query";
import { QUERY_CACHE_TIMES } from "#lib/constants/query-config";
import { handlePostgrestError } from "#lib/postgrest-error-handler";
import { escapeOrValue } from "#lib/sanitize-search";
import { createClient } from "#lib/supabase/client";
import type { PaginatedResponse, TenantFilters } from "#types/api-contracts";
import type { Tenant, TenantWithLeaseInfo } from "#types/core";
import type { TenantPostgrestRow } from "./tenant-mappers";
import { mapTenantRow } from "./tenant-mappers";

const TENANT_BASE_SELECT =
	"id, owner_user_id, first_name, last_name, name, email, phone, status, created_at, updated_at, date_of_birth, emergency_contact_name, emergency_contact_phone, emergency_contact_relationship, identity_verified, ssn_last_four, move_out_date, move_out_reason";

/** Flat tenant option for lease-wizard selection (records, not auth users). */
interface LeaseTenantOption {
	id: string;
	first_name: string;
	last_name: string;
	email: string;
}

/** Tenant name snapshot for the lease-wizard review step. */
interface TenantNameSnapshot {
	id: string;
	first_name: string | null;
	last_name: string | null;
}

/**
 * One existing tenant whose address matches an applicant's (APPLY-04).
 * Deliberately just an id and a display name — the duplicate notice needs
 * nothing else, and the conversion surface has no reason to hold a second copy
 * of a tenant record.
 */
export interface TenantEmailMatch {
	id: string;
	name: string;
}

// Landlord-managed tenants are records, never auth users, so the dead
// tenants.user_id FK embed was removed (LEGACY-TENANT-06). Display fields come
// from the tenant's own first_name/last_name/email/phone columns. The tenant's
// own columns are TENANT_BASE_SELECT, exactly what TenantPostgrestRow and
// mapTenantRow read, not `*` (QA 2026-11-28 API-05).
const TENANT_WITH_LEASE_SELECT = `${TENANT_BASE_SELECT}, lease_tenants(lease_id, is_primary, leases(id, lease_status, start_date, end_date, rent_amount, security_deposit, unit_id, primary_tenant_id, owner_user_id, units(id, unit_number, bedrooms, bathrooms, square_feet, rent_amount, property_id, properties(id, name, address_line1, address_line2, city, state, postal_code))))`;

/**
 * Tenant query factory
 */
export const tenantQueries = {
	all: () => ["tenants"] as const,
	lists: () => [...tenantQueries.all(), "list"] as const,

	/**
	 * Paginated tenant list with optional filters.
	 * name/email/phone come from the tenant's own columns (landlord-managed
	 * tenants are records, not auth users — no users join).
	 * Joins lease_tenants -> leases for current lease context.
	 */
	list: (filters?: TenantFilters) =>
		queryOptions({
			queryKey: [...tenantQueries.lists(), filters ?? {}],
			queryFn: async (): Promise<PaginatedResponse<TenantWithLeaseInfo>> => {
				const supabase = createClient();
				const limit = filters?.limit ?? 50;
				const offset = filters?.offset ?? 0;

				let q = supabase
					.from("tenants")
					.select(TENANT_WITH_LEASE_SELECT, { count: "exact" })
					.neq("status", "inactive")
					.order("created_at", { ascending: false });

				if (filters?.search) {
					const safe = escapeOrValue(filters.search);
					if (safe) {
						q = q.or(
							`name.ilike."%${safe}%",email.ilike."%${safe}%",first_name.ilike."%${safe}%",last_name.ilike."%${safe}%"`,
						);
					}
				}

				q = q.range(offset, offset + limit - 1);

				const { data, error, count } = await q;

				if (error) handlePostgrestError(error, "tenants");

				const total = count ?? 0;
				const tenants: TenantWithLeaseInfo[] = (data ?? []).map(
					(row: TenantPostgrestRow) => mapTenantRow(row),
				);

				return {
					data: tenants,
					total,
					pagination: {
						page: Math.floor(offset / limit) + 1,
						limit,
						total,
						totalPages: Math.ceil(total / limit),
					},
				};
			},
			...QUERY_CACHE_TIMES.DETAIL,
		}),

	/**
	 * How many tenants the owner holds (RLS-scoped, the soft-deleted left
	 * out), lease or no lease. The dashboard's setup checklist ticks "Add a
	 * tenant" on it: get_dashboard_data_v2's tenant total counts only tenants
	 * on a lease, so a tenant added before their lease left the step open.
	 * Under `lists()`, so every tenant create and delete refreshes it.
	 */
	count: () =>
		queryOptions({
			queryKey: [...tenantQueries.lists(), "count"],
			queryFn: async (): Promise<number> => {
				const supabase = createClient();
				const { count, error } = await supabase
					.from("tenants")
					.select("id", { count: "exact", head: true })
					.neq("status", "inactive");

				if (error) handlePostgrestError(error, "tenants");

				return count ?? 0;
			},
			...QUERY_CACHE_TIMES.STATS,
		}),

	details: () => [...tenantQueries.all(), "detail"] as const,

	/**
	 * Single tenant by ID (base fields only, no lease join)
	 */
	detail: (id: string) =>
		queryOptions({
			queryKey: [...tenantQueries.details(), id],
			queryFn: async (): Promise<Tenant> => {
				const supabase = createClient();
				const { data, error } = await supabase
					.from("tenants")
					.select(TENANT_BASE_SELECT)
					.eq("id", id)
					.single();

				if (error) handlePostgrestError(error, "tenants");

				return data as Tenant;
			},
			...QUERY_CACHE_TIMES.DETAIL,
			enabled: !!id,
		}),

	/**
	 * Single tenant with embedded lease information
	 * Joins lease_tenants -> leases -> units -> properties
	 */
	withLease: (id: string) =>
		queryOptions({
			queryKey: [...tenantQueries.all(), "with-lease", id],
			queryFn: async (): Promise<TenantWithLeaseInfo> => {
				const supabase = createClient();
				const { data, error } = await supabase
					.from("tenants")
					.select(TENANT_WITH_LEASE_SELECT)
					.eq("id", id)
					.single();

				if (error) handlePostgrestError(error, "tenants");

				return mapTenantRow(data as TenantPostgrestRow) as TenantWithLeaseInfo;
			},
			...QUERY_CACHE_TIMES.DETAIL,
			enabled: !!id,
		}),

	/**
	 * All tenants (for dropdowns, selects, etc.)
	 *
	 * Truly unpaginated: PostgREST caps row counts at `max_rows = 1000`
	 * (`supabase/config.toml`), so a single `.select(...)` silently
	 * truncates above that. We page over `.range(from, to)` in 1000-row
	 * chunks until the server returns a short page. Cycle-2 review of
	 * PR #724 caught the prior single-call implementation as a 1000-row
	 * cap masquerading as "all tenants".
	 */
	allTenants: () =>
		queryOptions({
			queryKey: [...tenantQueries.lists(), "all"],
			queryFn: async (): Promise<TenantWithLeaseInfo[]> => {
				const supabase = createClient();
				const PAGE_SIZE = 1000;
				const collected: TenantWithLeaseInfo[] = [];
				let from = 0;

				while (true) {
					const to = from + PAGE_SIZE - 1;
					const { data, error } = await supabase
						.from("tenants")
						.select(TENANT_WITH_LEASE_SELECT)
						.neq("status", "inactive")
						.order("created_at", { ascending: true })
						.range(from, to);

					if (error) handlePostgrestError(error, "tenants");

					const rows = (data ?? []).map((row: TenantPostgrestRow) =>
						mapTenantRow(row),
					) as TenantWithLeaseInfo[];
					collected.push(...rows);

					if (rows.length < PAGE_SIZE) break;
					from += PAGE_SIZE;
				}

				return collected;
			},
			...QUERY_CACHE_TIMES.DETAIL,
			gcTime: 30 * 60 * 1000,
			structuralSharing: true,
		}),

	/**
	 * Flat active-tenant list for lease-wizard selection (records, not users).
	 *
	 * Under `lists()`, so every tenant create, update and delete refreshes it
	 * (a tenant added from inside the wizard appears in its picker). Paged in
	 * 1000-row chunks, ordered by id so the pages neither overlap nor skip,
	 * because PostgREST truncates a single read at `max_rows = 1000`.
	 */
	listForLease: () =>
		queryOptions({
			queryKey: [...tenantQueries.lists(), "for-lease"],
			queryFn: async (): Promise<LeaseTenantOption[]> => {
				const supabase = createClient();
				const PAGE_SIZE = 1000;
				const collected: LeaseTenantOption[] = [];
				let from = 0;

				while (true) {
					const { data, error } = await supabase
						.from("tenants")
						.select("id, first_name, last_name, email")
						.neq("status", "inactive")
						.order("id", { ascending: true })
						.range(from, from + PAGE_SIZE - 1);
					if (error) handlePostgrestError(error, "tenants");

					const rows = data ?? [];
					for (const row of rows) {
						collected.push({
							id: row.id,
							first_name: row.first_name ?? "",
							last_name: row.last_name ?? "",
							email: row.email ?? "",
						} satisfies LeaseTenantOption);
					}

					if (rows.length < PAGE_SIZE) break;
					from += PAGE_SIZE;
				}

				return collected.sort((a, b) => a.last_name.localeCompare(b.last_name));
			},
		}),

	/**
	 * Case-insensitive address lookup for the application -> tenant conversion
	 * (APPLY-04, UI-SPEC §B-6). Answers one question: does this owner already
	 * hold a tenant with the applicant's address? A match is a NOTICE on the
	 * destination page, never a gate — the same person legitimately applies for
	 * a second unit.
	 */
	byEmail: (email: string) =>
		queryOptions({
			queryKey: [
				...tenantQueries.lists(),
				"by-email",
				email.trim().toLowerCase(),
			],
			queryFn: async (): Promise<TenantEmailMatch | null> => {
				const supabase = createClient();
				const normalized = email.trim().toLowerCase();
				// `ilike` takes a PATTERN, and an applicant-supplied address
				// containing `%` or `_` would quietly widen an equality check into a
				// wildcard match against the owner's whole tenant list. Escape the
				// metacharacters, then re-check the returned address exactly below
				// so the pattern is a lookup hint and never the decision.
				const pattern = normalized.replace(/[\\%_]/g, (char) => `\\${char}`);

				const { data, error } = await supabase
					.from("tenants")
					.select("id, name, first_name, last_name, email")
					.neq("status", "inactive")
					.ilike("email", pattern)
					.limit(1);

				if (error) handlePostgrestError(error, "tenants");

				const row = (data ?? [])[0];
				if (!row) return null;
				if ((row.email ?? "").trim().toLowerCase() !== normalized) return null;

				const fullName =
					row.name ?? `${row.first_name ?? ""} ${row.last_name ?? ""}`.trim();
				return { id: row.id, name: fullName || (row.email ?? "") };
			},
			enabled: email.trim().length > 0,
		}),

	/**
	 * Lightweight tenant name snapshot for the lease-wizard review step.
	 * Nested under `details()` so tenant mutations that invalidate details reach it.
	 */
	nameById: (id?: string) =>
		queryOptions({
			queryKey: [...tenantQueries.details(), id, "name"],
			queryFn: async (): Promise<TenantNameSnapshot | null> => {
				const supabase = createClient();
				const { data } = await supabase
					.from("tenants")
					.select("id, first_name, last_name")
					.eq("id", id ?? "")
					.single();
				if (!data) return null;
				return {
					id: data.id,
					first_name: data.first_name ?? null,
					last_name: data.last_name ?? null,
				};
			},
			enabled: !!id,
		}),
};
