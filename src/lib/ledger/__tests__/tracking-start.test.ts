/**
 * The start-tracking dialog's two questions, decided as start_lease_ledger
 * decides them (fix list P1-2 and P1-10;
 * 20261221180000_ledger_first_charge_and_tracking_month.sql).
 *
 * The case tables below are the ones the SQL was run against (stub tables,
 * December 2026): every row the database accepts is a row the helper offers,
 * and every 22023 refusal is a row the helper returns null (or false) for.
 */
import { describe, expect, it } from "vitest";
import {
	balanceCoversRent,
	isAllowedFirstMonthRent,
	type LedgerLeaseTerms,
	proratedFirstMonth,
	trackingMonthRent,
	unchargedFirstMonthStart,
} from "#lib/ledger/tracking-start";

function lease(fields: Partial<LedgerLeaseTerms> = {}): LedgerLeaseTerms {
	return {
		start_date: "2026-09-01",
		end_date: null,
		rent_amount: 1500,
		payment_day: 1,
		lease_status: "active",
		...fields,
	};
}

describe("trackingMonthRent (P1-10: the balance may hold the month's rent)", () => {
	it("offers the month's rent when it fell due before the tracking date (SQL F1)", () => {
		expect(trackingMonthRent(lease(), "2026-12-05")).toEqual({
			monthStart: "2026-12-01",
			dueDate: "2026-12-01",
			rentAmount: 1500,
		});
	});

	it.each<[string, Partial<LedgerLeaseTerms>, string]>([
		["the payment-day date is the tracking date (SQL F4)", {}, "2026-12-01"],
		[
			"the payment-day date is after the tracking date (SQL F5)",
			{ payment_day: 15 },
			"2026-12-05",
		],
		[
			"the payment-day date is before the lease start (SQL F6)",
			{ start_date: "2026-12-03" },
			"2026-12-05",
		],
		["the lease is a draft (SQL F9)", { lease_status: "draft" }, "2026-12-05"],
		[
			"the lease is pending signature",
			{ lease_status: "pending_signature" },
			"2026-12-05",
		],
		[
			"the lease ended before the month (SQL F10)",
			{ end_date: "2026-11-28", lease_status: "ended" },
			"2026-12-05",
		],
		["the tracking date is not a date", {}, "2026-13-05"],
	])("asks nothing when %s", (_label, fields, trackingDate) => {
		expect(trackingMonthRent(lease(fields), trackingDate)).toBeNull();
	});

	it.each(["ended", "expired", "terminated"])(
		"offers it on a lease that is %s, which the ledger still charges",
		(status) => {
			expect(
				trackingMonthRent(lease({ lease_status: status }), "2026-12-05"),
			).not.toBeNull();
		},
	);

	it("offers it when the lease ends later in the month", () => {
		expect(
			trackingMonthRent(lease({ end_date: "2026-12-01" }), "2026-12-05"),
		).not.toBeNull();
	});

	it("uses the month's last day for a payment day the month lacks", () => {
		// February 2027 has 28 days: rent due the 31st is due the 28th, which
		// is not before a tracking date of the 28th.
		expect(
			trackingMonthRent(lease({ payment_day: 31 }), "2027-02-28"),
		).toBeNull();
		expect(
			trackingMonthRent(lease({ payment_day: 30 }), "2027-03-31"),
		).toMatchObject({ dueDate: "2027-03-30" });
	});
});

describe("balanceCoversRent", () => {
	it.each([
		[2000, 1500, true],
		[1500, 1500, true], // SQL F3: an opening line of 0
		[1499.99, 1500, false], // SQL F7
		[0, 1500, false], // SQL F8
		[-200, 1500, false],
	])("a balance of %d against rent %d: %s", (balance, rent, covers) => {
		expect(balanceCoversRent(balance, rent)).toBe(covers);
	});
});

