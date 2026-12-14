import { mutationOptions, queryOptions } from "@tanstack/react-query";
import { QUERY_CACHE_TIMES } from "#lib/constants/query-config";
import { omitUndefined } from "#lib/db-insert";
import { createLogger } from "#lib/frontend-logger";
import { handlePostgrestError } from "#lib/postgrest-error-handler";
import { requireOwnerUserId } from "#lib/require-owner-user-id";
import { escapeOrValue } from "#lib/sanitize-search";
import { requireSafeStorageObjectPath } from "#lib/storage-path";
import { createClient } from "#lib/supabase/client";
import { getCachedUser } from "#lib/supabase/get-cached-user";
import type {
	PropertyCreate,
	PropertyUpdateInput,
} from "#lib/validation/properties";
import type { PaginatedResponse } from "#types/api-contracts";
import type { Property, PropertyStatus, PropertyType, Unit } from "#types/core";
import type { Tables } from "#types/supabase";
import {
	POSTGREST_MAX_ROWS,
	readAllPages,
} from "../../../../supabase/functions/_shared/read-all-pages";
import { comparePropertyNames } from "../../../../supabase/functions/_shared/tax-year-reports";
import { mutationKeys } from "../mutation-keys";
import {
	mapPropertyNameSnapshot,
	mapPropertyRow,
	mapPropertySelectOption,
	type PropertyNameSnapshot,
	type PropertySelectOption,
} from "./property-mappers";
import {
	mapPropertyPerformance,
	type PropertyPerformanceResult,
} from "./property-performance-mappers";

export interface PropertyFilters {
	status?: PropertyStatus;
	property_type?: PropertyType;
	search?: string;
	limit?: number;
	offset?: number;
}

const PROPERTY_SELECT_COLUMNS =
	"id, owner_user_id, name, address_line1, address_line2, city, state, postal_code, country, property_type, status, date_sold, sale_price, acquisition_cost, acquisition_date, created_at, updated_at";

/** A picker's order: by name, numbers counted as numbers, case aside. */
function compareByName(a: { name: string }, b: { name: string }): number {
	return comparePropertyNames(a.name, b.name);
}

