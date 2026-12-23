/**
 * The setup wizard's last write: a tenant who already lives in the unit, their
 * active lease, and its rent ledger, in one step.
 *
 * Each part is the write the rest of the app uses for it: the tenant record,
 * the CSV import's `bulk_import_create_lease` (the one path that records a
 * lease already in effect), `start_lease_ledger`, and one receipt per open
 * charge when the owner says this month is paid.
 *
 * WHAT CAN FAIL: a tenant or lease that is not saved throws, and `progress`
 * keeps the tenant already made, so trying again never makes a second one.
 * Once the lease is saved the step is done: a ledger or a receipt that fails
 * comes back as a false flag, because repeating the step would add the lease
 * twice.
 *
 * MONEY (D-00): dollars.
 */

import { mutationOptions } from "@tanstack/react-query";
import { createLogger } from "#lib/frontend-logger";
import { settleMonth } from "#lib/ledger/month-receipts";
import { handlePostgrestError } from "#lib/postgrest-error-handler";
import { createClient } from "#lib/supabase/client";
import type { Database } from "#types/supabase";
import { mutationKeys } from "../mutation-keys";
import { fetchLedgerEntries } from "./rent-ledger-keys";
import { recordReceipt, startTracking } from "./rent-ledger-mutation-options";
import { createTenant, updateTenant } from "./tenant-mutation-options";

const logger = createLogger({ component: "OnboardingTenancy" });

/** No end date. */
const MONTH_TO_MONTH: string | null = null;

/** The lease wizard's default grace period. */
const GRACE_PERIOD_DAYS = 3;

export interface OnboardingTenancyInput {
	unitId: string;
	tenant: { firstName: string; lastName: string; email: string | null };
	/** `YYYY-MM-DD`, today or earlier: the tenant has moved in. */
	startDate: string;
	rentAmount: number;
	paymentDay: number;
	/** The owner's local day, `YYYY-MM-DD`. */
	today: string;
	/** This month's rent, when the owner has received it. */
	payment: { receivedDate: string; method: string } | null;
	/** Kept by the caller across tries of the same step. */
	progress: { tenantId?: string };
}

export interface OnboardingTenancyResult {
	leaseId: string;
	/** Whether the lease's rent ledger started. */
	tracked: boolean;
	/** Whether this month's rent was recorded as received; null when not asked. */
	paid: boolean | null;
}

/**
 * The day the ledger starts: the first of this month, so this month's rent is
 * on it, or the lease's own start when that is later.
 */
function trackingStartDate(startDate: string, today: string): string {
	const monthStart = `${today.slice(0, 7)}-01`;
	return startDate > monthStart ? startDate : monthStart;
}

/**
 * This month's rent due date when the ledger will charge the month, or null
 * when the lease began after it (`generate_lease_rent_charges`' own rule).
 */
export function monthRentDueDate(
	startDate: string,
	paymentDay: number,
	today: string,
): string | null {
	const [year = 0, month = 1] = today.split("-").map(Number);
	const lastDay = new Date(year, month, 0).getDate();
	const day = String(Math.min(paymentDay, lastDay)).padStart(2, "0");
	const due = `${today.slice(0, 7)}-${day}`;
	return due >= startDate ? due : null;
}

/** Runs a step after the lease is saved: a failure is logged, not thrown. */
async function attempt(
	step: string,
	run: () => Promise<boolean>,
): Promise<boolean> {
	try {
		return await run();
	} catch (error) {
		logger.error("Setup saved the lease but a later step failed", {
			step,
			error: error instanceof Error ? error.message : String(error),
		});
		return false;
	}
}

async function createActiveLease(
	input: OnboardingTenancyInput,
	tenantId: string,
): Promise<string> {
	const args: Database["public"]["Functions"]["bulk_import_create_lease"]["Args"] =
		{
			p_unit_id: input.unitId,
			p_primary_tenant_id: tenantId,
			p_start_date: input.startDate,
			// Null is month-to-month, which the RPC takes; the generator types every
			// function argument as non-null (as in the lease import).
			p_end_date: MONTH_TO_MONTH as string,
			p_rent_amount: input.rentAmount,
			p_security_deposit: 0,
			p_payment_day: input.paymentDay,
			p_lease_status: "active",
			p_grace_period_days: GRACE_PERIOD_DAYS,
		};
	const { data, error } = await createClient().rpc(
		"bulk_import_create_lease",
		args,
	);
	if (error) handlePostgrestError(error, "leases");
	return data;
}

export const onboardingMutations = {
	recordTenancy: () =>
		mutationOptions<OnboardingTenancyResult, Error, OnboardingTenancyInput>({
			mutationKey: mutationKeys.onboarding.recordTenancy,
			mutationFn: async (input) => {
				const { tenant, progress, today, payment } = input;
				const details = {
					first_name: tenant.firstName,
					last_name: tenant.lastName,
					name: `${tenant.firstName} ${tenant.lastName}`,
					email: tenant.email,
				};
				if (progress.tenantId) {
					// An earlier try saved the tenant; the owner may have corrected them.
					await updateTenant({
						id: progress.tenantId,
						data: details,
					});
				} else {
					const created = await createTenant(details);
					progress.tenantId = created.id;
				}
				const leaseId = await createActiveLease(input, progress.tenantId);

				const tracked = await attempt("ledger", async () => {
					await startTracking({
						leaseId,
						startDate: trackingStartDate(input.startDate, today),
						openingBalance: 0,
					});
					return true;
				});
				if (!payment) return { leaseId, tracked, paid: null };

				const paid =
					tracked &&
					(await attempt("receipt", async () => {
						const { receipts } = settleMonth(
							await fetchLedgerEntries(leaseId),
							today.slice(0, 7),
						);
						for (const { chargeId, amount } of receipts) {
							await recordReceipt({ leaseId, chargeId, amount, ...payment });
						}
						return receipts.length > 0;
					}));
				return { leaseId, tracked, paid };
			},
		}),
};