describe("proratedFirstMonth (P1-2: a start month the ledger never charges)", () => {
	it("offers Dec 18 to Dec 31 as 14 of 31 days (SQL P1)", () => {
		expect(
			proratedFirstMonth(
				lease({ start_date: "2026-12-18", rent_amount: 1450 }),
				"2026-12-18",
			),
		).toEqual({
			monthStart: "2026-12-01",
			dueDate: "2026-12-18",
			monthEnd: "2026-12-31",
			daysCharged: 14,
			daysInMonth: 31,
			suggestedAmount: 654.84,
		});
	});

	it("offers it when tracking starts earlier in the lease's start month (SQL P2)", () => {
		expect(
			proratedFirstMonth(lease({ start_date: "2026-12-18" }), "2026-12-02"),
		).toMatchObject({ daysCharged: 14, suggestedAmount: 677.42 });
	});

	it.each<[string, Partial<LedgerLeaseTerms>, string]>([
		[
			"the lease starts on its payment day (SQL P7)",
			{ start_date: "2026-12-01" },
			"2026-12-01",
		],
		[
			"the lease starts before its payment day (SQL P8)",
			{ start_date: "2026-12-10", payment_day: 15 },
			"2026-12-10",
		],
		[
			"tracking starts the month before the lease's start month (SQL P9)",
			{ start_date: "2026-12-18" },
			"2026-11-20",
		],
		[
			"tracking starts after the lease start (SQL P10)",
			{ start_date: "2026-12-18" },
			"2026-12-20",
		],
		[
			"the lease is a draft (SQL P11)",
			{ start_date: "2026-12-18", lease_status: "draft" },
			"2026-12-18",
		],
		[
			"the lease started in an earlier year's same month",
			{ start_date: "2025-12-18" },
			"2026-12-18",
		],
	])("offers nothing when %s", (_label, fields, trackingDate) => {
		expect(proratedFirstMonth(lease(fields), trackingDate)).toBeNull();
	});

	it("offers it when rent fell due after tracking began but before the lease did (SQL G8, P12)", () => {
		// Due the 10th, tracked from the 2nd, lease starts the 18th: the lease
		// start, not the tracking date, is what leaves the month uncharged.
		expect(
			proratedFirstMonth(
				lease({ start_date: "2026-12-18", payment_day: 10 }),
				"2026-12-02",
			),
		).toMatchObject({ dueDate: "2026-12-18", daysCharged: 14 });
	});

	it("counts a February start in a 28-day month", () => {
		expect(
			proratedFirstMonth(lease({ start_date: "2027-02-15" }), "2027-02-15"),
		).toMatchObject({
			monthEnd: "2027-02-28",
			daysCharged: 14,
			daysInMonth: 28,
			suggestedAmount: 750,
		});
	});

	it("never offers both questions for one lease and tracking date", () => {
		const days = Array.from(
			{ length: 31 },
			(_, i) => `2026-12-${String(i + 1).padStart(2, "0")}`,
		);
		for (const start_date of days) {
			for (const payment_day of [1, 10, 18, 31]) {
				for (const trackingDate of days) {
					const terms = lease({ start_date, payment_day });
					expect(
						trackingMonthRent(terms, trackingDate) !== null &&
							proratedFirstMonth(terms, trackingDate) !== null,
					).toBe(false);
				}
			}
		}
	});
});

describe("unchargedFirstMonthStart (the dialog's note)", () => {
	it("names the start month whenever the lease starts after its payment-day date, on or after the tracking date", () => {
		const terms = lease({ start_date: "2026-12-18" });
		expect(unchargedFirstMonthStart(terms, "2026-12-18")).toBe("2026-12-01");
		// A month earlier: no prorated charge can be added yet, the note still shows.
		expect(unchargedFirstMonthStart(terms, "2026-11-20")).toBe("2026-12-01");
		expect(proratedFirstMonth(terms, "2026-11-20")).toBeNull();
	});

	it.each<[string, Partial<LedgerLeaseTerms>, string]>([
		[
			"the month is charged in full",
			{ start_date: "2026-12-01" },
			"2026-12-01",
		],
		[
			"the lease began before the tracking date",
			{ start_date: "2026-12-18" },
			"2026-12-19",
		],
	])("is null when %s", (_label, fields, trackingDate) => {
		expect(unchargedFirstMonthStart(lease(fields), trackingDate)).toBeNull();
	});
});

describe("isAllowedFirstMonthRent", () => {
	it.each([
		[654.84, 1450, true],
		[1450, 1450, true], // SQL P2: the full rent
		[0.01, 1450, true],
		[0, 1450, false], // SQL P3
		[-5, 1450, false], // SQL P4
		[1450.01, 1450, false], // SQL P5
		[0.004, 1450, false], // SQL P6: rounds to $0.00
	])("%d against rent %d: %s", (amount, rent, allowed) => {
		expect(isAllowedFirstMonthRent(amount, rent)).toBe(allowed);
	});
});
