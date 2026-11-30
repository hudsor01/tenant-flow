import { describe, expect, it } from "vitest";
import { leaseUpdatePayload, validationSchema } from "../lease-form-options";
import { leaseEditLocks } from "../lease-terms-lock";

const validLease = {
	unit_id: "unit-1",
	primary_tenant_id: "tenant-1",
	start_date: "2026-01-01",
	end_date: "2026-12-31",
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