export const propertyQueries = {
	all: () => ["properties"] as const,

	lists: () => [...propertyQueries.all(), "list"] as const,

	/**
	 * Every active property, by name, for a picker. `list()` holds a page (50
	 * by default, newest first), so a picker built on it left out the rest
	 * (QA 2026-11-29). Keyset pages on id (`readAllPages`), so no row is
	 * skipped or repeated, then sorted by name.
	 */
	allProperties: () =>
		queryOptions({
			queryKey: [...propertyQueries.lists(), "all"],
			queryFn: async (): Promise<Property[]> => {
				const supabase = createClient();
				const properties = await readAllPages(async (afterId) => {
					let q = supabase
						.from("properties")
						.select(PROPERTY_SELECT_COLUMNS)
						.neq("status", "inactive");
					if (afterId !== null) q = q.gt("id", afterId);
					const { data, error } = await q
						.order("id", { ascending: true })
						.limit(POSTGREST_MAX_ROWS);
					if (error) handlePostgrestError(error, "properties");
					return (data ?? []).map(mapPropertyRow);
				});
				return properties.sort(compareByName);
			},
			...QUERY_CACHE_TIMES.DETAIL,
		}),

	// Always filters inactive properties unless status is explicitly provided
	list: (filters?: PropertyFilters) =>
		queryOptions({
			queryKey: [...propertyQueries.lists(), filters ?? {}],
			queryFn: async (): Promise<PaginatedResponse<Property>> => {
				const supabase = createClient();
				const limit = filters?.limit ?? 50;
				const offset = filters?.offset ?? 0;

				let q = supabase
					.from("properties")
					.select(PROPERTY_SELECT_COLUMNS, { count: "exact" })
					.order("created_at", { ascending: false });

				if (filters?.status) {
					q = q.eq("status", filters.status);
				} else {
					q = q.neq("status", "inactive");
				}

				if (filters?.property_type) {
					q = q.eq("property_type", filters.property_type);
				}

				if (filters?.search) {
					const safe = escapeOrValue(filters.search);
					if (safe) {
						q = q.or(`name.ilike."%${safe}%",city.ilike."%${safe}%"`);
					}
				}

				q = q.range(offset, offset + limit - 1);

				const { data, error, count } = await q;

				if (error) handlePostgrestError(error, "properties");

				const total = count ?? 0;
				const totalPages = Math.ceil(total / limit);

				return {
					data: (data ?? []).map(mapPropertyRow),
					total,
					pagination: {
						page: Math.floor(offset / limit) + 1,
						limit,
						total,
						totalPages,
					},
				};
			},
			...QUERY_CACHE_TIMES.DETAIL,
		}),

	details: () => [...propertyQueries.all(), "detail"] as const,

	detail: (id: string) =>
		queryOptions({
			queryKey: [...propertyQueries.details(), id],
			queryFn: async (): Promise<Property> => {
				const supabase = createClient();
				const { data, error } = await supabase
					.from("properties")
					.select(PROPERTY_SELECT_COLUMNS)
					.eq("id", id)
					.single();

				if (error) handlePostgrestError(error, "properties");

				return mapPropertyRow(data);
			},
			...QUERY_CACHE_TIMES.DETAIL,
			enabled: !!id,
		}),

	/**
	 * Every property's Performance card (`performance`): the property reader
	 * an expense or rent ledger write changes. Off `details()`, so those
	 * writes refresh no property detail, which reads neither.
	 */
	performances: () => [...propertyQueries.all(), "performance"] as const,

	performance: (property_id: string, today: string) =>
		queryOptions({
			queryKey: [...propertyQueries.performances(), property_id, today],
			queryFn: async (): Promise<PropertyPerformanceResult | null> => {
				const supabase = createClient();
				const user = await getCachedUser();
				if (!user) return null;
				// The trailing 365 days ending on the owner's day.
				// get_property_performance_analytics (20261110123116) takes a
				// trailing window ('7d', '30d', '90d', '180d' or '365d') or a range
				// ('YYYY-MM-DD..YYYY-MM-DD'); anything else is 30 days.
				const { data, error } = await supabase.rpc(
					"get_property_performance_analytics",
					{
						p_user_id: user.id,
						p_property_id: property_id,
						p_timeframe: "365d",
						p_today: today,
					},
				);
				if (error) handlePostgrestError(error, "property performance");
				const result = mapPropertyPerformance(data);
				const rows =
					result.status === "ready" ? result.properties : result.occupancy;
				return rows.length > 0 ? result : null;
			},
			...QUERY_CACHE_TIMES.DETAIL,
			enabled: !!property_id,
		}),

	/**
	 * Consolidated list with embedded units + cover image (SEO-01).
	 * Single PostgREST request replaces the prior 1+2N fan-out.
	 */
	listWithDetails: (filters?: PropertyFilters) =>
		queryOptions({
			queryKey: [...propertyQueries.lists(), "with-details", filters ?? {}],
			queryFn: async (): Promise<
				PaginatedResponse<
					Property & { units: Unit[]; cover_image_url: string | null }
				>
			> => {
				const supabase = createClient();
				const limit = filters?.limit ?? 50;
				const offset = filters?.offset ?? 0;

				// Unit columns for embedded select — matches UNIT_SELECT_COLUMNS shape.
				const UNIT_COLS =
					"id, property_id, owner_user_id, unit_number, bedrooms, bathrooms, square_feet, rent_amount, rent_currency, rent_period, status";
				// Image columns for embedded select.
				const IMAGE_COLS = "id, property_id, image_url, display_order";

				let q = supabase
					.from("properties")
					.select(
						`${PROPERTY_SELECT_COLUMNS}, units(${UNIT_COLS}), property_images(${IMAGE_COLS})`,
						{ count: "exact" },
					)
					.order("created_at", { ascending: false });

				// Parent-level filters (same as list()).
				if (filters?.status) {
					q = q.eq("status", filters.status);
				} else {
					q = q.neq("status", "inactive");
				}

				if (filters?.property_type) {
					q = q.eq("property_type", filters.property_type);
				}

				if (filters?.search) {
					const safe = escapeOrValue(filters.search);
					if (safe) {
						q = q.or(`name.ilike."%${safe}%",city.ilike."%${safe}%"`);
					}
				}

				// Embedded per-parent filters/order/limit.
				q = q.neq("units.status", "inactive");
				q = q.order("unit_number", {
					referencedTable: "units",
					ascending: true,
				});
				q = q.order("display_order", {
					referencedTable: "property_images",
					ascending: true,
				});
				q = q.limit(1, { referencedTable: "property_images" });

				q = q.range(offset, offset + limit - 1);

				const { data, error, count } = await q;

				if (error) handlePostgrestError(error, "properties");

				const total = count ?? 0;
				const totalPages = Math.ceil(total / limit);

				// Map embedded data: resolve relative image_url paths to public URLs.
				const mappedData = (
					(data as Array<
						Property & {
							units: Unit[];
							property_images?: Tables<"property_images">[];
						}
					>) ?? []
				).map((property) => {
					const units = (property.units ?? []) as Unit[];
					const images = property.property_images ?? [];
					let coverImageUrl: string | null = null;

					if (images.length > 0) {
						const firstImage = images[0];
						if (firstImage?.image_url) {
							if (/^https?:\/\//.test(firstImage.image_url)) {
								coverImageUrl = firstImage.image_url;
							} else {
								const { data: urlData } = supabase.storage
									.from("property-images")
									.getPublicUrl(firstImage.image_url);
								coverImageUrl = urlData.publicUrl;
							}
						}
					}

					return {
						...property,
						units,
						cover_image_url: coverImageUrl,
					} as Property & { units: Unit[]; cover_image_url: string | null };
				});

				return {
					data: mappedData,
					total,
					pagination: {
						page: Math.floor(offset / limit) + 1,
						limit,
						total,
						totalPages,
					},
				};
			},
			...QUERY_CACHE_TIMES.DETAIL,
		}),

	// image_url stores a relative storage path; resolve to public URL at read time
	images: (property_id: string) =>
		queryOptions({
			queryKey: [...propertyQueries.detail(property_id).queryKey, "images"],
			queryFn: async () => {
				const supabase = createClient();
				const { data, error } = await supabase
					.from("property_images")
					.select("id, property_id, image_url, display_order, created_at")
					.eq("property_id", property_id)
					.order("display_order", { ascending: true })
					.limit(50);

				if (error) handlePostgrestError(error, "property images");

				return (data as Tables<"property_images">[]).map((image) => {
					const isFullUrl = /^https?:\/\//.test(image.image_url);
					if (isFullUrl) {
						return image;
					}
					const {
						data: { publicUrl },
					} = supabase.storage
						.from("property-images")
						.getPublicUrl(image.image_url);
					return { ...image, image_url: publicUrl };
				});
			},
			...QUERY_CACHE_TIMES.DETAIL,
			enabled: !!property_id,
		}),

	/**
	 * Every active property for a picker (the lease wizard, the expense
	 * dialog), by name. Keyed OFF `lists()` so its partial-column shape never
	 * collides with the paginated `list()` cache. Keyset pages on id
	 * (`readAllPages`): one unbounded read stopped at PostgREST's max_rows.
	 */
	selectOptions: () =>
		queryOptions({
			queryKey: [...propertyQueries.all(), "select-options"],
			queryFn: async (): Promise<PropertySelectOption[]> => {
				const supabase = createClient();
				const options = await readAllPages(async (afterId) => {
					let q = supabase
						.from("properties")
						.select("id, name, address_line1, city, state")
						.neq("status", "inactive");
					if (afterId !== null) q = q.gt("id", afterId);
					const { data, error } = await q
						.order("id", { ascending: true })
						.limit(POSTGREST_MAX_ROWS);
					if (error) handlePostgrestError(error, "properties");
					return (data ?? []).map(mapPropertySelectOption);
				});
				return options.sort(compareByName);
			},
		}),

	/**
	 * Every soft-deleted property (`status = 'inactive'`), by name: the
	 * /expenses property filter offers them after the active ones, so the
	 * expenses a deleted property keeps (D-28) stay reachable by property and
	 * a `?property=` id of one reads "Name (deleted)", never "All properties".
	 * Beside `selectOptions()`, not under it (66.4-22 review cycle 27): a new
	 * property is never inactive, so creating one leaves this list alone; the
	 * soft delete lists it (`propertyLifecycleReaders`) and a rename reaches it
	 * through `propertyQueries.all()`. Keyset pages on id, as `allProperties`.
	 */
	deletedSelectOptions: () =>
		queryOptions({
			queryKey: [...propertyQueries.all(), "deleted-select-options"],
			queryFn: async (): Promise<PropertyNameSnapshot[]> => {
				const supabase = createClient();
				const deleted = await readAllPages(async (afterId) => {
					let q = supabase
						.from("properties")
						.select("id, name")
						.eq("status", "inactive");
					if (afterId !== null) q = q.gt("id", afterId);
					const { data, error } = await q
						.order("id", { ascending: true })
						.limit(POSTGREST_MAX_ROWS);
					if (error) handlePostgrestError(error, "properties");
					return (data ?? []).map(mapPropertyNameSnapshot);
				});
				return deleted.sort(compareByName);
			},
		}),

	/**
	 * Lightweight property name snapshot for the lease-wizard review step.
	 * Nested under `details()` so property mutations that invalidate details reach it.
	 */
	nameById: (id?: string) =>
		queryOptions({
			queryKey: [...propertyQueries.details(), id, "name"],
			queryFn: async (): Promise<PropertyNameSnapshot | null> => {
				const supabase = createClient();
				const { data } = await supabase
					.from("properties")
					.select("id, name")
					.eq("id", id ?? "")
					.single();
				return data ?? null;
			},
			enabled: !!id,
		}),
};

