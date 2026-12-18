/**
 * One month's roll as the mapper returns it, shared by the rent roll tests.
 *
 * Maple Court holds every row kind: a tracked late lease, a vacant unit and an
 * untracked lease. Its subtotal and the roll's totals DELIBERATELY differ from
 * the sum of the rows (Total owed 9999.99 and 8888.88 against a row sum of
 * 1700), so a builder or a cell that recomputed a total in TS would print a
 * different figure than the one SQL sent (Pitfall 3, T-66.5-73). Oak Row holds
 * one untracked lease only, so it has no subtotal row.
 */
import type {
	RentRoll,
	RentRollProperty,
	RentRollRow,
	RentRollSubtotal,
} from "#hooks/api/query-keys/rent-roll-keys";

export const LATE_LEASE_ID = "3c4d5e6f-0000-4000-8000-000000000001";
export const UNTRACKED_LEASE_ID = "3c4d5e6f-0000-4000-8000-000000000003";
export const OAK_LEASE_ID = "3c4d5e6f-0000-4000-8000-000000000004";
export const FORMULA_TENANT = '=HYPERLINK("x")';

export function trackedRow(overrides: Partial<RentRollRow> = {}): RentRollRow {
	return {
		kind: "lease",
		unitId: "2b3c4d5e-0000-4000-8000-000000000001",
		unitNumber: "1",
		leaseId: LATE_LEASE_ID,
		leaseStatus: "active",
		tenantName: "Ana Diaz",
		rentAmount: 1500,
		tracked: true,
		charged: 1500,
		received: 0,
		monthBalance: 1500,
		earlierBalance: 200,
		totalOwed: 1700,
		hasMonthCharge: true,
		daysLate: 3,
		...overrides,
	};
}

export function vacantRow(overrides: Partial<RentRollRow> = {}): RentRollRow {
	return {
		kind: "vacant",
		unitId: "2b3c4d5e-0000-4000-8000-000000000002",
		unitNumber: "2",
		leaseId: null,
		leaseStatus: null,
		tenantName: null,
		rentAmount: null,
		tracked: null,
		charged: null,
		received: null,
		monthBalance: null,
		earlierBalance: null,
		totalOwed: null,
		hasMonthCharge: null,
		daysLate: null,
		...overrides,
	};
}

export function untrackedRow(
	overrides: Partial<RentRollRow> = {},
): RentRollRow {
	return {
		kind: "lease",
		unitId: "2b3c4d5e-0000-4000-8000-000000000003",
		unitNumber: "3",
		leaseId: UNTRACKED_LEASE_ID,
		leaseStatus: "active",
		tenantName: FORMULA_TENANT,
		rentAmount: 1200,
		tracked: false,
		charged: null,
		received: null,
		monthBalance: null,
		earlierBalance: null,
		totalOwed: null,
		hasMonthCharge: null,
		daysLate: null,
		...overrides,
	};
}

const NO_TRACKED_SUBTOTAL: RentRollSubtotal = {
	trackedLeases: 0,
	untrackedLeases: 1,
	charged: null,
	received: null,
	monthBalance: null,
	earlierBalance: null,
	totalOwed: null,
};

export const MAPLE_COURT: RentRollProperty = {
	propertyId: "1a2b3c4d-0000-4000-8000-000000000001",
	propertyName: "Maple Court",
	addressLine1: "1 Maple Court",
	unitCount: 3,
	subtotal: {
		trackedLeases: 1,
		untrackedLeases: 1,
		charged: 1500,
		received: 0,
		monthBalance: 1500,
		earlierBalance: 200,
		totalOwed: 9999.99,
	},
	rows: [trackedRow(), vacantRow(), untrackedRow()],
};

export const OAK_ROW: RentRollProperty = {
	propertyId: "1a2b3c4d-0000-4000-8000-000000000002",
	propertyName: "Oak Row",
	addressLine1: null,
	unitCount: 1,
	subtotal: NO_TRACKED_SUBTOTAL,
	rows: [
		untrackedRow({
			unitId: "2b3c4d5e-0000-4000-8000-000000000004",
			unitNumber: "Main House",
			leaseId: OAK_LEASE_ID,
			tenantName: "Ben Ode",
			rentAmount: 950,
		}),
	],
};

export function rentRollFixture(overrides: Partial<RentRoll> = {}): RentRoll {
	return {
		month: "2026-12-01",
		today: "2026-12-14",
		earliestMonth: "2026-10-01",
		totals: {
			lateLeases: 1,
			trackedLeases: 1,
			untrackedLeases: 2,
			vacantUnits: 1,
			units: 4,
			properties: 2,
			charged: 1500,
			received: 0,
			monthBalance: 1500,
			earlierBalance: 200,
			totalOwed: 8888.88,
		},
		properties: [MAPLE_COURT, OAK_ROW],
		...overrides,
	};
}

/** A roll with no tracked lease anywhere: every aggregate figure is null. */
export function untrackedOnlyRoll(): RentRoll {
	return rentRollFixture({
		earliestMonth: null,
		totals: {
			lateLeases: 0,
			trackedLeases: 0,
			untrackedLeases: 1,
			vacantUnits: 0,
			units: 1,
			properties: 1,
			charged: null,
			received: null,
			monthBalance: null,
			earlierBalance: null,
			totalOwed: null,
		},
		properties: [OAK_ROW],
	});
}
