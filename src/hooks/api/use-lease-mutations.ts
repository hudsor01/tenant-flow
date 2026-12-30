/**
 * Lease Mutation Hooks
 * TanStack Query mutation hooks for lease management
 *
 * Every mutation here can change which leases, tenants, rents or dates the
 * monthly rent roll shows, so each invalidates `rentRollKeys.all`. The same
 * leases make up the revenue, occupancy and property figures on the analytics
 * and report pages, so each invalidates `analyticsQueries.all()` and
 * `reportKeys.all` too.
 *
 * Split from use-lease.ts for the 300-line file size rule.
 * Query hooks remain in use-lease.ts.
 *
 * mutationFn logic lives in leaseMutations factories (query-keys/lease-mutation-options.ts).
 * Signature mutations are in use-lease-signature-mutations.ts.
 */

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { createMutationCallbacks } from "#hooks/create-mutation-callbacks";
import type { LeaseUpdateInput } from "#lib/validation/leases";
import type { Lease } from "#types/core";
import { financialKeys } from "./query-keys/financial-keys";
import { leaseQueries } from "./query-keys/lease-keys";
import {
	type BulkMarkSignedResult,
	leaseMutations,
} from "./query-keys/lease-mutation-options";
import { ownerDashboardKeys } from "./query-keys/owner-dashboard-keys";
import { rentLedgerKeys } from "./query-keys/rent-ledger-keys";
import { rentRollKeys } from "./query-keys/rent-roll-keys";
import { reportKeys } from "./query-keys/report-keys";
import { tenantQueries } from "./query-keys/tenant-keys";
import { unitQueries } from "./query-keys/unit-keys";
import { analyticsQueries } from "./use-analytics";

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
				tenantQueries.all(),
				unitQueries.all(),
				ownerDashboardKeys.all,
				rentRollKeys.all,
				analyticsQueries.all(),
				reportKeys.all,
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
				tenantQueries.all(),
				unitQueries.all(),
				ownerDashboardKeys.all,
				rentRollKeys.all,
				analyticsQueries.all(),
				reportKeys.all,
			],
			// No success toast here: the button fires it, with the page's
			// "Upload signed copy" action (UX-4). A lease no longer a draft
			// fails with its own copy in the one error toast.
			errorContext: "Mark lease as signed",
		}),
	});
}

/** The bulk "Mark signed" result, as the one toast states it. */
function bulkMarkSignedMessage(result: BulkMarkSignedResult): string {
	const marked = `${result.activated} marked signed`;
	return result.failed > 0
		? `${marked}, ${result.failed} could not be`
		: marked;
}

/**
 * Marks the selected draft leases signed outside TenantFlow, from the leases
 * table's selection bar (P1-9, 2026-12-21). The write is
 * `leaseMutations.markSignedOnPaperBulk`: the single action's guarded update,
 * one lease at a time. It refreshes what the single action refreshes, with
 * the detail of every lease asked for (one that failed may have changed in
 * another tab). The run resolves even when leases fail, so the counts are
 * the report: a warning when any lease could not be marked.
 */
export function useMarkSignedOnPaperBulkMutation() {
	const queryClient = useQueryClient();

	return useMutation({
		...leaseMutations.markSignedOnPaperBulk(),
		...createMutationCallbacks<BulkMarkSignedResult, string[]>(queryClient, {
			invalidate: (ids) => [
				leaseQueries.lists(),
				leaseQueries.expiring(),
				...ids.map((id) => leaseQueries.detail(id).queryKey),
				tenantQueries.all(),
				unitQueries.all(),
				ownerDashboardKeys.all,
				rentRollKeys.all,
				analyticsQueries.all(),
				reportKeys.all,
			],
			onSuccessExtra: (result) => {
				const message = bulkMarkSignedMessage(result);
				if (result.failed > 0) toast.warning(message);
				else toast.success(message);
			},
			errorContext: "Mark leases as signed",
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
					tenantQueries.all(),
					unitQueries.all(),
					ownerDashboardKeys.all,
					rentRollKeys.all,
					analyticsQueries.all(),
					reportKeys.all,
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
				tenantQueries.all(),
				ownerDashboardKeys.all,
				rentRollKeys.all,
				analyticsQueries.all(),
				reportKeys.all,
				// The statements leave out a deleted lease's ledger and deposits.
				financialKeys.all,
			],
			removeDetail: (_data, id) => [leaseQueries.detail(id).queryKey],
			successMessage: "Lease deleted",
			errorContext: "Delete lease",
		}),
	});
}
