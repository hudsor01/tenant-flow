import type { LeaseStatus } from "#types/core";
import type { InspectionType } from "#types/sections/inspections";

/**
 * The lease statuses an inspection of each type can be prepared for (QA
 * 2026-11-29 F49: only active leases were offered, so a move-in inspection
 * could not be prepared for an upcoming lease). A move-in is prepared before
 * the tenant moves in: a draft, a lease out for signature, or an active one
 * (a future start date included). A move-out is done as the lease ends or
 * after: active, ended, terminated or expired. `inactive` (deleted) is never
 * offered. The inspections insert checks only the owner and the plan
 * (20260220110000, 20261129032703), not the lease's status.
 */
export const INSPECTABLE_LEASE_STATUSES: Readonly<
	Record<InspectionType, readonly LeaseStatus[]>
> = {
	move_in: ["draft", "pending_signature", "active"],
	move_out: ["active", "ended", "terminated", "expired"],
};

/** Whether a move-in inspection can be prepared for a lease of this status. */
export function canInspectMoveIn(status: string): boolean {
	return INSPECTABLE_LEASE_STATUSES.move_in.some(
		(inspectable) => inspectable === status,
	);
}
