/**
 * Maintenance Row Mapper (TYPE-02, Phase 2 — typed RPC/PostgREST boundaries).
 *
 * `mapMaintenanceRow` maps a `maintenance_requests` PostgREST row into the
 * strictly-typed `MaintenanceRequest` (#types/core: the table's row without
 * `actual_cost`, which nothing reads), field-validating at the boundary. Mirrors `mapDocumentRow` in
 * `document-keys.ts` (CLAUDE.md's cited reference for the "RPC / PostgREST
 * Return Typing" rule): `requireString` throws on a missing NOT-NULL column so
 * a dropped `.select(...)` field surfaces immediately rather than silently
 * producing `"undefined"` downstream (broken React keys, kanban grouping,
 * detail-page lookups). `status` and `priority` are validated via Zod
 * `safeParse` so an enum drift fails loudly instead of leaking. Nullable-in-DB
 * fields stay nullable — they are not over-validated into false throws.
 *
 * Extracted as a co-located mapper (tenant-mappers.ts precedent) rather than
 * inlined in maintenance-keys.ts, which is already near the 300-line cap.
 */

import { z } from "zod";
import { DiagnosticError } from "#lib/diagnostic-error";
import { nullableString, requireString, toOneEmbed } from "#lib/row-shape";
import { maintenancePrioritySchema } from "#lib/validation/maintenance";
import type { MaintenanceRequest } from "#types/core";
import type { Tables } from "#types/supabase";
import { propertyReportName } from "../../../../supabase/functions/_shared/tax-year-reports";

// PERSISTED maintenance status set — the FULL live DB CHECK constraint from
// migration 20260221120000_add_maintenance_status_vendor_statuses.sql (the
// source of truth; no later override widens or narrows it):
//   open, assigned, in_progress, needs_reassignment, completed, cancelled, on_hold
//
// This is a module-local schema kept separate from the shared
// `maintenanceStatusSchema` in #lib/validation/maintenance so the two boundaries
// stay independent: this one validates PERSISTED rows read back from the DB
// (list()/detail()), while the shared schema validates
// form/mutation INPUT. Both now enumerate the same 7 values — Phase 27 (MAINT-06)
// widened the shared schema to include "assigned" and "needs_reassignment"
// because the kanban drag + detail StatusSelect let an owner set those
// vendor-workflow statuses through the general update mutation. Keep this
// local copy anyway: it decouples
// the read-side defensive validation from any future narrowing of the input
// schema, mirroring plan 02-02's tenant `moved_out` persisted-status precedent.
const maintenancePersistedStatusSchema = z.enum([
	"open",
	"assigned",
	"in_progress",
	"needs_reassignment",
	"completed",
	"cancelled",
	"on_hold",
]);

/**
 * Validate a PERSISTED maintenance `status` against the full 7-value DB CHECK
 * set. `status` is NOT NULL in the DB, so an absent/null value is itself drift —
 * the safeParse runs UNCONDITIONALLY (no `!= null` short-circuit), so a dropped
 * NOT-NULL status column throws here instead of leaking through as `undefined`.
 */
function requirePersistedStatus(value: unknown): string {
	const parsed = maintenancePersistedStatusSchema.safeParse(value);
	if (!parsed.success) {
		throw new DiagnosticError(
			`mapMaintenanceRow: invalid status '${String(value)}' from PostgREST response`,
		);
	}
	return parsed.data;
}

/**
 * Validate a PERSISTED maintenance `priority` against the 5-value DB enum
 * (reused `maintenancePrioritySchema` — it matches the DB CHECK exactly).
 * `priority` is NOT NULL, so the safeParse runs unconditionally.
 */
function requirePersistedPriority(value: unknown): string {
	const parsed = maintenancePrioritySchema.safeParse(value);
	if (!parsed.success) {
		throw new DiagnosticError(
			`mapMaintenanceRow: invalid priority '${String(value)}' from PostgREST response`,
		);
	}
	return parsed.data;
}

/**
 * Map a `maintenance_requests` PostgREST row to the strictly-typed
 * `MaintenanceRequest`. Accepts a row that carries the list's or the detail's
 * `units` and `tenant` embeds (which `mapMaintenanceListRow` and
 * `mapMaintenanceDetailRow` read): only the maintenance_requests columns are
 * read, so the embed keys never appear on the output.
 */
