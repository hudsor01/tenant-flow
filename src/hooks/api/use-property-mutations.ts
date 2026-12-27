/**
 * Property Mutation Hooks -- CRUD and image deletion.
 * Query hooks remain in use-properties.ts.
 *
 * mutationFn logic lives in propertyMutations factories (query-keys/property-mutation-options.ts).
 * This file spreads factories and adds onSuccess/onError/onSettled callbacks.
 */

import { useMutation, useQueryClient } from "@tanstack/react-query";

import { createMutationCallbacks } from "#hooks/create-mutation-callbacks";

import type { PropertyUpdateInput } from "#lib/validation/properties";
import type { Property } from "#types/core";
import { expenseKeys } from "./query-keys/expense-keys";
import { inspectionQueries } from "./query-keys/inspection-keys";
import { leaseQueries } from "./query-keys/lease-keys";
import { maintenanceQueries } from "./query-keys/maintenance-keys";
import { ownerDashboardKeys } from "./query-keys/owner-dashboard-keys";
import { propertyKeyDateKeys } from "./query-keys/property-key-date-keys";
import {
	type PropertyUpdateMutationVariables,
	propertyMutations,
	propertyQueries,
} from "./query-keys/property-keys";
import { rentRollKeys } from "./query-keys/rent-roll-keys";
import { reportKeys } from "./query-keys/report-keys";
import { tenantQueries } from "./query-keys/tenant-keys";
import { unitQueries } from "./query-keys/unit-keys";
import { analyticsQueries } from "./use-analytics";

/**
 * The columns that name a property wherever it is shown (a picker, a row, a
 * report): its name and its address.
 */
const PROPERTY_LABEL_COLUMNS = [
	"name",
	"address_line1",
	"address_line2",
	"city",
	"state",
	"postal_code",
] as const satisfies ReadonlyArray<keyof PropertyUpdateInput>;

/**
 * Every query that prints a property's name or address (66.4-22 review
 * cycle 2): the property lists, pickers (`allProperties`, `selectOptions`)
 * and details (`nameById`); the unit lists (`properties(name, status)`);
 * the leases, their expiring list and each lease's detail (`properties(name,
 * address_line1)`); maintenance requests (`properties(name, status)`);
 * inspections (`properties(name, address_line1)`); tenants, through their
 * leases' units; expense and recurring rows; the reports (property
 * performance, year-end) and the analytics pages
 * (get_property_performance_analytics, get_financial_overview); the
 * dashboard's portfolio (get_dashboard_data_v2); the rent roll's property
 * headings (get_rent_roll); the dashboard's key dates (`properties(name,
 * status)`).
 */
function propertyLabelReaders(): ReadonlyArray<readonly unknown[]> {
	return [
		propertyQueries.all(),
		unitQueries.all(),
		leaseQueries.all(),
		maintenanceQueries.all(),
		inspectionQueries.all(),
		tenantQueries.all(),
		expenseKeys.all,
		propertyKeyDateKeys.all,
		reportKeys.all,
		analyticsQueries.all(),
		ownerDashboardKeys.all,
		rentRollKeys.all,
	];
}

/**
 * Every query a property's soft delete (`status = 'inactive'`) changes: the
 * lists and pickers that hide it, and the deleted properties' list (the
 * /expenses filter) that gains it; the unit, maintenance and expense rows that
 * name it "(deleted)" (`propertyReportName`) and the recurring rules it stops
 * (`trg_property_delete_stops_expense_recurrences`); the reports and
 * analytics that drop it or its units from their property lists, counts and
 * trends (get_property_performance_analytics, get_financial_overview,
 * get_occupancy_trends_optimized, get_revenue_trends_optimized,
 * get_dashboard_stats); the dashboard (get_dashboard_data_v2); the rent
 * roll, which lists only live properties (get_rent_roll). Leases,
 * tenants and inspections print its name but never read its status.
 */
