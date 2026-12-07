/**
 * Maintenance Query Keys, Options & Mutations
 * Query and mutation factories for maintenance and vendor domains.
 *
 * TanStack Query v5 patterns:
 * - queryOptions() for type-safe query configuration
 * - mutationOptions() for type-safe mutation configuration
 * - Query key factory for consistent cache management
 * - PostgREST direct via supabase-js (no apiRequest calls)
 */

import { mutationOptions, queryOptions } from "@tanstack/react-query";
import { QUERY_CACHE_TIMES } from "#lib/constants/query-config";
import { omitUndefined } from "#lib/db-insert";
import { handlePostgrestError } from "#lib/postgrest-error-handler";
import { requireOwnerUserId } from "#lib/require-owner-user-id";
import { escapeOrValue } from "#lib/sanitize-search";
import {
	isSafeStorageObjectPath,
	requireSafeStorageObjectPath,
	storageObjectPath,
} from "#lib/storage-path";
import { createClient } from "#lib/supabase/client";
import { getCachedUser } from "#lib/supabase/get-cached-user";
import type {
	MaintenanceRequestCreate,
	MaintenanceRequestUpdateInput,
} from "#lib/validation/maintenance";
import type { PaginatedResponse } from "#types/api-contracts";
import type { MaintenanceRequest } from "#types/core";
import type {
	Vendor,
	VendorCreateInput,
	VendorUpdateInput,
} from "#types/domain";
import {
	POSTGREST_MAX_ROWS,
	readAllPages,
} from "../../../../supabase/functions/_shared/read-all-pages";
import { mutationKeys } from "../mutation-keys";
import {
	compareExpensesNewestFirst,
	type ExpenseCardRow,
} from "./expense-keys";
import { mapExpenseCardRow } from "./expense-mappers";
import {
	type MaintenanceDetailRow,
	type MaintenanceListRow,
	type MaintenanceStatusActivity,
	mapMaintenanceDetailRow,
	mapMaintenanceListRow,
	mapMaintenanceRow,
	mapMaintenanceStatusActivityRow,
} from "./maintenance-mappers";
import { mapVendorRow } from "./vendor-mappers";

/**
 * Maintenance query filters
 */
export interface MaintenanceFilters {
	unit_id?: string;
	property_id?: string;
	priority?: string;
	status?: string;
	/** Matches the title or the description (the command palette, E-02). */
	search?: string;
	limit?: number;
	offset?: number;
}

// Every column on maintenance_requests the app reads: all but actual_cost,
// which nothing writes (MaintenanceRequest, #types/core). No category column.
const MAINTENANCE_SELECT_COLUMNS =
	"id, owner_user_id, unit_id, tenant_id, title, description, priority, status, vendor_id, requested_by, assigned_to, estimated_cost, scheduled_date, completed_at, inspection_date, inspection_findings, inspector_id, created_at, updated_at";

/**
 * What the list shows each request by, embedded through the request's own
 * foreign keys: its unit's number, the unit's property (name and status, so a
 * property the owner deleted, which does not cascade, is named "(deleted)"),
 * its tenant's name and its vendor's name. No capped or filtered unit,
 * property, tenant or vendor list can name every request.
 */
const UNIT_EMBED_COLUMNS = "unit_number, property_id, properties(name, status)";

const LIST_TENANT_COLUMNS = "name, first_name, last_name";

/** The assigned vendor as the list names it (its board card and table row). */
const LIST_VENDOR_COLUMNS = "name";

/**
 * The detail page's select, which an update also returns (its result replaces
 * the cached detail): the list's embeds, the tenant's email and phone for the
 * page's contact card, and the vendor's trade, phone and email for its vendor
 * card.
 */
const MAINTENANCE_DETAIL_SELECT = `${MAINTENANCE_SELECT_COLUMNS}, units(${UNIT_EMBED_COLUMNS}), tenant:tenant_id(${LIST_TENANT_COLUMNS}, email, phone), vendor:vendor_id(${LIST_VENDOR_COLUMNS}, trade, phone, email)`;