/** A property update's variables (`propertyMutations.update`). */
export interface PropertyUpdateMutationVariables {
	id: string;
	data: PropertyUpdateInput;
	version?: number;
}

export const propertyMutations = {
	create: () =>
		mutationOptions<Property, unknown, PropertyCreate>({
			mutationKey: mutationKeys.properties.create,
			mutationFn: async (data: PropertyCreate): Promise<Property> => {
				const supabase = createClient();
				const user = await getCachedUser();
				const ownerId = requireOwnerUserId(user?.id);

				const { data: created, error } = await supabase
					.from("properties")
					.insert(omitUndefined({ ...data, owner_user_id: ownerId }))
					.select()
					.single();

				if (error) handlePostgrestError(error, "properties");

				return mapPropertyRow(created);
			},
		}),

	update: () =>
		mutationOptions<Property, unknown, PropertyUpdateMutationVariables>({
			mutationKey: mutationKeys.properties.update,
			mutationFn: async ({ id, data, version }): Promise<Property> => {
				const supabase = createClient();
				const updatePayload = omitUndefined(
					version ? { ...data, version } : { ...data },
				);
				const { data: updated, error } = await supabase
					.from("properties")
					.update(updatePayload)
					.eq("id", id)
					.select()
					.single();

				if (error) handlePostgrestError(error, "properties");

				return mapPropertyRow(updated);
			},
		}),

	delete: () =>
		mutationOptions<void, unknown, string>({
			mutationKey: mutationKeys.properties.delete,
			mutationFn: async (id: string): Promise<void> => {
				const supabase = createClient();
				const { error } = await supabase
					.from("properties")
					.update({ status: "inactive" })
					.eq("id", id);

				if (error) handlePostgrestError(error, "properties");
			},
		}),

	deleteImage: () =>
		mutationOptions<
			{ success: boolean },
			unknown,
			{ imageId: string; property_id: string; imagePath?: string }
		>({
			mutationKey: mutationKeys.properties.deleteImage,
			mutationFn: async ({ imageId, imagePath }) => {
				const supabase = createClient();
				const mutationLogger = createLogger({ component: "PropertyMutations" });

				const { error: dbError } = await supabase
					.from("property_images")
					.delete()
					.eq("id", imageId);

				if (dbError) handlePostgrestError(dbError, "delete property image");

				if (imagePath) {
					// imagePath is parsed out of the image URL; one that fails the
					// storage path check is logged and skipped like a remove that
					// throws.
					try {
						await supabase.storage
							.from("property-images")
							.remove([requireSafeStorageObjectPath(imagePath)]);
					} catch {
						mutationLogger.warn("Storage deletion failed", {
							action: "delete_storage_image_failed",
							metadata: { imagePath },
						});
					}
				}

				return { success: true };
			},
		}),
};
