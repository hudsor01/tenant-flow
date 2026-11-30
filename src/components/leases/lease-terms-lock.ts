import type { Lease } from "#types/core";

/**
 * A lease's financial terms are locked once it has been sent out for tenant
 * signature (`lease_status === "pending_signature"`) or the tenant has already
 * signed (`tenant_signed_at` set).
 *
 * The server-side BEFORE UPDATE trigger from plan 26-06
 * (`reject_signed_lease_term_edits`) rejects any financial-term column edit in
 * that state. This shared helper lets the UI mirror the same condition (renew
 * dialog rent adjustment in 26-02, the edit form's locked fields) so owners
 * are never led into a server-rejected write.
 */
export function isLeaseTermsLocked(
	lease: Pick<Lease, "lease_status" | "tenant_signed_at">,
): boolean {
	return (
		lease.lease_status === "pending_signature" || lease.tenant_signed_at != null
	);
}

/**
 * Why each group of the edit form's fields is locked, or null where it is
 * editable (QA 2026-11-29 F35). The form opens for every lease and shows a
 * locked field disabled with this reason, rather than letting the trigger
 * reject the save:
 *
 * - `financial`: rent, deposit, late fee, payment day, grace period and
 *   currency, locked out for signature or once the tenant has signed (the
 *   trigger's first rule).
 * - `signing`: dates, unit, tenant and status, locked only while out for
 *   signature. The trigger locks the first four, which the signed PDF shows;
 *   status is the form's own lock, since a hand-set status would skip the
 *   signing flow (cancelling the request is how a pending lease changes).
 *
 * Pets, occupants, utilities and rules never lock.
 */
export interface LeaseEditLocks {
	financial: string | null;
	signing: string | null;
}

const OUT_FOR_SIGNATURE = "Locked while the lease is out for signature";

export function leaseEditLocks(
	lease: Pick<Lease, "lease_status" | "tenant_signed_at"> | undefined,
): LeaseEditLocks {
	if (lease?.lease_status === "pending_signature") {
		return { financial: OUT_FOR_SIGNATURE, signing: OUT_FOR_SIGNATURE };
	}
	if (lease?.tenant_signed_at != null) {
		return {
			financial: "Locked once the tenant has signed",
			signing: null,
		};
	}
	return { financial: null, signing: null };
}

/** The edit form's notice for a lease with locked fields; null with none. */
export function leaseEditLockNotice(locks: LeaseEditLocks): string | null {
	if (locks.signing) {
		return "This lease is out for signature, so its dates, unit, tenant, status and money terms are locked. Cancel the signature request to change them. Pets, occupants, utilities and rules stay editable.";
	}
	if (locks.financial) {
		return "The tenant has signed this lease, so its money terms (rent, deposit, late fee, payment day, grace period and currency) are locked.";
	}
	return null;
}
