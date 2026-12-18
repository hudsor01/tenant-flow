/**
 * The rent roll's row status vocabulary (66.5 UI-08): ONE derivation, read by
 * the table's Days late cell, its narrow-width line 2, the CSV and the PDF, so
 * no two surfaces can disagree about a row. No JSX and no icons here: the
 * exports import this file, and the badge map lives in the row component.
 *
 * - vacant: the unit has no lease this month (UI-07).
 * - not_tracked: the lease has no ledger for the month (D-04); a days-late
 *   value cannot make it late, since an untracked lease has no charge.
 * - late: SQL counted days late (D-03, D-28 decide the grace rule; never TS).
 * - paid: the month had a non-voided charge and Total owed is under half a
 *   cent (numeric(10,2) float dust, the ledger's CENT_TOLERANCE).
 * - not_late: tracked, nothing late, not paid (an owed balance before its due
 *   date reads as a dash, never a warning, per D-03).
 */
import type { RentRollRow } from "#hooks/api/query-keys/rent-roll-keys";

export type RentRollRowStatus =
	| { kind: "late"; daysLate: number }
	| { kind: "paid" }
	| { kind: "not_late" }
	| { kind: "not_tracked" }
	| { kind: "vacant" };

/** Half a cent: anything smaller is float dust on a numeric(10,2) balance. */
const CENT_TOLERANCE = 0.005;

export const RENT_ROLL_STATUS_LABELS = {
	late: "Late",
	paid: "Paid",
	not_late: "Not late",
	not_tracked: "Not tracked",
	vacant: "Vacant",
} as const;

/**
 * A lease row's tenant as the roll names it. The RPC sends null when the
 * lease has no primary tenant with a name; the roll then shows "Unnamed
 * tenant", the fallback the maintenance form and the late notice use.
 */
export function rentRollTenantName(row: RentRollRow): string {
	return row.tenantName?.trim() || "Unnamed tenant";
}

export function deriveRentRollRowStatus(row: RentRollRow): RentRollRowStatus {
	if (row.kind === "vacant") return { kind: "vacant" };
	if (row.tracked !== true) return { kind: "not_tracked" };
	if (row.daysLate !== null) return { kind: "late", daysLate: row.daysLate };
	if (
		row.hasMonthCharge === true &&
		row.totalOwed !== null &&
		row.totalOwed <= CENT_TOLERANCE
	) {
		return { kind: "paid" };
	}
	return { kind: "not_late" };
}