/**
 * The title log_maintenance_status_activity() gives the activity row it writes
 * for a status change (20261129032620); the request's own created row has
 * another, so the timeline reads its status changes by this one.
 */
const MAINTENANCE_STATUS_ACTIVITY_TITLE = "Maintenance status changed";

/** The most status changes one request's timeline reads: its latest. */
const MAINTENANCE_STATUS_HISTORY_LIMIT = 100;

/**
 * Maintenance query factory
 * All queryFns use supabase.from('maintenance_requests') — no apiRequest calls.
 * RLS enforces owner_user_id = auth.uid() on every query.
 */
export const maintenanceQueries = {
	all: () => ["maintenance"] as const,
	lists: () => [...maintenanceQueries.all(), "list"] as const,

	list: (filters?: MaintenanceFilters) =>
		queryOptions({
			queryKey: [...maintenanceQueries.lists(), filters ?? {}],
			queryFn: async (): Promise<PaginatedResponse<MaintenanceListRow>> => {
				const supabase = createClient();
				const limit = filters?.limit ?? 50;
				const offset = filters?.offset ?? 0;

				// Single builder so EVERY filter applies on EVERY path. Filtering by
				// property_id makes the unit embed an inner join (`units!inner`), so
				// the filter on units.property_id drops the other requests rather
				// than only their embedded unit. The select string is widened to
				// `string` (runtime-conditional), so the client returns a generic row
				// shape, field-validated at the mapMaintenanceListRow boundary.
				const selectColumns: string = `${MAINTENANCE_SELECT_COLUMNS}, ${
					filters?.property_id ? "units!inner" : "units"
				}(${UNIT_EMBED_COLUMNS}), tenant:tenant_id(${LIST_TENANT_COLUMNS}), vendor:vendor_id(${LIST_VENDOR_COLUMNS})`;

				let q = supabase
					.from("maintenance_requests")
					.select(selectColumns, { count: "exact" })
					.order("created_at", { ascending: false });

				if (filters?.property_id)
					q = q.eq("units.property_id", filters.property_id);
				if (filters?.unit_id) q = q.eq("unit_id", filters.unit_id);
				if (filters?.priority) q = q.eq("priority", filters.priority);
				if (filters?.status) q = q.eq("status", filters.status);
				if (filters?.search) {
					const safe = escapeOrValue(filters.search);
					if (safe) {
						q = q.or(`title.ilike."%${safe}%",description.ilike."%${safe}%"`);
					}
				}

				q = q.range(offset, offset + limit - 1);

				const { data: rows, error, count } = await q;

				if (error) handlePostgrestError(error, "maintenance_requests");

				// The widened `string` select yields an opaque row type; each row is
				// validated field-by-field at the mapMaintenanceListRow boundary.
				const rawRows: unknown[] = rows ?? [];
				const data = rawRows.map(mapMaintenanceListRow);

				const total = count ?? 0;
				const totalPages = Math.ceil(total / limit);

				return {
					data,
					total,
					pagination: {
						page: Math.floor(offset / limit) + 1,
						limit,
						total,
						totalPages,
					},
				};
			},
			...QUERY_CACHE_TIMES.LIST,
		}),

	details: () => [...maintenanceQueries.all(), "detail"] as const,

	detail: (id: string) =>
		queryOptions({
			queryKey: [...maintenanceQueries.details(), id],
			queryFn: async (): Promise<MaintenanceDetailRow> => {
				const supabase = createClient();
				const { data, error } = await supabase
					.from("maintenance_requests")
					.select(MAINTENANCE_DETAIL_SELECT)
					.eq("id", id)
					.single();

				if (error) handlePostgrestError(error, "maintenance_requests");

				return mapMaintenanceDetailRow(data);
			},
			...QUERY_CACHE_TIMES.DETAIL,
			enabled: !!id,
		}),

	stats: () =>
		queryOptions({
			queryKey: [...maintenanceQueries.all(), "stats"],
			queryFn: async () => {
				const supabase = createClient();
				const user = await getCachedUser();
				if (!user) throw new Error("Not authenticated");

				// Local-zone start of the current month so `completed_this_month` is
				// counted in the owner's timezone, not UTC.
				const now = new Date();
				const monthStart = new Date(
					now.getFullYear(),
					now.getMonth(),
					1,
				).toISOString();

				const { data, error } = await supabase.rpc("get_maintenance_stats", {
					p_user_id: user.id,
					p_month_start: monthStart,
				});

				if (error) handlePostgrestError(error, "maintenance_requests");

				const stats = data as Record<string, number>;
				return {
					open: stats.open ?? 0,
					assigned: stats.assigned ?? 0,
					in_progress: stats.in_progress ?? 0,
					needs_reassignment: stats.needs_reassignment ?? 0,
					completed: stats.completed ?? 0,
					completed_this_month: stats.completed_this_month ?? 0,
					cancelled: stats.cancelled ?? 0,
					on_hold: stats.on_hold ?? 0,
					urgent: stats.urgent ?? 0,
					total: stats.total ?? 0,
				};
			},
			...QUERY_CACHE_TIMES.STATS,
		}),

	photos: (requestId: string) =>
		queryOptions({
			queryKey: [...maintenanceQueries.all(), "photos", requestId],
			queryFn: async () => {
				const supabase = createClient();
				const { data, error } = await supabase
					.from("maintenance_request_photos")
					.select(
						"id, maintenance_request_id, storage_path, file_name, file_size, mime_type, uploaded_by, created_at",
					)
					.eq("maintenance_request_id", requestId)
					.order("created_at", { ascending: true })
					.limit(20);

				if (error) handlePostgrestError(error, "maintenance_request_photos");

				type PhotoRow = {
					id: string;
					maintenance_request_id: string;
					storage_path: string;
					file_name: string;
					file_size: number | null;
					mime_type: string;
					uploaded_by: string | null;
					created_at: string;
				};
				const rows = (data ?? []) as PhotoRow[];

				// Bucket is private — getPublicUrl() would return a 403 URL. Batch-sign
				// all storage paths in one round-trip so <img>/<video> tags can render
				// without the client having to attach a JWT header on each request.
				if (rows.length === 0) {
					return rows.map((r) => ({ ...r, signed_url: null as string | null }));
				}
				// A path that fails the storage path check is left unsigned (null
				// URL) rather than failing the whole gallery.
				const paths = rows
					.map((r) => r.storage_path)
					.filter(isSafeStorageObjectPath);
				const urlByPath = new Map<string, string>();
				if (paths.length > 0) {
					const { data: signed } = await supabase.storage
						.from("maintenance-photos")
						.createSignedUrls(paths, 3600);
					for (const entry of signed ?? []) {
						if (entry.path && entry.signedUrl) {
							urlByPath.set(entry.path, entry.signedUrl);
						}
					}
				}
				return rows.map((r) => ({
					...r,
					signed_url: urlByPath.get(r.storage_path) ?? null,
				}));
			},
			...QUERY_CACHE_TIMES.DETAIL,
			enabled: !!requestId,
		}),

	/**
	 * Every request's Expenses card (`expenses`): the one maintenance reader an
	 * expense write changes (`expenseFanout`).
	 */
	expenseCards: () => [...maintenanceQueries.all(), "expenses"] as const,

	/**
	 * Expenses for a single maintenance request, each through the typed
	 * mapExpenseCardRow boundary (category validated). Soft-deleted rows
	 * filtered so the detail page agrees with expenseQueries.* + the expenses
	 * page. Every one, newest first: the card sums them, so a read cut at
	 * PostgREST's max_rows would understate the spend. Keyset pages on id
	 * (`readAllPages`), then sorted as every expense list is.
	 */
	expenses: (id: string) =>
		queryOptions({
			queryKey: [...maintenanceQueries.expenseCards(), id],
			queryFn: async (): Promise<ExpenseCardRow[]> => {
				const supabase = createClient();
				const rows = await readAllPages(async (afterId) => {
					let q = supabase
						.from("expenses")
						.select(
							"id, amount, description, expense_date, vendor_name, category, maintenance_request_id, status, created_at",
						)
						.neq("status", "inactive")
						.eq("maintenance_request_id", id);
					if (afterId !== null) q = q.gt("id", afterId);
					const { data, error } = await q
						.order("id", { ascending: true })
						.limit(POSTGREST_MAX_ROWS);
					if (error) handlePostgrestError(error, "expenses");
					return (data ?? []).map((row) => mapExpenseCardRow(row));
				});
				return rows.sort(compareExpensesNewestFirst);
			},
			enabled: !!id,
		}),

	statusHistories: () =>
		[...maintenanceQueries.all(), "status-history"] as const,

	/**
	 * A request's status changes, newest first: the activity rows
	 * log_maintenance_status_activity() writes (20261129032620), the owner's own
	 * by RLS (activity_select_own). Changes before that trigger were never
	 * recorded, so an older request may have none.
	 */
	statusHistory: (id: string) =>
		queryOptions({
			queryKey: [...maintenanceQueries.statusHistories(), id],
			queryFn: async (): Promise<MaintenanceStatusActivity[]> => {
				const supabase = createClient();
				const { data, error } = await supabase
					.from("activity")
					.select("id, description, created_at")
					.eq("entity_type", "maintenance_request")
					.eq("entity_id", id)
					.eq("title", MAINTENANCE_STATUS_ACTIVITY_TITLE)
					.not("created_at", "is", null)
					.order("created_at", { ascending: false })
					.limit(MAINTENANCE_STATUS_HISTORY_LIMIT);
				if (error) handlePostgrestError(error, "activity");
				return (data ?? []).map(mapMaintenanceStatusActivityRow);
			},
			...QUERY_CACHE_TIMES.DETAIL,
			enabled: !!id,
		}),
};

