/**
 * One wording of a lease's late fee (66.5 D-27): the lease Terms tab and the
 * late rent notice both read it, so they cannot drift. The fee applies once
 * `grace_period_days` ends; the legacy `late_fee_days` is never read.
 */
import { describe, expect, it } from "vitest";
import { lateFeeTerms } from "#lib/ledger/late-fee-terms";

describe("lateFeeTerms", () => {
	it("names the grace period when the lease has one", () => {
		expect(lateFeeTerms(75, 5)).toBe("$75 after a 5-day grace period");
	});

	it("says there is no grace period at zero days", () => {
		expect(lateFeeTerms(50, 0)).toBe("$50, no grace period");
	});

	it("keeps cents on a fractional fee, as formatLeaseMoney does", () => {
		expect(lateFeeTerms(42.5, 3)).toBe("$42.50 after a 3-day grace period");
	});
});
