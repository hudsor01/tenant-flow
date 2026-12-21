"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createMutationCallbacks } from "#hooks/create-mutation-callbacks";
import type { Vendor, VendorCreateInput, VendorFilters } from "#types/domain";
import {
	maintenanceQueries,
	vendorMutations,
} from "./query-keys/maintenance-keys";
import { ownerDashboardKeys } from "./query-keys/owner-dashboard-keys";
import { vendorQueries } from "./query-keys/vendor-keys";

export function useVendors(filters?: VendorFilters) {
	return useQuery(vendorQueries.list(filters));
}

export function useCreateVendorMutation() {
	const queryClient = useQueryClient();
	const callbacks = createMutationCallbacks<Vendor, VendorCreateInput>(
		queryClient,
		{
			invalidate: [vendorQueries.lists(), ownerDashboardKeys.all],
			successMessage: "Vendor added successfully",
			errorContext: "Add vendor",
		},
	);
	return useMutation({
		...vendorMutations.create(),
		...callbacks,
		onSuccess: (vendor, variables) => {
			// A maintenance request picks the new vendor at once (UX-14), before
			// the refetch lands: a picker whose list lacks it would call it
			// inactive. A list not loaded yet is left to its own read.
			queryClient.setQueryData(vendorQueries.allActive().queryKey, (vendors) =>
				vendors
					? [...vendors, vendor].sort((a, b) => a.name.localeCompare(b.name))
					: vendors,
			);
			callbacks.onSuccess(vendor, variables);
		},
	});
}

export function useUpdateVendorMutation() {
	const queryClient = useQueryClient();
	return useMutation({
		...vendorMutations.update(),
		...createMutationCallbacks<Vendor>(queryClient, {
			// Requests show their vendor's name, trade, phone and email.
			invalidate: [
				vendorQueries.lists(),
				maintenanceQueries.all(),
				ownerDashboardKeys.all,
			],
			updateDetail: (vendor) => ({
				queryKey: vendorQueries.detail(vendor.id).queryKey,
				data: vendor,
			}),
			successMessage: "Vendor updated successfully",
			errorContext: "Update vendor",
		}),
	});
}

export function useDeleteVendorMutation() {
	const queryClient = useQueryClient();
	return useMutation({
		...vendorMutations.delete(),
		...createMutationCallbacks(queryClient, {
			// The delete clears the vendor from its requests (ON DELETE SET NULL),
			// and the vendor trigger moves an assigned one to needs_reassignment.
			invalidate: [
				vendorQueries.lists(),
				maintenanceQueries.all(),
				ownerDashboardKeys.all,
			],
			successMessage: "Vendor removed",
			errorContext: "Remove vendor",
		}),
	});
}
