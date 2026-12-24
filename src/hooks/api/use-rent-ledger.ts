"use client";

/**
 * Rent-ledger hooks (LEDGER-02/03/04/05/06) — the only surface the ledger UI
 * touches. Query keys, typed RPC mappers, and mutation options live in
 * `query-keys/rent-ledger-keys.ts` and `query-keys/rent-ledger-mutation-options.ts`;
 * these are thin wrappers over those factories. The rent roll's two bulk
 * writes live in `query-keys/rent-ledger-bulk-mutation-options.ts`.
 *
 * INVALIDATION FANOUT (`ledgerFanout`): every mutation invalidates each query
 * that reads the rent ledger, so a recorded payment never leaves a stale
 * figure behind for a query's staleTime:
 *   - `rentLedgerKeys.forLease(id)`: the summary + entry stream for the lease
 *     being edited;
 *   - `ownerDashboardKeys.all`: the collection-rate KPI and the revenue
 *     scheduled/collected split;
 *   - `financialKeys.all`: the income statement, cash flow and balance sheet
 *     (get_billing_insights) and the tax documents' rent received, whose key
 *     shares the `financials` root;
 *   - `reportKeys.all`: the year-end summary's rent received and the property
 *     report's (fetchRentReceivedInYear, get_property_performance_analytics);
 *   - `analyticsQueries.all()`: the payment summary, the lease profitability,
 *     the financial page's Collected and the property performance page;
 *   - `propertyQueries.performances()`: each property's Performance card;
 *   - `rentRollKeys.all`: the monthly rent roll's figures and days late
 *     (get_rent_roll), every month and day.
 *
 * APPEND-ONLY (D-06): nothing here does an optimistic edit or rollback. A ledger
 * write only ever APPENDS a row, and a correction appends an offsetting row, so
 * there is no prior value to restore. The single success toast is fired by
 * `createMutationCallbacks` — dialogs must not toast again.
 */

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { createMutationCallbacks } from "#hooks/create-mutation-callbacks";
import { useLocalToday } from "#hooks/use-local-today";
import { formatCount } from "#lib/formatters/count";
import { depositKeys } from "./query-keys/deposit-keys";
import { financialKeys } from "./query-keys/financial-keys";
import { leaseQueries } from "./query-keys/lease-keys";
import { ownerDashboardKeys } from "./query-keys/owner-dashboard-keys";
import { propertyQueries } from "./query-keys/property-keys";
import {
	type BulkLedgerResult,
	type MarkMonthPaidInput,
	rentLedgerBulkMutations,
	type StartTrackingBulkInput,
} from "./query-keys/rent-ledger-bulk-mutation-options";
import {
	rentLedgerKeys,
	rentLedgerQueries,
} from "./query-keys/rent-ledger-keys";
import { rentLedgerMutations } from "./query-keys/rent-ledger-mutation-options";
import { rentRollKeys } from "./query-keys/rent-roll-keys";
import { reportKeys } from "./query-keys/report-keys";
import { analyticsQueries } from "./use-analytics";

/** Every query a write to these leases' ledgers can change (INVALIDATION FANOUT). */
export function ledgerFanout(
	...leaseIds: readonly string[]
): ReadonlyArray<readonly unknown[]> {
	return [
		...leaseIds.map((leaseId) => rentLedgerKeys.forLease(leaseId)),
		ownerDashboardKeys.all,
		financialKeys.all,
		reportKeys.all,
		analyticsQueries.all(),
		propertyQueries.performances(),
		rentRollKeys.all,
	];
}

/** Derived balance-strip figures for one lease (dollars), as of the owner's day. */
export function useLedgerSummary(leaseId: string) {
	const today = useLocalToday();
	return useQuery(rentLedgerQueries.summary(leaseId, today));
}

/**
 * Chronological charge + receipt stream for one lease. The running balance and
 * the paid/partial/unpaid/late badges are derived from this by `ledger-math`
 * (55-03) at render time, not stored.
 */
