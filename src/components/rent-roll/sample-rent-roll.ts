/**
 * The sample rent roll a new owner can look at before adding anything: a
 * made-up portfolio for last month, as of its 20th, so days late and balances
 * always read as they would on a real roll. Nothing here is saved.
 *
 * The real roll's figures come summed from SQL; with no database behind the
 * sample, its subtotals and totals are summed from its own rows.
 */
import type {
	RentRoll,
	RentRollProperty,
	RentRollRow,
	RentRollSubtotal,
} from "#hooks/api/query-keys/rent-roll-keys";
import { shiftRentRollMonth } from "./rent-roll-month";

interface SampleUnit {
	unit: string;
	/** Absent for a vacant unit. */
	tenant?: string;
	rent?: number;
	received?: number;
	earlier?: number;
}

const SAMPLE_PROPERTIES: ReadonlyArray<{
	name: string;
	address: string;
	units: readonly SampleUnit[];
}> = [
	{
		name: "Maple Court",
		address: "12 Maple Court",
		units: [
			{ unit: "1", tenant: "Ana Diaz", rent: 1450, received: 1450 },
			{ unit: "2", tenant: "Marcus Lee", rent: 1450, received: 0 },
			{ unit: "3", tenant: "Priya Shah", rent: 1500, received: 900 },
			{ unit: "4" },
		],
	},
	{
		name: "Oak Street House",
		address: "48 Oak Street",
		units: [
			{ unit: "Main House", tenant: "Ben Carter", rent: 2100, received: 2100 },
		],
	},
	{
		name: "Pine Duplex",
		address: "7 Pine Avenue",
		units: [
			{ unit: "A", tenant: "Grace Kim", rent: 1275, received: 1275 },
			{
				unit: "B",
				tenant: "Tom Walsh",
				rent: 1275,
				received: 1275,
				earlier: 150,
			},
		],
	},
];

/** The sample's rent is due on the 1st, and it is read on the 20th. */
const AS_OF_DAY = 20;

function sampleRow(
	{ unit, tenant, rent = 0, received = 0, earlier = 0 }: SampleUnit,
	id: string,
	monthLength: number,
): RentRollRow {
	if (tenant === undefined) {
		return {
			kind: "vacant",
			unitId: id,
			unitNumber: unit,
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
		};
	}
	const monthBalance = rent - received;
	const sinceDue = AS_OF_DAY - 1;
	return {
		kind: "lease",
		unitId: id,
		unitNumber: unit,
		leaseId: id,
		leaseStatus: "active",
		tenantName: tenant,
		rentAmount: rent,
		tracked: true,
		charged: rent,
		received,
		monthBalance,
		earlierBalance: earlier,
		totalOwed: monthBalance + earlier,
		hasMonthCharge: true,
		// From the oldest balance still owed: an earlier balance is from the month before.
		daysLate:
			earlier > 0 ? sinceDue + monthLength : monthBalance > 0 ? sinceDue : null,
	};
}

function sumRows(rows: readonly RentRollRow[]): RentRollSubtotal {
	const leases = rows.filter((row) => row.kind === "lease");
	const sum = (
		figure:
			| "charged"
			| "received"
			| "monthBalance"
			| "earlierBalance"
			| "totalOwed",
	) => leases.reduce((total, row) => total + (row[figure] ?? 0), 0);
	return {
		trackedLeases: leases.length,
		untrackedLeases: 0,
		charged: sum("charged"),
		received: sum("received"),
		monthBalance: sum("monthBalance"),
		earlierBalance: sum("earlierBalance"),
		totalOwed: sum("totalOwed"),
	};
}

/** The sample roll for the month before the owner's `today` (`YYYY-MM-DD`). */
export function sampleRentRoll(today: string): RentRoll {
	const month = shiftRentRollMonth(today.slice(0, 7), -1);
	const [year = 0, monthNumber = 1] = month.split("-").map(Number);
	const previousMonthLength = new Date(year, monthNumber - 1, 0).getDate();
	const properties = SAMPLE_PROPERTIES.map(
		({ name, address, units }): RentRollProperty => {
			const rows = units.map((unit) =>
				sampleRow(unit, `sample-${name}-${unit.unit}`, previousMonthLength),
			);
			return {
				propertyId: `sample-${name}`,
				propertyName: name,
				addressLine1: address,
				unitCount: rows.length,
				subtotal: sumRows(rows),
				rows,
			};
		},
	);
	const rows = properties.flatMap((property) => property.rows);
	return {
		month: `${month}-01`,
		today: `${month}-${AS_OF_DAY}`,
		earliestMonth: `${month}-01`,
		totals: {
			...sumRows(rows),
			lateLeases: rows.filter((row) => row.daysLate !== null).length,
			vacantUnits: rows.filter((row) => row.kind === "vacant").length,
			units: rows.length,
			properties: properties.length,
		},
		properties,
	};
}
