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

import {
	type QueryClient,
	useMutation,
	useQueryClient,
} from "@tanstack/react-query";
import { createMutationCallbacks } from "#hooks/create-mutation-callbacks";
import { documentQueries } from "./query-keys/document-keys";
import type { MaintenanceUpdateMutationVariables } from "./query-keys/maintenance-keys";
// Import query keys from separate file to avoid circular dependency
import {
	maintenanceMutations,
	maintenanceQueries,
} from "./query-keys/maintenance-keys";
import type { MaintenanceDetailRow } from "./query-keys/maintenance-mappers";
import { ownerDashboardKeys } from "./query-keys/owner-dashboard-keys";
import { expenseFanout } from "./use-expense-mutations";

/** Variables for update mutation including optional optimistic locking version */
export type { MaintenanceUpdateMutationVariables } from "./query-keys/maintenance-keys";

/**
 * What a request update refreshes. Every update changes the lists, the stats
 * and the dashboard; a status change writes a status-history row (the vendor
 * trigger's too), which the request's timeline reads. One that sends
 * `unit_id` may move the request's expenses to that unit and its property
 * (`trg_maintenance_unit_to_expenses`), so every expense reader too
 * (`expenseFanout`). A sent unit counts as a change: the edit form sends its
 * whole payload, and only the database knows the old value (a cached row can
 * be stale, from another tab or the persisted cache), so the refresh errs
 * toward too much, never too little. The cost is bounded: only the readers on
 * screen refetch (the rest are marked stale), and each query is refreshed once
 * (`coveringKeys`).
 */
function maintenanceUpdateInvalidation({
	data,
}: MaintenanceUpdateMutationVariables): ReadonlyArray<readonly unknown[]> {
	const base = [
		maintenanceQueries.lists(),
		maintenanceQueries.stats().queryKey,
		maintenanceQueries.statusHistories(),
		ownerDashboardKeys.all,
	];
	return data.unit_id !== undefined ? [...base, ...expenseFanout()] : base;
}

/** The update callbacks both request update hooks share, by toast. */
function maintenanceUpdateCallbacks(
	queryClient: QueryClient,
	successMessage: string,
	errorContext: string,
) {
	return createMutationCallbacks<
		MaintenanceDetailRow,
		MaintenanceUpdateMutationVariables
	>(queryClient, {
		invalidate: maintenanceUpdateInvalidation,
		updateDetail: (request) => ({
			queryKey: maintenanceQueries.detail(request.id).queryKey,
			data: request,
		}),
		successMessage,
		errorContext,
	});
}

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
 * The queries of one request: its detail, expenses, status history, photos
 * and documents list (66.4-22 review cycle 28: the detail page's Documents
 * card refetched under `documentQueries.all()` and flashed "No documents
 * attached" before the page left). A deleted request's are removed, not
 * invalidated, so nothing refetches a row that is gone.
 */
function requestQueryKeys(id: string): ReadonlyArray<readonly unknown[]> {
	return [
		maintenanceQueries.detail(id).queryKey,
		maintenanceQueries.expenses(id).queryKey,
		maintenanceQueries.statusHistory(id).queryKey,
		maintenanceQueries.photos(id).queryKey,
		documentQueries.list({ entityType: "maintenance_request", entityId: id })
			.queryKey,
	];
}

/**
 * Delete maintenance request mutation. A hard delete: the request's expenses
 * cascade with it (`expenses_maintenance_request_id_fkey`), so every expense
 * reader refreshes too (`expenseFanout`). The deleted request's own queries
 * are removed first (`removeDetail` runs before the invalidation), so the
 * fan-out's `maintenanceQueries.expenseCards()` does not refetch its
 * Expenses card (66.4-22 review cycle 4). The delete triggers drop the
 * documents rows of the request and of its expenses in the same transaction
 * (66.4-22 review cycle 8), so every document list and the vault
 * (`documentQueries.all()`) refresh as well. Each dropped document and photo
 * queues its file for the storage-cleanup run (every 10 minutes), so the
 * storage usage is not refreshed here: it still counts the queued files, and
 * its next read after the run (staleTime 1 minute) shows the freed space. The detail page and the table's
 * row action both delete through this hook.
 */
export function useDeleteMaintenanceRequest() {
	const queryClient = useQueryClient();

	return useMutation({
		...maintenanceMutations.delete(),
		...createMutationCallbacks<void, string>(queryClient, {
			removeDetail: (_data, deletedId) => requestQueryKeys(deletedId),
			invalidate: [
				maintenanceQueries.lists(),
				maintenanceQueries.stats().queryKey,
				ownerDashboardKeys.all,
				documentQueries.all(),
				...expenseFanout(),
			],
			successMessage: "Request deleted",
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
		...maintenanceUpdateCallbacks(
			queryClient,
			"Maintenance request updated successfully",
			"Update maintenance request",
		),
	});
}

/** Complete a request: the update mutation with its own toast. */
export function useCompleteMaintenanceRequestMutation() {
	const queryClient = useQueryClient();

	return useMutation({
		...maintenanceMutations.update(),
		...maintenanceUpdateCallbacks(
			queryClient,
			"Request completed",
			"Complete maintenance request",
		),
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
		...maintenanceUpdateCallbacks(
			queryClient,
			"Vendor assignment saved",
			"Assign vendor",
		),
	});
}
