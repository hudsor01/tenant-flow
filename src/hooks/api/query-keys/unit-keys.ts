/**
 * Unit Query Keys, Options & Mutations
 * Query and mutation factories for unit domain.
 *
 * TanStack Query v5 patterns:
 * - queryOptions() for type-safe query configuration
 * - mutationOptions() for type-safe mutation configuration
 * - Query key factory for consistent cache management
 * - PostgREST direct via supabase-js (no apiRequest calls)
 */

import { mutationOptions, queryOptions } from "@tanstack/react-query";
import { noPlaceholder, QUERY_CACHE_TIMES } from "#lib/constants/query-config";
import { omitUndefined } from "#lib/db-insert";
import { handleDeleteError } from "#lib/live-lease-refusal";
import { handlePostgrestError } from "#lib/postgrest-error-handler";
import { requireOwnerUserId } from "#lib/require-owner-user-id";
import { normalizeSearchInput } from "#lib/sanitize-search";
import { createClient } from "#lib/supabase/client";
import { getCachedUser } from "#lib/supabase/get-cached-user";
import { compareUnitNumbers } from "#lib/units/compare-unit-numbers";
import type { UnitInput, UnitUpdateInput } from "#lib/validation/units";
import type { PaginatedResponse } from "#types/api-contracts";
import type { Unit } from "#types/core";
import type { UnitStats } from "#types/stats";
import { compareUuids } from "../../../../supabase/functions/_shared/read-all-pages";
import { propertyReportName } from "../../../../supabase/functions/_shared/tax-year-reports";
import { mutationKeys } from "../mutation-keys";
import { mapUnitStats } from "./unit-mappers";

/**
 * Unit query filters
 */
export interface UnitFilters {
	property_id?: string;
	status?: "available" | "occupied" | "maintenance" | "reserved";
	search?: string;
	limit?: number;
	offset?: number;
}

const UNIT_SELECT_COLUMNS =
	"id, property_id, owner_user_id, unit_number, bedrooms, bathrooms, square_feet, rent_amount, rent_currency, rent_period, status, created_at, updated_at";

/**
 * The list's select: each unit's columns and its property's name and status,
 * embedded through the unit's own foreign key. A property the owner deleted
 * (status 'inactive', which does not cascade to its units) still names its
 * units, as no capped or filtered property list can.
 */
const UNIT_LIST_SELECT =
	`${UNIT_SELECT_COLUMNS}, properties(name, status)` as const;

/** A unit as the unit list returns it: the row and its property's name. */
export interface UnitListRow extends Unit {
	/**
	 * As a report prints it (`propertyReportName`): "Gamma Flats (deleted)"
	 * for a property the owner deleted; null with no property row.
	 */
	propertyName: string | null;
}

function mapUnitListRow({
	properties,
	...unit
}: Unit & {
	properties: { name: string; status: string } | null;
}): UnitListRow {
	return {
		...unit,
		propertyName:
			properties === null
				? null
				: propertyReportName(properties.name, properties.status),
	};
}

/** Minimal unit shape for lease-wizard select options. */
type UnitSelectOption = Pick<
	Unit,
	"id" | "unit_number" | "property_id" | "rent_amount"
>;

/** Unit name snapshot for the lease-wizard review step. */
type UnitNameSnapshot = Pick<Unit, "id" | "unit_number">;

// Per-property unit bound: comfortably exceeds any realistic single-property
// unit count while staying under the PostgREST 1000-row ceiling.
const UNITS_BY_PROPERTY_LIMIT = 500;

// PostgREST returns at most `max_rows = 1000` rows a read.
const ALL_UNITS_PAGE_SIZE = 1000;

/**
 * Units in the order people count them (QA 2026-11-29 F23): PostgREST's
 * `order=unit_number` sorts text ("10" before "9"), so each list a unit is
 * picked from is put in natural order here.
 */
function byUnitNumber<Row extends Pick<Unit, "unit_number">>(
	rows: readonly Row[],
): Row[] {
	return [...rows].sort((a, b) =>
		compareUnitNumbers(a.unit_number, b.unit_number),
	);
}

/**
 * The portfolio's units grouped by property, by name, then in unit-number
 * order within each (QA 2026-11-29 F23). Two properties of one name stay
 * apart by id.
 */
function compareUnitListRows(a: UnitListRow, b: UnitListRow): number {
	return (
		compareUnitNumbers(a.propertyName, b.propertyName) ||
		compareUuids(a.property_id, b.property_id) ||
		compareUnitNumbers(a.unit_number, b.unit_number)
	);
}

/**
 * Unit query factory
 */