function propertyLifecycleReaders(): ReadonlyArray<readonly unknown[]> {
	return [
		propertyQueries.lists(),
		propertyQueries.selectOptions().queryKey,
		propertyQueries.deletedSelectOptions().queryKey,
		unitQueries.all(),
		maintenanceQueries.all(),
		expenseKeys.all,
		propertyKeyDateKeys.all,
		reportKeys.all,
		analyticsQueries.all(),
		ownerDashboardKeys.all,
		rentRollKeys.all,
	];
}

/**
 * What a property update refreshes, by what it sends. A sent column counts as
 * a change: the edit form sends its whole payload, and only the database
 * knows the old value (a cached row can be stale, from another tab or the
 * persisted cache), so the refresh errs toward too much, never too little
 * (only the readers on screen refetch, each query once: `coveringKeys`). A
 * sent name or address column refreshes every reader that prints them; the
 * soft delete (the bulk edit's Inactive) every reader of its status, its
 * Performance card (under performances(), not detail(id)) included; anything
 * else (the bulk edit's type or another status, the acquisition fields) the
 * property lists and the dashboard, which show them. The app never sends a
 * status that reactivates a property: the list it edits from hides inactive
 * ones.
 */
function propertyUpdateInvalidation({
	id,
	data,
}: PropertyUpdateMutationVariables): ReadonlyArray<readonly unknown[]> {
	const keys: Array<readonly unknown[]> = [
		propertyQueries.lists(),
		ownerDashboardKeys.all,
		rentRollKeys.all,
	];
	if (PROPERTY_LABEL_COLUMNS.some((column) => data[column] !== undefined)) {
		keys.push(...propertyLabelReaders());
	}
	if (data.status === "inactive") {
		keys.push(...propertyLifecycleReaders(), [
			...propertyQueries.performances(),
			id,
		]);
	}
	return keys;
}

/**
 * Create property mutation. Refreshes the property lists, the dashboard and
 * the pickers (`selectOptions` sits outside lists()): without them the
 * expense dialog, the /expenses property filter and the lease wizard left
 * the new property out until the cache went stale, and /expenses dropped a
 * `?property=` of it as no property of the owner's.
 */
export function useCreatePropertyMutation({ quiet = false } = {}) {
	const queryClient = useQueryClient();

	return useMutation({
		...propertyMutations.create(),
		...createMutationCallbacks(queryClient, {
			invalidate: [
				propertyQueries.lists(),
				propertyQueries.selectOptions().queryKey,
				ownerDashboardKeys.all,
				rentRollKeys.all,
			],
			...(quiet ? {} : { successMessage: "Property created successfully" }),
			errorContext: "Create property",
		}),
	});
}

/**
 * Update property mutation: the edit form and the bulk edit. Refreshes the
 * readers of every column it sends (`propertyUpdateInvalidation`). PROP-02: the
 * dashboard queries ownerDashboardKeys.analytics.pageData(today), so the
 * broad prefix, never the stats key alone.
 */
export function useUpdatePropertyMutation() {
	const queryClient = useQueryClient();

	return useMutation({
		...propertyMutations.update(),
		...createMutationCallbacks<Property, PropertyUpdateMutationVariables>(
			queryClient,
			{
				invalidate: propertyUpdateInvalidation,
				updateDetail: (property) => ({
					queryKey: propertyQueries.detail(property.id).queryKey,
					data: property,
				}),
				successMessage: "Property updated successfully",
				errorContext: "Update property",
			},
		),
	});
}

/**
 * Delete property mutation: the detail page, the list row and the bulk
 * delete. A soft delete (`status = 'inactive'`, 7-year data retention), so
 * every reader of the property's status refreshes
 * (`propertyLifecycleReaders`); selectOptions sits outside lists(), and
 * without it the lease wizard kept offering the deleted property.
 */
export function useDeletePropertyMutation() {
	const queryClient = useQueryClient();

	return useMutation({
		...propertyMutations.delete(),
		...createMutationCallbacks<void, string>(queryClient, {
			invalidate: propertyLifecycleReaders(),
			// Its Performance card lives under performances(), not detail(id):
			// remove it with the detail, every day's entry.
			removeDetail: (_data, deletedId) => [
				propertyQueries.detail(deletedId).queryKey,
				[...propertyQueries.performances(), deletedId],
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