/** Variables for update mutation including optional optimistic locking version */
export interface MaintenanceUpdateMutationVariables {
	id: string;
	data: MaintenanceRequestUpdateInput;
	version?: number;
}

/** The private bucket of every document, a receipt included. */
const DOCUMENTS_BUCKET = "tenant-documents";

/** The bucket of a request's photos. */
const PHOTOS_BUCKET = "maintenance-photos";

/** Ids per `.in()` filter, which travels in the URL: 100 uuids, ~3.7 KB. */
const IN_FILTER_CHUNK = 100;

/** Paths per Storage `remove` call, its bulk limit. */
const STORAGE_REMOVE_CHUNK = 1000;

function chunks<T>(items: readonly T[], size: number): T[][] {
	const out: T[][] = [];
	for (let i = 0; i < items.length; i += size) {
		out.push(items.slice(i, i + size));
	}
	return out;
}

type SupabaseBrowserClient = ReturnType<typeof createClient>;

/**
 * Every file a request holds (66.4-22 review cycle 7): its photos, its
 * documents and the receipts of each of its expenses, a soft-deleted one
 * included. Deleting the request cascades the photo and expense rows, and
 * the nightly cleanup_orphan_documents drops the documents rows, but neither
 * can delete a file: Postgres refuses a DELETE on storage.objects
 * (storage.protect_delete), so only the Storage API removes one, and its
 * policies key each file on its parent row (the request for a photo or a
 * request document, the expense for a receipt). Once the request is gone no
 * one can read or remove them, and the owner's storage usage keeps counting
 * them. So the files go first, while their parents exist.
 */
