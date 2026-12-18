/**
 * The late notice's data assembly (66.5-21; D-16, D-27, D-31, UI-17): the one
 * `LateNoticeData` the dialog's preview and `buildLateNoticeHtml` both read.
 *
 * Load-bearing (D-31): the notice lists only lines due on or before the
 * owner's today, and its total is the sum of their unpaid amounts. On a
 * ledger with nothing due after today that equals the roll's current-month
 * Total owed; a charge due later in the month is in the roll's figure and
 * not on the notice, so the two differ by exactly its unpaid amount.
 *
 * `rentIsLate` (66.5 review cycle 5) is true only when a non-voided rent
 * charge is past its late_after on the owner's today: a late fee or an
 * owner-added charge alone, or rent still inside its grace period, never
 * names the notice late rent.
 */

import { describe, expect, it } from "vitest";
import type { LedgerEntryRow } from "#hooks/api/query-keys/rent-ledger-keys";
import { buildLateNoticeData, type LateNoticeLease } from "../late-notice-data";

const TODAY = "2026-12-14";

function charge(
	id: string,
	type: string,
	amount: number,
	dueDate: string | null,
	receiptsSum: number,
	extra: Partial<LedgerEntryRow> = {},
): LedgerEntryRow {
	return {
		id,
		kind: "charge",
		type,
		amount,
		entryDate: dueDate ?? "2026-12-01",
		dueDate,
		lateAfter: dueDate,
		description: null,
		method: null,
		reversesId: null,
		chargeId: null,
		receiptsSum,
		createdAt: null,
		...extra,
	};
}

function receipt(id: string, amount: number, chargeId: string): LedgerEntryRow {
	return {
		id,
		kind: "receipt",
		type: "receipt",
		amount,
		entryDate: "2026-12-05",
		dueDate: null,
		lateAfter: null,
		description: null,
		method: "check",
		reversesId: null,
		chargeId,
		receiptsSum: 0,
		createdAt: null,
	};
}

/**
 * Dec 2026, today the 14th:
 *   opening 300 (100 paid)     -> 200 unpaid, earlier balance
 *   Nov rent 1500 (paid)       -> 0
 *   Dec rent 1500 (500 paid)   -> 1000
 *   credit -60 due Dec 2       -> -60
 *   late fee 50 due Dec 6      -> 50
 *   other charge 75 due Dec 3, reversed (the pair is voided) -> 0
 * Notice total 200 + 1000 - 60 + 50 = 1190.
 * Roll, December (get_rent_roll): Charged 1500 - 60 + 50 = 1490, Received
 * 500, Earlier balance 200 + 0 = 200, Total owed 1490 - 500 + 200 = 1190.
 */
const BASE_ENTRIES: readonly LedgerEntryRow[] = [
	charge("opening", "opening", 300, "2026-10-31", 100),
	charge("rent-nov", "rent", 1500, "2026-11-01", 1500),
	receipt("r-nov", 1500, "rent-nov"),
	charge("rent-dec", "rent", 1500, "2026-12-01", 500, {
		description: "December rent",
	}),
	receipt("r-dec", 500, "rent-dec"),
	charge("credit", "credit", -60, "2026-12-02", 0),
	charge("voided", "manual_charge", 75, "2026-12-03", 0),
	charge("voided-rev", "manual_charge", -75, "2026-12-03", 0, {
		reversesId: "voided",
	}),
	charge("fee", "late_fee", 50, "2026-12-06", 0),
];

/** The roll's December Total owed for BASE_ENTRIES, computed by hand above. */
const ROLL_TOTAL_OWED_BASE = 1190;

/** The same ledger plus a 40.00 manual charge due Dec 20, unpaid. */
const LATER_ENTRIES: readonly LedgerEntryRow[] = [
	...BASE_ENTRIES,
	charge("later", "manual_charge", 40, "2026-12-20", 0, {
		description: "Key replacement",
	}),
];

