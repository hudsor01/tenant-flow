"use client";

/** Hooks over `query-keys/unit-turnover-keys.ts` (phase 72). */

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { createMutationCallbacks } from "#hooks/create-mutation-callbacks";
import { leaseQueries } from "./query-keys/lease-keys";
import { maintenanceQueries } from "./query-keys/maintenance-keys";
import { ownerDashboardKeys } from "./query-keys/owner-dashboard-keys";
import { propertyQueries } from "./query-keys/property-keys";
import { rentRollKeys } from "./query-keys/rent-roll-keys";
import { unitQueries } from "./query-keys/unit-keys";
import {
	turnoverKeys,
	turnoverMutations,
} from "./query-keys/unit-turnover-keys";

/** Starting and finishing change the unit's status. */
function unitStatusReaders(leaseId: string) {
	return [
		turnoverKeys.forLease(leaseId),
		unitQueries.all(),
		propertyQueries.lists(),
		leaseQueries.lists(),
		ownerDashboardKeys.all,
		rentRollKeys.all,
	];
}

export function useStartTurnoverMutation(leaseId: string) {
	const queryClient = useQueryClient();
	return useMutation({
		...turnoverMutations.start(),
		...createMutationCallbacks(queryClient, {
			invalidate: unitStatusReaders(leaseId),
			errorContext: "Start turnover",
		}),
	});
}

export function useFinishTurnoverMutation(leaseId: string) {
	const queryClient = useQueryClient();
	return useMutation({
		...turnoverMutations.finish(),
		...createMutationCallbacks(queryClient, {
			invalidate: unitStatusReaders(leaseId),
			successMessage: "Unit marked ready",
			errorContext: "Mark unit ready",
		}),
	});
}

export function useAddRepairsMutation(leaseId: string) {
	const queryClient = useQueryClient();
	return useMutation({
		...turnoverMutations.addRepairs(),
		...createMutationCallbacks(queryClient, {
			invalidate: [
				turnoverKeys.forLease(leaseId),
				maintenanceQueries.lists(),
				maintenanceQueries.stats().queryKey,
				ownerDashboardKeys.all,
			],
			successMessage: "Repairs added to Maintenance",
			errorContext: "Add repairs",
		}),
	});
}
