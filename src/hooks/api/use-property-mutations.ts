/**
 * Property Mutation Hooks -- CRUD and image deletion.
 * Query hooks remain in use-properties.ts.
 *
 * mutationFn logic lives in propertyMutations factories (query-keys/property-mutation-options.ts).
 * This file spreads factories and adds onSuccess/onError/onSettled callbacks.
 */

import { useMutation, useQueryClient } from "@tanstack/react-query";

import { createMutationCallbacks } from "#hooks/create-mutation-callbacks";

import type { Property } from "#types/core";
import { expenseKeys } from "./query-keys/expense-keys";
import { ownerDashboardKeys } from "./query-keys/owner-dashboard-keys";
import { propertyMutations, propertyQueries } from "./query-keys/property-keys";
import { unitQueries } from "./query-keys/unit-keys";

/** Create property mutation */
export function useCreatePropertyMutation() {
	const queryClient = useQueryClient();

	return useMutation({
		...propertyMutations.create(),
		...createMutationCallbacks(queryClient, {
			invalidate: [propertyQueries.lists(), ownerDashboardKeys.all],
			successMessage: "Property created successfully",
			errorContext: "Create property",
		}),
	});
}

/**
 * Update property mutation. The bulk edit can set a property Inactive, the
 * soft delete, which stops its recurring expenses
 * (`_expense_rule_safety.sql`); and expense rows show the property's name
 * and status. So the expense lists and the recurring list
 * (`expenseKeys.all`) refresh too.
 */
export function useUpdatePropertyMutation() {
	const queryClient = useQueryClient();

	return useMutation({
		...propertyMutations.update(),
		...createMutationCallbacks<Property>(queryClient, {
			invalidate: [
				propertyQueries.lists(),
				unitQueries.lists(),
				expenseKeys.all,
				// PROP-02: the dashboard queries ownerDashboardKeys.analytics
				// .pageData(today); the never-queried stats key this once named left a
				// rename unrefreshed. Use the broad prefix like create/delete.
				ownerDashboardKeys.all,
			],
			updateDetail: (property) => ({
				queryKey: propertyQueries.detail(property.id).queryKey,
				data: property,
			}),
			successMessage: "Property updated successfully",
			errorContext: "Update property",
		}),
	});
}

/**
 * Delete property mutation
 * Soft-delete: sets status to 'inactive' (7-year data retention policy),
 * which stops the property's recurring expenses (`_expense_rule_safety.sql`)
 * and locks its expenses' edit form, so the expense lists and the recurring
 * list (`expenseKeys.all`) refresh too.
 */
export function useDeletePropertyMutation() {
	const queryClient = useQueryClient();

	return useMutation({
		...propertyMutations.delete(),
		...createMutationCallbacks<void, string>(queryClient, {
			// selectOptions sits outside lists(): without it the lease wizard
			// kept offering the deleted property.
			invalidate: [
				propertyQueries.lists(),
				propertyQueries.selectOptions().queryKey,
				unitQueries.lists(),
				ownerDashboardKeys.all,
				expenseKeys.all,
			],
			removeDetail: (_data, deletedId) => [
				propertyQueries.detail(deletedId).queryKey,
			],
			successMessage: "Property deleted successfully",
			errorContext: "Delete property",
		}),
	});
}

/** Delete property image mutation */
export function useDeletePropertyImageMutation() {
	const queryClient = useQueryClient();

	return useMutation({
		...propertyMutations.deleteImage(),
		...createMutationCallbacks<
			{ success: boolean },
			{ imageId: string; property_id: string; imagePath?: string }
		>(queryClient, {
			invalidate: (vars) => [
				[...propertyQueries.detail(vars.property_id).queryKey, "images"],
				propertyQueries.lists(),
			],
			successMessage: "Image deleted successfully",
			errorContext: "Delete image",
		}),
	});
}
