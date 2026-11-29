/**
 * Maintenance Request Hooks
 * TanStack Query hooks for maintenance data fetching and mutations
 * React 19 + TanStack Query v5 patterns with Suspense support
 *
 * Query keys are in a separate file to avoid circular dependencies.
 *
 * mutationFn logic lives in maintenanceMutations factories (query-keys/maintenance-mutation-options.ts).
 * This file spreads factories and adds onSuccess/onError/onSettled callbacks.
 */

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { createMutationCallbacks } from "#hooks/create-mutation-callbacks";
// Import query keys from separate file to avoid circular dependency
import {
	maintenanceMutations,
	maintenanceQueries,
} from "./query-keys/maintenance-keys";
import type { MaintenanceDetailRow } from "./query-keys/maintenance-mappers";
import { ownerDashboardKeys } from "./query-keys/owner-dashboard-keys";

/** Variables for update mutation including optional optimistic locking version */
export type { MaintenanceUpdateMutationVariables } from "./query-keys/maintenance-keys";

/**
 * Create maintenance request mutation
 */
export function useMaintenanceRequestCreateMutation() {
	const queryClient = useQueryClient();

	return useMutation({
		...maintenanceMutations.create(),
		...createMutationCallbacks(queryClient, {
			invalidate: [
				maintenanceQueries.lists(),
				maintenanceQueries.stats().queryKey,
				ownerDashboardKeys.all,
			],
			// No successMessage: MaintenanceForm raises the one success toast,
			// with a View action when it was created in the modal.
			errorContext: "Create maintenance request",
		}),
	});
}

/**
 * Delete maintenance request mutation
 * Hard delete — maintenance requests are not financial records requiring 7-year retention
 */
export function useDeleteMaintenanceRequest() {
	const queryClient = useQueryClient();

	return useMutation({
		...maintenanceMutations.delete(),
		...createMutationCallbacks(queryClient, {
			invalidate: [
				maintenanceQueries.lists(),
				maintenanceQueries.stats().queryKey,
				ownerDashboardKeys.all,
			],
			errorContext: "Delete maintenance request",
		}),
	});
}

/**
 * Update maintenance request mutation
 */
export function useMaintenanceRequestUpdateMutation() {
	const queryClient = useQueryClient();

	return useMutation({
		...maintenanceMutations.update(),
		...createMutationCallbacks<MaintenanceDetailRow>(queryClient, {
			invalidate: [
				maintenanceQueries.lists(),
				maintenanceQueries.stats().queryKey,
				// A status change writes a status-history row (the vendor trigger's
				// too), which the request's timeline reads.
				maintenanceQueries.statusHistories(),
				ownerDashboardKeys.all,
			],
			updateDetail: (request) => ({
				queryKey: maintenanceQueries.detail(request.id).queryKey,
				data: request,
			}),
			successMessage: "Maintenance request updated successfully",
			errorContext: "Update maintenance request",
		}),
	});
}

/**
 * Assign or clear a request's vendor: the update mutation with its own toast.
 * The vendor trigger may change the status with it (an open request becomes
 * assigned, an assigned one with its vendor cleared needs reassignment), so it
 * refreshes the lists and stats like any update.
 */
export function useMaintenanceVendorMutation() {
	const queryClient = useQueryClient();

	return useMutation({
		...maintenanceMutations.update(),
		...createMutationCallbacks<MaintenanceDetailRow>(queryClient, {
			invalidate: [
				maintenanceQueries.lists(),
				maintenanceQueries.stats().queryKey,
				// A status change writes a status-history row (the vendor trigger's
				// too), which the request's timeline reads.
				maintenanceQueries.statusHistories(),
				ownerDashboardKeys.all,
			],
			updateDetail: (request) => ({
				queryKey: maintenanceQueries.detail(request.id).queryKey,
				data: request,
			}),
			successMessage: "Vendor assignment saved",
			errorContext: "Assign vendor",
		}),
	});
}