export function mapMaintenanceRow(raw: unknown): MaintenanceRequest {
	const mapper = "mapMaintenanceRow";
	const row = (raw ?? {}) as Record<string, unknown>;
	return {
		// NOT-NULL columns — throw if a dropped .select() column made them absent.
		id: requireString(mapper, row, "id"),
		owner_user_id: requireString(mapper, row, "owner_user_id"),
		unit_id: requireString(mapper, row, "unit_id"),
		tenant_id: requireString(mapper, row, "tenant_id"),
		title: requireString(mapper, row, "title"),
		description: requireString(mapper, row, "description"),
		priority: requirePersistedPriority(row.priority),
		status: requirePersistedStatus(row.status),
		// Nullable-in-DB columns — pass through as value-or-null.
		vendor_id: (row.vendor_id as string | null) ?? null,
		requested_by: (row.requested_by as string | null) ?? null,
		assigned_to: (row.assigned_to as string | null) ?? null,
		estimated_cost: (row.estimated_cost as number | null) ?? null,
		scheduled_date: (row.scheduled_date as string | null) ?? null,
		completed_at: (row.completed_at as string | null) ?? null,
		completion_notes: nullableString(mapper, row, "completion_notes"),
		inspection_date: (row.inspection_date as string | null) ?? null,
		inspection_findings: (row.inspection_findings as string | null) ?? null,
		inspector_id: (row.inspector_id as string | null) ?? null,
		created_at: (row.created_at as string | null) ?? null,
		updated_at: (row.updated_at as string | null) ?? null,
	};
}

/**
 * A maintenance request as the list (the board, the table and its search)
 * shows it: the row and the names of what it is for, from the request's own
 * embeds (`units(unit_number, property_id, properties(name, status))`,
 * `tenant:tenant_id(name, first_name, last_name)` and
 * `vendor:vendor_id(name)`). A request is never shown by its unit's id.
 */
export interface MaintenanceListRow extends MaintenanceRequest {
	/**
	 * The request's property (its unit's `property_id`); null with no unit
	 * row. An expense recorded on the request is recorded on this property.
	 */
	propertyId: string | null;
	/**
	 * As a report prints it (`propertyReportName`): "Gamma Flats (deleted)"
	 * for a property the owner deleted; null with no property row.
	 */
	propertyName: string | null;
	/** The unit's number; null when it has none, or with no unit row. */
	unitNumber: string | null;
	/** The tenant's name, else first and last; null with neither or no row. */
	tenantName: string | null;
	/** The assigned vendor's name; null with no vendor. */
	vendorName: string | null;
}

/**
 * A maintenance request as its detail page shows it: what the list shows, how
 * to reach the tenant who has it (the tenant embed's `email` and `phone`) and
 * the assigned vendor's trade and contact details (the vendor embed's `trade`,
 * `phone` and `email`; all null with no vendor).
 */
