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
import {
	createMutationCallbacks,
	sendsChange,
} from "#hooks/create-mutation-callbacks";
import { documentQueries } from "./query-keys/document-keys";
import type { MaintenanceUpdateMutationVariables } from "./query-keys/maintenance-keys";
// Import query keys from separate file to avoid circular dependency
import {
	maintenanceMutations,
	maintenanceQueries,
} from "./query-keys/maintenance-keys";
import type { MaintenanceDetailRow } from "./query-keys/maintenance-mappers";
import { ownerDashboardKeys } from "./query-keys/owner-dashboard-keys";
import { usageKeys } from "./query-keys/usage-keys";
import { expenseFanout } from "./use-expense-mutations";

/** Variables for update mutation including optional optimistic locking version */
export type { MaintenanceUpdateMutationVariables } from "./query-keys/maintenance-keys";

/**
 * What a request update refreshes. Every update changes the lists, the stats
 * and the dashboard; a status change writes a status-history row (the vendor
 * trigger's too), which the request's timeline reads. One that changes
 * `unit_id` moves the request's expenses to that unit and its property
 * (`trg_maintenance_unit_to_expenses`), so every expense reader too
 * (`expenseFanout`). The edit form sends its whole payload; the unit is
 * compared with the request as cached before the write (`capture`, the
 * detail the form was loaded from; with none, a sent unit counts as a
 * change).
 */
function maintenanceUpdateInvalidation(
	{ data }: MaintenanceUpdateMutationVariables,
	before: MaintenanceDetailRow | undefined,
): ReadonlyArray<readonly unknown[]> {
	const base = [
		maintenanceQueries.lists(),
		maintenanceQueries.stats().queryKey,
		maintenanceQueries.statusHistories(),
		ownerDashboardKeys.all,
	];
	return sendsChange(data.unit_id, before?.unit_id)
		? [...base, ...expenseFanout()]
		: base;
}

/** The update callbacks both request update hooks share, by toast. */
function maintenanceUpdateCallbacks(
	queryClient: QueryClient,
	successMessage: string,
	errorContext: string,
) {
	return createMutationCallbacks<
		MaintenanceDetailRow,
		MaintenanceUpdateMutationVariables,
		MaintenanceDetailRow | undefined
	>(queryClient, {
		capture: (client, { id }) =>
			client.getQueryData(maintenanceQueries.detail(id).queryKey),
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
 * The queries of one request: its detail, expenses, status history and
 * photos. A deleted request's are removed, not invalidated, so nothing
 * refetches a row that is gone.
 */
function requestQueryKeys(id: string): ReadonlyArray<readonly unknown[]> {
	return [
		maintenanceQueries.detail(id).queryKey,
		maintenanceQueries.expenses(id).queryKey,
		maintenanceQueries.statusHistory(id).queryKey,
		maintenanceQueries.photos(id).queryKey,
	];
}

/**
 * Delete maintenance request mutation. A hard delete: the request's expenses
 * cascade with it (`expenses_maintenance_request_id_fkey`), so every expense
 * reader refreshes too (`expenseFanout`). The deleted request's own queries
 * are removed first (`removeDetail` runs before the invalidation), so the
 * fan-out's `maintenanceQueries.expenseCards()` does not refetch its
 * Expenses card (66.4-22 review cycle 4). The request's files go first: its
 * photos, its documents and its expenses' receipts are removed and their
 * documents rows dropped (`removeRequestFiles`, 66.4-22 review cycle 7), so
 * every document list and the vault (`documentQueries.all()`) and the
 * storage usage (`usageKeys.storage()`) refresh as well. The detail page and
 * the table's row action both delete through this hook.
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
				usageKeys.storage(),
				...expenseFanout(),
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
		...maintenanceUpdateCallbacks(
			queryClient,
			"Maintenance request updated successfully",
			"Update maintenance request",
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