/** Roll December Total owed: Charged 1490 + 40 = 1530, so 1530 - 500 + 200. */
const ROLL_TOTAL_OWED_LATER = 1230;

const LEASE: LateNoticeLease = {
	late_fee_amount: 50,
	grace_period_days: 3,
	tenant: {
		id: "t1",
		name: "Ada Lane",
		first_name: "Ada",
		last_name: "Lane",
		email: "ada@example.com",
	},
	unit: {
		id: "u1",
		unit_number: "4B",
		bedrooms: 2,
		bathrooms: 1,
		square_feet: 800,
		property_id: "p1",
		property: {
			name: "Maple Court",
			address_line1: "12 Maple St",
			city: "Springfield",
			state: "IL",
		},
	},
};

const PROFILE = { full_name: "Rita Owner", email: "rita@example.com" };

function build(
	entries: readonly LedgerEntryRow[],
	overrides: Partial<Parameters<typeof buildLateNoticeData>[0]> = {},
) {
	return buildLateNoticeData({
		lease: LEASE,
		entries,
		profile: PROFILE,
		today: TODAY,
		note: "",
		...overrides,
	});
}

describe("buildLateNoticeData lines", () => {
	it("lists the unpaid lines due by today, oldest first, with credits negative", () => {
		expect(build(BASE_ENTRIES).lines).toEqual([
			{
				description: "Opening balance",
				dueDate: "2026-10-31",
				amount: 300,
				unpaid: 200,
			},
			{
				description: "December rent",
				dueDate: "2026-12-01",
				amount: 1500,
				unpaid: 1000,
			},
			{
				description: "Credit",
				dueDate: "2026-12-02",
				amount: -60,
				unpaid: -60,
			},
			{
				description: "Late fee",
				dueDate: "2026-12-06",
				amount: 50,
				unpaid: 50,
			},
		]);
	});

	it("drops paid lines, receipts and both halves of a reversed pair", () => {
		const descriptions = build(BASE_ENTRIES).lines.map((l) => l.dueDate);
		expect(descriptions).not.toContain("2026-11-01");
		expect(descriptions).not.toContain("2026-12-03");
		expect(build(BASE_ENTRIES).lines).toHaveLength(4);
	});

	it("dates a charge with no due date by its entry date", () => {
		const data = build([
			charge("x", "manual_charge", 25, null, 0, { entryDate: "2026-12-10" }),
		]);
		expect(data.lines).toEqual([
			{
				description: "Other charge",
				dueDate: "2026-12-10",
				amount: 25,
				unpaid: 25,
			},
		]);
	});

	it("lists a charge due today and not one due tomorrow", () => {
		const data = build([
			charge("today", "manual_charge", 10, "2026-12-14", 0),
			charge("tomorrow", "manual_charge", 20, "2026-12-15", 0),
		]);
		expect(data.lines.map((l) => l.dueDate)).toEqual(["2026-12-14"]);
		expect(data.totalOwed).toBe(10);
	});
});

describe("buildLateNoticeData total (D-31)", () => {
	it("equals the roll's current-month Total owed when nothing is due after today", () => {
		expect(build(BASE_ENTRIES).totalOwed).toBe(ROLL_TOTAL_OWED_BASE);
	});

	it("leaves a charge due later this month off, and differs from the roll by its unpaid amount", () => {
		const data = build(LATER_ENTRIES);
		expect(data.lines.map((l) => l.description)).not.toContain(
			"Key replacement",
		);
		expect(data.totalOwed).toBe(build(BASE_ENTRIES).totalOwed);
		expect(Number((ROLL_TOTAL_OWED_LATER - data.totalOwed).toFixed(2))).toBe(
			40,
		);
	});

	it("is the sum of the listed lines' unpaid amounts, at the ledger's scale", () => {
		const data = build([
			charge("a", "manual_charge", 0.1, "2026-12-01", 0),
			charge("b", "manual_charge", 0.2, "2026-12-02", 0),
		]);
		expect(data.totalOwed).toBe(0.3);
	});
});

