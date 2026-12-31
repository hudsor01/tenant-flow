"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { createMutationCallbacks } from "#hooks/create-mutation-callbacks";
import { leaseQueries } from "./query-keys/lease-keys";
import {
	type ImportedCounts,
	type PortfolioImportInput,
	portfolioImportMutations,
} from "./query-keys/portfolio-import-keys";
import { propertyQueries } from "./query-keys/property-keys";
import { tenantQueries } from "./query-keys/tenant-keys";
import { unitQueries } from "./query-keys/unit-keys";
import { ledgerFanout } from "./use-rent-ledger";

/** Saves the previewed spreadsheet. The page itself says what was added. */
export function useImportPortfolioMutation() {
	const queryClient = useQueryClient();
	return useMutation({
		...portfolioImportMutations.save(),
		...createMutationCallbacks<ImportedCounts, PortfolioImportInput>(
			queryClient,
			{
				invalidate: [
					...ledgerFanout(),
					propertyQueries.all(),
					unitQueries.all(),
					tenantQueries.all(),
					leaseQueries.all(),
				],
				errorContext: "Import spreadsheet",
			},
		),
	});
}