async function removeRequestFiles(
	supabase: SupabaseBrowserClient,
	requestId: string,
): Promise<void> {
	const expenseIds = (
		await readAllPages(async (afterId) => {
			let q = supabase
				.from("expenses")
				.select("id")
				.eq("maintenance_request_id", requestId);
			if (afterId !== null) q = q.gt("id", afterId);
			const { data, error } = await q
				.order("id", { ascending: true })
				.limit(POSTGREST_MAX_ROWS);
			if (error) handlePostgrestError(error, "expenses");
			return data ?? [];
		})
	).map((row) => row.id);

	const readDocuments = (entityType: string, entityIds: readonly string[]) =>
		readAllPages(async (afterId) => {
			let q = supabase
				.from("documents")
				.select("id, file_path")
				.eq("entity_type", entityType)
				.in("entity_id", [...entityIds]);
			if (afterId !== null) q = q.gt("id", afterId);
			const { data, error } = await q
				.order("id", { ascending: true })
				.limit(POSTGREST_MAX_ROWS);
			if (error) handlePostgrestError(error, "documents");
			return data ?? [];
		});
	const documents = (
		await readDocuments("maintenance_request", [requestId])
	).concat(
		...(await Promise.all(
			chunks(expenseIds, IN_FILTER_CHUNK).map((ids) =>
				readDocuments("expense", ids),
			),
		)),
	);

	const photos = await readAllPages(async (afterId) => {
		let q = supabase
			.from("maintenance_request_photos")
			.select("id, storage_path")
			.eq("maintenance_request_id", requestId);
		if (afterId !== null) q = q.gt("id", afterId);
		const { data, error } = await q
			.order("id", { ascending: true })
			.limit(POSTGREST_MAX_ROWS);
		if (error) handlePostgrestError(error, "maintenance_request_photos");
		return data ?? [];
	});

	// A path that fails the storage path check was never written by the app
	// and cannot be removed through it; the rest go in bulk. A failed remove
	// stops the delete before any row is gone, so a retry finishes the job.
	const removeAll = async (bucket: string, paths: readonly string[]) => {
		for (const batch of chunks(
			paths.filter(isSafeStorageObjectPath),
			STORAGE_REMOVE_CHUNK,
		)) {
			const { error } = await supabase.storage.from(bucket).remove(batch);
			if (error) throw error;
		}
	};
	await removeAll(
		DOCUMENTS_BUCKET,
		documents.map((row) => row.file_path),
	);
	await removeAll(
		PHOTOS_BUCKET,
		photos.map((row) => row.storage_path),
	);

	// The documents rows now name no file: drop them now rather than leave
	// them in the vault until the nightly cleanup.
	for (const ids of chunks(
		documents.map((row) => row.id),
		IN_FILTER_CHUNK,
	)) {
		const { error } = await supabase.from("documents").delete().in("id", ids);
		if (error) handlePostgrestError(error, "documents");
	}
}

