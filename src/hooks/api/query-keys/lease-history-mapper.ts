/**
 * Lease lifecycle activity mapper (FIX-02).
 *
 * log_lease_lifecycle_activity() (migration *_lease_lifecycle_activity) writes
 * one activity row per lease lifecycle change: renewed, terminated, expired,
 * ended, activated, signature request cancelled, end date changed, or a
 * hand-set status. `leaseQueries.history` reads those rows for the lease's
 * timeline, and `mapLeaseLifecycleActivityRow` validates each one at the
 * PostgREST boundary, as `mapDocumentRow` (document-keys.ts) and
 * `mapTenantBaseRow` (tenant-mappers.ts) do (CLAUDE.md rule #8: a typed
 * mapper, never a cast): a dropped column or a title outside the set throws a
 * DiagnosticError instead of reaching the timeline.
 *
 * LEASE_LIFECYCLE_TITLES is the trigger's title set, in its precedence order;
 * lease-lifecycle-activity-parity.test.ts fails if the migration's titles and
 * these drift.
 */

import { z } from "zod";
import { DiagnosticError } from "#lib/diagnostic-error";
import type { Tables } from "#types/supabase";

export const LEASE_LIFECYCLE_TITLES = [
	"Lease renewed",
	"Lease terminated",
	"Lease expired",
	"Lease ended",
	"Lease activated",
	"Signature request cancelled",
	"Lease end date changed",
	"Lease status changed",
] as const;

export type LeaseLifecycleTitle = (typeof LEASE_LIFECYCLE_TITLES)[number];

/**
 * One lifecycle change of a lease, as its activity row records it: which
 * change (its title) and when it was recorded.
 */
export type LeaseLifecycleActivity = Pick<Tables<"activity">, "id"> & {
	title: LeaseLifecycleTitle;
	created_at: string;
};

const leaseLifecycleTitleSchema = z.enum(LEASE_LIFECYCLE_TITLES);

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Throw on a missing or non-string NOT-NULL field, so a column the select
 * dropped surfaces at the boundary.
 */
function requireString(raw: Record<string, unknown>, field: string): string {
	const value = raw[field];
	if (typeof value !== "string") {
		throw new DiagnosticError(
			`mapLeaseLifecycleActivityRow: NOT NULL field '${field}' missing or non-string from PostgREST response`,
		);
	}
	return value;
}

/**
 * Map a lease lifecycle activity row. `created_at` is required: the query
 * reads only rows that have one, so a row without it means the select dropped
 * it. The title must be one of LEASE_LIFECYCLE_TITLES: the query filters on
 * them, so any other title is drift.
 */
export function mapLeaseLifecycleActivityRow(
	raw: unknown,
): LeaseLifecycleActivity {
	if (!isRecord(raw)) {
		throw new DiagnosticError(
			"mapLeaseLifecycleActivityRow: row is not an object in the PostgREST response",
		);
	}
	const title = leaseLifecycleTitleSchema.safeParse(raw.title);
	if (!title.success) {
		throw new DiagnosticError(
			`mapLeaseLifecycleActivityRow: 'title' is not a lease lifecycle title in the PostgREST response`,
		);
	}
	return {
		id: requireString(raw, "id"),
		title: title.data,
		created_at: requireString(raw, "created_at"),
	};
}