describe("buildLateNoticeData rentIsLate (66.5 review cycle 5)", () => {
	it("is true when a rent charge is past its late_after with money left on it", () => {
		expect(build(BASE_ENTRIES).rentIsLate).toBe(true);
	});

	it("is false when the only late line is an owner-added charge", () => {
		const data = build([
			charge("rent", "rent", 1500, "2026-12-01", 1500),
			charge("carpet", "manual_charge", 75, "2026-12-03", 0, {
				description: "Carpet repair",
			}),
		]);
		expect(data.rentIsLate).toBe(false);
		expect(data.lines.map((l) => l.description)).toEqual(["Carpet repair"]);
	});

	it("is false when the only late line is a late fee", () => {
		const data = build([
			charge("rent", "rent", 1500, "2026-12-01", 1500),
			charge("fee", "late_fee", 50, "2026-12-06", 0),
		]);
		expect(data.rentIsLate).toBe(false);
		expect(data.totalOwed).toBe(50);
	});

	it("is false while unpaid rent is inside its grace period (through its late_after), and true the day after", () => {
		const graced = [
			charge("rent", "rent", 1500, "2026-12-12", 0, {
				lateAfter: "2026-12-14",
			}),
			charge("fee", "late_fee", 50, "2026-12-06", 0),
		];
		const inGrace = build(graced);
		expect(inGrace.rentIsLate).toBe(false);
		expect(inGrace.lines.map((l) => l.dueDate)).toContain("2026-12-12");
		expect(build(graced, { today: "2026-12-15" }).rentIsLate).toBe(true);
	});

	it("is false for a reversed rent charge", () => {
		expect(
			build([
				charge("rent", "rent", 1500, "2026-12-01", 0),
				charge("rent-rev", "rent", -1500, "2026-12-01", 0, {
					reversesId: "rent",
				}),
				charge("fee", "late_fee", 50, "2026-12-06", 0),
			]).rentIsLate,
		).toBe(false);
	});

	it("is false when today does not parse", () => {
		expect(build(BASE_ENTRIES, { today: "not-a-day" }).rentIsLate).toBe(false);
	});
});

describe("buildLateNoticeData header fields", () => {
	it("prefills tenant, property, unit, owner, date and note", () => {
		const data = build(BASE_ENTRIES, { note: "Call me." });
		expect(data).toMatchObject({
			noticeDate: TODAY,
			tenantName: "Ada Lane",
			propertyAddress: "12 Maple St",
			unitLabel: "Unit 4B",
			ownerName: "Rita Owner",
			ownerEmail: "rita@example.com",
			lateFee: { amount: 50, graceDays: 3 },
			note: "Call me.",
		});
	});

	it("has no late fee when late_fee_amount is null or 0", () => {
		expect(
			build(BASE_ENTRIES, { lease: { ...LEASE, late_fee_amount: null } })
				.lateFee,
		).toBeNull();
		expect(
			build(BASE_ENTRIES, { lease: { ...LEASE, late_fee_amount: 0 } }).lateFee,
		).toBeNull();
	});

	it("reads a null grace period as 0 days", () => {
		expect(
			build(BASE_ENTRIES, { lease: { ...LEASE, grace_period_days: null } })
				.lateFee,
		).toEqual({ amount: 50, graceDays: 0 });
	});

	it("leaves ownerName null when the profile name is blank", () => {
		expect(
			build(BASE_ENTRIES, {
				profile: { full_name: "   ", email: "rita@example.com" },
			}).ownerName,
		).toBeNull();
	});

	it("names the tenant by name when there is no first or last name", () => {
		const tenant = {
			id: "t1",
			name: "A. Lane",
			first_name: null,
			last_name: null,
			email: null,
		};
		expect(
			build(BASE_ENTRIES, { lease: { ...LEASE, tenant } }).tenantName,
		).toBe("A. Lane");
	});
});