export const maintenanceMutations = {
	create: () =>
		mutationOptions({
			mutationKey: mutationKeys.maintenance.create,
			mutationFn: async (
				data: MaintenanceRequestCreate,
			): Promise<MaintenanceRequest> => {
				const supabase = createClient();
				const user = await getCachedUser();
				const ownerId = requireOwnerUserId(user?.id);

				const { data: created, error } = await supabase
					.from("maintenance_requests")
					.insert(omitUndefined({ ...data, owner_user_id: ownerId }))
					.select()
					.single();

				if (error) handlePostgrestError(error, "maintenance_requests");

				return mapMaintenanceRow(created as Record<string, unknown>);
			},
		}),

	update: () =>
		mutationOptions({
			mutationKey: mutationKeys.maintenance.update,
			mutationFn: async ({
				id,
				data,
				version: _version,
			}: MaintenanceUpdateMutationVariables): Promise<MaintenanceDetailRow> => {
				// Note: version is intentionally unused -- optimistic locking via version
				// is not implemented in the DB schema. The parameter is kept in the
				// interface for future compatibility.
				const supabase = createClient();

				// The detail's select, so the cached detail this replaces
				// (updateDetail) keeps where the request is.
				const { data: updated, error } = await supabase
					.from("maintenance_requests")
					.update(omitUndefined(data))
					.eq("id", id)
					.select(MAINTENANCE_DETAIL_SELECT)
					.single();

				if (error) handlePostgrestError(error, "maintenance_requests");

				return mapMaintenanceDetailRow(updated);
			},
		}),

	delete: () =>
		mutationOptions({
			mutationKey: mutationKeys.maintenance.delete,
			mutationFn: async (id: string): Promise<void> => {
				const supabase = createClient();
				// Its files first, while the rows their policies key on exist.
				await removeRequestFiles(supabase, id);
				const { error } = await supabase
					.from("maintenance_requests")
					.delete()
					.eq("id", id);

				if (error) handlePostgrestError(error, "maintenance_requests");
			},
		}),

	uploadPhoto: () =>
		mutationOptions<
			{ id: string; storage_path: string; file_name: string },
			Error,
			{ requestId: string; file: File }
		>({
			mutationKey: mutationKeys.maintenance.uploadPhoto,
			mutationFn: async ({ requestId, file }) => {
				const supabase = createClient();
				const user = await getCachedUser();
				const uploaderId = requireOwnerUserId(user?.id);

				// Generate a unique storage path under requestId folder.
				const timestamp = Date.now();
				const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
				const storagePath = storageObjectPath(
					requestId,
					`${timestamp}-${safeName}`,
				);

				const { error: uploadError } = await supabase.storage
					.from("maintenance-photos")
					.upload(storagePath, file, { contentType: file.type, upsert: false });
				if (uploadError) throw uploadError;

				const { data: row, error: dbError } = await supabase
					.from("maintenance_request_photos")
					.insert({
						maintenance_request_id: requestId,
						storage_path: storagePath,
						file_name: file.name,
						file_size: file.size,
						mime_type: file.type,
						uploaded_by: uploaderId,
					})
					.select("id, storage_path, file_name")
					.single();
				if (dbError) {
					// Rollback storage upload on DB failure so we don't orphan blobs.
					await supabase.storage
						.from("maintenance-photos")
						.remove([storagePath]);
					handlePostgrestError(dbError, "maintenance_request_photos");
				}
				return row as { id: string; storage_path: string; file_name: string };
			},
		}),

	deletePhoto: () =>
		mutationOptions<void, Error, { photoId: string; storagePath: string }>({
			mutationKey: mutationKeys.maintenance.deletePhoto,
			mutationFn: async ({ photoId, storagePath }) => {
				const supabase = createClient();
				const { error: dbError } = await supabase
					.from("maintenance_request_photos")
					.delete()
					.eq("id", photoId);
				if (dbError)
					handlePostgrestError(dbError, "maintenance_request_photos");

				// Storage remove is best-effort — if RLS blocks, or storagePath (from
				// the cached row) fails the storage path check, we still dropped
				// the DB row so the UI reflects the intended state.
				try {
					await supabase.storage
						.from("maintenance-photos")
						.remove([requireSafeStorageObjectPath(storagePath)]);
				} catch {
					// Non-blocking storage cleanup
				}
			},
		}),
};

