/**
 * The Terms tab states the late fee as the lease and the ledger apply it:
 * once the grace period ends (QA 2026-11-29). It read the legacy
 * `late_fee_days`, which nothing sets, so it said "after 0 days".
 */
import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { DEFAULT_LEASE } from "#test/utils/test-data";
import { render } from "#test/utils/test-render";
import { LeaseTermsTab } from "../lease-terms-tab";

describe("the Terms tab's late fee", () => {
	it("applies after the grace period", () => {
		render(
			<LeaseTermsTab
				lease={{
					...DEFAULT_LEASE,
					late_fee_amount: 50,
					late_fee_days: null,
					grace_period_days: 3,
				}}
			/>,
		);
		expect(
			screen.getByText("$50 after a 3-day grace period"),
		).toBeInTheDocument();
	});

	it("says so when there is no grace period", () => {
		render(
			<LeaseTermsTab
				lease={{
					...DEFAULT_LEASE,
					late_fee_amount: 50,
					grace_period_days: 0,
				}}
			/>,
		);
		expect(screen.getByText("$50, no grace period")).toBeInTheDocument();
	});
});
