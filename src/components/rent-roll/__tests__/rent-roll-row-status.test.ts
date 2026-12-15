/**
 * The rent roll's row status vocabulary (66.5 UI-08, D-03, D-04): one pure
 * derivation the table cell, the narrow-width line 2, the CSV and the PDF all
 * read, so no two surfaces can disagree about a row.
 */
import { describe, expect, it } from "vitest";
import type { RentRollRow } from "#hooks/api/query-keys/rent-roll-keys";
import {
	deriveRentRollRowStatus,
	RENT_ROLL_STATUS_LABELS,
} from "../rent-roll-row-status";

function leaseRow(overrides: Partial<RentRollRow> = {}): RentRollRow {
	return {
		kind: "lease",
		unitId: "2b3c4d5e-0000-4000-8000-000000000001",
		unitNumber: "1",
		leaseId: "3c4d5e6f-0000-4000-8000-000000000001",
		leaseStatus: "active",
		tenantName: "Ana Diaz",
		rentAmount: 1500,
		tracked: true,
		charged: 1500,
		received: 0,
		monthBalance: 1500,
		earlierBalance: 0,
		totalOwed: 1500,
		hasMonthCharge: true,
		daysLate: null,
		...overrides,
	};
}

const UNTRACKED_FIGURES = {
	tracked: false,
	charged: null,
	received: null,
	monthBalance: null,
	earlierBalance: null,
	totalOwed: null,
	hasMonthCharge: null,
} as const;

describe("deriveRentRollRowStatus (UI-08)", () => {
	it("reads a vacant unit as vacant", () => {
		expect(
			deriveRentRollRowStatus(
				leaseRow({
					kind: "vacant",
					leaseId: null,
					leaseStatus: null,
					tenantName: null,
					rentAmount: null,
					...UNTRACKED_FIGURES,
					tracked: null,
				}),
			),
		).toEqual({ kind: "vacant" });
	});

	it("reads an untracked lease as not tracked, even with a days-late value", () => {
		expect(
			deriveRentRollRowStatus(leaseRow({ ...UNTRACKED_FIGURES, daysLate: 9 })),
		).toEqual({ kind: "not_tracked" });
	});

	it("reads a lease with days late as late, carrying the days", () => {
		expect(deriveRentRollRowStatus(leaseRow({ daysLate: 3 }))).toEqual({
			kind: "late",
			daysLate: 3,
		});
	});

	it("reads a month with a charge and under half a cent owed as paid", () => {
		expect(
			deriveRentRollRowStatus(
				leaseRow({ received: 1500, totalOwed: 0.004, monthBalance: 0 }),
			),
		).toEqual({ kind: "paid" });
	});

	it("never reads a month with no charge as paid, even with nothing owed", () => {
		expect(
			deriveRentRollRowStatus(
				leaseRow({
					hasMonthCharge: false,
					charged: 0,
					monthBalance: 0,
					totalOwed: 0,
				}),
			),
		).toEqual({ kind: "not_late" });
	});

	it("reads an owed balance that is not late as not late", () => {
		expect(
			deriveRentRollRowStatus(leaseRow({ totalOwed: 50, daysLate: null })),
		).toEqual({ kind: "not_late" });
	});

	it("labels every status in the UI-SPEC's words", () => {
		expect(RENT_ROLL_STATUS_LABELS).toEqual({
			late: "Late",
			paid: "Paid",
			not_late: "Not late",
			not_tracked: "Not tracked",
			vacant: "Vacant",
		});
	});
});