export const unitQueries = {
	all: () => ["units"] as const,
	lists: () => [...unitQueries.all(), "list"] as const,

	/**
	 * Unit list with optional filters
	 * Always filters inactive units unless status is explicitly provided
	 */
	list: (filters?: UnitFilters) =>
		queryOptions({
			queryKey: [...unitQueries.lists(), filters ?? {}],
			queryFn: async (): Promise<PaginatedResponse<UnitListRow>> => {
				const supabase = createClient();
				const limit = filters?.limit ?? 50;
				const offset = filters?.offset ?? 0;

				let q = supabase
					.from("units")
					.select(UNIT_LIST_SELECT, { count: "exact" })
					.order("created_at", { ascending: false });

				// Filter inactive by default unless a specific status is requested
				if (filters?.status) {
					q = q.eq("status", filters.status);
				} else {
					q = q.neq("status", "inactive");
				}

				if (filters?.property_id) {
					q = q.eq("property_id", filters.property_id);
				}

				if (filters?.search) {
					const safe = normalizeSearchInput(filters.search);
					if (safe) {
						q = q.ilike("unit_number", `%${safe}%`);
					}
				}

				q = q.range(offset, offset + limit - 1);

				const { data, error, count } = await q;

				if (error) handlePostgrestError(error, "units");

				return {
					data: (data ?? []).map(mapUnitListRow),
					total: count ?? 0,
					pagination: {
						page: Math.floor(offset / limit) + 1,
						limit,
						total: count ?? 0,
						totalPages: Math.ceil((count ?? 0) / limit),
					},
				};
			},
			...QUERY_CACHE_TIMES.DETAIL,
		}),

	/**
	 * Every non-inactive unit, each with its property's name, grouped by
	 * property and in unit-number order (QA 2026-11-29 F21, F23). The units
	 * page and the unit pickers read it: `list({ limit })` holds one page, so
	 * the units page showed the newest 100 units and the tenant and
	 * maintenance pickers the newest 50. Paged in 1000-row chunks ordered by
	 * id, so the pages neither overlap nor skip, because PostgREST truncates a
	 * single read at `max_rows = 1000`. Under `lists()`, so every unit
	 * mutation refreshes it.
	 */
	allUnits: () =>
		queryOptions({
			queryKey: [...unitQueries.lists(), "all"],
			queryFn: async (): Promise<UnitListRow[]> => {
				const supabase = createClient();
				const collected: UnitListRow[] = [];
				let from = 0;

				while (true) {
					const { data, error } = await supabase
						.from("units")
						.select(UNIT_LIST_SELECT)
						.neq("status", "inactive")
						.order("id", { ascending: true })
						.range(from, from + ALL_UNITS_PAGE_SIZE - 1);

					if (error) handlePostgrestError(error, "units");

					const rows = (data ?? []).map(mapUnitListRow);
					collected.push(...rows);

					if (rows.length < ALL_UNITS_PAGE_SIZE) break;
					from += ALL_UNITS_PAGE_SIZE;
				}

				return collected.sort(compareUnitListRows);
			},
			...QUERY_CACHE_TIMES.DETAIL,
		}),

	/**
	 * Units for a specific property (paginated)
	 * Returns array of units filtered to a property
	 */
	listByProperty: (property_id: string) =>
		queryOptions({
			queryKey: [...unitQueries.lists(), "by-property", property_id],
			queryFn: async (): Promise<Unit[]> => {
				const supabase = createClient();
				const { data, error } = await supabase
					.from("units")
					.select(UNIT_SELECT_COLUMNS)
					.eq("property_id", property_id)
					.neq("status", "inactive")
					.order("unit_number", { ascending: true })
					.limit(UNITS_BY_PROPERTY_LIMIT);

				if (error) handlePostgrestError(error, "units");

				return byUnitNumber((data as Unit[]) ?? []);
			},
			...QUERY_CACHE_TIMES.DETAIL,
			enabled: !!property_id,
		}),

	details: () => [...unitQueries.all(), "detail"] as const,

	/**
	 * Single unit by ID
	 */
	detail: (id: string) =>
		queryOptions({
			queryKey: [...unitQueries.details(), id],
			queryFn: async (): Promise<Unit> => {
				const supabase = createClient();
				const { data, error } = await supabase
					.from("units")
					.select(UNIT_SELECT_COLUMNS)
					.eq("id", id)
					.single();

				if (error) handlePostgrestError(error, "units");

				return data as Unit;
			},
			...QUERY_CACHE_TIMES.DETAIL,
			enabled: !!id,
		}),

	/**
	 * All units for a property (non-paginated array)
	 * Optimized for property detail pages showing all units
	 */
	byProperty: (property_id: string) =>
		queryOptions({
			// Keyed by one record: no other record's result stands in.
			placeholderData: noPlaceholder,
			queryKey: [...unitQueries.all(), "by-property", property_id],
			queryFn: async (): Promise<Unit[]> => {
				const supabase = createClient();
				const { data, error } = await supabase
					.from("units")
					.select(UNIT_SELECT_COLUMNS)
					.eq("property_id", property_id)
					.neq("status", "inactive")
					.order("unit_number", { ascending: true })
					.limit(UNITS_BY_PROPERTY_LIMIT);

				if (error) handlePostgrestError(error, "units");

				return byUnitNumber((data as Unit[]) ?? []);
			},
			...QUERY_CACHE_TIMES.DETAIL,
			enabled: !!property_id,
		}),

	/**
	 * Unit statistics
	 * Single owner-scoped `get_unit_stats` RPC through the typed `mapUnitStats`
	 * boundary mapper (PERF-02). Replaces the prior 4 HEAD counts + unbounded
	 * `rent_amount` fetch — the aggregation now runs server-side and the derived
	 * fields are computed in the mapper per the no-regression contract.
	 */
	stats: () =>
		queryOptions({
			queryKey: [...unitQueries.all(), "stats"],
			queryFn: async (): Promise<UnitStats> => {
				const supabase = createClient();
				const user = await getCachedUser();
				if (!user) throw new Error("Not authenticated");

				const { data, error } = await supabase.rpc("get_unit_stats", {
					p_user_id: user.id,
				});

				if (error) handlePostgrestError(error, "units");

				return mapUnitStats(data);
			},
			...QUERY_CACHE_TIMES.DETAIL,
			gcTime: 30 * 60 * 1000,
		}),

	/**
	 * Available units for a property, minimal columns for lease-wizard selection.
	 * Distinct from `byProperty` (which returns full columns, any status).
	 */
	availableByProperty: (property_id?: string) =>
		queryOptions({
			queryKey: [...unitQueries.all(), "by-property", property_id, "available"],
			queryFn: async (): Promise<UnitSelectOption[]> => {
				const supabase = createClient();
				const { data, error } = await supabase
					.from("units")
					.select("id, unit_number, property_id, rent_amount")
					.eq("property_id", property_id ?? "")
					.eq("status", "available")
					.order("unit_number");
				if (error) handlePostgrestError(error, "units");
				return byUnitNumber((data as UnitSelectOption[]) ?? []);
			},
			enabled: !!property_id,
		}),

	/**
	 * Lightweight unit name snapshot for the lease-wizard review step.
	 * Nested under `details()` so unit mutations that invalidate details reach it.
	 */
	nameById: (id?: string) =>
		queryOptions({
			queryKey: [...unitQueries.details(), id, "name"],
			queryFn: async (): Promise<UnitNameSnapshot | null> => {
				const supabase = createClient();
				const { data } = await supabase
					.from("units")
					.select("id, unit_number")
					.eq("id", id ?? "")
					.single();
				return data ?? null;
			},
			enabled: !!id,
		}),
};

