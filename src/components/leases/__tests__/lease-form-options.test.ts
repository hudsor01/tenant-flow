import { describe, expect, it } from "vitest";
import {
	leaseCreatePayload,
	leaseUpdatePayload,
	validationSchema,
} from "../lease-form-options";
import { leaseEditLocks } from "../lease-terms-lock";

const validLease = {
	unit_id: "unit-1",
	primary_tenant_id: "tenant-1",
	start_date: "2026-01-01",
	end_date: "2026-12-31",
	month_to_month: false,
	rent_amount: 1500,
	security_deposit: 1500,
	rent_currency: "USD",
	payment_day: 1,
	lease_status: "draft",
	grace_period_days: 3,
	late_fee_amount: null,
	max_occupants: null,
	pets_allowed: true,
	pet_deposit: 250,
	pet_rent: 25,
	utilities_included: ["water"],
	tenant_responsible_utilities: ["electricity"],
	property_rules: "",
};

const FINANCIAL = [
	"rent_amount",
	"security_deposit",
	"rent_currency",
	"payment_day",
	"grace_period_days",
	"late_fee_amount",
];
const SIGNING = [
	"unit_id",
	"primary_tenant_id",
	"start_date",
	"end_date",
	"lease_status",
];
const NEVER_LOCKED = [
	"max_occupants",
	"pets_allowed",
	"pet_deposit",
	"pet_rent",
	"utilities_included",
	"tenant_responsible_utilities",
	"property_rules",
];

// QA 2026-11-29 F35: the save sends no column reject_signed_lease_term_edits
// would reject, and every column that never locks.
describe("leaseUpdatePayload", () => {
	it("sends every column of an unlocked lease", () => {
		const payload = leaseUpdatePayload(
			validLease,
			leaseEditLocks({ lease_status: "draft", tenant_signed_at: null }),
		);
		expect(Object.keys(payload).sort()).toEqual(
			[...FINANCIAL, ...SIGNING, ...NEVER_LOCKED].sort(),
		);
		expect(payload.property_rules).toBeNull();
	});

	it("leaves a signed lease's money terms out", () => {
		const payload = leaseUpdatePayload(
			validLease,
			leaseEditLocks({
				lease_status: "active",
				tenant_signed_at: "2026-01-02",
			}),
		);
		expect(Object.keys(payload).sort()).toEqual(
			[...SIGNING, ...NEVER_LOCKED].sort(),
		);
	});

	it("leaves a pending lease's money terms, dates, unit, tenant and status out", () => {
		const payload = leaseUpdatePayload(
			validLease,
			leaseEditLocks({
				lease_status: "pending_signature",
				tenant_signed_at: null,
			}),
		);
		expect(Object.keys(payload).sort()).toEqual([...NEVER_LOCKED].sort());
	});

	// QA 2026-11-29 F36: a month-to-month lease has no end date; an UPDATE
	// sends null to clear the column.
	it("sends a null end date for a month-to-month lease", () => {
		const monthToMonth = { ...validLease, month_to_month: true, end_date: "" };
		const unlocked = leaseEditLocks({
			lease_status: "draft",
			tenant_signed_at: null,
		});
		expect(leaseUpdatePayload(monthToMonth, unlocked).end_date).toBeNull();
		expect(leaseCreatePayload(monthToMonth).end_date).toBeNull();
		expect(leaseUpdatePayload(validLease, unlocked).end_date).toBe(
			"2026-12-31",
		);
	});

	it("leaves a pending month-to-month lease's end date out", () => {
		const payload = leaseUpdatePayload(
			{ ...validLease, month_to_month: true, end_date: "" },
			leaseEditLocks({
				lease_status: "pending_signature",
				tenant_signed_at: null,
			}),
		);
		expect(payload).not.toHaveProperty("end_date");
	});

	it("clears the pet fees when pets are not allowed", () => {
		const payload = leaseUpdatePayload(
			{ ...validLease, pets_allowed: false },
			leaseEditLocks({ lease_status: "draft", tenant_signed_at: null }),
		);
		expect(payload).toMatchObject({ pet_deposit: null, pet_rent: null });
	});
});

describe("lease-form validationSchema", () => {
	it("accepts a valid lease with end after start", () => {
		expect(validationSchema.safeParse(validLease).success).toBe(true);
	});

	it("rejects an end date on/before the start date (FORM-07)", () => {
		const reversed = validationSchema.safeParse({
			...validLease,
			start_date: "2026-02-01",
			end_date: "2026-01-01",
		});
		expect(reversed.success).toBe(false);
		if (!reversed.success) {
			const endIssue = reversed.error.issues.find(
				(i) => i.path[0] === "end_date",
			);
			expect(endIssue?.message).toMatch(/after start date/i);
		}

		// Equal dates are also rejected (strictly after).
		expect(
			validationSchema.safeParse({
				...validLease,
				start_date: "2026-01-01",
				end_date: "2026-01-01",
			}).success,
		).toBe(false);
	});

	// QA 2026-11-29 F36: the end date is required only for a fixed term.
	it("accepts a month-to-month lease with no end date", () => {
		expect(
			validationSchema.safeParse({
				...validLease,
				month_to_month: true,
				end_date: "",
			}).success,
		).toBe(true);
	});

	it("requires an end date for a fixed term, beside other fields' errors", () => {
		const result = validationSchema.safeParse({
			...validLease,
			end_date: "",
			rent_amount: 0,
		});
		expect(result.success).toBe(false);
		if (!result.success) {
			const endIssue = result.error.issues.find(
				(i) => i.path[0] === "end_date",
			);
			expect(endIssue?.message).toBe("End date is required");
			expect(result.error.issues.some((i) => i.path[0] === "rent_amount")).toBe(
				true,
			);
		}
	});

	it("rejects a fractional (cents) rent amount", () => {
		expect(
			validationSchema.safeParse({ ...validLease, rent_amount: 1500.5 })
				.success,
		).toBe(false);
	});

	it("refuses a utility in both lists", () => {
		expect(
			validationSchema.safeParse({
				...validLease,
				tenant_responsible_utilities: ["water"],
			}).success,
		).toBe(false);
	});

	it("refuses a fractional pet deposit", () => {
		expect(
			validationSchema.safeParse({ ...validLease, pet_deposit: 250.5 }).success,
		).toBe(false);
	});

	it("accepts an empty grace period and late fee", () => {
		expect(
			validationSchema.safeParse({
				...validLease,
				grace_period_days: null,
				late_fee_amount: null,
			}).success,
		).toBe(true);
	});
});