export interface MaintenanceDetailRow extends MaintenanceListRow {
	tenantEmail: string | null;
	tenantPhone: string | null;
	vendorTrade: string | null;
	vendorPhone: string | null;
	vendorEmail: string | null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

function tenantDisplayName(
	mapper: string,
	tenant: Record<string, unknown>,
): string | null {
	const name = nullableString(mapper, tenant, "name");
	if (name) return name;
	const full = [
		nullableString(mapper, tenant, "first_name"),
		nullableString(mapper, tenant, "last_name"),
	]
		.filter((part): part is string => !!part)
		.join(" ")
		.trim();
	return full === "" ? null : full;
}

/**
 * Map a row of the maintenance list: the request's columns through
 * `mapMaintenanceRow`, then its unit's number, its property's name, its
 * tenant's name and its vendor's name from the embeds.
 */
export function mapMaintenanceListRow(raw: unknown): MaintenanceListRow {
	const mapper = "mapMaintenanceListRow";
	const row = isRecord(raw) ? raw : {};
	const unit = toOneEmbed(mapper, row, "units");
	const property =
		unit === null ? null : toOneEmbed(mapper, unit, "properties");
	const tenant = toOneEmbed(mapper, row, "tenant");
	const vendor = toOneEmbed(mapper, row, "vendor");
	return {
		...mapMaintenanceRow(row),
		propertyId:
			unit === null
				? null
				: requireString(`${mapper}.units`, unit, "property_id"),
		propertyName:
			property === null
				? null
				: propertyReportName(
						requireString(`${mapper}.properties`, property, "name"),
						requireString(`${mapper}.properties`, property, "status"),
					),
		unitNumber:
			unit === null
				? null
				: nullableString(`${mapper}.units`, unit, "unit_number"),
		tenantName:
			tenant === null ? null : tenantDisplayName(`${mapper}.tenant`, tenant),
		vendorName:
			vendor === null
				? null
				: requireString(`${mapper}.vendor`, vendor, "name"),
	};
}

/**
 * Map a request on its detail page: the list's row, the tenant's email and
 * phone from the tenant embed, and the vendor's trade, phone and email from
 * the vendor embed.
 */
export function mapMaintenanceDetailRow(raw: unknown): MaintenanceDetailRow {
	const tenantMapper = "mapMaintenanceDetailRow.tenant";
	const vendorMapper = "mapMaintenanceDetailRow.vendor";
	const row = isRecord(raw) ? raw : {};
	const tenant = toOneEmbed(tenantMapper, row, "tenant");
	const vendor = toOneEmbed(vendorMapper, row, "vendor");
	return {
		...mapMaintenanceListRow(row),
		tenantEmail:
			tenant === null ? null : nullableString(tenantMapper, tenant, "email"),
		tenantPhone:
			tenant === null ? null : nullableString(tenantMapper, tenant, "phone"),
		vendorTrade:
			vendor === null ? null : requireString(vendorMapper, vendor, "trade"),
		vendorPhone:
			vendor === null ? null : nullableString(vendorMapper, vendor, "phone"),
		vendorEmail:
			vendor === null ? null : nullableString(vendorMapper, vendor, "email"),
	};
}

/**
 * One status change of a request, as its activity row records it
 * (log_maintenance_status_activity, 20261129032620): when it was recorded and
 * its description, `<title> is now <Label>`.
 */
export type MaintenanceStatusActivity = Pick<
	Tables<"activity">,
	"id" | "description"
> & { created_at: string };

/**
 * Map a status-change activity row. `created_at` is required: the query reads
 * only rows that have one, so a row without it means the select dropped it.
 */
export function mapMaintenanceStatusActivityRow(
	raw: unknown,
): MaintenanceStatusActivity {
	const mapper = "mapMaintenanceStatusActivityRow";
	const row = isRecord(raw) ? raw : {};
	return {
		id: requireString(mapper, row, "id"),
		description: nullableString(mapper, row, "description"),
		created_at: requireString(mapper, row, "created_at"),
	};
}

/** A count from get_maintenance_stats: a missing key fails, never reads 0. */
const statusCount = z.number().int().nonnegative();

/**
 * get_maintenance_stats' counts, key for key (jsonb_build_object of
 * count(*) filters). It was cast to Record<string, number> and read with
 * `?? 0`, so a renamed key showed 0 open requests instead of failing
 * (CLAUDE.md rule #8; dashboard audit follow-up 2026-12-13).
 */
const maintenanceStatsSchema = z.object({
	open: statusCount,
	assigned: statusCount,
	in_progress: statusCount,
	needs_reassignment: statusCount,
	completed: statusCount,
	completed_this_month: statusCount,
	cancelled: statusCount,
	on_hold: statusCount,
	urgent: statusCount,
	total: statusCount,
});

export type MaintenanceStatusCounts = z.infer<typeof maintenanceStatsSchema>;

export function mapMaintenanceStats(raw: unknown): MaintenanceStatusCounts {
	const parsed = maintenanceStatsSchema.safeParse(raw);
	if (!parsed.success) {
		const firstIssue = parsed.error.issues[0];
		const path = firstIssue?.path.join(".") || "<root>";
		throw new DiagnosticError(
			`mapMaintenanceStats: invalid get_maintenance_stats result at '${path}': ${firstIssue?.message ?? "validation failed"}`,
		);
	}
	return parsed.data;
}
