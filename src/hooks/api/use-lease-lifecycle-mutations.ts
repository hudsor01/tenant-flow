/**
 * Lease Lifecycle Mutation Hooks
 * Terminate and renew lease operations. Both change a lease's status and
 * dates, so both invalidate the monthly rent roll (`rentRollKeys.all`) and
 * the analytics and report figures that count leases (`analyticsQueries.all()`,
 * `reportKeys.all`), as every write in use-lease-mutations.ts does.
 *
 * Split from use-lease-mutations.ts for the 300-line file size rule.
 * Core CRUD mutations remain in use-lease-mutations.ts.
 * Signature mutations are in use-lease-signature-mutations.ts.
 *
 * mutationFn logic lives in leaseMutations factories (query-keys/lease-mutation-options.ts).
 */

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { createMutationCallbacks } from "#hooks/create-mutation-callbacks";
import type { Lease } from "#types/core";
import { leaseQueries } from "./query-keys/lease-keys";
import { leaseMutations } from "./query-keys/lease-mutation-options";
import { ownerDashboardKeys } from "./query-keys/owner-dashboard-keys";
import { rentRollKeys } from "./query-keys/rent-roll-keys";
import { reportKeys } from "./query-keys/report-keys";
import { tenantQueries } from "./query-keys/tenant-keys";
import { unitQueries } from "./query-keys/unit-keys";
import { analyticsQueries } from "./use-analytics";

/**
 * Terminate lease mutation.
 *
 * terminate() returns a bare row (no embeds), so the lease detail is
 * invalidated, never written (superset rule). The timeline's history key is
 * nested under the detail key, so it refreshes too.
 */
export function useTerminateLeaseMutation() {
	const queryClient = useQueryClient();

	return useMutation({
		...leaseMutations.terminate(),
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
			successMessage: "Lease terminated successfully",
			errorContext: "Terminate lease",
		}),
	});
}

/**
 * Renew lease mutation
 */
export function useRenewLeaseMutation() {
	const queryClient = useQueryClient();

	return useMutation({
		...leaseMutations.renew(),
		...createMutationCallbacks<
			Lease,
			{ id: string; data: { end_date: string; rent_amount?: number } }
		>(queryClient, {
			// renew() returns a bare row (no units/tenants embeds), so it must NOT
			// be written into the detail cache (superset rule). Invalidate the detail
			// key so it refetches the embed-carrying shape. Renewing also flips
			// lease_status to 'active' (unit status via trigger) and changes
			// end_date/rent_amount embedded in tenant list rows — invalidate those too.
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
			],
			successMessage: "Lease renewed successfully",
			errorContext: "Renew lease",
		}),
	});
}
