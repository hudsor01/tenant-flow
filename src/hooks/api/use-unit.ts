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
import { expenseKeys } from "./query-keys/expense-keys";
import { inspectionQueries } from "./query-keys/inspection-keys";
import { leaseQueries } from "./query-keys/lease-keys";
import { maintenanceQueries } from "./query-keys/maintenance-keys";
import { ownerDashboardKeys } from "./query-keys/owner-dashboard-keys";
import { propertyQueries } from "./query-keys/property-keys";
import { rentRollKeys } from "./query-keys/rent-roll-keys";
import { reportKeys } from "./query-keys/report-keys";
import { tenantQueries } from "./query-keys/tenant-keys";
// Import query keys from separate file to avoid circular dependency
import {
	type UnitUpdateMutationVariables,
	unitMutations,
	unitQueries,
} from "./query-keys/unit-keys";
import { analyticsQueries } from "./use-analytics";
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
				rentRollKeys.all,
			],
			// No success toast here: the form fires it, with the lease as the
			// next step (UX-8).
			errorContext: "Create unit",
		}),
	});
}

/**
 * Every query outside the unit factory that prints a unit's number or its
 * property through the unit: maintenance requests and inspections
 * (`units(unit_number, ...)`), leases and their details, tenants through
 * their leases' units, and the expense and recurring rows (`expenseKeys.all`).
 */
function unitLabelReaders(): ReadonlyArray<readonly unknown[]> {
	return [
		maintenanceQueries.lists(),
		maintenanceQueries.details(),
		inspectionQueries.lists(),
		inspectionQueries.details(),
		leaseQueries.all(),
		tenantQueries.all(),
		expenseKeys.all,
	];
}

/**
 * What a unit update refreshes beyond the unit itself, by what it sends. A
 * sent column counts as a change: the unit form sends its whole payload, and
 * only the database knows the old value (a cached row can be stale, from
 * another tab or the persisted cache), so the refresh errs toward too much,
 * never too little:
 *   - a sent `property_id`: the unit may move to another property and take
 *     its expenses and recurring expenses with it (`trg_unit_property_to_
 *     expenses`, `_expense_rule_safety.sql`), so every expense reader
 *     (`expenseFanout`), and every reader that prints its property;
 *   - a sent `unit_number`: every reader that prints it (`unitLabelReaders`);
 *   - anything else changes no expense and no label.
 * The rent roll (get_rent_roll) prints every live unit's number under its
 * property, so the base list always refreshes it.
 * The cost is bounded: only the readers on screen refetch (the rest are marked
 * stale), and each query is refreshed once (`coveringKeys`).
 */
function unitUpdateInvalidation({
	data,
}: UnitUpdateMutationVariables): ReadonlyArray<readonly unknown[]> {
	const base = [
		unitQueries.all(),
		propertyQueries.lists(),
		leaseQueries.lists(),
		// The ending-soon card shows the unit's label.
		leaseQueries.expiring(),
		ownerDashboardKeys.all,
		rentRollKeys.all,
	];
	if (data.property_id !== undefined) {
		return [...base, ...unitLabelReaders(), ...expenseFanout()];
	}
	if (data.unit_number !== undefined) {
		return [...base, ...unitLabelReaders()];
	}
	return base;
}

/**
 * Update unit mutation. Refreshes the expense and label readers whenever it
 * sends the unit's property or number (`unitUpdateInvalidation`).
 */
export function useUpdateUnitMutation() {
	const queryClient = useQueryClient();

	return useMutation({
		...unitMutations.update(),
		...createMutationCallbacks<Unit, UnitUpdateMutationVariables>(queryClient, {
			invalidate: unitUpdateInvalidation,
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
 * Delete unit mutation: a soft delete (`status = 'inactive'`), which stops
 * the unit's recurring expenses (`trg_unit_delete_stops_expense_recurrences`,
 * `_expense_lifecycle_safety.sql`) and keeps its expenses as they are, so the
 * recurring list (`expenseKeys.all`) refreshes too. Each month's scheduled
 * rent counts only units that are not soft-deleted
 * (get_revenue_trends_optimized, by the Dashboard's rule since fix list
 * P0-3), so its readers refresh with the dashboard: the financial page
 * (`analyticsQueries.financial()`), the analytics overview's margin
 * (`analyticsQueries.overview()`) and the executive report's months
 * (`reportKeys.revenues()`). Each month's occupancy counts the same units
 * (get_occupancy_trends_optimized), so the properties insights' chart
 * (`analyticsQueries.occupancy()`) and the occupancy report
 * (`reportKeys.occupancyReports()`) refresh too.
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
				leaseQueries.expiring(),
				ownerDashboardKeys.all,
				rentRollKeys.all,
				expenseKeys.all,
				analyticsQueries.financial(),
				analyticsQueries.overview(),
				reportKeys.revenues(),
				analyticsQueries.occupancy(),
				reportKeys.occupancyReports(),
			],
			removeDetail: (_data, deletedId) => [
				unitQueries.detail(deletedId).queryKey,
			],
			successMessage: "Unit deleted successfully",
			errorContext: "Delete unit",
		}),
	});
}
