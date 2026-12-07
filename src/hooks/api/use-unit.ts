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
import {
	createMutationCallbacks,
	sendsChange,
} from "#hooks/create-mutation-callbacks";
import type { UnitUpdateInput } from "#lib/validation/units";
import type { Unit } from "#types/core";
import { expenseKeys } from "./query-keys/expense-keys";
import { inspectionQueries } from "./query-keys/inspection-keys";
import { leaseQueries } from "./query-keys/lease-keys";
import { maintenanceQueries } from "./query-keys/maintenance-keys";
import { ownerDashboardKeys } from "./query-keys/owner-dashboard-keys";
import { propertyQueries } from "./query-keys/property-keys";
import { tenantQueries } from "./query-keys/tenant-keys";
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

/** A unit update's variables (`unitMutations.update`). */
interface UnitUpdateVariables {
	id: string;
	data: UnitUpdateInput;
	version?: number;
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
 * What a unit update refreshes beyond the unit itself, by what it changes:
 * the unit form sends its whole payload, and the hook compares it with the
 * unit as cached before the write (`capture`, the detail the form was loaded
 * from; with none, a sent column counts as a change):
 *   - a new `property_id`: the unit moves to another property and takes its
 *     expenses and recurring expenses with it (`trg_unit_property_to_
 *     expenses`, `_expense_rule_safety.sql`), so every expense reader
 *     (`expenseFanout`), and every reader that prints its property;
 *   - a new `unit_number`: every reader that prints it (`unitLabelReaders`);
 *   - anything else changes no expense and no label.
 */
function unitUpdateInvalidation(
	{ data }: UnitUpdateVariables,
	before: Unit | undefined,
): ReadonlyArray<readonly unknown[]> {
	const base = [
		unitQueries.all(),
		propertyQueries.lists(),
		leaseQueries.lists(),
		ownerDashboardKeys.all,
	];
	if (sendsChange(data.property_id, before?.property_id)) {
		return [...base, ...unitLabelReaders(), ...expenseFanout()];
	}
	if (sendsChange(data.unit_number, before?.unit_number)) {
		return [...base, ...unitLabelReaders()];
	}
	return base;
}

/**
 * Update unit mutation. Refreshes the expense readers a move or a renumber
 * changes (`unitUpdateInvalidation`).
 */
export function useUpdateUnitMutation() {
	const queryClient = useQueryClient();

	return useMutation({
		...unitMutations.update(),
		...createMutationCallbacks<Unit, UnitUpdateVariables, Unit | undefined>(
			queryClient,
			{
				capture: (client, { id }) =>
					client.getQueryData(unitQueries.detail(id).queryKey),
				invalidate: unitUpdateInvalidation,
				updateDetail: (unit) => ({
					queryKey: unitQueries.detail(unit.id).queryKey,
					data: unit,
				}),
				successMessage: "Unit updated successfully",
				errorContext: "Update unit",
			},
		),
	});
}

/**
 * Delete unit mutation: a soft delete (`status = 'inactive'`), which stops
 * the unit's recurring expenses (`trg_unit_delete_stops_expense_recurrences`,
 * `_expense_lifecycle_safety.sql`) and keeps its expenses as they are, so the
 * recurring list (`expenseKeys.all`) refreshes too.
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
				expenseKeys.all,
			],
			removeDetail: (_data, deletedId) => [
				unitQueries.detail(deletedId).queryKey,
			],
			successMessage: "Unit deleted successfully",
			errorContext: "Delete unit",
		}),
	});
}
