/**
 * Lease Mutation Hooks
 * TanStack Query mutation hooks for lease management
 *
 * Every mutation here can change which leases, tenants, rents or dates the
 * monthly rent roll shows, so each invalidates `rentRollKeys.all`.
 *
 * Split from use-lease.ts for the 300-line file size rule.
 * Query hooks remain in use-lease.ts.
 *
 * mutationFn logic lives in leaseMutations factories (query-keys/lease-mutation-options.ts).
 * Signature mutations are in use-lease-signature-mutations.ts.
 */

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { createMutationCallbacks } from "#hooks/create-mutation-callbacks";
import type { LeaseUpdateInput } from "#lib/validation/leases";
import type { Lease } from "#types/core";
import { leaseQueries } from "./query-keys/lease-keys";
import { leaseMutations } from "./query-keys/lease-mutation-options";
import { ownerDashboardKeys } from "./query-keys/owner-dashboard-keys";
import { rentLedgerKeys } from "./query-keys/rent-ledger-keys";
import { rentRollKeys } from "./query-keys/rent-roll-keys";
import { tenantQueries } from "./query-keys/tenant-keys";
import { unitQueries } from "./query-keys/unit-keys";

/**
 * Create lease mutation
 */
export function useCreateLeaseMutation() {
	const queryClient = useQueryClient();

	return useMutation({
		...leaseMutations.create(),
		...createMutationCallbacks(queryClient, {
			invalidate: [
				leaseQueries.lists(),
				leaseQueries.expiring(),
				tenantQueries.lists(),
				unitQueries.all(),
				ownerDashboardKeys.all,
				rentRollKeys.all,
			],
			successMessage: "Lease created successfully",
			errorContext: "Create lease",
		}),
	});
}

/**
 * Marks a draft lease signed outside TenantFlow: its status becomes active,
 * behind one button with a confirm step (dashboard audit 2026-12-12). Its own
 * write (`leaseMutations.markSignedOnPaper`), not the edit form's: it
 * activates only a lease still a draft. No signature is recorded, so
 * `*_signed_at` stay null and "active" still does not imply e-signed.
 */
export function useMarkSignedOnPaperMutation() {
	const queryClient = useQueryClient();

	return useMutation({
		...leaseMutations.markSignedOnPaper(),
		...createMutationCallbacks<Lease, string>(queryClient, {
			invalidate: (id) => [
				leaseQueries.lists(),
				leaseQueries.expiring(),
				leaseQueries.detail(id).queryKey,
				tenantQueries.lists(),
				unitQueries.all(),
				ownerDashboardKeys.all,
				rentRollKeys.all,
			],
			// No success toast: the dialog states the result and offers the
			// signed-copy upload in its place. A lease no longer a draft fails
			// with its own copy in the one error toast.
			errorContext: "Mark lease as signed",
		}),
	});
}

/**
 * Update lease mutation
 */
export function useUpdateLeaseMutation() {
	const queryClient = useQueryClient();

	return useMutation({
		...leaseMutations.update(),
		...createMutationCallbacks<Lease, { id: string; data: LeaseUpdateInput }>(
			queryClient,
			{
				// update() returns a bare row (no units/tenants embeds), so it must
				// NOT be written into the detail cache (superset rule). Invalidate the
				// detail key so it refetches the embed-carrying shape.
				invalidate: ({ id }) => [
					leaseQueries.lists(),
					leaseQueries.expiring(),
					leaseQueries.detail(id).queryKey,
					tenantQueries.lists(),
					unitQueries.all(),
					ownerDashboardKeys.all,
					rentRollKeys.all,
					// The grace period decides which of the lease's lines are late,
					// and the Ledger tab's late count gates Send late notice.
					rentLedgerKeys.forLease(id),
				],
				successMessage: "Lease updated successfully",
				errorContext: "Update lease",
			},
		),
	});
}

/**
 * Delete a lease (soft delete to 'inactive'; DELETABLE_LEASE_STATUSES only).
 * It leaves every lease list, count and report, the tenant pages that list
 * its leases, and the dashboard's figures (collection rate included).
 */
export function useDeleteLeaseMutation() {
	const queryClient = useQueryClient();

	return useMutation({
		...leaseMutations.delete(),
		...createMutationCallbacks<void, string>(queryClient, {
			invalidate: [
				leaseQueries.all(),
				tenantQueries.lists(),
				ownerDashboardKeys.all,
				rentRollKeys.all,
			],
			removeDetail: (_data, id) => [leaseQueries.detail(id).queryKey],
			successMessage: "Lease deleted",
			errorContext: "Delete lease",
		}),
	});
}
