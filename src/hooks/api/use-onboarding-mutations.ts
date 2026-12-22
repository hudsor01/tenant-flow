"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { createMutationCallbacks } from "#hooks/create-mutation-callbacks";
import { leaseQueries } from "./query-keys/lease-keys";
import {
	type OnboardingTenancyInput,
	type OnboardingTenancyResult,
	onboardingMutations,
} from "./query-keys/onboarding-mutation-options";
import { propertyQueries } from "./query-keys/property-keys";
import { tenantQueries } from "./query-keys/tenant-keys";
import { unitQueries } from "./query-keys/unit-keys";
import { ledgerFanout } from "./use-rent-ledger";

/** Says what still needs doing; the wizard's last step says what was added. */
function reportTenancy({ tracked, paid }: OnboardingTenancyResult): void {
	if (!tracked) {
		toast.warning("Tenant and lease added, but rent tracking didn't start", {
			description: "Start it from the Rent Roll page.",
		});
	} else if (paid === false) {
		toast.warning("Tenant and lease added, but the payment wasn't recorded", {
			description: "Record it from the Rent Roll page.",
		});
	}
}

/** The setup wizard's tenant, lease and ledger, saved as one step. */
export function useRecordTenancyMutation() {
	const queryClient = useQueryClient();
	return useMutation({
		...onboardingMutations.recordTenancy(),
		...createMutationCallbacks<OnboardingTenancyResult, OnboardingTenancyInput>(
			queryClient,
			{
				invalidate: [
					...ledgerFanout(),
					tenantQueries.all(),
					leaseQueries.all(),
					// The lease sets its unit occupied.
					unitQueries.all(),
					propertyQueries.lists(),
				],
				onSuccessExtra: reportTenancy,
				errorContext: "Add tenant and lease",
			},
		),
	});
}
