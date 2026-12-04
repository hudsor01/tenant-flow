/**
 * Unit Hooks
 * TanStack Query hooks for unit management with Zustand store integration
 * React 19 + TanStack Query v5 patterns with Suspense support
 *
 * Query keys are in a separate file to avoid circular dependencies.
 * - Placeholder data from cache
 * - Proper error handling
 *
 * mutationFn logic lives in unitMutations factories (query-keys/unit-mutation-options.ts).
 * This file spreads factories and adds onSuccess/onError/onSettled callbacks.
 */

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createMutationCallbacks } from "#hooks/create-mutation-callbacks";
import type { Unit } from "#types/core";
import { leaseQueries } from "./query-keys/lease-keys";
import { ownerDashboardKeys } from "./query-keys/owner-dashboard-keys";
import { propertyQueries } from "./query-keys/property-keys";
// Import query keys from separate file to avoid circular dependency
import { unitMutations, unitQueries } from "./query-keys/unit-keys";
import { expenseFanout } from "./use-expense-mutations";

/**
 * Every unit, grouped by property and in unit-number order (QA 2026-11-29
 * F23), for a unit picker. It replaced `useUnitList()`, one `list()` page of
 * the 50 newest units in creation order, so a picker missed the rest.
 */
export function useAllUnits() {
	return useQuery({
		...unitQueries.allUnits(),
		structuralSharing: true,
		// Only re-render when these properties change
		notifyOnChangeProps: ["data", "error", "isPending", "isFetching"],
	});
}

/**
 * Create unit mutation
 */
export function useCreateUnitMutation() {
	const queryClient = useQueryClient();

	return useMutation({
		...unitMutations.create(),
		...createMutationCallbacks(queryClient, {
			invalidate: [
				// PROP-01: broad ['units'] prefix so the property-detail units
				// table (unitQueries.byProperty) refreshes — lists() is a sibling
				// branch that does NOT prefix-match by-property.
				unitQueries.all(),
				propertyQueries.lists(),
				ownerDashboardKeys.all,
			],
			successMessage: "Unit created successfully",
			errorContext: "Create unit",
		}),
	});
}

/**
 * Update unit mutation. A unit moved to another property takes its expenses
 * and recurring expenses with it (`_expense_rule_safety.sql`), and expense
 * rows show the unit's number, so the expense fan-out (the recurring list
 * included) refreshes too.
 */
export function useUpdateUnitMutation() {
	const queryClient = useQueryClient();

	return useMutation({
		...unitMutations.update(),
		...createMutationCallbacks<Unit>(queryClient, {
			invalidate: [
				unitQueries.all(),
				propertyQueries.lists(),
				leaseQueries.lists(),
				ownerDashboardKeys.all,
				...expenseFanout(),
			],
			updateDetail: (unit) => ({
				queryKey: unitQueries.detail(unit.id).queryKey,
				data: unit,
			}),
			successMessage: "Unit updated successfully",
			errorContext: "Update unit",
		}),
	});
}

/**
 * Delete unit mutation
 */
export function useDeleteUnitMutation() {
	const queryClient = useQueryClient();

	return useMutation({
		...unitMutations.delete(),
		...createMutationCallbacks<unknown, string>(queryClient, {
			invalidate: [
				unitQueries.all(),
				propertyQueries.lists(),
				leaseQueries.lists(),
				ownerDashboardKeys.all,
			],
			removeDetail: (_data, deletedId) => [
				unitQueries.detail(deletedId).queryKey,
			],
			successMessage: "Unit deleted successfully",
			errorContext: "Delete unit",
		}),
	});
}