export function useLedgerEntries(leaseId: string) {
	return useQuery(rentLedgerQueries.entries(leaseId));
}

export function useRecordReceiptMutation(leaseId: string) {
	const queryClient = useQueryClient();

	return useMutation({
		...rentLedgerMutations.recordReceipt(),
		...createMutationCallbacks(queryClient, {
			invalidate: ledgerFanout(leaseId),
			successMessage: "Payment recorded",
			errorContext: "Record payment",
		}),
	});
}

/** One toast with both counts; a run that left a lease out is a warning. */
function reportBulkRun(result: BulkLedgerResult, message: string): void {
	if (result.failed > 0) toast.warning(message);
	else toast.success(message);
}

/**
 * The rent roll's bulk Mark paid (fix list P3 UX-2): the single receipt's
 * write, one lease at a time, refreshing what it refreshes for every lease
 * asked for (one that failed may have changed in another tab). The run
 * resolves even when leases fail, so the counts are the report.
 */
export function useMarkMonthPaidBulkMutation() {
	const queryClient = useQueryClient();

	return useMutation({
		...rentLedgerBulkMutations.markMonthPaid(),
		...createMutationCallbacks<BulkLedgerResult, MarkMonthPaidInput>(
			queryClient,
			{
				invalidate: ({ leases }) =>
					ledgerFanout(...leases.map((lease) => lease.leaseId)),
				onSuccessExtra: (result) =>
					reportBulkRun(
						result,
						result.failed > 0
							? `${result.done} marked paid, ${result.failed} could not be`
							: `${result.done} marked paid`,
					),
				errorContext: "Mark leases as paid",
			},
		),
	});
}

export function useAddLineMutation(leaseId: string) {
	const queryClient = useQueryClient();

	return useMutation({
		...rentLedgerMutations.addLine(),
		...createMutationCallbacks(queryClient, {
			invalidate: ledgerFanout(leaseId),
			successMessage: "Line added",
			errorContext: "Add ledger line",
		}),
	});
}

export function useStartTrackingMutation(leaseId: string) {
	const queryClient = useQueryClient();

	return useMutation({
		...rentLedgerMutations.startTracking(),
		...createMutationCallbacks(queryClient, {
			// `start_lease_ledger` also writes `leases.ledger_start_date`, which is
			// what the ledger tab reads to decide between the empty state and the
			// ledger itself — without the lease keys here the tab would keep showing
			// "No rent ledger yet" until the lease cache went stale on its own.
			invalidate: [...ledgerFanout(leaseId), leaseQueries.all()],
			successMessage: "Rent tracking started",
			errorContext: "Start rent tracking",
		}),
	});
}

/**
 * The rent roll's bulk Start tracking (fix list P3 UX-3): the per-lease
 * dialog's RPC, one lease at a time, refreshing what it refreshes.
 */
export function useStartTrackingBulkMutation() {
	const queryClient = useQueryClient();

	return useMutation({
		...rentLedgerBulkMutations.startTracking(),
		...createMutationCallbacks<BulkLedgerResult, StartTrackingBulkInput>(
			queryClient,
			{
				invalidate: ({ leaseIds }) => [
					...ledgerFanout(...leaseIds),
					leaseQueries.all(),
				],
				onSuccessExtra: (result) => {
					const started = `Tracking started for ${formatCount(result.done, "lease")}`;
					reportBulkRun(
						result,
						result.failed > 0
							? `${started}, ${result.failed} could not be started`
							: started,
					);
				},
				errorContext: "Start rent tracking",
			},
		),
	});
}

export function useReverseEntryMutation(leaseId: string) {
	const queryClient = useQueryClient();

	return useMutation({
		...rentLedgerMutations.reverseEntry(),
		...createMutationCallbacks(queryClient, {
			// Reversing rent paid from the deposit reverses the deduction too.
			invalidate: [...ledgerFanout(leaseId), depositKeys.forLease(leaseId)],
			successMessage: "Entry reversed",
			errorContext: "Reverse entry",
		}),
	});
}