// Explicit column list for vendor queries -- no select('*')
const VENDOR_SELECT_COLUMNS =
	"id, owner_user_id, name, email, phone, trade, hourly_rate, status, notes, created_at, updated_at";

export const vendorMutations = {
	create: () =>
		mutationOptions({
			mutationKey: ["mutations", "vendors", "create"] as const,
			mutationFn: async (data: VendorCreateInput): Promise<Vendor> => {
				const supabase = createClient();
				const user = await getCachedUser();
				const ownerId = requireOwnerUserId(user?.id);

				const { data: created, error } = await supabase
					.from("vendors")
					.insert({ ...data, owner_user_id: ownerId })
					.select(VENDOR_SELECT_COLUMNS)
					.single();

				if (error) handlePostgrestError(error, "vendors");

				return mapVendorRow(created);
			},
		}),

	update: () =>
		mutationOptions({
			mutationKey: ["mutations", "vendors", "update"] as const,
			mutationFn: async ({
				id,
				data,
			}: {
				id: string;
				data: VendorUpdateInput;
			}): Promise<Vendor> => {
				const supabase = createClient();
				const { data: updated, error } = await supabase
					.from("vendors")
					.update(data)
					.eq("id", id)
					.select(VENDOR_SELECT_COLUMNS)
					.single();

				if (error) handlePostgrestError(error, "vendors");

				return mapVendorRow(updated);
			},
		}),

	delete: () =>
		mutationOptions({
			mutationKey: ["mutations", "vendors", "delete"] as const,
			mutationFn: async (id: string): Promise<void> => {
				const supabase = createClient();
				const { error } = await supabase.from("vendors").delete().eq("id", id);

				if (error) handlePostgrestError(error, "vendors");
			},
		}),
};