/** A unit update's variables (`unitMutations.update`). */
export interface UnitUpdateMutationVariables {
	id: string;
	data: UnitUpdateInput;
	version?: number;
}

export const unitMutations = {
	create: () =>
		mutationOptions({
			mutationKey: mutationKeys.units.create,
			mutationFn: async (data: UnitInput): Promise<Unit> => {
				const supabase = createClient();
				const user = await getCachedUser();
				const ownerId = requireOwnerUserId(user?.id);

				const { data: created, error } = await supabase
					.from("units")
					.insert(omitUndefined({ ...data, owner_user_id: ownerId }))
					.select()
					.single();

				if (error) handlePostgrestError(error, "units");

				return created as Unit;
			},
		}),

	update: () =>
		mutationOptions({
			mutationKey: mutationKeys.units.update,
			mutationFn: async ({
				id,
				data,
				version,
			}: UnitUpdateMutationVariables): Promise<Unit> => {
				const supabase = createClient();
				const updatePayload = omitUndefined(
					version ? { ...data, version } : { ...data },
				);
				const { data: updated, error } = await supabase
					.from("units")
					.update(updatePayload)
					.eq("id", id)
					.select()
					.single();

				if (error) handlePostgrestError(error, "units");

				return updated as Unit;
			},
		}),

	delete: () =>
		mutationOptions({
			mutationKey: mutationKeys.units.delete,
			mutationFn: async (id: string): Promise<void> => {
				const supabase = createClient();
				const { error } = await supabase
					.from("units")
					.update({ status: "inactive" })
					.eq("id", id);

				if (error) handleDeleteError(error, "units");
			},
		}),
};
