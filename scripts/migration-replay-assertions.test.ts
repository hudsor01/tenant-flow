/**
 * Negative controls for the migration-replay gate.
 *
 * A gate that passes proves nothing until something has watched it fail. Each
 * assertion here is fed the input it should accept AND every wrong input that
 * matters, so "the replay gate is green" means the comparisons still
 * discriminate rather than that they ran.
 *
 * The `t`/`f` case is the one that actually happened: see the header of
 * migration-replay-assertions.ts.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { formatUnitName } from "../src/lib/formatters/unit-label";
import {
	assertBillingInsightsFromLedger,
	assertBlogBanlistGate,
	assertCollectionRate,
	assertEveryMigrationApplied,
	assertExpenses,
	assertLocalDayAndTrim,
	assertNoMigrationReachedTheNetwork,
	assertOccupancyTrends,
	assertOwnerFiguresComputed,
	assertPropertyPerformanceRentReceived,
	assertRentLateAlerts,
	assertRentRoll,
	assertRevenueTrends,
	assertSeededCast,
	assertSubscriptionWriteGuard,
	COLLECTION_RATE_SEED,
	EXPECTED_BILLING_INSIGHTS,
	EXPECTED_BLOG_BANLIST,
	EXPECTED_COLLECTION_RATE,
	EXPECTED_RENT_LATE_ALERTS,
	EXPECTED_RENT_ROLL,
	EXPECTED_RENT_ROLL_L2_SUMMARY,
	EXPECTED_SEEDED_CAST,
	expectedOccupancyOn,
	expectedOccupancyTrends,
	expectedOwnerFigures,
	expectedPropertyPerformance,
	expectedRevenueTrends,
	occupancySeriesMonth,
	RENT_ROLL_SEED,
} from "./migration-replay-assertions";

const CORRECT_ROWS = EXPECTED_SEEDED_CAST.join("\n");

describe("assertEveryMigrationApplied", () => {
	it("passes when every file has a ledger row", () => {
		const result = assertEveryMigrationApplied("348", "348");
		expect(result.ok).toBe(true);
		expect(result.message).toContain("348 of 348");
	});

	it("tolerates the whitespace psql and wc leave behind", () => {
		expect(assertEveryMigrationApplied(" 348\n", "348 ").ok).toBe(true);
	});

	it("fails when the chain stops part way", () => {
		const result = assertEveryMigrationApplied("348", "246");
		expect(result.ok).toBe(false);
		expect(result.message).toContain("246 of 348");
		// The message has to point at the migration rather than at this check,
		// because the two times this fired the cause was production having been
		// mutated outside the ledger.
		expect(result.message).toContain("Fix the migration, not this check");
	});

	it("fails when the applied count could not be read, and says it is a broken query", () => {
		const result = assertEveryMigrationApplied("348", "");
		expect(result.ok).toBe(false);
		expect(result.message).toContain("broken query");
		// Blaming the migrations for an empty query result is the misdiagnosis
		// this branch exists to prevent.
		expect(result.message).not.toContain("replay is incomplete");
	});

	it("fails when the file count could not be read", () => {
		const result = assertEveryMigrationApplied("not-a-number", "348");
		expect(result.ok).toBe(false);
		expect(result.message).toContain("could not count the migration files");
	});

	it("refuses to pass vacuously on an empty migrations directory", () => {
		// 0 == 0 is the shape of a glob that stopped matching.
		const result = assertEveryMigrationApplied("0", "0");
		expect(result.ok).toBe(false);
		expect(result.message).toContain("vacuously");
	});
});

describe("assertNoMigrationReachedTheNetwork", () => {
	it("passes with wrappers installed and no Stripe server or foreign tables", () => {
		expect(assertNoMigrationReachedTheNetwork("1", "0", "0").ok).toBe(true);
	});

	it("fails when the wrappers extension is missing", () => {
		const result = assertNoMigrationReachedTheNetwork("0", "0", "0");
		expect(result.ok).toBe(false);
		expect(result.message).toContain("wrappers extension is absent");
	});

	it("fails when a migration created the Stripe foreign server", () => {
		const result = assertNoMigrationReachedTheNetwork("1", "1", "0");
		expect(result.ok).toBe(false);
		expect(result.message).toContain("called the Stripe API from a migration");
	});

	it("fails when a migration imported the foreign schema", () => {
		const result = assertNoMigrationReachedTheNetwork("1", "0", "4");
		expect(result.ok).toBe(false);
		expect(result.message).toContain("called the Stripe API from a migration");
	});

	it("fails when the three counts could not be parsed", () => {
		// `read -r wrapper server tables` silently leaves fields empty when the
		// psql output shape changes, which would otherwise compare "" against
		// "1" and report a missing extension.
		const result = assertNoMigrationReachedTheNetwork("1", "", "");
		expect(result.ok).toBe(false);
		expect(result.message).toContain("could not read the Stripe FDW state");
	});
});

describe("assertSeededCast", () => {
	it("passes on the exact cast the suites require", () => {
		expect(assertSeededCast(CORRECT_ROWS).ok).toBe(true);
	});

	it("passes regardless of row order", () => {
		const reversed = [...EXPECTED_SEEDED_CAST].reverse().join("\n");
		expect(assertSeededCast(reversed).ok).toBe(true);
	});

	it("names psql's || boolean rendering when t/f is the only difference", () => {
		// The actual defect: an expectation written as t/f fails on correct data
		// while reporting that the users are misconfigured.
		const tf = CORRECT_ROWS.replace("|true|", "|t|").replaceAll(
			"|false|",
			"|f|",
		);
		const result = assertSeededCast(tf);
		expect(result.ok).toBe(false);
		expect(result.message).toContain("ONLY in how the boolean is spelled");
		expect(result.message).toContain("concatenated with `||`");
		expect(result.message).not.toContain("not in the state the suites require");
	});

	it("fails when owner A is not active", () => {
		// Owner A on any other status sends every e2e run to /pricing.
		const result = assertSeededCast(
			CORRECT_ROWS.replace(
				"e2e-owner-a@tenantflow.app|false|active|1",
				"e2e-owner-a@tenantflow.app|false|expired|1",
			),
		);
		expect(result.ok).toBe(false);
		expect(result.message).toContain("subscription_status=active");
		expect(result.message).toContain(
			"e2e-owner-a@tenantflow.app|false|expired|1",
		);
	});

	it("fails when the admin is not an admin", () => {
		const result = assertSeededCast(
			CORRECT_ROWS.replace(
				"e2e-admin@tenantflow.app|true|",
				"e2e-admin@tenantflow.app|false|",
			),
		);
		expect(result.ok).toBe(false);
		expect(result.message).toContain("is_admin=true");
		// On the COMPUTED part of the message, not only the static preamble:
		// deleting the diff computation has to fail this test.
		expect(result.message).toContain("e2e-admin@tenantflow.app|false|active|1");
	});

	it("fails when a user has no auth.identities row", () => {
		// The state seed.sql actually produced: a user row that can never sign in.
		const result = assertSeededCast(CORRECT_ROWS.replaceAll("|1", "|0"));
		expect(result.ok).toBe(false);
		expect(result.message).toContain("auth.identities");
		expect(result.message).toContain(
			"e2e-owner-a@tenantflow.app|false|active|0",
		);
	});

	it("names a duplicated row, which the missing/unexpected diff cannot see", () => {
		// Every row is present on both sides, so both filters come back empty
		// and the annotation would say nothing at all about what differed.
		const result = assertSeededCast(
			`${CORRECT_ROWS}\ne2e-admin@tenantflow.app|true|active|1`,
		);
		expect(result.ok).toBe(false);
		expect(result.message).toContain("returned more than once");
		expect(result.message).toContain("e2e-admin@tenantflow.app|true|active|1");
	});

	it("fails when a user is missing entirely", () => {
		const result = assertSeededCast(EXPECTED_SEEDED_CAST.slice(1).join("\n"));
		expect(result.ok).toBe(false);
		expect(result.message).toContain("missing:");
		expect(result.message).toContain("e2e-admin@tenantflow.app");
	});

	it("fails on no rows at all rather than reporting a state mismatch", () => {
		const result = assertSeededCast("\n  \n");
		expect(result.ok).toBe(false);
		expect(result.message).toContain("no rows at all");
	});
});

/**
 * The line `scripts/migration-replay-billing-insights.sql` printed against the
 * replayed stack with 20261110123114 applied (2026-11-02, with the balance
 * sheet's figures and as-of date, and chargedTotal by type for the income
 * statement), verbatim: jsonb's own key order and its `0.00`-style scale,
 * which JSON.parse reads as numbers.
 */
const REPLAYED_BILLING_LINE =
	'{"execute": {"anon": false, "service_role": true, "authenticated": true}, "owner_a": {"mrr": 2500, "churnRate": 0.00, "creditTotal": -100.00, "tenantCount": 2, "unpaidCount": 4, "unpaidTotal": 1185.50, "chargedTotal": 4225.50, "lateFeeTotal": 115.00, "openingTotal": 300.00, "totalRevenue": 30000, "collectedTotal": 3440.00, "rentChargedTotal": 3500.00, "creditBalanceTotal": 400.00, "manualChargedTotal": 390.50, "lateFeeChargedTotal": 135.00}, "owner_b": {"mrr": 700, "churnRate": 0.00, "creditTotal": 0, "tenantCount": 1, "unpaidCount": 2, "unpaidTotal": 720.00, "chargedTotal": 720.00, "lateFeeTotal": 20.00, "openingTotal": 0, "totalRevenue": 8400, "collectedTotal": 0, "rentChargedTotal": 700.00, "creditBalanceTotal": 0, "manualChargedTotal": 0, "lateFeeChargedTotal": 20.00}, "owner_a_february": {"mrr": 2500, "churnRate": 0.00, "creditTotal": 0, "tenantCount": 2, "unpaidCount": 4, "unpaidTotal": 960.50, "chargedTotal": 1360.50, "lateFeeTotal": 110.00, "openingTotal": 0, "totalRevenue": 30000, "collectedTotal": 400.00, "rentChargedTotal": 1000.00, "creditBalanceTotal": 0, "manualChargedTotal": 250.50, "lateFeeChargedTotal": 110.00}, "owner_a_as_of_march": {"mrr": 2500, "churnRate": 0.00, "creditTotal": -100.00, "tenantCount": 2, "unpaidCount": 4, "unpaidTotal": 145.50, "chargedTotal": 4260.50, "lateFeeTotal": 150.00, "openingTotal": 300.00, "totalRevenue": 30000, "collectedTotal": 4515.00, "rentChargedTotal": 3500.00, "creditBalanceTotal": 400.00, "manualChargedTotal": 390.50, "lateFeeChargedTotal": 170.00}, "owner_a_as_of_january": {"mrr": 2500, "churnRate": 0.00, "creditTotal": 0, "tenantCount": 2, "unpaidCount": 1, "unpaidTotal": 360.00, "chargedTotal": 3000.00, "lateFeeTotal": 40.00, "openingTotal": 300.00, "totalRevenue": 30000, "collectedTotal": 3040.00, "rentChargedTotal": 2500.00, "creditBalanceTotal": 400.00, "manualChargedTotal": 140.00, "lateFeeChargedTotal": 60.00}, "guard_refuses_another_owner": true}';

/**
 * The same fixture against PRODUCTION's body as of 2026-11-02 (the literal
 * zeros), applied to the same stack: the defect this assertion exists for.
 * `execute.anon` is true because the chain then (before 20261110123049) left
 * anon EXECUTE on that body, which production does not have.
 */
const HARD_CODED_BODY_LINE =
	'{"execute": {"anon": true, "service_role": true, "authenticated": true}, "owner_a": {"mrr": 2500, "churnRate": 0.00, "tenantCount": 2, "unpaidCount": 0, "unpaidTotal": 0, "lateFeeTotal": 0, "totalRevenue": 30000}, "owner_b": {"mrr": 700, "churnRate": 0.00, "tenantCount": 1, "unpaidCount": 0, "unpaidTotal": 0, "lateFeeTotal": 0, "totalRevenue": 8400}, "owner_a_february": {"mrr": 2500, "churnRate": 0.00, "tenantCount": 2, "unpaidCount": 0, "unpaidTotal": 0, "lateFeeTotal": 0, "totalRevenue": 30000}, "owner_a_as_of_march": {"mrr": 2500, "churnRate": 0.00, "tenantCount": 2, "unpaidCount": 0, "unpaidTotal": 0, "lateFeeTotal": 0, "totalRevenue": 30000}, "owner_a_as_of_january": {"mrr": 2500, "churnRate": 0.00, "tenantCount": 2, "unpaidCount": 0, "unpaidTotal": 0, "lateFeeTotal": 0, "totalRevenue": 30000}, "guard_refuses_another_owner": true}';

/**
 * The same fixture against part K's body (20261110123114 before its by-type
 * keys), on the same stack: every balance-sheet figure right, no
 * rentChargedTotal, lateFeeChargedTotal, manualChargedTotal or creditTotal.
 */
const BEFORE_BY_TYPE_LINE =
	'{"execute": {"anon": false, "service_role": true, "authenticated": true}, "owner_a": {"mrr": 2500, "churnRate": 0.00, "tenantCount": 2, "unpaidCount": 4, "unpaidTotal": 1185.50, "chargedTotal": 4225.50, "lateFeeTotal": 115.00, "openingTotal": 300.00, "totalRevenue": 30000, "collectedTotal": 3440.00, "creditBalanceTotal": 400.00}, "owner_b": {"mrr": 700, "churnRate": 0.00, "tenantCount": 1, "unpaidCount": 2, "unpaidTotal": 720.00, "chargedTotal": 720.00, "lateFeeTotal": 20.00, "openingTotal": 0, "totalRevenue": 8400, "collectedTotal": 0, "creditBalanceTotal": 0}, "owner_a_february": {"mrr": 2500, "churnRate": 0.00, "tenantCount": 2, "unpaidCount": 4, "unpaidTotal": 960.50, "chargedTotal": 1360.50, "lateFeeTotal": 110.00, "openingTotal": 0, "totalRevenue": 30000, "collectedTotal": 400.00, "creditBalanceTotal": 0}, "owner_a_as_of_march": {"mrr": 2500, "churnRate": 0.00, "tenantCount": 2, "unpaidCount": 4, "unpaidTotal": 145.50, "chargedTotal": 4260.50, "lateFeeTotal": 150.00, "openingTotal": 300.00, "totalRevenue": 30000, "collectedTotal": 4515.00, "creditBalanceTotal": 400.00}, "owner_a_as_of_january": {"mrr": 2500, "churnRate": 0.00, "tenantCount": 2, "unpaidCount": 1, "unpaidTotal": 360.00, "chargedTotal": 3000.00, "lateFeeTotal": 40.00, "openingTotal": 300.00, "totalRevenue": 30000, "collectedTotal": 3040.00, "creditBalanceTotal": 400.00}, "guard_refuses_another_owner": true}';

/** The replayed line with one key of one call's figures replaced. */
function withFigure(label: string, key: string, value: unknown): string {
	const parsed: Record<string, Record<string, unknown>> = JSON.parse(
		REPLAYED_BILLING_LINE,
	);
	return JSON.stringify({
		...parsed,
		[label]: { ...parsed[label], [key]: value },
	});
}

describe("assertBillingInsightsFromLedger", () => {
	it("passes on the line the replayed stack printed", () => {
		const result = assertBillingInsightsFromLedger(
			`${REPLAYED_BILLING_LINE}\n`,
		);
		expect(result.ok).toBe(true);
		expect(result.message).toContain("computes the ledger figures");
	});

	it("names the hard-coded body when production's zeros come back", () => {
		const result = assertBillingInsightsFromLedger(HARD_CODED_BODY_LINE);
		expect(result.ok).toBe(false);
		expect(result.message).toContain("hard-coded body");
		expect(result.message).not.toContain("expected 1185.5");
	});

	it.each([
		["unpaidTotal", 1185.5],
		["unpaidCount", 4],
		["lateFeeTotal", 115],
	])(
		"does not call it the hard-coded body when %s is the one figure that is right",
		(key, value) => {
			const line = JSON.stringify({
				...JSON.parse(HARD_CODED_BODY_LINE),
				owner_a: {
					...JSON.parse(HARD_CODED_BODY_LINE).owner_a,
					[key]: value,
				},
			});
			const result = assertBillingInsightsFromLedger(line);
			expect(result.ok).toBe(false);
			expect(result.message).not.toContain("hard-coded body");
			expect(result.message).toContain("does not return the figures");
		},
	);

	it("fails when a prepaid lease's negative balance is summed in", () => {
		// No per-lease floor: lease A2's -400 (1640 charged, 2040 received)
		// hides 400 of lease A1's debt.
		const result = assertBillingInsightsFromLedger(
			withFigure("owner_a", "unpaidTotal", 785.5),
		);
		expect(result.ok).toBe(false);
		expect(result.message).toContain(
			"owner_a.unpaidTotal: expected 1185.5, got 785.5",
		);
	});

	it("fails when an inactive lease is counted", () => {
		const line = JSON.stringify({
			...JSON.parse(REPLAYED_BILLING_LINE),
			owner_a: {
				...JSON.parse(REPLAYED_BILLING_LINE).owner_a,
				unpaidTotal: 2115.5,
				unpaidCount: 6,
				lateFeeTotal: 145,
				chargedTotal: 5155.5,
			},
		});
		const result = assertBillingInsightsFromLedger(line);
		expect(result.ok).toBe(false);
		expect(result.message).toContain(
			"owner_a.unpaidTotal: expected 1185.5, got 2115.5",
		);
		expect(result.message).toContain("owner_a.unpaidCount: expected 4, got 6");
		expect(result.message).toContain(
			"owner_a.lateFeeTotal: expected 115, got 145",
		);
	});

	it("fails when a reversed late fee still counts", () => {
		// Every late fee charged, reversed or not: A1's 75, 50 and 35, and A2's
		// 40 and 20.
		const result = assertBillingInsightsFromLedger(
			withFigure("owner_a", "lateFeeTotal", 220),
		);
		expect(result.ok).toBe(false);
		expect(result.message).toContain(
			"owner_a.lateFeeTotal: expected 115, got 220",
		);
	});

	it("fails when the period is ignored", () => {
		const parsed = JSON.parse(REPLAYED_BILLING_LINE);
		const line = JSON.stringify({
			...parsed,
			owner_a_february: parsed.owner_a,
		});
		const result = assertBillingInsightsFromLedger(line);
		expect(result.ok).toBe(false);
		expect(result.message).toContain(
			"owner_a_february.unpaidTotal: expected 960.5, got 1185.5",
		);
		expect(result.message).toContain(
			"owner_a_february.collectedTotal: expected 400, got 3440",
		);
	});

	it("fails when the period reads today's reversals instead of its end date's", () => {
		// The 35.00 late fee dated February 15 is reversed after February 28.
		const parsed = JSON.parse(REPLAYED_BILLING_LINE);
		const line = JSON.stringify({
			...parsed,
			owner_a_february: {
				...parsed.owner_a_february,
				unpaidTotal: 925.5,
				unpaidCount: 3,
				lateFeeTotal: 75,
				chargedTotal: 1325.5,
			},
		});
		const result = assertBillingInsightsFromLedger(line);
		expect(result.ok).toBe(false);
		expect(result.message).toContain(
			"owner_a_february.unpaidCount: expected 4, got 3",
		);
		expect(result.message).toContain(
			"owner_a_february.lateFeeTotal: expected 110, got 75",
		);
	});

	it("fails when the as-of date is ignored", () => {
		const parsed = JSON.parse(REPLAYED_BILLING_LINE);
		const line = JSON.stringify({
			...parsed,
			owner_a_as_of_march: parsed.owner_a,
		});
		const result = assertBillingInsightsFromLedger(line);
		expect(result.ok).toBe(false);
		expect(result.message).toContain(
			"owner_a_as_of_march.unpaidTotal: expected 145.5, got 1185.5",
		);
		expect(result.message).toContain(
			"owner_a_as_of_march.collectedTotal: expected 4515, got 3440",
		);
	});

	it("fails when a prepaid lease's credit balance is dropped", () => {
		const result = assertBillingInsightsFromLedger(
			withFigure("owner_a", "creditBalanceTotal", 0),
		);
		expect(result.ok).toBe(false);
		expect(result.message).toContain(
			"owner_a.creditBalanceTotal: expected 400, got 0",
		);
	});

	it("names a call whose four figures do not partition the ledger", () => {
		const result = assertBillingInsightsFromLedger(
			withFigure("owner_a", "chargedTotal", 4000),
		);
		expect(result.ok).toBe(false);
		expect(result.message).toContain(
			"owner_a: collectedTotal + unpaidTotal - creditBalanceTotal is 4225.5 but chargedTotal is 4000. The four figures must partition the ledger",
		);
	});

	it("compares the partition in cents, not in floating point", () => {
		// In floating point 1.1 * 100 + 2.2 * 100 is 330.00000000000006 and
		// 3.3 * 100 is 330, so only a whole-cent comparison sees 1.10 + 2.20 =
		// 3.30.
		const parsed = JSON.parse(REPLAYED_BILLING_LINE);
		const line = JSON.stringify({
			...parsed,
			owner_b: {
				...parsed.owner_b,
				collectedTotal: 1.1,
				unpaidTotal: 2.2,
				creditBalanceTotal: 0,
				chargedTotal: 3.3,
			},
		});
		const result = assertBillingInsightsFromLedger(line);
		expect(result.ok).toBe(false);
		expect(result.message).toContain("owner_b.collectedTotal: expected 0");
		expect(result.message).not.toContain("must partition the ledger");
	});

	it("leaves a missing figure to its mismatch line, not a partition break", () => {
		const parsed = JSON.parse(REPLAYED_BILLING_LINE);
		const { collectedTotal: _omitted, ...ownerA } = parsed.owner_a;
		const result = assertBillingInsightsFromLedger(
			JSON.stringify({ ...parsed, owner_a: ownerA }),
		);
		expect(result.ok).toBe(false);
		expect(result.message).toContain(
			"owner_a.collectedTotal: expected 3440, got undefined",
		);
		expect(result.message).not.toContain("must partition the ledger");
	});

	it("fails on a body that returns none of the balance sheet's figures", () => {
		// The body before the balance-sheet keys: right Payment Summary figures,
		// no collectedTotal, creditBalanceTotal, chargedTotal or openingTotal.
		const parsed = JSON.parse(REPLAYED_BILLING_LINE);
		const strip = (call: Record<string, unknown>) => {
			const {
				collectedTotal: _c,
				creditBalanceTotal: _cr,
				chargedTotal: _ch,
				openingTotal: _o,
				...rest
			} = call;
			return rest;
		};
		const line = JSON.stringify({
			...parsed,
			owner_a: strip(parsed.owner_a),
			owner_b: strip(parsed.owner_b),
			owner_a_february: strip(parsed.owner_a_february),
			owner_a_as_of_march: strip(parsed.owner_a_as_of_march),
			owner_a_as_of_january: strip(parsed.owner_a_as_of_january),
		});
		const result = assertBillingInsightsFromLedger(line);
		expect(result.ok).toBe(false);
		expect(result.message).toContain(
			"owner_a_as_of_march.chargedTotal: expected 4260.5, got undefined",
		);
	});

	it("expects figures that partition the ledger, call by call", () => {
		for (const figures of Object.values(EXPECTED_BILLING_INSIGHTS)) {
			expect(
				Math.round(
					(figures.collectedTotal +
						figures.unpaidTotal -
						figures.creditBalanceTotal) *
						100,
				),
			).toBe(Math.round(figures.chargedTotal * 100));
		}
	});

	it("fails on a body that returns none of the income statement's figures", () => {
		const result = assertBillingInsightsFromLedger(BEFORE_BY_TYPE_LINE);
		expect(result.ok).toBe(false);
		expect(result.message).not.toContain("hard-coded body");
		expect(result.message).toContain(
			"owner_a.rentChargedTotal: expected 3500, got undefined",
		);
		expect(result.message).toContain(
			"owner_a_as_of_january.creditTotal: expected 0, got undefined",
		);
		expect(result.message).not.toContain("must partition chargedTotal");
	});

	it("fails when the late fees charged count only those that stand", () => {
		// lateFeeTotal's reading: A2's 20 late fee was reversed and its reversal
		// reversed, so the ledger balance counts it but it does not stand.
		const result = assertBillingInsightsFromLedger(
			withFigure("owner_a", "lateFeeChargedTotal", 115),
		);
		expect(result.ok).toBe(false);
		expect(result.message).toContain(
			"owner_a.lateFeeChargedTotal: expected 135, got 115",
		);
		expect(result.message).toContain(
			"owner_a: rentChargedTotal + lateFeeChargedTotal + manualChargedTotal + creditTotal + openingTotal is 4205.5 but chargedTotal is 4225.5. The by-type figures must partition chargedTotal",
		);
	});

	it("names a call whose by-type figures do not partition chargedTotal", () => {
		const result = assertBillingInsightsFromLedger(
			withFigure("owner_a_as_of_january", "creditTotal", -10),
		);
		expect(result.ok).toBe(false);
		expect(result.message).toContain(
			"owner_a_as_of_january: rentChargedTotal + lateFeeChargedTotal + manualChargedTotal + creditTotal + openingTotal is 2990 but chargedTotal is 3000.",
		);
	});

	it("leaves a missing by-type figure to its mismatch line, not a partition break", () => {
		const parsed = JSON.parse(REPLAYED_BILLING_LINE);
		const { manualChargedTotal: _omitted, ...ownerA } = parsed.owner_a;
		const result = assertBillingInsightsFromLedger(
			JSON.stringify({ ...parsed, owner_a: ownerA }),
		);
		expect(result.ok).toBe(false);
		expect(result.message).toContain(
			"owner_a.manualChargedTotal: expected 390.5, got undefined",
		);
		expect(result.message).not.toContain("must partition chargedTotal");
	});

	it("leaves a missing call to its mismatch line, not a by-type break", () => {
		const { owner_b: _omitted, ...rest } = JSON.parse(REPLAYED_BILLING_LINE);
		const result = assertBillingInsightsFromLedger(JSON.stringify(rest));
		expect(result.ok).toBe(false);
		expect(result.message).toContain("owner_b: absent or not an object");
		expect(result.message).not.toContain("must partition chargedTotal");
	});

	it("expects by-type figures that partition chargedTotal, call by call", () => {
		for (const figures of Object.values(EXPECTED_BILLING_INSIGHTS)) {
			expect(
				Math.round(
					(figures.rentChargedTotal +
						figures.lateFeeChargedTotal +
						figures.manualChargedTotal +
						figures.creditTotal +
						figures.openingTotal) *
						100,
				),
			).toBe(Math.round(figures.chargedTotal * 100));
		}
	});

	it("expects February 1 to March 31 to be the difference of its two as-of calls", () => {
		// What the income statement and the cash flow compute: charged and
		// received by entry date between the day before the start and the end.
		const end = EXPECTED_BILLING_INSIGHTS.owner_a_as_of_march;
		const before = EXPECTED_BILLING_INSIGHTS.owner_a_as_of_january;
		const revenue =
			end.rentChargedTotal +
			end.lateFeeChargedTotal +
			end.manualChargedTotal +
			end.creditTotal -
			(before.rentChargedTotal +
				before.lateFeeChargedTotal +
				before.manualChargedTotal +
				before.creditTotal);
		expect(Math.round(revenue * 100)).toBe(126050);
		expect(
			Math.round(
				(end.chargedTotal -
					end.openingTotal -
					(before.chargedTotal - before.openingTotal)) *
					100,
			),
		).toBe(126050);
		expect(end.collectedTotal - before.collectedTotal).toBe(1475);
	});

	it("fails when the January call is missing, naming it", () => {
		const { owner_a_as_of_january: _omitted, ...rest } = JSON.parse(
			REPLAYED_BILLING_LINE,
		);
		const result = assertBillingInsightsFromLedger(JSON.stringify(rest));
		expect(result.ok).toBe(false);
		expect(result.message).toContain(
			"owner_a_as_of_january: absent or not an object",
		);
	});

	it("fails when another owner's rows reach owner B's figures", () => {
		const result = assertBillingInsightsFromLedger(
			withFigure("owner_b", "unpaidTotal", 1119),
		);
		expect(result.ok).toBe(false);
		expect(result.message).toContain(
			"owner_b.unpaidTotal: expected 720, got 1119",
		);
	});

	it("fails when one of the unchanged figures moves", () => {
		const result = assertBillingInsightsFromLedger(
			withFigure("owner_a", "mrr", 3400),
		);
		expect(result.ok).toBe(false);
		expect(result.message).toContain("owner_a.mrr: expected 2500, got 3400");
	});

	it("fails on a figure that arrives as a string", () => {
		const result = assertBillingInsightsFromLedger(
			withFigure("owner_a", "unpaidTotal", "1185.50"),
		);
		expect(result.ok).toBe(false);
		expect(result.message).toContain(
			'owner_a.unpaidTotal: expected 1185.5, got "1185.50"',
		);
	});

	it("fails when a call's figures are missing, naming the call", () => {
		const { owner_b: _omitted, ...rest } = JSON.parse(REPLAYED_BILLING_LINE);
		const result = assertBillingInsightsFromLedger(JSON.stringify(rest));
		expect(result.ok).toBe(false);
		expect(result.message).toContain("owner_b: absent or not an object");
	});

	it("fails when the guard lets owner A read owner B's figures", () => {
		const line = JSON.stringify({
			...JSON.parse(REPLAYED_BILLING_LINE),
			guard_refuses_another_owner: false,
		});
		const result = assertBillingInsightsFromLedger(line);
		expect(result.ok).toBe(false);
		expect(result.message).toContain(
			"guard_refuses_another_owner: expected true, got false",
		);
	});

	it("fails when the fixture did not report the guard at all", () => {
		const { guard_refuses_another_owner: _omitted, ...rest } = JSON.parse(
			REPLAYED_BILLING_LINE,
		);
		const result = assertBillingInsightsFromLedger(JSON.stringify(rest));
		expect(result.ok).toBe(false);
		expect(result.message).toContain(
			"guard_refuses_another_owner: expected true, got undefined",
		);
	});

	it("fails when anon can execute the function", () => {
		const result = assertBillingInsightsFromLedger(
			withFigure("execute", "anon", true),
		);
		expect(result.ok).toBe(false);
		expect(result.message).toContain("execute.anon: expected false, got true");
	});

	it("fails on no output, calling it a broken fixture rather than a wrong figure", () => {
		const result = assertBillingInsightsFromLedger("\n  \n");
		expect(result.ok).toBe(false);
		expect(result.message).toContain("printed nothing");
		expect(result.message).not.toContain("does not return the figures");
	});

	it.each([
		["not JSON", "INSERT 0 1"],
		["a JSON array", "[1, 2]"],
		["a JSON scalar", "0"],
	])("fails on output that is %s", (_what, raw) => {
		const result = assertBillingInsightsFromLedger(raw);
		expect(result.ok).toBe(false);
		expect(result.message).toContain("did not print a JSON object");
	});
});

/**
 * The line `scripts/migration-replay-property-performance.sql` printed against
 * the replayed stack with 20261110123116 applied, on 2026-11-02, verbatim. The
 * trailing window in it is 2026-10-03/2026-11-02: the assertion computes it
 * from `today`, so the line stays valid on any later day.
 */
const REPLAYED_PERFORMANCE_LINE_2026_11_02 =
	'{"today": "2026-11-02", "execute": {"anon": false, "service_role": true, "authenticated": true}, "owner_a_30d": [{"timeframe": "2026-10-03/2026-11-02", "net_income": -119.75, "property_id": "c1000000-0000-4000-8000-00000000a001", "property_name": "Alpha Court", "total_revenue": -79.75, "occupancy_rate": 50.00, "total_expenses": 40.00}, {"timeframe": "2026-10-03/2026-11-02", "net_income": 175.00, "property_id": "c1000000-0000-4000-8000-00000000a002", "property_name": "Beta House", "total_revenue": 200.00, "occupancy_rate": 100.00, "total_expenses": 25.00}, {"timeframe": "2026-10-03/2026-11-02", "net_income": 0, "property_id": "c1000000-0000-4000-8000-00000000a003", "property_name": "Delta Lot", "total_revenue": 0, "occupancy_rate": 0.00, "total_expenses": 0}], "owner_a_tie": {"table_total": 3833.50, "expense_total": 312.25, "table_expenses": 312.25, "collected_2024_end": 1044.00, "collected_2025_end": 4877.50}, "owner_b_tie": {"table_total": 1350.00, "expense_total": 10.00, "table_expenses": 10.00, "collected_2024_end": 55.00, "collected_2025_end": 1405.00}, "owner_a_default": [{"timeframe": "2026-10-03/2026-11-02", "net_income": -119.75, "property_id": "c1000000-0000-4000-8000-00000000a001", "property_name": "Alpha Court", "total_revenue": -79.75, "occupancy_rate": 50.00, "total_expenses": 40.00}, {"timeframe": "2026-10-03/2026-11-02", "net_income": 175.00, "property_id": "c1000000-0000-4000-8000-00000000a002", "property_name": "Beta House", "total_revenue": 200.00, "occupancy_rate": 100.00, "total_expenses": 25.00}, {"timeframe": "2026-10-03/2026-11-02", "net_income": 0, "property_id": "c1000000-0000-4000-8000-00000000a003", "property_name": "Delta Lot", "total_revenue": 0, "occupancy_rate": 0.00, "total_expenses": 0}], "owner_a_limit_1": [{"timeframe": "2025-01-01/2025-12-31", "net_income": 2550.25, "property_id": "c1000000-0000-4000-8000-00000000a001", "property_name": "Alpha Court", "total_revenue": 2750.50, "occupancy_rate": 50.00, "total_expenses": 200.25}], "owner_a_tax_2025": [{"timeframe": "2025-01-01/2025-12-31", "net_income": 2550.25, "property_id": "c1000000-0000-4000-8000-00000000a001", "property_name": "Alpha Court", "total_revenue": 2750.50, "occupancy_rate": 50.00, "total_expenses": 200.25}, {"timeframe": "2025-01-01/2025-12-31", "net_income": 650.00, "property_id": "c1000000-0000-4000-8000-00000000a002", "property_name": "Beta House", "total_revenue": 750.00, "occupancy_rate": 100.00, "total_expenses": 100.00}, {"timeframe": "2025-01-01/2025-12-31", "net_income": 0, "property_id": "c1000000-0000-4000-8000-00000000a003", "property_name": "Delta Lot", "total_revenue": 0, "occupancy_rate": 0.00, "total_expenses": 0}, {"timeframe": "2025-01-01/2025-12-31", "net_income": -12.00, "property_id": "c1000000-0000-4000-8000-00000000a005", "property_name": "Echo Barn", "total_revenue": 0, "occupancy_rate": 0.00, "total_expenses": 12.00}, {"timeframe": "2025-01-01/2025-12-31", "net_income": 333.00, "property_id": "c1000000-0000-4000-8000-00000000a004", "property_name": "Gamma Flats", "total_revenue": 333.00, "occupancy_rate": 100.00, "total_expenses": 0}], "owner_b_tax_2025": [{"timeframe": "2025-01-01/2025-12-31", "net_income": 690.00, "property_id": "c1000000-0000-4000-8000-00000000b001", "property_name": "Bravo Place", "total_revenue": 700.00, "occupancy_rate": 100.00, "total_expenses": 10.00}, {"timeframe": "2025-01-01/2025-12-31", "net_income": 650.00, "property_id": "c1000000-0000-4000-8000-00000000b002", "property_name": "Cedar Row", "total_revenue": 650.00, "occupancy_rate": 100.00, "total_expenses": 0}], "owner_a_beta_2025": [{"timeframe": "2025-01-01/2025-12-31", "net_income": 650.00, "property_id": "c1000000-0000-4000-8000-00000000a002", "property_name": "Beta House", "total_revenue": 750.00, "occupancy_rate": 100.00, "total_expenses": 100.00}], "owner_c_all_count": 101, "owner_c_last_name": "Lot 101", "owner_c_limit_5_count": 5, "execute_ledger_helpers": {"public.rent_ledger_leases(uuid)": {"anon": false, "service_role": true, "authenticated": true}, "public.rent_ledger_receipts(uuid)": {"anon": false, "service_role": true, "authenticated": true}}, "backwards_range_sqlstate": "22023", "guard_refuses_another_owner": true}';

/**
 * The keyset cases the fixture prints since 20261208125834, verbatim from the
 * replayed stack on 2026-12-08 (the whole chain from empty). On that run every
 * other label equalled the 2026-11-02 line's, the date-bound trailing window
 * aside: the calls without p_keyset read what they read before it.
 */
const REPLAYED_KEYSET_PAGES_2026_12_08 =
	'{"owner_c_keyset_1": {"rows": 101, "calls": 102, "distinct": 101, "last_page": 1, "in_id_order": true, "largest_page": 1, "every_property_once": true}, "owner_c_keyset_50": {"rows": 101, "calls": 4, "distinct": 101, "last_page": 1, "in_id_order": true, "largest_page": 50, "every_property_once": true}, "owner_a_keyset": {"rows": 5, "one_page_matches_default": true, "one_a_page_matches_default": true}, "keyset_cursor_without_keyset_sqlstate": "22023"}';

/** The fixture's line today: the 2026-11-02 line and the keyset cases. */
const REPLAYED_PERFORMANCE_LINE = JSON.stringify({
	...JSON.parse(REPLAYED_PERFORMANCE_LINE_2026_11_02),
	...JSON.parse(REPLAYED_KEYSET_PAGES_2026_12_08),
});

/**
 * The same fixture against PRODUCTION's body as of 2026-11-02, on the same
 * stack: 0 as every revenue, the request echoed as the timeframe, the tax
 * year read as the last 30 days (with the expense dated in the future), the
 * backwards range accepted. `execute.anon` is true for the reason given above.
 */
const PRODUCTION_PERFORMANCE_LINE =
	'{"today": "2026-11-02", "execute": {"anon": true, "service_role": true, "authenticated": true}, "owner_a_30d": [{"timeframe": "30d", "net_income": -106.00, "property_id": "c1000000-0000-4000-8000-00000000a001", "property_name": "Alpha Court", "total_revenue": 0, "occupancy_rate": 50.00, "total_expenses": 106.00}, {"timeframe": "30d", "net_income": -25.00, "property_id": "c1000000-0000-4000-8000-00000000a002", "property_name": "Beta House", "total_revenue": 0, "occupancy_rate": 100.00, "total_expenses": 25.00}, {"timeframe": "30d", "net_income": 0, "property_id": "c1000000-0000-4000-8000-00000000a003", "property_name": "Delta Lot", "total_revenue": 0, "occupancy_rate": 0.00, "total_expenses": 0}], "owner_a_tie": {"table_total": 0, "expense_total": 312.25, "table_expenses": 131.00, "collected_2024_end": 1044.00, "collected_2025_end": 4877.50}, "owner_b_tie": {"table_total": 0, "expense_total": 10.00, "table_expenses": 0, "collected_2024_end": 55.00, "collected_2025_end": 1405.00}, "owner_a_default": [{"timeframe": "30d", "net_income": -106.00, "property_id": "c1000000-0000-4000-8000-00000000a001", "property_name": "Alpha Court", "total_revenue": 0, "occupancy_rate": 50.00, "total_expenses": 106.00}, {"timeframe": "30d", "net_income": -25.00, "property_id": "c1000000-0000-4000-8000-00000000a002", "property_name": "Beta House", "total_revenue": 0, "occupancy_rate": 100.00, "total_expenses": 25.00}, {"timeframe": "30d", "net_income": 0, "property_id": "c1000000-0000-4000-8000-00000000a003", "property_name": "Delta Lot", "total_revenue": 0, "occupancy_rate": 0.00, "total_expenses": 0}], "owner_a_limit_1": [{"timeframe": "2025-01-01..2025-12-31", "net_income": -106.00, "property_id": "c1000000-0000-4000-8000-00000000a001", "property_name": "Alpha Court", "total_revenue": 0, "occupancy_rate": 50.00, "total_expenses": 106.00}], "owner_a_tax_2025": [{"timeframe": "2025-01-01..2025-12-31", "net_income": -106.00, "property_id": "c1000000-0000-4000-8000-00000000a001", "property_name": "Alpha Court", "total_revenue": 0, "occupancy_rate": 50.00, "total_expenses": 106.00}, {"timeframe": "2025-01-01..2025-12-31", "net_income": -25.00, "property_id": "c1000000-0000-4000-8000-00000000a002", "property_name": "Beta House", "total_revenue": 0, "occupancy_rate": 100.00, "total_expenses": 25.00}, {"timeframe": "2025-01-01..2025-12-31", "net_income": 0, "property_id": "c1000000-0000-4000-8000-00000000a003", "property_name": "Delta Lot", "total_revenue": 0, "occupancy_rate": 0.00, "total_expenses": 0}], "owner_b_tax_2025": [{"timeframe": "2025-01-01..2025-12-31", "net_income": 0, "property_id": "c1000000-0000-4000-8000-00000000b001", "property_name": "Bravo Place", "total_revenue": 0, "occupancy_rate": 100.00, "total_expenses": 0}, {"timeframe": "2025-01-01..2025-12-31", "net_income": 0, "property_id": "c1000000-0000-4000-8000-00000000b002", "property_name": "Cedar Row", "total_revenue": 0, "occupancy_rate": 100.00, "total_expenses": 0}], "owner_a_beta_2025": [{"timeframe": "2025-01-01..2025-12-31", "net_income": -25.00, "property_id": "c1000000-0000-4000-8000-00000000a002", "property_name": "Beta House", "total_revenue": 0, "occupancy_rate": 100.00, "total_expenses": 25.00}], "owner_c_all_count": 100, "owner_c_last_name": "Lot 100", "owner_c_limit_5_count": 5, "execute_ledger_helpers": {"public.rent_ledger_leases(uuid)": {"anon": false, "service_role": true, "authenticated": true}, "public.rent_ledger_receipts(uuid)": {"anon": false, "service_role": true, "authenticated": true}}, "backwards_range_sqlstate": null, "guard_refuses_another_owner": true}';

type PerformanceLine = Record<string, unknown> & {
	owner_a_tax_2025: Record<string, unknown>[];
	owner_a_30d: Record<string, unknown>[];
};

/** The replayed performance line, parsed, for a test to edit. */
function performanceLine(): PerformanceLine {
	return JSON.parse(REPLAYED_PERFORMANCE_LINE);
}

/** The replayed line with one column of one row of one call replaced. */
function withRowValue(
	label: "owner_a_tax_2025" | "owner_a_30d",
	index: number,
	key: string,
	value: unknown,
): string {
	const parsed = performanceLine();
	const rows = parsed[label].map((row, at) =>
		at === index ? { ...row, [key]: value } : row,
	);
	return JSON.stringify({ ...parsed, [label]: rows });
}

describe("assertPropertyPerformanceRentReceived", () => {
	it("passes on the line the replayed stack printed", () => {
		const result = assertPropertyPerformanceRentReceived(
			`${REPLAYED_PERFORMANCE_LINE}\n`,
		);
		expect(result.ok).toBe(true);
		expect(result.message).toContain("reports rent received");
		expect(result.message).toContain("2026-10-03/2026-11-02");
	});

	it("names the hard-coded body when production's rows come back", () => {
		const result = assertPropertyPerformanceRentReceived(
			PRODUCTION_PERFORMANCE_LINE,
		);
		expect(result.ok).toBe(false);
		expect(result.message).toContain("hard-coded body before 20261110123116");
		expect(result.message).not.toContain("expected 2750.5");
	});

	it("does not call it the hard-coded body when the window is stated", () => {
		const parsed = JSON.parse(PRODUCTION_PERFORMANCE_LINE);
		const rows = parsed.owner_a_tax_2025.map(
			(row: Record<string, unknown>) => ({
				...row,
				timeframe: "2025-01-01/2025-12-31",
			}),
		);
		const result = assertPropertyPerformanceRentReceived(
			JSON.stringify({ ...parsed, owner_a_tax_2025: rows }),
		);
		expect(result.ok).toBe(false);
		expect(result.message).not.toContain("hard-coded body");
		expect(result.message).toContain(
			"owner_a_limit_1[0].total_revenue: expected 2750.5, got 0",
		);
	});

	it("does not call it the hard-coded body when one row's revenue is right", () => {
		const parsed = JSON.parse(PRODUCTION_PERFORMANCE_LINE);
		const rows = parsed.owner_a_tax_2025.map(
			(row: Record<string, unknown>, at: number) =>
				at === 1 ? { ...row, total_revenue: 750 } : row,
		);
		const result = assertPropertyPerformanceRentReceived(
			JSON.stringify({ ...parsed, owner_a_tax_2025: rows }),
		);
		expect(result.ok).toBe(false);
		expect(result.message).not.toContain("hard-coded body");
		expect(result.message).toContain(
			'owner_a_limit_1[0].timeframe: expected "2025-01-01/2025-12-31", got "2025-01-01..2025-12-31"',
		);
	});

	it("reports an empty tax-year call as missing rows, not as the old body", () => {
		const result = assertPropertyPerformanceRentReceived(
			JSON.stringify({ ...performanceLine(), owner_a_tax_2025: [] }),
		);
		expect(result.ok).toBe(false);
		expect(result.message).not.toContain("hard-coded body");
		expect(result.message).toContain(
			"owner_a_tax_2025: expected 5 rows, got 0",
		);
	});

	it("fails when the tax year is read as the last 30 days", () => {
		const result = assertPropertyPerformanceRentReceived(
			withRowValue("owner_a_tax_2025", 0, "total_expenses", 106),
		);
		expect(result.ok).toBe(false);
		expect(result.message).toContain(
			"owner_a_tax_2025[0].total_expenses: expected 200.25, got 106",
		);
	});

	it("fails when an expense dated in the future counts in the trailing window", () => {
		const result = assertPropertyPerformanceRentReceived(
			withRowValue("owner_a_30d", 0, "total_expenses", 106),
		);
		expect(result.ok).toBe(false);
		expect(result.message).toContain(
			"owner_a_30d[0].total_expenses: expected 40, got 106",
		);
	});

	it("fails when a reversal is not netted", () => {
		const result = assertPropertyPerformanceRentReceived(
			withRowValue("owner_a_30d", 0, "total_revenue", 420.25),
		);
		expect(result.ok).toBe(false);
		expect(result.message).toContain(
			"owner_a_30d[0].total_revenue: expected -79.75, got 420.25",
		);
	});

	it("fails when another owner's lease reaches a property", () => {
		const result = assertPropertyPerformanceRentReceived(
			withRowValue("owner_a_tax_2025", 1, "total_revenue", 972),
		);
		expect(result.ok).toBe(false);
		expect(result.message).toContain(
			"owner_a_tax_2025[1].total_revenue: expected 750, got 972",
		);
	});

	it("fails when net income is not revenue less expenses", () => {
		const result = assertPropertyPerformanceRentReceived(
			withRowValue("owner_a_tax_2025", 0, "net_income", -200.25),
		);
		expect(result.ok).toBe(false);
		expect(result.message).toContain(
			"owner_a_tax_2025[0].net_income: expected 2550.25, got -200.25",
		);
	});

	it("computes the trailing window from the day the fixture ran", () => {
		const result = assertPropertyPerformanceRentReceived(
			JSON.stringify({ ...performanceLine(), today: "2026-11-03" }),
		);
		expect(result.ok).toBe(false);
		expect(result.message).toContain(
			'owner_a_30d[0].timeframe: expected "2026-10-04/2026-11-03", got "2026-10-03/2026-11-02"',
		);
	});

	it("crosses a month and a year boundary when it computes the window", () => {
		const result = assertPropertyPerformanceRentReceived(
			JSON.stringify({ ...performanceLine(), today: "2027-01-15" }),
		);
		expect(result.ok).toBe(false);
		expect(result.message).toContain('expected "2026-12-16/2027-01-15"');
	});

	it("states the trailing window it is given on every trailing row", () => {
		const expected = expectedPropertyPerformance("2026-10-03/2026-11-02");
		for (const row of [...expected.owner_a_30d, ...expected.owner_a_default]) {
			expect(row.timeframe).toBe("2026-10-03/2026-11-02");
		}
	});

	it.each([
		["absent", undefined],
		["not a string", 20261102],
		["no calendar day", "2026-02-30"],
		["not a date", "today"],
	])(
		"fails on a today that is %s, calling it a broken fixture",
		(_what, today) => {
			const result = assertPropertyPerformanceRentReceived(
				JSON.stringify({ ...performanceLine(), today }),
			);
			expect(result.ok).toBe(false);
			expect(result.message).toContain("printed no usable `today`");
		},
	);

	it("fails when a call returns a row too few, naming the count", () => {
		const parsed = performanceLine();
		const result = assertPropertyPerformanceRentReceived(
			JSON.stringify({
				...parsed,
				owner_a_30d: parsed.owner_a_30d.slice(0, 2),
			}),
		);
		expect(result.ok).toBe(false);
		expect(result.message).toContain("owner_a_30d: expected 3 rows, got 2");
	});

	it("fails when a call is missing, naming it", () => {
		const { owner_a_limit_1: _omitted, ...rest } = performanceLine();
		const result = assertPropertyPerformanceRentReceived(JSON.stringify(rest));
		expect(result.ok).toBe(false);
		expect(result.message).toContain(
			"owner_a_limit_1: absent or not an array of rows",
		);
	});

	it("fails on a figure that arrives as a string", () => {
		const result = assertPropertyPerformanceRentReceived(
			withRowValue("owner_a_tax_2025", 0, "total_revenue", "2750.50"),
		);
		expect(result.ok).toBe(false);
		expect(result.message).toContain(
			'owner_a_tax_2025[0].total_revenue: expected 2750.5, got "2750.50"',
		);
	});

	it("fails when the year-end summary and its table count different receipts", () => {
		const parsed = performanceLine();
		const result = assertPropertyPerformanceRentReceived(
			JSON.stringify({
				...parsed,
				owner_b_tie: {
					...(parsed["owner_b_tie"] as object),
					table_total: 1100,
				},
			}),
		);
		expect(result.ok).toBe(false);
		expect(result.message).toContain(
			"owner_b_tie: the year-end summary reads 1350 of 2025 rent received and its table 1100; both must be 1350.",
		);
	});

	it("fails when the summary differs from a table that reads the year's figure", () => {
		const result = assertPropertyPerformanceRentReceived(
			JSON.stringify({
				...performanceLine(),
				owner_b_tie: {
					collected_2025_end: 1500,
					collected_2024_end: 55,
					expense_total: 10,
					table_total: 1350,
					table_expenses: 10,
				},
			}),
		);
		expect(result.ok).toBe(false);
		expect(result.message).toContain(
			"owner_b_tie: the year-end summary reads 1445 of 2025 rent received and its table 1350",
		);
	});

	it("fails when the two agree on a figure that is not the year's", () => {
		const result = assertPropertyPerformanceRentReceived(
			JSON.stringify({
				...performanceLine(),
				owner_b_tie: {
					collected_2025_end: 1495,
					collected_2024_end: 55,
					expense_total: 10,
					table_total: 1440,
					table_expenses: 10,
				},
			}),
		);
		expect(result.ok).toBe(false);
		expect(result.message).toContain(
			"owner_b_tie: the year-end summary reads 1440 of 2025 rent received and its table 1440",
		);
	});

	it("compares the tie in whole cents", () => {
		const result = assertPropertyPerformanceRentReceived(
			JSON.stringify({
				...performanceLine(),
				owner_b_tie: {
					collected_2025_end: 1350.1 + 1349.9 - 1349.9,
					collected_2024_end: 0.1,
					expense_total: 0.1 + 0.2 + 9.7,
					table_total: 1350,
					table_expenses: 10,
				},
			}),
		);
		expect(result.message).not.toContain("owner_b_tie");
	});

	it("fails when the tie was not reported", () => {
		const { owner_b_tie: _omitted, ...rest } = performanceLine();
		const result = assertPropertyPerformanceRentReceived(JSON.stringify(rest));
		expect(result.ok).toBe(false);
		expect(result.message).toContain(
			"owner_b_tie: expected five numbers, got undefined",
		);
	});

	it("reports a tie with no year-end figure as missing, not as a mismatch", () => {
		const parsed = performanceLine();
		const result = assertPropertyPerformanceRentReceived(
			JSON.stringify({
				...parsed,
				owner_b_tie: {
					...(parsed["owner_b_tie"] as object),
					collected_2025_end: null,
				},
			}),
		);
		expect(result.ok).toBe(false);
		expect(result.message).toContain("owner_b_tie: expected five numbers");
		expect(result.message).not.toContain(
			"owner_b_tie: the year-end summary reads",
		);
	});

	it("fails when the summary's expenses differ from a table that reads the year's", () => {
		const parsed = performanceLine();
		const result = assertPropertyPerformanceRentReceived(
			JSON.stringify({
				...parsed,
				owner_b_tie: {
					...(parsed["owner_b_tie"] as object),
					expense_total: 0,
				},
			}),
		);
		expect(result.ok).toBe(false);
		expect(result.message).toContain(
			"owner_b_tie: the year-end summary reads 0 of 2025 expenses and its table 10; both must be 10.",
		);
	});

	it("fails when owner A's tie was not reported", () => {
		const { owner_a_tie: _omitted, ...rest } = performanceLine();
		const result = assertPropertyPerformanceRentReceived(JSON.stringify(rest));
		expect(result.ok).toBe(false);
		expect(result.message).toContain(
			"owner_a_tie: expected five numbers, got undefined",
		);
	});

	it("fails when a tie lacks its expense figures", () => {
		const parsed = performanceLine();
		const { expense_total: _omitted, ...tie } = parsed["owner_a_tie"] as Record<
			string,
			unknown
		>;
		const result = assertPropertyPerformanceRentReceived(
			JSON.stringify({ ...parsed, owner_a_tie: tie }),
		);
		expect(result.ok).toBe(false);
		expect(result.message).toContain("owner_a_tie: expected five numbers");
	});

	it("fails when a property deleted after the year drops out of its table", () => {
		// The body before: Gamma Flats (deleted, 333.00 received in 2025) and
		// Echo Barn (deleted, 12.00 spent) not listed, so the table is short.
		const parsed = performanceLine();
		const result = assertPropertyPerformanceRentReceived(
			JSON.stringify({
				...parsed,
				owner_a_tax_2025: parsed.owner_a_tax_2025.slice(0, 3),
				owner_a_tie: {
					...(parsed["owner_a_tie"] as object),
					table_total: 3500.5,
					table_expenses: 300.25,
				},
			}),
		);
		expect(result.ok).toBe(false);
		expect(result.message).toContain(
			"owner_a_tax_2025: expected 5 rows, got 3",
		);
		expect(result.message).toContain(
			"owner_a_tie: the year-end summary reads 3833.5 of 2025 rent received and its table 3500.5; both must be 3833.5.",
		);
		expect(result.message).toContain(
			"owner_a_tie: the year-end summary reads 312.25 of 2025 expenses and its table 300.25; both must be 312.25.",
		);
	});

	it("fails when a deleted property is listed for a trailing window", () => {
		const parsed = performanceLine();
		const gamma = {
			property_id: "c1000000-0000-4000-8000-00000000a004",
			property_name: "Gamma Flats",
			occupancy_rate: 100,
			total_revenue: 33,
			total_expenses: 0,
			net_income: 33,
			timeframe: "2026-10-03/2026-11-02",
		};
		const result = assertPropertyPerformanceRentReceived(
			JSON.stringify({
				...parsed,
				owner_a_30d: [...parsed.owner_a_30d, gamma],
			}),
		);
		expect(result.ok).toBe(false);
		expect(result.message).toContain("owner_a_30d: expected 3 rows, got 4");
	});

	it("fails when a deleted property with nothing in the year is listed", () => {
		const parsed = performanceLine();
		const foxtrot = {
			property_id: "c1000000-0000-4000-8000-00000000a006",
			property_name: "Foxtrot Mews",
			occupancy_rate: 0,
			total_revenue: 0,
			total_expenses: 0,
			net_income: 0,
			timeframe: "2025-01-01/2025-12-31",
		};
		const result = assertPropertyPerformanceRentReceived(
			JSON.stringify({
				...parsed,
				owner_a_tax_2025: [...parsed.owner_a_tax_2025, foxtrot],
			}),
		);
		expect(result.ok).toBe(false);
		expect(result.message).toContain(
			"owner_a_tax_2025: expected 5 rows, got 6",
		);
	});

	it("fails when the summary's expenses and the table's differ", () => {
		const parsed = performanceLine();
		const result = assertPropertyPerformanceRentReceived(
			JSON.stringify({
				...parsed,
				owner_b_tie: {
					...(parsed["owner_b_tie"] as object),
					table_expenses: 0,
				},
			}),
		);
		expect(result.ok).toBe(false);
		expect(result.message).toContain(
			"owner_b_tie: the year-end summary reads 10 of 2025 expenses and its table 0; both must be 10.",
		);
	});

	it("fails when the expenses agree on a figure that is not the year's", () => {
		const parsed = performanceLine();
		const result = assertPropertyPerformanceRentReceived(
			JSON.stringify({
				...parsed,
				owner_a_tie: {
					...(parsed["owner_a_tie"] as object),
					expense_total: 300.25,
					table_expenses: 300.25,
				},
			}),
		);
		expect(result.ok).toBe(false);
		expect(result.message).toContain(
			"owner_a_tie: the year-end summary reads 300.25 of 2025 expenses and its table 300.25; both must be 312.25.",
		);
	});

	it.each([
		["owner_c_keyset_1", "rows", 100],
		["owner_c_keyset_1", "distinct", 100],
		["owner_c_keyset_1", "calls", 101],
		["owner_c_keyset_1", "largest_page", 2],
		["owner_c_keyset_1", "last_page", 0],
		["owner_c_keyset_1", "in_id_order", false],
		["owner_c_keyset_1", "every_property_once", false],
		["owner_c_keyset_50", "rows", 150],
		["owner_c_keyset_50", "distinct", 50],
		["owner_c_keyset_50", "calls", 3],
		["owner_c_keyset_50", "largest_page", 101],
		["owner_c_keyset_50", "last_page", 50],
		["owner_c_keyset_50", "in_id_order", false],
		["owner_c_keyset_50", "every_property_once", false],
		["owner_a_keyset", "rows", 4],
		["owner_a_keyset", "one_page_matches_default", false],
		["owner_a_keyset", "one_a_page_matches_default", false],
	])(
		"fails when %s.%s reads %j: a keyset page lost, repeated or reordered a property, or changed a figure",
		(label, key, value) => {
			const parsed = performanceLine();
			const result = assertPropertyPerformanceRentReceived(
				JSON.stringify({
					...parsed,
					[label]: { ...(parsed[label] as object), [key]: value },
				}),
			);
			expect(result.ok).toBe(false);
			expect(result.message).toContain(`${label}.${key}: expected`);
		},
	);

	it.each(["owner_c_keyset_1", "owner_c_keyset_50", "owner_a_keyset"])(
		"fails when %s was not reported",
		(label) => {
			const { [label]: _omitted, ...rest } = performanceLine();
			const result = assertPropertyPerformanceRentReceived(
				JSON.stringify(rest),
			);
			expect(result.ok).toBe(false);
			expect(result.message).toContain(`${label}: absent or not an object`);
		},
	);

	it.each([null, "00000", "42501"])(
		"fails when a cursor without p_keyset reads %j instead of 22023",
		(state) => {
			const result = assertPropertyPerformanceRentReceived(
				JSON.stringify({
					...performanceLine(),
					keyset_cursor_without_keyset_sqlstate: state,
				}),
			);
			expect(result.ok).toBe(false);
			expect(result.message).toContain(
				`keyset_cursor_without_keyset_sqlstate: expected "22023", got ${JSON.stringify(state)}`,
			);
		},
	);

	it.each([
		["owner_c_all_count", 100],
		["owner_c_last_name", "Lot 100"],
		["owner_c_limit_5_count", 101],
	])(
		"fails when %s reads %j: a list cut short, or a limit ignored",
		(key, value) => {
			const result = assertPropertyPerformanceRentReceived(
				JSON.stringify({ ...performanceLine(), [key]: value }),
			);
			expect(result.ok).toBe(false);
			expect(result.message).toContain(`${key}: expected`);
		},
	);

	it.each([
		["public.rent_ledger_leases(uuid)", "anon", true],
		["public.rent_ledger_leases(uuid)", "authenticated", false],
		["public.rent_ledger_receipts(uuid)", "service_role", false],
	])("fails when %s's %s grant is %s", (helper, role, value) => {
		const parsed = performanceLine();
		const helpers = parsed["execute_ledger_helpers"] as Record<
			string,
			Record<string, unknown>
		>;
		const grants = helpers[helper];
		if (grants) grants[role] = value;
		const result = assertPropertyPerformanceRentReceived(
			JSON.stringify(parsed),
		);
		expect(result.ok).toBe(false);
		expect(result.message).toContain(
			`execute_ledger_helpers.${helper}.${role}: expected ${!value}, got ${value}`,
		);
	});

	it("fails when the ledger helpers' grants were not reported", () => {
		const { execute_ledger_helpers: _omitted, ...rest } = performanceLine();
		const result = assertPropertyPerformanceRentReceived(JSON.stringify(rest));
		expect(result.ok).toBe(false);
		expect(result.message).toContain(
			"execute_ledger_helpers.public.rent_ledger_leases(uuid): absent or not an object",
		);
	});

	it("fails when a backwards range is accepted", () => {
		const result = assertPropertyPerformanceRentReceived(
			JSON.stringify({ ...performanceLine(), backwards_range_sqlstate: null }),
		);
		expect(result.ok).toBe(false);
		expect(result.message).toContain(
			'backwards_range_sqlstate: expected "22023", got null',
		);
	});

	it("fails when a backwards range raises something else", () => {
		const result = assertPropertyPerformanceRentReceived(
			JSON.stringify({
				...performanceLine(),
				backwards_range_sqlstate: "22008",
			}),
		);
		expect(result.ok).toBe(false);
		expect(result.message).toContain(
			'backwards_range_sqlstate: expected "22023", got "22008"',
		);
	});

	it("fails when the guard lets owner A read owner B's rows", () => {
		const result = assertPropertyPerformanceRentReceived(
			JSON.stringify({
				...performanceLine(),
				guard_refuses_another_owner: false,
			}),
		);
		expect(result.ok).toBe(false);
		expect(result.message).toContain(
			"guard_refuses_another_owner: expected true, got false",
		);
	});

	it("fails when the fixture did not report the guard at all", () => {
		const { guard_refuses_another_owner: _omitted, ...rest } =
			performanceLine();
		const result = assertPropertyPerformanceRentReceived(JSON.stringify(rest));
		expect(result.ok).toBe(false);
		expect(result.message).toContain(
			"guard_refuses_another_owner: expected true, got undefined",
		);
	});

	it("fails when anon can execute the function", () => {
		const result = assertPropertyPerformanceRentReceived(
			JSON.stringify({
				...performanceLine(),
				execute: { anon: true, authenticated: true, service_role: true },
			}),
		);
		expect(result.ok).toBe(false);
		expect(result.message).toContain("execute.anon: expected false, got true");
	});

	it("fails on no output, calling it a broken fixture rather than a wrong row", () => {
		const result = assertPropertyPerformanceRentReceived("\n  \n");
		expect(result.ok).toBe(false);
		expect(result.message).toContain("printed nothing");
		expect(result.message).not.toContain("does not return the rows");
	});

	it.each([
		["not JSON", "INSERT 0 1"],
		["a JSON array", "[1, 2]"],
		["a JSON scalar", "0"],
	])("fails on output that is %s", (_what, raw) => {
		const result = assertPropertyPerformanceRentReceived(raw);
		expect(result.ok).toBe(false);
		expect(result.message).toContain("did not print a JSON object");
	});
});

/**
 * The line `scripts/migration-replay-owner-figures.sql` printed against the
 * replayed stack with 20261110123118..20261110123124 and 20261110123126
 * applied, verbatim, with the stack's clock at 2026-11-02 (recorded
 * 2026-11-05, once a terminated lease counted on the days it ran). Every
 * window and month in it follows from `today`, which the assertion computes
 * them from, so the line stays valid on any later day. 66.3.1 renamed the
 * `execute` keys to the new `(…, date)` signatures by hand; the values are the
 * recorded ones, and the keys no longer sit in the jsonb order Postgres prints.
 * 66.4 edited the expense summaries by hand to what _expense_readers returns
 * once the four expense migrations apply: every category is a slug (owner B's
 * four calls repairs; owner C's year to date repairs 357.50 and the fixture's
 * supplies 30.00, 387.50 in all, +61.46%), not a vendor name.
 * _occupancy_trends_calendar_months (2026-12-20) replaced occupancy_series_a
 * and position_a_months with what its body and the fixture's month-end
 * helper calls return for 2026-11-02: each past month is the calendar month,
 * counted on its last day, and the helper is read on that day. Those two
 * arrays were not printed by a replayed stack: they are the output of the
 * new body and of dashboard_lease_position run in PGlite (PostgreSQL 17.5) on
 * owner A's seed of the fixture, in Postgres's key order and scales, and the
 * first migration-replay run confirms them.
 */
const REPLAYED_FIGURES_LINE =
	'{"today": "2026-11-02", "execute": {"public.get_dashboard_stats(uuid,date)": {"anon": false, "service_role": true, "authenticated": true}, "public.get_dashboard_data_v2(uuid,date)": {"anon": false, "service_role": true, "authenticated": true}, "public.get_maintenance_analytics(uuid,date)": {"anon": false, "service_role": true, "authenticated": true}, "public.dashboard_lease_position(uuid,date)": {"anon": false, "service_role": true, "authenticated": true}, "public.get_expense_summary(uuid,date,date,date)": {"anon": false, "service_role": true, "authenticated": true}, "public.get_financial_overview(uuid,date,date,date)": {"anon": false, "service_role": true, "authenticated": true}, "public.get_occupancy_trends_optimized(uuid,integer,date)": {"anon": false, "service_role": true, "authenticated": true}}, "maintenance_a": {"total_cost": 790.50, "average_cost": 197.63, "monthly_cost": [{"cost": 0, "month": "2025-12"}, {"cost": 0, "month": "2026-01"}, {"cost": 0, "month": "2026-02"}, {"cost": 0, "month": "2026-03"}, {"cost": 0, "month": "2026-04"}, {"cost": 0, "month": "2026-05"}, {"cost": 0, "month": "2026-06"}, {"cost": 0, "month": "2026-07"}, {"cost": 0, "month": "2026-08"}, {"cost": 250.50, "month": "2026-09"}, {"cost": 110.00, "month": "2026-10"}, {"cost": 30.00, "month": "2026-11"}], "trendsOverTime": [{"month": "2025-12", "pending": 1, "completed": 0, "avg_resolution_hours": null}, {"month": "2026-01", "pending": 1, "completed": 0, "avg_resolution_hours": null}, {"month": "2026-02", "pending": 1, "completed": 0, "avg_resolution_hours": null}, {"month": "2026-03", "pending": 1, "completed": 0, "avg_resolution_hours": null}, {"month": "2026-04", "pending": 1, "completed": 0, "avg_resolution_hours": null}, {"month": "2026-05", "pending": 1, "completed": 0, "avg_resolution_hours": null}, {"month": "2026-06", "pending": 1, "completed": 0, "avg_resolution_hours": null}, {"month": "2026-07", "pending": 2, "completed": 0, "avg_resolution_hours": null}, {"month": "2026-08", "pending": 4, "completed": 0, "avg_resolution_hours": null}, {"month": "2026-09", "pending": 4, "completed": 1, "avg_resolution_hours": 48.33}, {"month": "2026-10", "pending": 4, "completed": 1, "avg_resolution_hours": 1406.00}, {"month": "2026-11", "pending": 3, "completed": 1, "avg_resolution_hours": 734.00}], "costed_requests": 4, "vendor_performance": [{"jobs": 1, "total_spend": 400.00, "vendor_name": "Roof Co"}, {"jobs": 2, "total_spend": 260.50, "vendor_name": "Plumber"}, {"jobs": 1, "total_spend": 100.00, "vendor_name": "Heat Co"}, {"jobs": 1, "total_spend": 30.00, "vendor_name": null}]}, "dashboard_v2_a": {"units": {"total": 4, "vacant": 2, "occupied": 2, "available": 2, "averageRent": 900.0000000000000000, "maintenance": 0, "occupancyRate": 50.00, "occupancyChange": -25.00, "totalActualRent": 2200, "totalPotentialRent": 3600, "occupancyChangeWindow": "2026-10-03/2026-11-02"}, "revenue": {"growth": -25.26, "yearly": 26400, "monthly": 2200, "growthWindow": "2026-10-03/2026-11-02"}, "time_series": {"occupancy_rate": [{"date": "2026-10-04", "value": 100.00}, {"date": "2026-10-05", "value": 100.00}, {"date": "2026-10-06", "value": 100.00}, {"date": "2026-10-07", "value": 100.00}, {"date": "2026-10-08", "value": 100.00}, {"date": "2026-10-09", "value": 100.00}, {"date": "2026-10-10", "value": 100.00}, {"date": "2026-10-11", "value": 100.00}, {"date": "2026-10-12", "value": 100.00}, {"date": "2026-10-13", "value": 100.00}, {"date": "2026-10-14", "value": 75.00}, {"date": "2026-10-15", "value": 75.00}, {"date": "2026-10-16", "value": 75.00}, {"date": "2026-10-17", "value": 75.00}, {"date": "2026-10-18", "value": 75.00}, {"date": "2026-10-19", "value": 75.00}, {"date": "2026-10-20", "value": 75.00}, {"date": "2026-10-21", "value": 75.00}, {"date": "2026-10-22", "value": 75.00}, {"date": "2026-10-23", "value": 75.00}, {"date": "2026-10-24", "value": 50.00}, {"date": "2026-10-25", "value": 50.00}, {"date": "2026-10-26", "value": 50.00}, {"date": "2026-10-27", "value": 50.00}, {"date": "2026-10-28", "value": 50.00}, {"date": "2026-10-29", "value": 50.00}, {"date": "2026-10-30", "value": 50.00}, {"date": "2026-10-31", "value": 50.00}, {"date": "2026-11-01", "value": 50.00}, {"date": "2026-11-02", "value": 75.00}], "monthly_revenue": [{"date": "2026-10-04", "value": 3255}, {"date": "2026-10-05", "value": 2955}, {"date": "2026-10-06", "value": 2955}, {"date": "2026-10-07", "value": 2955}, {"date": "2026-10-08", "value": 2955}, {"date": "2026-10-09", "value": 2955}, {"date": "2026-10-10", "value": 2955}, {"date": "2026-10-11", "value": 2955}, {"date": "2026-10-12", "value": 2955}, {"date": "2026-10-13", "value": 2955}, {"date": "2026-10-14", "value": 2355}, {"date": "2026-10-15", "value": 2355}, {"date": "2026-10-16", "value": 2355}, {"date": "2026-10-17", "value": 2355}, {"date": "2026-10-18", "value": 2355}, {"date": "2026-10-19", "value": 2355}, {"date": "2026-10-20", "value": 2355}, {"date": "2026-10-21", "value": 2355}, {"date": "2026-10-22", "value": 2355}, {"date": "2026-10-23", "value": 2355}, {"date": "2026-10-24", "value": 1555}, {"date": "2026-10-25", "value": 1555}, {"date": "2026-10-26", "value": 1555}, {"date": "2026-10-27", "value": 1555}, {"date": "2026-10-28", "value": 2755}, {"date": "2026-10-29", "value": 2755}, {"date": "2026-10-30", "value": 2755}, {"date": "2026-10-31", "value": 3005}, {"date": "2026-11-01", "value": 3005}, {"date": "2026-11-02", "value": 2470}], "monthly_revenue_6mo": [{"month": "2026-06", "value": 2450}, {"month": "2026-07", "value": 3005}, {"month": "2026-08", "value": 3005}, {"month": "2026-09", "value": 3005}, {"month": "2026-10", "value": 3005}, {"month": "2026-11", "value": 2470}]}, "trend_revenue": {"trend": "down", "change": -835, "window": "2026-10-03/2026-11-02", "current": 2470, "previous": 3305, "percentChange": -25.26}, "trend_tenants": {"trend": "up", "change": 1, "window": "2026-10-03/2026-11-02", "current": 4, "previous": 3, "percentChange": 33.33}, "trend_occupancy": {"trend": "down", "change": -25.00, "window": "2026-10-03/2026-11-02", "current": 75.00, "previous": 100.00, "percentChange": -25.00}, "maintenance_open": 3, "trend_maintenance": {"trend": "down", "change": -1, "window": "2026-10-03/2026-11-02", "current": 3, "previous": 4, "percentChange": -25.00}, "property_open_maintenance": {"North Court": 3}}, "dashboard_v2_b": {"units": {"total": 1, "vacant": 0, "occupied": 1, "available": 0, "averageRent": 700.0000000000000000, "maintenance": 0, "occupancyRate": 100.00, "occupancyChange": 100.00, "totalActualRent": 700, "totalPotentialRent": 700, "occupancyChangeWindow": "2026-10-03/2026-11-02"}, "revenue": {"growth": null, "yearly": 8400, "monthly": 700, "growthWindow": "2026-10-03/2026-11-02"}, "trend_revenue": {"trend": "up", "change": 700, "window": "2026-10-03/2026-11-02", "current": 700, "previous": 0, "percentChange": null}, "trend_tenants": {"trend": "up", "change": 1, "window": "2026-10-03/2026-11-02", "current": 1, "previous": 0, "percentChange": null}, "trend_occupancy": {"trend": "up", "change": 100.00, "window": "2026-10-03/2026-11-02", "current": 100.00, "previous": 0.00, "percentChange": null}, "maintenance_open": 2, "trend_maintenance": {"trend": "up", "change": 1, "window": "2026-10-03/2026-11-02", "current": 2, "previous": 1, "percentChange": 100.00}, "property_open_maintenance": {"West Place": 2}}, "dashboard_v2_c": {"units": {"total": 3, "vacant": 2, "occupied": 1, "available": 2, "averageRent": 500.0000000000000000, "maintenance": 0, "occupancyRate": 33.33, "occupancyChange": 33.33, "totalActualRent": 500, "totalPotentialRent": 1500, "occupancyChangeWindow": "2026-10-03/2026-11-02"}, "revenue": {"growth": null, "yearly": 6000, "monthly": 500, "growthWindow": "2026-10-03/2026-11-02"}, "trend_revenue": {"trend": "up", "change": 500, "window": "2026-10-03/2026-11-02", "current": 500, "previous": 0, "percentChange": null}, "trend_occupancy": {"trend": "up", "change": 33.33, "window": "2026-10-03/2026-11-02", "current": 33.33, "previous": 0.00, "percentChange": null}}, "overview_b_2025": {"overview": {"net_income": 7251.00, "total_revenue": 8400, "total_expenses": 1149.00}, "lease_profitability": {"leases": [{"net": 600.00, "expenses": 100.00, "lease_id": "d4000000-0000-4000-8000-0000000000b2", "tenant_name": "Flo West", "unit_number": "W1", "property_name": "West Place", "rent_received": 700.00, "property_deleted": false}, {"net": 590.00, "expenses": 50.00, "lease_id": "d4000000-0000-4000-8000-0000000000b3", "tenant_name": "Hal West", "unit_number": "W1", "property_name": "West Place", "rent_received": 640.00, "property_deleted": false}], "window": "2025-01-01/2025-12-31"}}, "position_a_then": {"tenant_count": 3, "occupancy_rate": 100.00, "scheduled_rent": 3305}, "position_nobody": {"tenant_count": 0, "occupancy_rate": 0, "scheduled_rent": 0}, "position_a_today": {"tenant_count": 4, "occupancy_rate": 75.00, "scheduled_rent": 2470}, "dashboard_stats_a": {"units": {"total": 4, "vacant": 2, "occupied": 2, "available": 2, "averageRent": 900.0000000000000000, "maintenance": 0, "occupancyRate": 50.00, "occupancyChange": -25.00, "totalActualRent": 2200, "totalPotentialRent": 3600, "occupancyChangeWindow": "2026-10-03/2026-11-02"}, "revenue": {"growth": -25.26, "yearly": 86400, "monthly": 7200, "growthWindow": "2026-10-03/2026-11-02"}, "maintenance_open": 3}, "dashboard_stats_b": {"units": {"total": 1, "vacant": 0, "occupied": 1, "available": 0, "averageRent": 700.0000000000000000, "maintenance": 0, "occupancyRate": 100.00, "occupancyChange": 100.00, "totalActualRent": 700, "totalPotentialRent": 700, "occupancyChangeWindow": "2026-10-03/2026-11-02"}, "revenue": {"growth": null, "yearly": 8400, "monthly": 700, "growthWindow": "2026-10-03/2026-11-02"}, "maintenance_open": 2}, "dashboard_stats_c": {"units": {"total": 3, "vacant": 2, "occupied": 1, "available": 2, "averageRent": 500.0000000000000000, "maintenance": 0, "occupancyRate": 33.33, "occupancyChange": 33.33, "totalActualRent": 500, "totalPotentialRent": 1500, "occupancyChangeWindow": "2026-10-03/2026-11-02"}, "revenue": {"growth": null, "yearly": 6000, "monthly": 500, "growthWindow": "2026-10-03/2026-11-02"}}, "overview_a_future": {"lease_profitability": {"leases": [], "window": "2027-05-20/2027-05-22"}}, "overview_a_window": {"overview": {"net_income": 86039.50, "total_revenue": 86400, "total_expenses": 360.50}, "lease_profitability": {"leases": [{"net": 5000.00, "expenses": 0, "lease_id": "d4000000-0000-4000-8000-0000000000a8", "tenant_name": "Ed South", "unit_number": "S1", "property_name": "South House", "rent_received": 5000.00, "property_deleted": true}, {"net": 1639.50, "expenses": 360.50, "lease_id": "d4000000-0000-4000-8000-0000000000a1", "tenant_name": "Ann North", "unit_number": "N1", "property_name": "North Court", "rent_received": 2000.00, "property_deleted": false}, {"net": 800.00, "expenses": 0, "lease_id": "d4000000-0000-4000-8000-0000000000a2", "tenant_name": "Bea North", "unit_number": "N2", "property_name": "North Court", "rent_received": 800.00, "property_deleted": false}], "window": "2026-09-01/2026-10-06"}}, "position_a_months": [{"months_ago": 1, "occupancy_rate": 50.00}, {"months_ago": 2, "occupancy_rate": 100.00}, {"months_ago": 3, "occupancy_rate": 100.00}, {"months_ago": 4, "occupancy_rate": 100.00}, {"months_ago": 5, "occupancy_rate": 75.00}, {"months_ago": 6, "occupancy_rate": 75.00}, {"months_ago": 7, "occupancy_rate": 75.00}, {"months_ago": 8, "occupancy_rate": 50.00}, {"months_ago": 9, "occupancy_rate": 50.00}, {"months_ago": 10, "occupancy_rate": 75.00}, {"months_ago": 11, "occupancy_rate": 50.00}], "maintenance_nobody": {"total_cost": 0, "average_cost": null, "monthly_cost": [{"cost": 0, "month": "2025-12"}, {"cost": 0, "month": "2026-01"}, {"cost": 0, "month": "2026-02"}, {"cost": 0, "month": "2026-03"}, {"cost": 0, "month": "2026-04"}, {"cost": 0, "month": "2026-05"}, {"cost": 0, "month": "2026-06"}, {"cost": 0, "month": "2026-07"}, {"cost": 0, "month": "2026-08"}, {"cost": 0, "month": "2026-09"}, {"cost": 0, "month": "2026-10"}, {"cost": 0, "month": "2026-11"}], "trendsOverTime": [{"month": "2025-12", "pending": 0, "completed": 0, "avg_resolution_hours": null}, {"month": "2026-01", "pending": 0, "completed": 0, "avg_resolution_hours": null}, {"month": "2026-02", "pending": 0, "completed": 0, "avg_resolution_hours": null}, {"month": "2026-03", "pending": 0, "completed": 0, "avg_resolution_hours": null}, {"month": "2026-04", "pending": 0, "completed": 0, "avg_resolution_hours": null}, {"month": "2026-05", "pending": 0, "completed": 0, "avg_resolution_hours": null}, {"month": "2026-06", "pending": 0, "completed": 0, "avg_resolution_hours": null}, {"month": "2026-07", "pending": 0, "completed": 0, "avg_resolution_hours": null}, {"month": "2026-08", "pending": 0, "completed": 0, "avg_resolution_hours": null}, {"month": "2026-09", "pending": 0, "completed": 0, "avg_resolution_hours": null}, {"month": "2026-10", "pending": 0, "completed": 0, "avg_resolution_hours": null}, {"month": "2026-11", "pending": 0, "completed": 0, "avg_resolution_hours": null}], "costed_requests": 0, "vendor_performance": []}, "occupancy_series_a": [{"month": "2026-11", "total_units": 4, "occupancy_rate": 50.00, "occupied_units": 2}, {"month": "2026-10", "total_units": 4, "occupancy_rate": 50.00, "occupied_units": 2}, {"month": "2026-09", "total_units": 4, "occupancy_rate": 100.00, "occupied_units": 4}, {"month": "2026-08", "total_units": 4, "occupancy_rate": 100.00, "occupied_units": 4}, {"month": "2026-07", "total_units": 4, "occupancy_rate": 100.00, "occupied_units": 4}, {"month": "2026-06", "total_units": 4, "occupancy_rate": 75.00, "occupied_units": 3}, {"month": "2026-05", "total_units": 4, "occupancy_rate": 75.00, "occupied_units": 3}, {"month": "2026-04", "total_units": 4, "occupancy_rate": 75.00, "occupied_units": 3}, {"month": "2026-03", "total_units": 4, "occupancy_rate": 50.00, "occupied_units": 2}, {"month": "2026-02", "total_units": 4, "occupancy_rate": 50.00, "occupied_units": 2}, {"month": "2026-01", "total_units": 4, "occupancy_rate": 75.00, "occupied_units": 3}, {"month": "2025-12", "total_units": 4, "occupancy_rate": 50.00, "occupied_units": 2}], "expenses_b_leap_day": {"categories": [{"amount": 7.00, "category": "repairs", "percentage": 100.00}], "total_amount": 7.00, "year_over_year_change": null, "year_over_year_prior_period": "2023-02-28/2023-02-28"}, "overview_a_open_end": {"overview": {"net_income": 86370.00, "total_revenue": 86400, "total_expenses": 30.00}, "lease_profitability": {"leases": [{"net": 1000.00, "expenses": 0, "lease_id": "d4000000-0000-4000-8000-0000000000a1", "tenant_name": "Ann North", "unit_number": "N1", "property_name": "North Court", "rent_received": 1000.00, "property_deleted": false}, {"net": -30.00, "expenses": 30.00, "lease_id": "d4000000-0000-4000-8000-00000000a012", "tenant_name": "Bea North", "unit_number": "N1", "property_name": "North Court", "rent_received": 0, "property_deleted": false}], "window": "2026-11-01/2026-11-02"}}, "expenses_b_unbounded": {"categories": [{"amount": 286.00, "category": "repairs", "percentage": 100.00}], "total_amount": 286.00, "year_over_year_change": null, "year_over_year_prior_period": null}, "expenses_b_open_ended": {"categories": [{"amount": 1149.00, "category": "repairs", "percentage": 100.00}], "total_amount": 1149.00, "year_over_year_change": null, "year_over_year_prior_period": null}, "expenses_b_spring_2025": {"categories": [{"amount": 150.00, "category": "repairs", "percentage": 100.00}], "total_amount": 150.00, "year_over_year_change": 25.00, "year_over_year_prior_period": "2024-03-01/2024-06-30"}, "overview_b_spring_2025": {"overview": {"net_income": 8250.00, "total_revenue": 8400, "total_expenses": 150.00}, "lease_profitability": {"leases": [{"net": -50.00, "expenses": 50.00, "lease_id": "d4000000-0000-4000-8000-0000000000b3", "tenant_name": "Hal West", "unit_number": "W1", "property_name": "West Place", "rent_received": 0, "property_deleted": false}, {"net": -100.00, "expenses": 100.00, "lease_id": "d4000000-0000-4000-8000-0000000000b2", "tenant_name": "Flo West", "unit_number": "W1", "property_name": "West Place", "rent_received": 0, "property_deleted": false}], "window": "2025-03-01/2025-06-30"}}, "expenses_c_year_to_date": {"categories": [{"amount": 357.50, "category": "repairs", "percentage": 92.26}, {"amount": 30.00, "category": "supplies", "percentage": 7.74}], "total_amount": 387.50, "year_over_year_change": 61.46, "year_over_year_prior_period": "2025-01-01/2025-11-02"}, "guard_refuses_another_owner": {"get_dashboard_stats": true, "get_expense_summary": true, "get_dashboard_data_v2": true, "get_financial_overview": true, "get_maintenance_analytics": true, "get_occupancy_trends_optimized": true}}';

/**
 * The same fixture against PRODUCTION's six bodies as of 2026-11-02 (each
 * pg_get_functiondef md5-equal to production's listing), on the chain replayed
 * up to 20261110123049 with only the helper added (which only the new bodies
 * call), the clock at 2026-11-02 as above: the literal zeros and nulls, the v2
 * trend against leases still active today and with no window, its series from
 * the leases active today alone, the occupancy series counting a soft-deleted
 * unit's lease, the year to date with the future expense, the dead overview
 * keys and no lease profitability.
 * `execute` shows anon=true where the chain then (before 20261110123049)
 * granted it and production does not. 66.3.1 renamed its keys to the new
 * `(…, date)` signatures by hand, signatures production did not have then.
 */
const PRODUCTION_FIGURES_LINE =
	'{"today": "2026-11-02", "execute": {"public.get_dashboard_stats(uuid,date)": {"anon": true, "service_role": true, "authenticated": true}, "public.get_dashboard_data_v2(uuid,date)": {"anon": true, "service_role": true, "authenticated": true}, "public.get_maintenance_analytics(uuid,date)": {"anon": false, "service_role": true, "authenticated": true}, "public.dashboard_lease_position(uuid,date)": {"anon": false, "service_role": true, "authenticated": true}, "public.get_expense_summary(uuid,date,date,date)": {"anon": true, "service_role": true, "authenticated": true}, "public.get_financial_overview(uuid,date,date,date)": {"anon": true, "service_role": true, "authenticated": true}, "public.get_occupancy_trends_optimized(uuid,integer,date)": {"anon": true, "service_role": true, "authenticated": true}}, "maintenance_a": {"total_cost": 0, "average_cost": 0, "monthly_cost": [], "trendsOverTime": [], "vendor_performance": []}, "dashboard_v2_a": {"units": {"total": 4, "vacant": 2, "occupied": 2, "available": 2, "averageRent": 900.0000000000000000, "maintenance": 0, "occupancyRate": 50.00, "occupancyChange": 25.00, "totalActualRent": 2200, "totalPotentialRent": 3600}, "revenue": {"growth": 100.00, "yearly": 26400, "monthly": 2200}, "time_series": {"occupancy_rate": [{"date": "2026-10-04", "value": 25.00}, {"date": "2026-10-05", "value": 25.00}, {"date": "2026-10-06", "value": 25.00}, {"date": "2026-10-07", "value": 25.00}, {"date": "2026-10-08", "value": 25.00}, {"date": "2026-10-09", "value": 25.00}, {"date": "2026-10-10", "value": 25.00}, {"date": "2026-10-11", "value": 25.00}, {"date": "2026-10-12", "value": 25.00}, {"date": "2026-10-13", "value": 25.00}, {"date": "2026-10-14", "value": 25.00}, {"date": "2026-10-15", "value": 25.00}, {"date": "2026-10-16", "value": 25.00}, {"date": "2026-10-17", "value": 25.00}, {"date": "2026-10-18", "value": 25.00}, {"date": "2026-10-19", "value": 25.00}, {"date": "2026-10-20", "value": 25.00}, {"date": "2026-10-21", "value": 25.00}, {"date": "2026-10-22", "value": 25.00}, {"date": "2026-10-23", "value": 25.00}, {"date": "2026-10-24", "value": 25.00}, {"date": "2026-10-25", "value": 25.00}, {"date": "2026-10-26", "value": 25.00}, {"date": "2026-10-27", "value": 25.00}, {"date": "2026-10-28", "value": 50.00}, {"date": "2026-10-29", "value": 50.00}, {"date": "2026-10-30", "value": 50.00}, {"date": "2026-10-31", "value": 50.00}, {"date": "2026-11-01", "value": 50.00}, {"date": "2026-11-02", "value": 50.00}], "monthly_revenue": [{"date": "2026-10-04", "value": 1000}, {"date": "2026-10-05", "value": 1000}, {"date": "2026-10-06", "value": 1000}, {"date": "2026-10-07", "value": 1000}, {"date": "2026-10-08", "value": 1000}, {"date": "2026-10-09", "value": 1000}, {"date": "2026-10-10", "value": 1000}, {"date": "2026-10-11", "value": 1000}, {"date": "2026-10-12", "value": 1000}, {"date": "2026-10-13", "value": 1000}, {"date": "2026-10-14", "value": 1000}, {"date": "2026-10-15", "value": 1000}, {"date": "2026-10-16", "value": 1000}, {"date": "2026-10-17", "value": 1000}, {"date": "2026-10-18", "value": 1000}, {"date": "2026-10-19", "value": 1000}, {"date": "2026-10-20", "value": 1000}, {"date": "2026-10-21", "value": 1000}, {"date": "2026-10-22", "value": 1000}, {"date": "2026-10-23", "value": 1000}, {"date": "2026-10-24", "value": 1000}, {"date": "2026-10-25", "value": 1000}, {"date": "2026-10-26", "value": 1000}, {"date": "2026-10-27", "value": 1000}, {"date": "2026-10-28", "value": 2200}, {"date": "2026-10-29", "value": 2200}, {"date": "2026-10-30", "value": 2200}, {"date": "2026-10-31", "value": 2200}, {"date": "2026-11-01", "value": 2200}, {"date": "2026-11-02", "value": 2200}], "monthly_revenue_6mo": [{"month": "2026-06", "value": 1000}, {"month": "2026-07", "value": 1000}, {"month": "2026-08", "value": 1000}, {"month": "2026-09", "value": 1000}, {"month": "2026-10", "value": 2200}, {"month": "2026-11", "value": 2200}]}, "trend_revenue": {"trend": "up", "change": 1200, "current": 2200, "previous": 1000, "percentChange": 100.00}, "trend_tenants": {"trend": "up", "change": 1, "current": 2, "previous": 1, "percentChange": 100.00}, "trend_occupancy": {"trend": "up", "change": 25.00, "current": 50.00, "previous": 25.00, "percentChange": 100.00}, "maintenance_open": 2, "trend_maintenance": {"trend": "down", "change": -1, "current": 3, "previous": 4, "percentChange": -25.00}, "property_open_maintenance": {"North Court": 3}}, "dashboard_v2_b": {"units": {"total": 1, "vacant": 0, "occupied": 1, "available": 0, "averageRent": 700.0000000000000000, "maintenance": 0, "occupancyRate": 100.00, "occupancyChange": 100.00, "totalActualRent": 700, "totalPotentialRent": 700}, "revenue": {"growth": 0, "yearly": 8400, "monthly": 700}, "trend_revenue": {"trend": "up", "change": 700, "current": 700, "previous": 0, "percentChange": 0}, "trend_tenants": {"trend": "up", "change": 1, "current": 1, "previous": 0, "percentChange": 0}, "trend_occupancy": {"trend": "up", "change": 100.00, "current": 100.00, "previous": 0.00, "percentChange": 0}, "maintenance_open": 1, "trend_maintenance": {"trend": "up", "change": 1, "current": 2, "previous": 1, "percentChange": 100.00}, "property_open_maintenance": {"West Place": 1}}, "dashboard_v2_c": {"units": {"total": 3, "vacant": 2, "occupied": 1, "available": 2, "averageRent": 500.0000000000000000, "maintenance": 0, "occupancyRate": 33.33, "occupancyChange": 33.33, "totalActualRent": 500, "totalPotentialRent": 1500}, "revenue": {"growth": 0, "yearly": 6000, "monthly": 500}, "trend_revenue": {"trend": "up", "change": 500, "current": 500, "previous": 0, "percentChange": 0}, "trend_occupancy": {"trend": "up", "change": 33.33, "current": 33.33, "previous": 0.00, "percentChange": 0}}, "overview_b_2025": {"overview": {"net_income": 7251.00, "total_revenue": 8400, "total_expenses": 1149.00, "accounts_payable": 0, "accounts_receivable": 0}, "highlights": [{"label": "Monthly Revenue", "trend": null, "value": 700.0000000000000000}, {"label": "Operating Margin", "trend": null, "value": 86.3}, {"label": "Cash Position", "trend": null, "value": 7251.00}]}, "position_a_then": {"tenant_count": 3, "occupancy_rate": 100.00, "scheduled_rent": 3305}, "position_nobody": {"tenant_count": 0, "occupancy_rate": 0, "scheduled_rent": 0}, "position_a_today": {"tenant_count": 4, "occupancy_rate": 75.00, "scheduled_rent": 2470}, "dashboard_stats_a": {"units": {"total": 4, "vacant": 2, "occupied": 2, "available": 2, "averageRent": 900.0000000000000000, "maintenance": 0, "occupancyRate": 50.00, "occupancyChange": 0, "totalActualRent": 2200, "totalPotentialRent": 3600}, "revenue": {"growth": 0, "yearly": 86400, "monthly": 7200}, "maintenance_open": 2}, "dashboard_stats_b": {"units": {"total": 1, "vacant": 0, "occupied": 1, "available": 0, "averageRent": 700.0000000000000000, "maintenance": 0, "occupancyRate": 100.00, "occupancyChange": 0, "totalActualRent": 700, "totalPotentialRent": 700}, "revenue": {"growth": 0, "yearly": 8400, "monthly": 700}, "maintenance_open": 1}, "dashboard_stats_c": {"units": {"total": 3, "vacant": 2, "occupied": 1, "available": 2, "averageRent": 500.0000000000000000, "maintenance": 0, "occupancyRate": 33.33, "occupancyChange": 0, "totalActualRent": 500, "totalPotentialRent": 1500}, "revenue": {"growth": 0, "yearly": 6000, "monthly": 500}}, "overview_a_future": {"highlights": [{"label": "Monthly Revenue", "trend": null, "value": 7200.0000000000000000}, {"label": "Operating Margin", "trend": null, "value": 100.0}, {"label": "Cash Position", "trend": null, "value": 86391.00}]}, "overview_a_window": {"overview": {"net_income": 86039.50, "total_revenue": 86400, "total_expenses": 360.50, "accounts_payable": 0, "accounts_receivable": 0}, "highlights": [{"label": "Monthly Revenue", "trend": null, "value": 7200.0000000000000000}, {"label": "Operating Margin", "trend": null, "value": 99.6}, {"label": "Cash Position", "trend": null, "value": 86039.50}]}, "position_a_months": [{"months_ago": 1, "occupancy_rate": 100.00}, {"months_ago": 2, "occupancy_rate": 100.00}, {"months_ago": 3, "occupancy_rate": 100.00}, {"months_ago": 4, "occupancy_rate": 75.00}, {"months_ago": 5, "occupancy_rate": 75.00}, {"months_ago": 6, "occupancy_rate": 75.00}, {"months_ago": 7, "occupancy_rate": 50.00}, {"months_ago": 8, "occupancy_rate": 50.00}, {"months_ago": 9, "occupancy_rate": 75.00}, {"months_ago": 10, "occupancy_rate": 50.00}, {"months_ago": 11, "occupancy_rate": 50.00}], "maintenance_nobody": {"total_cost": 0, "average_cost": 0, "monthly_cost": [], "trendsOverTime": [], "vendor_performance": []}, "occupancy_series_a": [{"month": "2026-11", "total_units": 4, "occupancy_rate": 50.00, "occupied_units": 2}, {"month": "2026-10", "total_units": 4, "occupancy_rate": 125.00, "occupied_units": 5}, {"month": "2026-09", "total_units": 4, "occupancy_rate": 100.00, "occupied_units": 4}, {"month": "2026-08", "total_units": 4, "occupancy_rate": 100.00, "occupied_units": 4}, {"month": "2026-07", "total_units": 4, "occupancy_rate": 100.00, "occupied_units": 4}, {"month": "2026-06", "total_units": 4, "occupancy_rate": 100.00, "occupied_units": 4}, {"month": "2026-05", "total_units": 4, "occupancy_rate": 100.00, "occupied_units": 4}, {"month": "2026-04", "total_units": 4, "occupancy_rate": 100.00, "occupied_units": 4}, {"month": "2026-03", "total_units": 4, "occupancy_rate": 75.00, "occupied_units": 3}, {"month": "2026-02", "total_units": 4, "occupancy_rate": 100.00, "occupied_units": 4}, {"month": "2026-01", "total_units": 4, "occupancy_rate": 100.00, "occupied_units": 4}, {"month": "2025-12", "total_units": 4, "occupancy_rate": 75.00, "occupied_units": 3}], "expenses_b_leap_day": {"categories": [{"amount": 7.00, "category": "Gate Co", "percentage": 100.00}], "total_amount": 7.00, "year_over_year_change": null}, "overview_a_open_end": {"overview": {"net_income": 86279.00, "total_revenue": 86400, "total_expenses": 121.00, "accounts_payable": 0, "accounts_receivable": 0}, "highlights": [{"label": "Monthly Revenue", "trend": null, "value": 7200.0000000000000000}, {"label": "Operating Margin", "trend": null, "value": 99.9}, {"label": "Cash Position", "trend": null, "value": 86279.00}]}, "expenses_b_unbounded": {"categories": [{"amount": 286.00, "category": "Gate Co", "percentage": 100.00}], "total_amount": 286.00, "year_over_year_change": null}, "expenses_b_open_ended": {"categories": [{"amount": 1149.00, "category": "Gate Co", "percentage": 100.00}], "total_amount": 1149.00, "year_over_year_change": null}, "expenses_b_spring_2025": {"categories": [{"amount": 150.00, "category": "Gate Co", "percentage": 100.00}], "total_amount": 150.00, "year_over_year_change": null}, "overview_b_spring_2025": {"overview": {"net_income": 8250.00, "total_revenue": 8400, "total_expenses": 150.00, "accounts_payable": 0, "accounts_receivable": 0}, "highlights": [{"label": "Monthly Revenue", "trend": null, "value": 700.0000000000000000}, {"label": "Operating Margin", "trend": null, "value": 98.2}, {"label": "Cash Position", "trend": null, "value": 8250.00}]}, "expenses_c_year_to_date": {"categories": [{"amount": 386.00, "category": "Porch Co", "percentage": 89.25}, {"amount": 35.00, "category": "Other", "percentage": 8.09}, {"amount": 9.00, "category": "Cross Co", "percentage": 2.08}, {"amount": 2.50, "category": "   ", "percentage": 0.58}], "total_amount": 432.50, "year_over_year_change": null}, "guard_refuses_another_owner": {"get_dashboard_stats": true, "get_expense_summary": true, "get_dashboard_data_v2": true, "get_financial_overview": true, "get_maintenance_analytics": true, "get_occupancy_trends_optimized": true}}';

type FiguresLine = Record<string, Record<string, unknown>>;

/** The replayed figures line, parsed, for a test to edit. */
function figuresLine(): FiguresLine {
	return JSON.parse(REPLAYED_FIGURES_LINE);
}

/** The replayed line with the value at a dotted path replaced (or removed). */
function withFigureAt(path: string, value: unknown, remove = false): string {
	const parsed = figuresLine();
	const steps = path.split(".");
	const last = steps.pop() ?? "";
	let at: Record<string, unknown> = parsed;
	for (const step of steps) {
		at = at[step] as Record<string, unknown>;
	}
	if (remove) {
		delete at[last];
	} else {
		at[last] = value;
	}
	return JSON.stringify(parsed);
}

/** The rows a call printed as a JSON array, for a test to edit in place. */
function rowsOf(line: FiguresLine, label: string): Record<string, unknown>[] {
	const rows: unknown = line[label];
	if (!Array.isArray(rows)) throw new Error(`${label} is not an array`);
	return rows.filter(
		(row): row is Record<string, unknown> =>
			typeof row === "object" && row !== null,
	);
}

/** The replayed line with one call's payload taken from production's line. */
function withProductionCall(...labels: string[]): string {
	const production: FiguresLine = JSON.parse(PRODUCTION_FIGURES_LINE);
	const parsed = figuresLine();
	for (const label of labels) {
		parsed[label] = production[label] ?? {};
	}
	return JSON.stringify(parsed);
}

describe("assertOwnerFiguresComputed", () => {
	it("passes on the line the replayed stack printed", () => {
		const result = assertOwnerFiguresComputed(`${REPLAYED_FIGURES_LINE}\n`);
		expect(result.ok).toBe(true);
		expect(result.message).toContain("the owner figures are computed");
		expect(result.message).toContain("2026-10-03/2026-11-02");
	});

	it("names every body production runs, and compares no figure", () => {
		const result = assertOwnerFiguresComputed(PRODUCTION_FIGURES_LINE);
		expect(result.ok).toBe(false);
		for (const name of [
			"get_dashboard_stats returned occupancyChange and growth as the literal 0",
			"get_dashboard_stats counted only status 'open' in maintenance.open",
			"get_dashboard_data_v2 returned no occupancyChangeWindow",
			"get_expense_summary returned year_over_year_change as the literal null",
			"get_maintenance_analytics returned total_cost as the literal 0",
			"get_financial_overview still returns accounts_receivable",
			"get_occupancy_trends_optimized counted more occupied units than units",
		]) {
			expect(result.message).toContain(name);
		}
		expect(result.message).not.toContain("expected -25");
	});

	it.each([
		[
			["dashboard_stats_a"],
			[
				"returned occupancyChange and growth as the literal 0",
				"get_dashboard_stats counted only status 'open' in maintenance.open",
			],
		],
		[
			["dashboard_v2_a"],
			[
				"get_dashboard_data_v2 returned no occupancyChangeWindow",
				"counted only status 'open' in stats.maintenance.open",
			],
		],
		[
			["expenses_c_year_to_date"],
			["returned year_over_year_change as the literal null"],
		],
		[["maintenance_a"], ["before 20261110123122"]],
		[["overview_a_window"], ["before 20261110123124"]],
		[["occupancy_series_a"], ["before 20261110123126"]],
	])("names %j alone when only that body is production's", (labels, texts) => {
		const result = assertOwnerFiguresComputed(withProductionCall(...labels));
		expect(result.ok).toBe(false);
		for (const text of texts) expect(result.message).toContain(text);
		expect(result.message.split("\n")).toHaveLength(1 + texts.length);
	});

	it("does not call it get_dashboard_stats' old body when the window is there", () => {
		const parsed = figuresLine();
		const units = parsed["dashboard_stats_a"]?.["units"] as Record<
			string,
			unknown
		>;
		const revenue = parsed["dashboard_stats_a"]?.["revenue"] as Record<
			string,
			unknown
		>;
		units["occupancyChange"] = 0;
		revenue["growth"] = 0;
		const result = assertOwnerFiguresComputed(JSON.stringify(parsed));
		expect(result.ok).toBe(false);
		expect(result.message).not.toContain("literal 0");
		expect(result.message).toContain(
			"dashboard_stats_a.units.occupancyChange: expected -25, got 0",
		);
		expect(result.message).toContain(
			"dashboard_stats_a.revenue.growth: expected -25.26, got 0",
		);
	});

	it("does not call it get_dashboard_stats' old body when only one figure is 0", () => {
		const parsed = figuresLine();
		const units = parsed["dashboard_stats_a"]?.["units"] as Record<
			string,
			unknown
		>;
		units["occupancyChange"] = 0;
		delete units["occupancyChangeWindow"];
		const result = assertOwnerFiguresComputed(JSON.stringify(parsed));
		expect(result.ok).toBe(false);
		expect(result.message).not.toContain("literal 0");
		expect(result.message).toContain(
			'dashboard_stats_a.units.occupancyChangeWindow: expected "2026-10-03/2026-11-02", absent',
		);
	});

	it("does not call it get_dashboard_stats' old body when the change is a figure", () => {
		const parsed = figuresLine();
		const units = parsed["dashboard_stats_a"]?.["units"] as Record<
			string,
			unknown
		>;
		const revenue = parsed["dashboard_stats_a"]?.["revenue"] as Record<
			string,
			unknown
		>;
		revenue["growth"] = 0;
		delete units["occupancyChangeWindow"];
		const result = assertOwnerFiguresComputed(JSON.stringify(parsed));
		expect(result.ok).toBe(false);
		expect(result.message).not.toContain("literal 0");
		expect(result.message).toContain(
			"dashboard_stats_a.revenue.growth: expected -25.26, got 0",
		);
	});

	it("reports a missing year-to-date call as missing figures, not as the old body", () => {
		const parsed = figuresLine();
		delete parsed["expenses_c_year_to_date"];
		const result = assertOwnerFiguresComputed(JSON.stringify(parsed));
		expect(result.ok).toBe(false);
		expect(result.message).not.toContain("literal null");
		expect(result.message).toContain(
			"expenses_c_year_to_date.total_amount: expected 387.5, absent",
		);
	});

	it("reports a missing v2 payload as missing figures, not as the old body", () => {
		const parsed = figuresLine();
		delete parsed["dashboard_v2_a"];
		const result = assertOwnerFiguresComputed(JSON.stringify(parsed));
		expect(result.ok).toBe(false);
		expect(result.message).not.toContain("returned no occupancyChangeWindow");
		expect(result.message).toContain(
			"dashboard_v2_a.units.occupancyChange: expected -25, absent",
		);
	});

	it("does not call it get_expense_summary's old body when the prior period is there", () => {
		const result = assertOwnerFiguresComputed(
			withFigureAt("expenses_c_year_to_date.year_over_year_change", null),
		);
		expect(result.ok).toBe(false);
		expect(result.message).not.toContain("literal null");
		expect(result.message).toContain(
			"expenses_c_year_to_date.year_over_year_change: expected 61.46, got null",
		);
	});

	it("does not call it get_expense_summary's old body when the change is a figure", () => {
		const result = assertOwnerFiguresComputed(
			withFigureAt(
				"expenses_c_year_to_date.year_over_year_prior_period",
				null,
				true,
			),
		);
		expect(result.ok).toBe(false);
		expect(result.message).not.toContain("literal null");
		expect(result.message).toContain(
			'expenses_c_year_to_date.year_over_year_prior_period: expected "2025-01-01/2025-11-02", absent',
		);
	});

	it("does not call it get_maintenance_analytics' old body when costed_requests is there", () => {
		const result = assertOwnerFiguresComputed(
			withFigureAt("maintenance_a.total_cost", 0),
		);
		expect(result.ok).toBe(false);
		expect(result.message).not.toContain("literal 0");
		expect(result.message).toContain(
			"maintenance_a.total_cost: expected 790.5, got 0",
		);
	});

	it("does not call it get_maintenance_analytics' old body when the cost is a figure", () => {
		const result = assertOwnerFiguresComputed(
			withFigureAt("maintenance_a.costed_requests", null, true),
		);
		expect(result.ok).toBe(false);
		expect(result.message).not.toContain("literal 0");
		expect(result.message).toContain(
			"maintenance_a.costed_requests: expected 4, absent",
		);
	});

	it("fails when the earlier day counts only leases active today", () => {
		const result = assertOwnerFiguresComputed(
			withFigureAt("dashboard_v2_a.units.occupancyChange", 25),
		);
		expect(result.ok).toBe(false);
		expect(result.message).toContain(
			"dashboard_v2_a.units.occupancyChange: expected -25, got 25",
		);
	});

	it("fails when no prior rent reads as 0% growth, telling 0 from null", () => {
		const result = assertOwnerFiguresComputed(
			withFigureAt("dashboard_v2_b.revenue.growth", 0),
		);
		expect(result.ok).toBe(false);
		expect(result.message).toContain(
			"dashboard_v2_b.revenue.growth: expected null, got 0",
		);
	});

	it("fails when no prior rent leaves growth out, telling absent from null", () => {
		const result = assertOwnerFiguresComputed(
			withFigureAt("dashboard_stats_b.revenue.growth", null, true),
		);
		expect(result.ok).toBe(false);
		expect(result.message).toContain(
			"dashboard_stats_b.revenue.growth: expected null, absent",
		);
	});

	it("fails when the year to date counts an expense dated in the future", () => {
		const result = assertOwnerFiguresComputed(
			withFigureAt("expenses_c_year_to_date.total_amount", 453.5),
		);
		expect(result.ok).toBe(false);
		expect(result.message).toContain(
			"expenses_c_year_to_date.total_amount: expected 387.5, got 453.5",
		);
	});

	it("fails when the open-maintenance tile is not the trend's count", () => {
		const result = assertOwnerFiguresComputed(
			withFigureAt("dashboard_v2_b.trend_maintenance.current", 1),
		);
		expect(result.ok).toBe(false);
		expect(result.message).toContain(
			"dashboard_v2_b: stats.maintenance.open is 2, the open_maintenance trend's current figure 1",
		);
	});

	it("fails when a property's open maintenance is not the tile's count", () => {
		const result = assertOwnerFiguresComputed(
			withFigureAt("dashboard_v2_b.property_open_maintenance.West Place", 1),
		);
		expect(result.ok).toBe(false);
		expect(result.message).toContain(
			"the open_maintenance trend's current figure 2 and the properties' open_maintenance 1",
		);
	});

	it("checks owner A's open-maintenance count too", () => {
		const result = assertOwnerFiguresComputed(
			withFigureAt("dashboard_v2_a.trend_maintenance.current", 4),
		);
		expect(result.ok).toBe(false);
		expect(result.message).toContain(
			"dashboard_v2_a: stats.maintenance.open is 3, the open_maintenance trend's current figure 4",
		);
	});

	it("fails when get_dashboard_stats' open maintenance is not get_dashboard_data_v2's", () => {
		const result = assertOwnerFiguresComputed(
			withFigureAt("dashboard_stats_b.maintenance_open", 1),
		);
		expect(result.ok).toBe(false);
		expect(result.message).toContain(
			"dashboard_stats_b: get_dashboard_stats' maintenance.open is 1 where get_dashboard_data_v2's is 2",
		);
		expect(result.message).toContain(
			"dashboard_stats_b.maintenance_open: expected 2, got 1",
		);
	});

	it("checks owner A's get_dashboard_stats open maintenance too", () => {
		const result = assertOwnerFiguresComputed(
			withFigureAt("dashboard_stats_a.maintenance_open", 4),
		);
		expect(result.ok).toBe(false);
		expect(result.message).toContain(
			"dashboard_stats_a: get_dashboard_stats' maintenance.open is 4 where get_dashboard_data_v2's is 3",
		);
		expect(result.message).toContain(
			"dashboard_stats_a.maintenance_open: expected 3, got 4",
		);
		expect(result.message).not.toContain(
			"get_dashboard_stats counted only status 'open'",
		);
	});

	it("fails when get_dashboard_stats returns no open maintenance", () => {
		const result = assertOwnerFiguresComputed(
			withFigureAt("dashboard_stats_a.maintenance_open", null, true),
		);
		expect(result.ok).toBe(false);
		expect(result.message).toContain(
			"dashboard_stats_a: get_dashboard_stats' maintenance.open is undefined where get_dashboard_data_v2's is 3",
		);
	});

	it("names get_dashboard_stats' status-'open' body only when it reads 2 beside a trend of 3", () => {
		const named = assertOwnerFiguresComputed(
			withFigureAt("dashboard_stats_a.maintenance_open", 2),
		);
		expect(named.message).toContain(
			"get_dashboard_stats counted only status 'open' in maintenance.open",
		);
	});

	it("fails when the properties' open maintenance is missing", () => {
		const result = assertOwnerFiguresComputed(
			withFigureAt("dashboard_v2_a.property_open_maintenance", null, true),
		);
		expect(result.ok).toBe(false);
		expect(result.message).toContain("the properties' open_maintenance null");
	});

	it("names the status-'open' body only when the tile reads 2 beside a trend of 3", () => {
		const named = assertOwnerFiguresComputed(
			withFigureAt("dashboard_v2_a.maintenance_open", 2),
		);
		expect(named.message).toContain(
			"counted only status 'open' in stats.maintenance.open",
		);
		const unnamed = assertOwnerFiguresComputed(
			withFigureAt("dashboard_v2_a.maintenance_open", 4),
		);
		expect(unnamed.ok).toBe(false);
		expect(unnamed.message).not.toContain("counted only status 'open'");
		expect(unnamed.message).toContain(
			"dashboard_v2_a.maintenance_open: expected 3, got 4",
		);
	});

	it("fails when the expense summary groups by vendor name, not category slug", () => {
		const parsed = figuresLine();
		const ytd = parsed["expenses_c_year_to_date"] as Record<string, unknown>;
		ytd["categories"] = [
			{ amount: 357.5, category: "Porch Co", percentage: 92.26 },
			{ amount: 30, category: "Shop Co", percentage: 7.74 },
		];
		const spring = parsed["expenses_b_spring_2025"] as Record<string, unknown>;
		spring["categories"] = [
			{ amount: 150, category: "Gate Co", percentage: 100 },
		];
		const result = assertOwnerFiguresComputed(JSON.stringify(parsed));
		expect(result.ok).toBe(false);
		expect(result.message).toContain(
			'expenses_c_year_to_date.categories[0].category: expected "repairs", got "Porch Co"',
		);
		expect(result.message).toContain(
			'expenses_b_spring_2025.categories[0].category: expected "repairs", got "Gate Co"',
		);
	});

	it("fails when the expense categories are not largest first", () => {
		const parsed = figuresLine();
		const categories = parsed["expenses_c_year_to_date"]?.[
			"categories"
		] as unknown[];
		categories.reverse();
		const result = assertOwnerFiguresComputed(JSON.stringify(parsed));
		expect(result.ok).toBe(false);
		expect(result.message).toContain(
			'expenses_c_year_to_date.categories[0].category: expected "repairs", got "supplies"',
		);
	});

	it("fails when the category the owner chose is folded into repairs", () => {
		const parsed = figuresLine();
		const ytd = parsed["expenses_c_year_to_date"] as Record<string, unknown>;
		ytd["categories"] = [
			{ amount: 387.5, category: "repairs", percentage: 100 },
		];
		const result = assertOwnerFiguresComputed(JSON.stringify(parsed));
		expect(result.ok).toBe(false);
		expect(result.message).toContain(
			"expenses_c_year_to_date.categories: expected 2 rows, got",
		);
	});

	it("fails when a vendor is out of order", () => {
		const parsed = figuresLine();
		const vendors = parsed["maintenance_a"]?.[
			"vendor_performance"
		] as unknown[];
		vendors.reverse();
		const result = assertOwnerFiguresComputed(JSON.stringify(parsed));
		expect(result.ok).toBe(false);
		expect(result.message).toContain(
			'maintenance_a.vendor_performance[0].vendor_name: expected "Roof Co", got null',
		);
	});

	it("fails when a series is a month short, naming the count", () => {
		const parsed = figuresLine();
		const months = parsed["maintenance_a"]?.["monthly_cost"] as unknown[];
		months.pop();
		const result = assertOwnerFiguresComputed(JSON.stringify(parsed));
		expect(result.ok).toBe(false);
		expect(result.message).toContain(
			"maintenance_a.monthly_cost: expected 12 rows, got",
		);
	});

	it("fails when a request open at a month's end is not counted", () => {
		const parsed = figuresLine();
		const trends = parsed["maintenance_a"]?.["trendsOverTime"] as Record<
			string,
			unknown
		>[];
		const august = trends[8];
		if (august) august["pending"] = 2;
		const result = assertOwnerFiguresComputed(JSON.stringify(parsed));
		expect(result.ok).toBe(false);
		expect(result.message).toContain(
			"maintenance_a.trendsOverTime[8].pending: expected 4, got 2",
		);
	});

	it("fails when the overview keeps a key no caller reads", () => {
		const parsed = figuresLine();
		const window = parsed["overview_a_window"] as Record<string, unknown>;
		window["highlights"] = [];
		const result = assertOwnerFiguresComputed(JSON.stringify(parsed));
		expect(result.ok).toBe(false);
		expect(result.message).toContain(
			'overview_a_window: expected exactly the keys ["lease_profitability","overview"], got ["highlights","lease_profitability","overview"]',
		);
	});

	it("names the body before when the overview reports no lease profitability", () => {
		const result = assertOwnerFiguresComputed(
			withFigureAt("overview_a_window.lease_profitability", null, true),
		);
		expect(result.ok).toBe(false);
		expect(result.message).toContain(
			"get_financial_overview returned no lease_profitability: that is a body before 20261110123124",
		);
	});

	it("does not call it the body before when only the leases are missing", () => {
		const result = assertOwnerFiguresComputed(
			withFigureAt("overview_a_window.lease_profitability.leases", null, true),
		);
		expect(result.ok).toBe(false);
		expect(result.message).not.toContain("returned no lease_profitability");
		expect(result.message).toContain(
			"overview_a_window.lease_profitability.leases: expected 3 rows, got undefined",
		);
	});

	it.each([
		[
			"a soft-deleted lease's receipts count",
			"overview_a_window.lease_profitability.leases",
			0,
			"rent_received",
			9444,
		],
		[
			"a deleted property's lease is not said to be",
			"overview_a_window.lease_profitability.leases",
			0,
			"property_deleted",
			false,
		],
		[
			"an expense on a day two leases ran counts for the earlier lease",
			"overview_b_spring_2025.lease_profitability.leases",
			0,
			"expenses",
			0,
		],
		[
			"a reversal does not net",
			"overview_b_2025.lease_profitability.leases",
			1,
			"rent_received",
			750,
		],
		[
			"net is not rent received less expenses",
			"overview_b_2025.lease_profitability.leases",
			0,
			"net",
			700,
		],
	])("fails when %s", (_what, path, index, key, value) => {
		const parsed = figuresLine();
		const steps = path.split(".");
		let at: unknown = parsed;
		for (const step of steps) at = (at as Record<string, unknown>)[step];
		const row = (at as Record<string, unknown>[])[index];
		if (row) row[key] = value;
		const result = assertOwnerFiguresComputed(JSON.stringify(parsed));
		expect(result.ok).toBe(false);
		expect(result.message).toContain(`${path}[${index}].${key}: expected`);
	});

	it("fails when the lease profitability states another window", () => {
		const result = assertOwnerFiguresComputed(
			withFigureAt(
				"overview_b_2025.lease_profitability.window",
				"2025-01-01..2025-12-31",
			),
		);
		expect(result.ok).toBe(false);
		expect(result.message).toContain(
			'overview_b_2025.lease_profitability.window: expected "2025-01-01/2025-12-31", got "2025-01-01..2025-12-31"',
		);
	});

	it("fails when a lease with an expense on no lease's day is listed", () => {
		const parsed = figuresLine();
		const spring = parsed["overview_b_spring_2025"]?.[
			"lease_profitability"
		] as Record<string, unknown[]>;
		spring["leases"]?.push({
			lease_id: "d4000000-0000-4000-8000-0000000000b1",
		});
		const result = assertOwnerFiguresComputed(JSON.stringify(parsed));
		expect(result.ok).toBe(false);
		expect(result.message).toContain(
			"overview_b_spring_2025.lease_profitability.leases: expected 2 rows, got",
		);
	});

	it("names the occupancy series' body before when a month counts more units than it has", () => {
		const parsed = figuresLine();
		const series = rowsOf(parsed, "occupancy_series_a");
		const latest = series[1];
		if (latest) latest["occupied_units"] = 5;
		const result = assertOwnerFiguresComputed(JSON.stringify(parsed));
		expect(result.ok).toBe(false);
		expect(result.message).toContain("before 20261110123126");
	});

	it("does not call it the series' body before when a month is short", () => {
		const parsed = figuresLine();
		const series = rowsOf(parsed, "occupancy_series_a");
		const fifth = series[5];
		if (fifth) {
			fifth["occupied_units"] = 4;
			fifth["occupancy_rate"] = 100;
		}
		const result = assertOwnerFiguresComputed(JSON.stringify(parsed));
		expect(result.ok).toBe(false);
		expect(result.message).not.toContain("before 20261110123126");
		expect(result.message).toContain(
			"occupancy_series_a[5].occupancy_rate: expected 75, got 100",
		);
		expect(result.message).toContain(
			"occupancy 5 months ago: the helper on 2026-06-30 reads 75 and the series 100",
		);
	});

	it("fails when the helper and the series disagree on a past month", () => {
		const parsed = figuresLine();
		const months = rowsOf(parsed, "position_a_months");
		const second = months[1];
		if (second) second["occupancy_rate"] = 75;
		const result = assertOwnerFiguresComputed(JSON.stringify(parsed));
		expect(result.ok).toBe(false);
		expect(result.message).toContain(
			"occupancy 2 months ago: the helper on 2026-09-30 reads 75 and the series 100",
		);
	});

	it("says a month, not months, for the month before T's", () => {
		const parsed = figuresLine();
		const first = rowsOf(parsed, "position_a_months")[0];
		if (first) first["occupancy_rate"] = 75;
		const result = assertOwnerFiguresComputed(JSON.stringify(parsed));
		expect(result.ok).toBe(false);
		expect(result.message).toContain(
			"occupancy 1 month ago: the helper on 2026-10-31 reads 75 and the series 50",
		);
	});

	it("compares the helper and the series on every past month, one a lease starts or ends in too", () => {
		// Since _occupancy_trends_calendar_months both count a month on its
		// last day, so no month is left out: 4 months ago (July 2026) L5
		// starts inside the month (T-100), and the two still agree there.
		expect(assertOwnerFiguresComputed(REPLAYED_FIGURES_LINE).ok).toBe(true);
		for (const at of Array.from({ length: 11 }, (_, index) => index)) {
			const parsed = figuresLine();
			const month = rowsOf(parsed, "position_a_months")[at];
			if (month) month["occupancy_rate"] = -1;
			const result = assertOwnerFiguresComputed(JSON.stringify(parsed));
			expect(result.ok, `${at + 1} months ago`).toBe(false);
			expect(result.message).toContain(
				`occupancy ${at === 0 ? "1 month" : `${at + 1} months`} ago: the helper on ${occupancySeriesMonth("2026-11-02", at + 1)[1]} reads -1`,
			);
		}
	});

	it("fails when neither the helper's months nor the series were reported", () => {
		const parsed = figuresLine();
		delete parsed["position_a_months"];
		delete parsed["occupancy_series_a"];
		const result = assertOwnerFiguresComputed(JSON.stringify(parsed));
		expect(result.ok).toBe(false);
		expect(result.message).toContain(
			"occupancy 2 months ago: the helper on 2026-09-30 reads undefined and the series undefined",
		);
	});

	it("reports a missing overview call as missing figures, not as the old body", () => {
		const parsed = figuresLine();
		delete parsed["overview_a_window"];
		const result = assertOwnerFiguresComputed(JSON.stringify(parsed));
		expect(result.ok).toBe(false);
		expect(result.message).not.toContain("returned no lease_profitability");
		expect(result.message).toContain(
			"overview_a_window.overview.total_revenue: expected 86400, absent",
		);
	});

	it("fails when the dashboard's series count only the leases active today", () => {
		const parsed = figuresLine();
		const production: FiguresLine = JSON.parse(PRODUCTION_FIGURES_LINE);
		(parsed["dashboard_v2_a"] as Record<string, unknown>)["time_series"] =
			production["dashboard_v2_a"]?.["time_series"];
		const result = assertOwnerFiguresComputed(JSON.stringify(parsed));
		expect(result.ok).toBe(false);
		// T-29, L10's last day: all four units let (production's body: L1 alone).
		expect(result.message).toContain(
			"dashboard_v2_a.time_series.occupancy_rate[0].value: expected 100, got 25",
		);
		// T: the trend's current figure (production's: L1 and L3).
		expect(result.message).toContain(
			"dashboard_v2_a.time_series.monthly_revenue[29].value: expected 2470, got 2200",
		);
		expect(result.message).toContain(
			"dashboard_v2_a.time_series.monthly_revenue_6mo[5].value: expected 2470, got 2200",
		);
	});

	it("fails when the dashboard's series were not reported", () => {
		const parsed = figuresLine();
		delete (parsed["dashboard_v2_a"] as Record<string, unknown>)["time_series"];
		const result = assertOwnerFiguresComputed(JSON.stringify(parsed));
		expect(result.ok).toBe(false);
		for (const series of [
			"occupancy_rate",
			"monthly_revenue",
			"monthly_revenue_6mo",
		]) {
			expect(result.message).toContain(
				`dashboard_v2_a.time_series.${series}: expected ${series === "monthly_revenue_6mo" ? 6 : 30} rows, got undefined`,
			);
		}
	});

	it("fails when the helper's months were not reported", () => {
		const parsed = figuresLine();
		delete parsed["position_a_months"];
		const result = assertOwnerFiguresComputed(JSON.stringify(parsed));
		expect(result.ok).toBe(false);
		expect(result.message).toContain(
			"position_a_months: expected 11 rows, got undefined",
		);
		expect(result.message).toContain(
			"occupancy 2 months ago: the helper on 2026-09-30 reads undefined and the series 100",
		);
	});

	it.each([
		["dashboard_v2_a.trend_tenants.previous", 1, "expected 3, got 1"],
		["dashboard_v2_a.trend_tenants.current", 3, "expected 4, got 3"],
		["position_a_today.tenant_count", 3, "expected 4, got 3"],
		["dashboard_v2_b.trend_occupancy.percentChange", 0, "expected null, got 0"],
		["dashboard_v2_b.trend_revenue.percentChange", 0, "expected null, got 0"],
		["dashboard_v2_b.trend_tenants.percentChange", 0, "expected null, got 0"],
		[
			"dashboard_v2_b.trend_maintenance.percentChange",
			0,
			"expected 100, got 0",
		],
		["dashboard_v2_a.trend_occupancy.percentChange", 0, "expected -25, got 0"],
		[
			"dashboard_v2_a.trend_maintenance.window",
			"2026-10-02/2026-11-02",
			'expected "2026-10-03/2026-11-02"',
		],
	])("fails when %s reads %j", (path, value, text) => {
		const result = assertOwnerFiguresComputed(withFigureAt(path, value));
		expect(result.ok).toBe(false);
		expect(result.message).toContain(`${path}: ${text}`);
	});

	it("names the body before when the trends state no window", () => {
		const result = assertOwnerFiguresComputed(
			withFigureAt("dashboard_v2_a.trend_occupancy.window", null, true),
		);
		expect(result.ok).toBe(false);
		expect(result.message).toContain(
			"get_dashboard_data_v2's trends state no window",
		);
	});

	it("tells a NULL percentChange from an absent one", () => {
		const result = assertOwnerFiguresComputed(
			withFigureAt("dashboard_v2_b.trend_tenants.percentChange", null, true),
		);
		expect(result.ok).toBe(false);
		expect(result.message).toContain(
			"dashboard_v2_b.trend_tenants.percentChange: expected null, absent",
		);
	});

	it("fails when the overview's figures carry an extra key", () => {
		const result = assertOwnerFiguresComputed(
			withFigureAt("overview_a_window.overview.accounts_payable", 0),
		);
		expect(result.ok).toBe(false);
		expect(result.message).toContain(
			'overview_a_window.overview: expected exactly the keys ["net_income","total_expenses","total_revenue"]',
		);
	});

	it("fails when the functions disagree with their helper", () => {
		const result = assertOwnerFiguresComputed(
			withFigureAt("position_a_then.occupancy_rate", 99),
		);
		expect(result.ok).toBe(false);
		expect(result.message).toContain(
			"dashboard_stats_a.units.occupancyChange: -25 is not the helper's -24",
		);
		expect(result.message).toContain(
			"dashboard_v2_a.trend_occupancy.change: -25 is not the helper's -24",
		);
	});

	it("does not report a disagreement when both helper positions move together", () => {
		const parsed = figuresLine();
		(parsed["position_a_today"] as Record<string, unknown>)["occupancy_rate"] =
			74;
		(parsed["position_a_then"] as Record<string, unknown>)["occupancy_rate"] =
			99;
		const result = assertOwnerFiguresComputed(JSON.stringify(parsed));
		expect(result.ok).toBe(false);
		expect(result.message).not.toContain("is not the helper's");
		expect(result.message).toContain(
			"position_a_today.occupancy_rate: expected 75, got 74",
		);
	});

	it.each([
		["public.dashboard_lease_position(uuid,date)", "anon", true],
		["public.dashboard_lease_position(uuid,date)", "authenticated", false],
		["public.get_dashboard_stats(uuid,date)", "anon", true],
		["public.get_maintenance_analytics(uuid,date)", "service_role", false],
	])("fails when %s's %s grant is %s", (signature, role, value) => {
		const parsed = figuresLine();
		const execute = parsed["execute"] as Record<
			string,
			Record<string, unknown>
		>;
		const grants = execute[signature];
		if (grants) grants[role] = value;
		const result = assertOwnerFiguresComputed(JSON.stringify(parsed));
		expect(result.ok).toBe(false);
		expect(result.message).toContain(
			`execute.${signature}.${role}: expected ${!value}, got ${value}`,
		);
	});

	it("fails when one guard lets owner A read owner B's figures", () => {
		const result = assertOwnerFiguresComputed(
			withFigureAt("guard_refuses_another_owner.get_expense_summary", false),
		);
		expect(result.ok).toBe(false);
		expect(result.message).toContain(
			"guard_refuses_another_owner.get_expense_summary: expected true, got false",
		);
	});

	it("fails when the fixture did not report the guards at all", () => {
		const parsed = figuresLine();
		delete parsed["guard_refuses_another_owner"];
		const result = assertOwnerFiguresComputed(JSON.stringify(parsed));
		expect(result.ok).toBe(false);
		expect(result.message).toContain(
			"guard_refuses_another_owner.get_financial_overview: expected true, got undefined",
		);
	});

	it("computes every window from the day the fixture ran", () => {
		const result = assertOwnerFiguresComputed(
			JSON.stringify({ ...figuresLine(), today: "2026-11-03" }),
		);
		expect(result.ok).toBe(false);
		expect(result.message).toContain(
			'dashboard_stats_a.units.occupancyChangeWindow: expected "2026-10-04/2026-11-03", got "2026-10-03/2026-11-02"',
		);
	});

	it.each([
		["absent", undefined],
		["not a string", 20261102],
		["no calendar day", "2026-02-30"],
	])(
		"fails on a today that is %s, calling it a broken fixture",
		(_what, today) => {
			const result = assertOwnerFiguresComputed(
				JSON.stringify({ ...figuresLine(), today }),
			);
			expect(result.ok).toBe(false);
			expect(result.message).toContain("printed no usable `today`");
		},
	);

	it("fails on no output, calling it a broken fixture rather than a wrong figure", () => {
		const result = assertOwnerFiguresComputed("\n  \n");
		expect(result.ok).toBe(false);
		expect(result.message).toContain("printed nothing");
	});

	it.each([
		["not JSON", "INSERT 0 1"],
		["a JSON array", "[1, 2]"],
	])("fails on output that is %s", (_what, raw) => {
		const result = assertOwnerFiguresComputed(raw);
		expect(result.ok).toBe(false);
		expect(result.message).toContain("did not print a JSON object");
	});
});

describe("expectedOwnerFigures", () => {
	it("moves February 29 back a year to February 28, as Postgres does", () => {
		expect(
			expectedOwnerFigures("2028-02-29").figures[
				"expenses_c_year_to_date.year_over_year_prior_period"
			],
		).toBe("2027-01-01/2027-02-28");
	});

	it("starts the 12 months eleven before today's, across a year", () => {
		const months = expectedOwnerFigures("2027-01-15").series[
			"maintenance_a.monthly_cost"
		]?.map((row) => row["month"]);
		expect(months?.[0]).toBe("2026-02");
		expect(months?.[11]).toBe("2027-01");
	});

	it.each([
		// date_trunc('month', T) - n months, and that + 1 month - 1 day: the
		// calendar month, whatever T's day (_occupancy_trends_calendar_months).
		["2026-12-20", 0, "2026-12-01", "2026-12-31"],
		["2026-12-31", 1, "2026-11-01", "2026-11-30"],
		["2026-12-31", 11, "2026-01-01", "2026-01-31"],
		["2027-01-31", 1, "2026-12-01", "2026-12-31"],
		["2027-01-31", 11, "2026-02-01", "2026-02-28"],
		["2027-03-31", 1, "2027-02-01", "2027-02-28"],
		["2027-03-31", 2, "2027-01-01", "2027-01-31"],
		["2027-05-31", 3, "2027-02-01", "2027-02-28"],
		["2028-02-29", 1, "2028-01-01", "2028-01-31"],
		["2028-03-15", 1, "2028-02-01", "2028-02-29"],
		["2028-02-29", 11, "2027-03-01", "2027-03-31"],
	])(
		"puts the occupancy series' month %s less %i months at %s..%s, a calendar month",
		(today, monthsAgo, from, to) => {
			expect(occupancySeriesMonth(today, monthsAgo)).toEqual([from, to]);
		},
	);

	it("draws the 30-day series from T-29 to T and the 6-month one to M0", () => {
		const { series } = expectedOwnerFigures("2027-01-15");
		const days = series["dashboard_v2_a.time_series.monthly_revenue"];
		expect(days?.[0]?.["date"]).toBe("2026-12-17");
		expect(days?.[29]?.["date"]).toBe("2027-01-15");
		expect(
			series["dashboard_v2_a.time_series.monthly_revenue_6mo"]?.map(
				(row) => row["month"],
			),
		).toEqual([
			"2026-08",
			"2026-09",
			"2026-10",
			"2026-11",
			"2026-12",
			"2027-01",
		]);
	});

	it("puts each 6-month point on its month's last day, M0's on T", () => {
		// T = 2026-11-02: October 31 is T-2 (the 30-day series' 28th day) and
		// M0's point is T's, the series' last.
		const { series } = expectedOwnerFigures("2026-11-02");
		const days = series["dashboard_v2_a.time_series.monthly_revenue"];
		const months = series["dashboard_v2_a.time_series.monthly_revenue_6mo"];
		expect(days?.[27]?.["date"]).toBe("2026-10-31");
		expect(months?.[4]?.["value"]).toBe(days?.[27]?.["value"]);
		expect(months?.[5]?.["value"]).toBe(days?.[29]?.["value"]);
		// On a month's last day M0's point is T's as well.
		const last = expectedOwnerFigures("2026-11-30").series;
		expect(
			last["dashboard_v2_a.time_series.monthly_revenue_6mo"]?.[5]?.["value"],
		).toBe(last["dashboard_v2_a.time_series.monthly_revenue"]?.[29]?.["value"]);
	});

	it("gives R3's spend of M0 to L12 only when L12 ran on M0", () => {
		const leases = (today: string) =>
			expectedOwnerFigures(today).series[
				"overview_a_open_end.lease_profitability.leases"
			]?.map((row) => [row["lease_id"], row["expenses"]]);
		expect(leases("2026-11-02")).toEqual([
			["d4000000-0000-4000-8000-0000000000a1", 0],
			["d4000000-0000-4000-8000-00000000a012", 30],
		]);
		// T-2 is M0 itself: L12 ran that day.
		expect(leases("2026-11-03")).toEqual([
			["d4000000-0000-4000-8000-0000000000a1", 0],
			["d4000000-0000-4000-8000-00000000a012", 30],
		]);
		expect(leases("2026-11-04")).toEqual([
			["d4000000-0000-4000-8000-0000000000a1", 30],
		]);
	});

	it("measures each resolution over the calendar months between", () => {
		// M0-3 is January 1 and M0-1 March 1: 59 days, so R7's is 1416 - 58 =
		// 1358 hours; M0-1 to M0 is March's 31 days, so R2's is 744 - 10 = 734.
		const trends =
			expectedOwnerFigures("2026-04-15").series["maintenance_a.trendsOverTime"];
		expect(trends?.[9]?.["avg_resolution_hours"]).toBe(48.33);
		expect(trends?.[10]?.["avg_resolution_hours"]).toBe(1358);
		expect(trends?.[11]?.["avg_resolution_hours"]).toBe(734);
		expect(trends?.[8]?.["avg_resolution_hours"]).toBeNull();
	});
});

/**
 * What scripts/migration-replay-blog-banlist.sql printed on the replayed stack
 * with 20261110123128 and 20261115173654 applied, and with production's body of
 * validate_blog_post from before 20261110123128 (md5
 * 33667bfe24d7566b1e7effaa292c8bcd) put back in its place under production's
 * ACL. That older body gated no UPDATE of an in-review or published row.
 *
 * The two error-slug entries were added with 20261123162023 (gate 4b) without a
 * local stack to print them. They are what production's trigger returned for the
 * same two inserts on 2026-11-23, in a transaction that rolled back.
 */
const REPLAYED_BLOG_BANLIST = {
	"error-slug-published": {
		state: "23514",
		message:
			"slug pattern invalid: error-1773361842137 (error-<digits> is a failed generation, not a post)",
	},
	"error-word-slug-published": {
		state: "00000",
		message: null,
	},
	"clean-in-review": {
		state: "00000",
		message: null,
	},
	"clean-published": {
		state: "00000",
		message: null,
	},
	"ownership-every-field": {
		state: "00000",
		message: null,
	},
	"persona-content-in-review": {
		state: "23514",
		message: "banlist hit: property owner (persona word found in content)",
	},
	"persona-content-published": {
		state: "23514",
		message: "banlist hit: property owner (persona word found in content)",
	},
	"persona-draft": {
		state: "00000",
		message: null,
	},
	"persona-excerpt-in-review": {
		state: "23514",
		message: "banlist hit: property owner (persona word found in excerpt)",
	},
	"persona-excerpt-published": {
		state: "23514",
		message: "banlist hit: property owner (persona word found in excerpt)",
	},
	"persona-title-in-review": {
		state: "23514",
		message: "banlist hit: property owner (persona word found in title)",
	},
	"persona-title-published": {
		state: "23514",
		message: "banlist hit: property owner (persona word found in title)",
	},
	"phrase-content-in-review": {
		state: "23514",
		message:
			"banlist hit: tenant portal (Phase 4 banlist phrase found in content)",
	},
	"phrase-content-published": {
		state: "23514",
		message:
			"banlist hit: tenant portal (Phase 4 banlist phrase found in content)",
	},
	"phrase-excerpt-in-review": {
		state: "23514",
		message: "banlist hit: autopay (Phase 4 banlist phrase found in excerpt)",
	},
	"phrase-excerpt-published": {
		state: "23514",
		message: "banlist hit: autopay (Phase 4 banlist phrase found in excerpt)",
	},
	"phrase-title-in-review": {
		state: "23514",
		message:
			"banlist hit: rent collection (Phase 4 banlist phrase found in title)",
	},
	"phrase-title-published": {
		state: "23514",
		message:
			"banlist hit: rent collection (Phase 4 banlist phrase found in title)",
	},
	privileges: {
		acl: "{postgres=X/postgres}",
		config: ["search_path=public, pg_temp"],
		volatility: "v",
		security_definer: true,
	},
	trigger: {
		type: 23,
		enabled: "O",
		function: "validate_blog_post()",
	},
	"update-draft-to-published": {
		state: "23514",
		message: "banlist hit: property owner (persona word found in excerpt)",
	},
	"update-in-review-to-in-review": {
		state: "23514",
		message: "banlist hit: autopay (Phase 4 banlist phrase found in excerpt)",
	},
	"update-null-status-to-published": {
		state: "23514",
		message: "banlist hit: property owner (persona word found in title)",
	},
	"update-published-clean-edit": {
		state: "00000",
		message: null,
	},
	"update-published-legacy-slug": {
		state: "23514",
		message: "banlist hit: property owner (persona word found in title)",
	},
	"update-published-legacy-meta": {
		state: "23514",
		message: "banlist hit: property owner (persona word found in title)",
	},
	"update-published-legacy-category": {
		state: "23514",
		message: "banlist hit: property owner (persona word found in title)",
	},
	"update-published-legacy-edit": {
		state: "23514",
		message: "banlist hit: property owner (persona word found in title)",
	},
	"update-published-to-draft": {
		state: "00000",
		message: null,
	},
	"update-published-to-published": {
		state: "23514",
		message: "banlist hit: property owner (persona word found in title)",
	},
	"update-published-ungated-field": {
		state: "00000",
		message: null,
	},
	"word-character-after": {
		state: "00000",
		message: null,
	},
};
const PRODUCTION_BODY_BLOG_BANLIST = {
	"clean-in-review": {
		state: "00000",
		message: null,
	},
	"clean-published": {
		state: "00000",
		message: null,
	},
	"ownership-every-field": {
		state: "00000",
		message: null,
	},
	"persona-content-in-review": {
		state: "00000",
		message: null,
	},
	"persona-content-published": {
		state: "00000",
		message: null,
	},
	"persona-draft": {
		state: "00000",
		message: null,
	},
	"persona-excerpt-in-review": {
		state: "00000",
		message: null,
	},
	"persona-excerpt-published": {
		state: "00000",
		message: null,
	},
	"persona-title-in-review": {
		state: "00000",
		message: null,
	},
	"persona-title-published": {
		state: "00000",
		message: null,
	},
	"phrase-content-in-review": {
		state: "23514",
		message:
			"banlist hit: tenant portal (Phase 4 banlist phrase found in content)",
	},
	"phrase-content-published": {
		state: "23514",
		message:
			"banlist hit: tenant portal (Phase 4 banlist phrase found in content)",
	},
	"phrase-excerpt-in-review": {
		state: "00000",
		message: null,
	},
	"phrase-excerpt-published": {
		state: "00000",
		message: null,
	},
	"phrase-title-in-review": {
		state: "00000",
		message: null,
	},
	"phrase-title-published": {
		state: "00000",
		message: null,
	},
	privileges: {
		acl: "{postgres=X/postgres}",
		config: ["search_path=public, pg_temp"],
		volatility: "v",
		security_definer: true,
	},
	trigger: {
		type: 23,
		enabled: "O",
		function: "validate_blog_post()",
	},
	"update-draft-to-published": {
		state: "00000",
		message: null,
	},
	"update-in-review-to-in-review": {
		state: "00000",
		message: null,
	},
	"update-null-status-to-published": {
		state: "00000",
		message: null,
	},
	"update-published-clean-edit": {
		state: "00000",
		message: null,
	},
	"update-published-legacy-slug": {
		state: "00000",
		message: null,
	},
	"update-published-legacy-meta": {
		state: "00000",
		message: null,
	},
	"update-published-legacy-category": {
		state: "00000",
		message: null,
	},
	"update-published-legacy-edit": {
		state: "00000",
		message: null,
	},
	"update-published-to-draft": {
		state: "00000",
		message: null,
	},
	"update-published-to-published": {
		state: "00000",
		message: null,
	},
	"update-published-ungated-field": {
		state: "00000",
		message: null,
	},
	"word-character-after": {
		state: "00000",
		message: null,
	},
};

function blogLine(
	patch: Record<string, unknown> = {},
	base: Record<string, unknown> = REPLAYED_BLOG_BANLIST,
): string {
	return JSON.stringify({ ...base, ...patch });
}

describe("assertBlogBanlistGate", () => {
	it("passes on the line the replayed stack printed", () => {
		const result = assertBlogBanlistGate(`${blogLine()}\n`);
		expect(result.ok).toBe(true);
		expect(result.message).toContain("rejects a banlist phrase");
	});

	it("names the content-only body when production's body comes back", () => {
		const result = assertBlogBanlistGate(
			blogLine({}, PRODUCTION_BODY_BLOG_BANLIST),
		);
		expect(result.ok).toBe(false);
		expect(result.message).toContain("read NEW.content only");
	});

	it("lists production's body's other gaps once the phrases are fixed in every field", () => {
		const result = assertBlogBanlistGate(
			blogLine(
				{
					"phrase-title-published":
						REPLAYED_BLOG_BANLIST["phrase-title-published"],
					"phrase-excerpt-published":
						REPLAYED_BLOG_BANLIST["phrase-excerpt-published"],
				},
				PRODUCTION_BODY_BLOG_BANLIST,
			),
		);
		expect(result.ok).toBe(false);
		expect(result.message).not.toContain("read NEW.content only");
		expect(result.message).toContain(
			'persona-content-published.state: expected "23514", got "00000"',
		);
		expect(result.message).toContain(
			'phrase-title-in-review.state: expected "23514", got "00000"',
		);
		expect(result.message).toContain(
			'update-draft-to-published.state: expected "23514", got "00000"',
		);
	});

	it.each(["phrase-title-published", "phrase-excerpt-published"] as const)(
		"does not call it the content-only body when %s is rejected",
		(label) => {
			const result = assertBlogBanlistGate(
				blogLine(
					{ [label]: REPLAYED_BLOG_BANLIST[label] },
					PRODUCTION_BODY_BLOG_BANLIST,
				),
			);
			expect(result.ok).toBe(false);
			expect(result.message).not.toContain("read NEW.content only");
			expect(result.message).toContain("does not decide the fixture's posts");
		},
	);

	it("does not call it the content-only body when the content phrase also passes", () => {
		const result = assertBlogBanlistGate(
			blogLine(
				{
					"phrase-content-published": { state: "00000", message: null },
				},
				PRODUCTION_BODY_BLOG_BANLIST,
			),
		);
		expect(result.ok).toBe(false);
		expect(result.message).not.toContain("read NEW.content only");
	});

	/** The edits the body from before 20261115173654 accepted. */
	const UNGATED_EDITS = {
		"update-published-to-published": { state: "00000", message: null },
		"update-in-review-to-in-review": { state: "00000", message: null },
		"update-published-legacy-edit": { state: "00000", message: null },
	};

	it("names the body that gated no edit of an in-review or published post", () => {
		const result = assertBlogBanlistGate(blogLine(UNGATED_EDITS));
		expect(result.ok).toBe(false);
		expect(result.message).toContain(
			"gated no UPDATE of a row already in-review or published",
		);
	});

	it.each([
		"update-published-to-published",
		"update-in-review-to-in-review",
		"update-published-legacy-edit",
	] as const)(
		"does not call it the ungated-edit body when %s is rejected",
		(label) => {
			const result = assertBlogBanlistGate(
				blogLine({ ...UNGATED_EDITS, [label]: REPLAYED_BLOG_BANLIST[label] }),
			);
			expect(result.ok).toBe(false);
			expect(result.message).not.toContain("gated no UPDATE");
			expect(result.message).toContain("does not decide the fixture's posts");
		},
	);

	it("does not call it the ungated-edit body when the draft's move to published also passes", () => {
		const result = assertBlogBanlistGate(
			blogLine({
				...UNGATED_EDITS,
				"update-draft-to-published": { state: "00000", message: null },
			}),
		);
		expect(result.ok).toBe(false);
		expect(result.message).not.toContain("gated no UPDATE");
	});

	it.each(Object.keys(EXPECTED_BLOG_BANLIST))(
		"fails when case %s is decided the other way",
		(label) => {
			const flipped =
				EXPECTED_BLOG_BANLIST[label]?.state === "00000"
					? {
							state: "23514",
							message:
								"banlist hit: property owner (persona word found in title)",
						}
					: { state: "00000", message: null };
			const result = assertBlogBanlistGate(blogLine({ [label]: flipped }));
			expect(result.ok).toBe(false);
			expect(result.message).toContain(`${label}.state: expected`);
		},
	);

	it.each(Object.keys(EXPECTED_BLOG_BANLIST))(
		"fails when case %s is missing",
		(label) => {
			const line = JSON.parse(blogLine());
			delete line[label];
			const result = assertBlogBanlistGate(JSON.stringify(line));
			expect(result.ok).toBe(false);
			expect(result.message).toContain(`${label}: absent or not an object`);
		},
	);

	it("fails when a rejection names another field", () => {
		const result = assertBlogBanlistGate(
			blogLine({
				"persona-excerpt-published": {
					state: "23514",
					message:
						"banlist hit: property owner (persona word found in content)",
				},
			}),
		);
		expect(result.ok).toBe(false);
		expect(result.message).toContain("persona-excerpt-published.message");
	});

	it.each([
		["acl", "{=X/postgres,postgres=X/postgres,service_role=X/postgres}"],
		["acl", "{postgres=X/postgres,service_role=X/postgres}"],
		["volatility", "s"],
		["security_definer", false],
		["config", ["search_path=public, extensions"]],
		["config", null],
	])("fails when the function's %s is %j", (key, value) => {
		const result = assertBlogBanlistGate(
			blogLine({
				privileges: { ...REPLAYED_BLOG_BANLIST["privileges"], [key]: value },
			}),
		);
		expect(result.ok).toBe(false);
		expect(result.message).toContain(`privileges.${key}: expected`);
	});

	it.each([
		["type", 7],
		["enabled", "D"],
		["function", "validate_blog_post_old()"],
	])("fails when the trigger's %s is %j", (key, value) => {
		const result = assertBlogBanlistGate(
			blogLine({
				trigger: { ...REPLAYED_BLOG_BANLIST["trigger"], [key]: value },
			}),
		);
		expect(result.ok).toBe(false);
		expect(result.message).toContain(`trigger.${key}: expected`);
	});

	it.each([
		["", "printed nothing"],
		["   \n", "printed nothing"],
		["not json", "did not print a JSON object"],
		["[]", "did not print a JSON object"],
		["null", "did not print a JSON object"],
	])("refuses %j as a broken fixture", (raw, phrase) => {
		const result = assertBlogBanlistGate(raw);
		expect(result.ok).toBe(false);
		expect(result.message).toContain(phrase);
	});

	it("fails when privileges or the trigger are absent", () => {
		const line = JSON.parse(blogLine());
		delete line.privileges;
		delete line.trigger;
		const result = assertBlogBanlistGate(JSON.stringify(line));
		expect(result.ok).toBe(false);
		expect(result.message).toContain("privileges: absent or not an object");
		expect(result.message).toContain("trigger: absent or not an object");
	});
});

/**
 * What scripts/migration-replay-subscription-write-guard.sql printed on a
 * stack replayed through 20261129032710 (2026-11-28), with what 66.4's
 * _expense_recurrences adds written in by hand: owner B's
 * create_expense_recurrence call refused with the plan message, and
 * public.expense_recurrences' restrictive insert policy.
 */
const REPLAYED_WRITE_GUARD: Record<string, unknown> = {
	"a-can-write": {
		value: true,
	},
	"a-insert-property": {
		hint: null,
		state: "00000",
		message: null,
	},
	"admin-can-write": {
		value: true,
	},
	"admin-insert-property": {
		hint: null,
		state: "00000",
		message: null,
	},
	"b-bulk-import-lease": {
		hint: "subscription_inactive",
		state: "42501",
		message: "Your plan is inactive. Choose a plan to add new records.",
	},
	"b-can-write": {
		value: false,
	},
	"b-create-application-link": {
		hint: "subscription_inactive",
		state: "42501",
		message: "Your plan is inactive. Choose a plan to add new records.",
	},
	"b-create-expense-recurrence": {
		hint: "subscription_inactive",
		state: "42501",
		message: "Your plan is inactive. Choose a plan to add new records.",
	},
	"b-delete-vendor": {
		rows: 1,
		state: "00000",
	},
	"b-esign-usage": {
		cap: 0,
		used: 0,
		unlimited: false,
	},
	"b-insert-lease": {
		hint: "subscription_inactive",
		state: "42501",
		message: "Your plan is inactive. Choose a plan to add new records.",
	},
	"b-insert-property": {
		hint: "subscription_inactive",
		state: "42501",
		message: "Your plan is inactive. Choose a plan to add new records.",
	},
	"b-insert-tenant": {
		hint: "subscription_inactive",
		state: "42501",
		message: "Your plan is inactive. Choose a plan to add new records.",
	},
	"b-insert-unit": {
		hint: "subscription_inactive",
		state: "42501",
		message: "Your plan is inactive. Choose a plan to add new records.",
	},
	"b-insert-vendor": {
		hint: "subscription_inactive",
		state: "42501",
		message: "Your plan is inactive. Choose a plan to add new records.",
	},
	"b-past-due-esign-usage": {
		cap: 0,
		used: 0,
		unlimited: false,
	},
	"b-past-due-insert-tenant": {
		hint: null,
		state: "00000",
		message: null,
	},
	"b-start-lease-ledger": {
		hint: "subscription_inactive",
		state: "42501",
		message: "Your plan is inactive. Choose a plan to add new records.",
	},
	"b-update-property": {
		rows: 1,
		state: "00000",
	},
	"b-upload-avatar": {
		hint: null,
		state: "00000",
		message: null,
	},
	"b-upload-tenant-document": {
		hint: null,
		state: "42501",
		message:
			'new row violates row-level security policy "objects_insert_requires_active_plan" for table "objects"',
	},
	"esign-active-growth": {
		cap: 25,
		used: 0,
		unlimited: false,
	},
	"esign-active-max": {
		cap: 25,
		used: 0,
		unlimited: true,
	},
	"esign-active-starter": {
		cap: 5,
		used: 0,
		unlimited: false,
	},
	"esign-canceled-growth": {
		cap: 0,
		used: 0,
		unlimited: false,
	},
	"esign-expired-no-plan": {
		cap: 0,
		used: 0,
		unlimited: false,
	},
	"esign-free-growth": {
		cap: 0,
		used: 0,
		unlimited: false,
	},
	"limits-free-growth": {
		units: 3,
		is_admin: false,
		properties: 3,
		storage_gb: 1,
	},
	"free-can-write": {
		value: true,
	},
	"ended-small": {
		status: "free",
	},
	"ended-large": {
		status: "canceled",
	},
	"ended-admin": {
		status: "canceled",
	},
	"esign-no-status-growth": {
		cap: 0,
		used: 0,
		unlimited: false,
	},
	"esign-past-due-max": {
		cap: 0,
		used: 0,
		unlimited: false,
	},
	"esign-trialing-growth-price": {
		cap: 25,
		used: 0,
		unlimited: false,
	},
	"esign-trialing-max-price": {
		cap: 25,
		used: 0,
		unlimited: true,
	},
	"esign-trialing-no-plan": {
		cap: 0,
		used: 0,
		unlimited: false,
	},
	"limits-active-growth": {
		units: 100,
		is_admin: false,
		properties: 20,
		storage_gb: 50,
	},
	"limits-active-max": {
		units: -1,
		is_admin: false,
		properties: -1,
		storage_gb: -1,
	},
	"limits-active-starter": {
		units: 25,
		is_admin: false,
		properties: 10,
		storage_gb: 10,
	},
	"limits-admin": {
		units: 5,
		is_admin: true,
		properties: 1,
		storage_gb: -1,
	},
	"limits-canceled-growth": {
		units: 5,
		is_admin: false,
		properties: 1,
		storage_gb: 1,
	},
	"limits-canceled-max": {
		units: 5,
		is_admin: false,
		properties: 1,
		storage_gb: 1,
	},
	"limits-expired-no-plan": {
		units: 5,
		is_admin: false,
		properties: 1,
		storage_gb: 1,
	},
	"limits-no-status-growth": {
		units: 5,
		is_admin: false,
		properties: 1,
		storage_gb: 1,
	},
	"limits-past-due-max": {
		units: -1,
		is_admin: false,
		properties: -1,
		storage_gb: -1,
	},
	"limits-trialing-growth-price": {
		units: 100,
		is_admin: false,
		properties: 20,
		storage_gb: 50,
	},
	"limits-trialing-max-price": {
		units: -1,
		is_admin: false,
		properties: -1,
		storage_gb: -1,
	},
	"limits-trialing-no-plan": {
		units: 25,
		is_admin: false,
		properties: 10,
		storage_gb: 1,
	},
	policies: {
		"public.units": {
			check: "( SELECT assert_owner_can_write() AS assert_owner_can_write)",
			roles: ["authenticated"],
			command: "a",
			permissive: false,
		},
		"public.leases": {
			check: "( SELECT assert_owner_can_write() AS assert_owner_can_write)",
			roles: ["authenticated"],
			command: "a",
			permissive: false,
		},
		"public.reports": {
			check: "( SELECT assert_owner_can_write() AS assert_owner_can_write)",
			roles: ["authenticated"],
			command: "a",
			permissive: false,
		},
		"public.tenants": {
			check: "( SELECT assert_owner_can_write() AS assert_owner_can_write)",
			roles: ["authenticated"],
			command: "a",
			permissive: false,
		},
		"public.vendors": {
			check: "( SELECT assert_owner_can_write() AS assert_owner_can_write)",
			roles: ["authenticated"],
			command: "a",
			permissive: false,
		},
		"public.expenses": {
			check: "( SELECT assert_owner_can_write() AS assert_owner_can_write)",
			roles: ["authenticated"],
			command: "a",
			permissive: false,
		},
		"public.expense_recurrences": {
			check: "( SELECT assert_owner_can_write() AS assert_owner_can_write)",
			roles: ["authenticated"],
			command: "a",
			permissive: false,
		},
		"storage.objects": {
			check:
				"((bucket_id <> ALL (ARRAY['tenant-documents'::text, 'property-images'::text, 'maintenance-photos'::text, 'inspection-photos'::text])) OR ( SELECT owner_can_write() AS owner_can_write))",
			roles: ["authenticated"],
			command: "a",
			permissive: false,
		},
		"public.documents": {
			check: "( SELECT assert_owner_can_write() AS assert_owner_can_write)",
			roles: ["authenticated"],
			command: "a",
			permissive: false,
		},
		"public.properties": {
			check: "( SELECT assert_owner_can_write() AS assert_owner_can_write)",
			roles: ["authenticated"],
			command: "a",
			permissive: false,
		},
		"public.inspections": {
			check: "( SELECT assert_owner_can_write() AS assert_owner_can_write)",
			roles: ["authenticated"],
			command: "a",
			permissive: false,
		},
		"public.rent_charges": {
			check: "( SELECT assert_owner_can_write() AS assert_owner_can_write)",
			roles: ["authenticated"],
			command: "a",
			permissive: false,
		},
		"public.lease_tenants": {
			check: "( SELECT assert_owner_can_write() AS assert_owner_can_write)",
			roles: ["authenticated"],
			command: "a",
			permissive: false,
		},
		"public.rent_receipts": {
			check: "( SELECT assert_owner_can_write() AS assert_owner_can_write)",
			roles: ["authenticated"],
			command: "a",
			permissive: false,
		},
		"public.property_images": {
			check: "( SELECT assert_owner_can_write() AS assert_owner_can_write)",
			roles: ["authenticated"],
			command: "a",
			permissive: false,
		},
		"public.inspection_rooms": {
			check: "( SELECT assert_owner_can_write() AS assert_owner_can_write)",
			roles: ["authenticated"],
			command: "a",
			permissive: false,
		},
		"public.inspection_photos": {
			check: "( SELECT assert_owner_can_write() AS assert_owner_can_write)",
			roles: ["authenticated"],
			command: "a",
			permissive: false,
		},
		"public.maintenance_requests": {
			check: "( SELECT assert_owner_can_write() AS assert_owner_can_write)",
			roles: ["authenticated"],
			command: "a",
			permissive: false,
		},
		"public.maintenance_request_photos": {
			check: "( SELECT assert_owner_can_write() AS assert_owner_can_write)",
			roles: ["authenticated"],
			command: "a",
			permissive: false,
		},
		"public.document_template_definitions": {
			check: "( SELECT assert_owner_can_write() AS assert_owner_can_write)",
			roles: ["authenticated"],
			command: "a",
			permissive: false,
		},
		"public.tenant_communications": {
			check: "( SELECT assert_owner_can_write() AS assert_owner_can_write)",
			roles: ["authenticated"],
			command: "a",
			permissive: false,
		},
		"public.property_key_dates": {
			check: "( SELECT assert_owner_can_write() AS assert_owner_can_write)",
			roles: ["authenticated"],
			command: "a",
			permissive: false,
		},
	},
	"privileges-assert_owner_can_write": {
		acl: "{postgres=X/postgres,service_role=X/postgres,authenticated=X/postgres}",
		config: ["search_path=public, pg_temp"],
		volatility: "s",
		security_definer: false,
	},
	"privileges-owner_can_write": {
		acl: "{postgres=X/postgres,service_role=X/postgres,authenticated=X/postgres}",
		config: ["search_path=public, pg_temp"],
		volatility: "s",
		security_definer: false,
	},
};

function guardLine(patch: Record<string, unknown> = {}): string {
	return JSON.stringify({ ...REPLAYED_WRITE_GUARD, ...patch });
}

/** What every PostgREST insert prints when no INSERT policy reads the status. */
const UNGUARDED_INSERT = { state: "00000", message: null, hint: null };

describe("assertSubscriptionWriteGuard", () => {
	it("passes on the line the replayed stack printed", () => {
		const result = assertSubscriptionWriteGuard(`${guardLine()}\n`);
		expect(result.ok).toBe(true);
		expect(result.message).toContain("a canceled non-admin owner is refused");
	});

	it("names the missing policies when every direct insert went through", () => {
		const result = assertSubscriptionWriteGuard(
			guardLine({
				"b-insert-property": UNGUARDED_INSERT,
				"b-insert-unit": UNGUARDED_INSERT,
				"b-insert-tenant": UNGUARDED_INSERT,
				"b-insert-lease": UNGUARDED_INSERT,
				"b-insert-vendor": UNGUARDED_INSERT,
			}),
		);
		expect(result.ok).toBe(false);
		expect(result.message).toContain("no INSERT policy reads the subscription");
	});

	it("names the status-blind plan limits when a canceled Max owner keeps unlimited", () => {
		const result = assertSubscriptionWriteGuard(
			guardLine({
				"limits-canceled-max": {
					properties: -1,
					units: -1,
					is_admin: false,
					storage_gb: -1,
				},
			}),
		);
		expect(result.ok).toBe(false);
		expect(result.message).toContain(
			"read subscription_plan without the status",
		);
	});

	it.each([
		"b-insert-property",
		"b-insert-unit",
		"b-insert-tenant",
		"b-insert-lease",
		"b-insert-vendor",
		"b-bulk-import-lease",
		"b-create-application-link",
		"b-start-lease-ledger",
		"b-create-expense-recurrence",
		"b-upload-tenant-document",
	])("fails when %s is accepted for the canceled owner", (label) => {
		const result = assertSubscriptionWriteGuard(
			guardLine({ [label]: UNGUARDED_INSERT }),
		);
		expect(result.ok).toBe(false);
		expect(result.message).toContain(`${label}.state: expected "42501"`);
	});

	it.each([
		"a-insert-property",
		"b-upload-avatar",
		"b-past-due-insert-tenant",
		"admin-insert-property",
	])("fails when %s is refused", (label) => {
		const result = assertSubscriptionWriteGuard(
			guardLine({
				[label]: {
					state: "42501",
					message: "Your plan is inactive. Choose a plan to add new records.",
					hint: "subscription_inactive",
				},
			}),
		);
		expect(result.ok).toBe(false);
		expect(result.message).toContain(`${label}.state: expected "00000"`);
	});

	it("fails when a refusal carries PostgREST's RLS text instead of the plan message", () => {
		const result = assertSubscriptionWriteGuard(
			guardLine({
				"b-insert-tenant": {
					state: "42501",
					message:
						'new row violates row-level security policy for table "tenants"',
					hint: null,
				},
			}),
		);
		expect(result.ok).toBe(false);
		expect(result.message).toContain("b-insert-tenant.message: expected");
		expect(result.message).toContain(
			'b-insert-tenant.hint: expected "subscription_inactive"',
		);
	});

	it.each([
		["b-update-property", { state: "42501", rows: null }],
		["b-delete-vendor", { state: "00000", rows: 0 }],
		["b-can-write", { value: true }],
		["admin-can-write", { value: false }],
		["free-can-write", { value: false }],
		["ended-small", { status: "canceled" }],
		["ended-large", { status: "free" }],
		["ended-admin", { status: "free" }],
		[
			"limits-free-growth",
			{ properties: 20, units: 100, is_admin: false, storage_gb: 1 },
		],
		["esign-active-starter", { used: 0, cap: 25, unlimited: false }],
		["esign-canceled-growth", { used: 0, cap: 25, unlimited: false }],
		["esign-active-max", { used: 0, cap: 25, unlimited: false }],
		[
			"limits-admin",
			{ properties: 1, units: 5, is_admin: true, storage_gb: 1 },
		],
		[
			"limits-past-due-max",
			{ properties: 1, units: 5, is_admin: false, storage_gb: 1 },
		],
	])("fails when %s reads %j", (label, payload) => {
		const result = assertSubscriptionWriteGuard(
			guardLine({ [label]: payload }),
		);
		expect(result.ok).toBe(false);
		expect(result.message).toContain(`${label}.`);
	});

	it("fails when a gated table lost its policy", () => {
		const policies = {
			...(REPLAYED_WRITE_GUARD["policies"] as Record<string, unknown>),
		};
		delete policies["public.rent_receipts"];
		const result = assertSubscriptionWriteGuard(guardLine({ policies }));
		expect(result.ok).toBe(false);
		expect(result.message).toContain(
			"policies.public.rent_receipts: absent or not an object",
		);
	});

	it("fails when a policy is permissive or checks something else", () => {
		const policies = {
			...(REPLAYED_WRITE_GUARD["policies"] as Record<string, unknown>),
			"public.units": {
				check: "( SELECT owner_can_write() AS owner_can_write)",
				roles: ["authenticated"],
				command: "a",
				permissive: true,
			},
		};
		const result = assertSubscriptionWriteGuard(guardLine({ policies }));
		expect(result.ok).toBe(false);
		expect(result.message).toContain("policies.public.units.permissive");
		expect(result.message).toContain("policies.public.units.check");
	});

	it("fails when a settings table is gated too", () => {
		const policies = {
			...(REPLAYED_WRITE_GUARD["policies"] as Record<string, unknown>),
			"public.users": {
				check: "( SELECT assert_owner_can_write() AS assert_owner_can_write)",
				roles: ["authenticated"],
				command: "a",
				permissive: false,
			},
		};
		const result = assertSubscriptionWriteGuard(guardLine({ policies }));
		expect(result.ok).toBe(false);
		expect(result.message).toContain(
			"policies.public.users: carries an insert_requires_active_plan policy",
		);
	});

	it("fails when a function is executable by anon", () => {
		const result = assertSubscriptionWriteGuard(
			guardLine({
				"privileges-owner_can_write": {
					acl: "{postgres=X/postgres,anon=X/postgres,service_role=X/postgres,authenticated=X/postgres}",
					config: ["search_path=public, pg_temp"],
					volatility: "s",
					security_definer: false,
				},
			}),
		);
		expect(result.ok).toBe(false);
		expect(result.message).toContain("privileges-owner_can_write.acl");
	});

	it.each([
		["", "printed nothing"],
		["   \n", "printed nothing"],
		["not json", "did not print a JSON object"],
		["[]", "did not print a JSON object"],
		["null", "did not print a JSON object"],
	])("refuses %j as a broken fixture", (raw, phrase) => {
		const result = assertSubscriptionWriteGuard(raw);
		expect(result.ok).toBe(false);
		expect(result.message).toContain(phrase);
	});

	it("fails when the catalog keys are absent", () => {
		const line = JSON.parse(guardLine());
		delete line.policies;
		delete line["privileges-assert_owner_can_write"];
		const result = assertSubscriptionWriteGuard(JSON.stringify(line));
		expect(result.ok).toBe(false);
		expect(result.message).toContain("policies: absent or not an object");
		expect(result.message).toContain(
			"privileges-assert_owner_can_write: absent or not an object",
		);
	});
});

/** EXECUTE as the replayed stack grants it (see the fixture's header). */
function replayedExecute(authenticated: boolean): Record<string, boolean> {
	return {
		exists: true,
		public: false,
		anon: false,
		authenticated,
		service_role: true,
	};
}

/**
 * What scripts/migration-replay-local-day-and-trim.sql prints on a chain that
 * carries 20261203000149..20261203022837. Written out by hand rather than
 * built from EXPECTED_LOCAL_DAY_AND_TRIM, so a changed expectation fails here.
 */
const REPLAYED_LOCAL_DAY: Readonly<Record<string, unknown>> = {
	"day-minus": { offset: -1 },
	"day-plus": { offset: 1 },
	"day-far": { offset: 0 },
	"day-null": { offset: 0 },
	"overview-window-in-range": { offset: -1 },
	"overview-window-far": { offset: 0 },
	"reversal-in-range": { offset: -1 },
	"reversal-far": { offset: 0 },
	"unit-insert-tab": { state: "00000", stored: "4B" },
	"unit-insert-nbsp-variant": {
		state: "23505",
		constraint: "units_property_unit_number_key",
	},
	"property-name-trim": { state: "00000", stored: "Trim Guard" },
	"privileges-get_dashboard_data_v2": replayedExecute(true),
	"privileges-get_dashboard_stats": replayedExecute(true),
	"privileges-get_dashboard_time_series": replayedExecute(false),
	"privileges-get_lease_stats": replayedExecute(false),
	"privileges-calculate_monthly_metrics": replayedExecute(false),
	"privileges-get_expense_summary": replayedExecute(true),
	"privileges-get_financial_overview": replayedExecute(true),
	"privileges-get_revenue_trends_optimized": replayedExecute(true),
	"privileges-get_occupancy_trends_optimized": replayedExecute(true),
	"privileges-get_maintenance_analytics": replayedExecute(true),
	"privileges-get_property_performance_analytics": replayedExecute(true),
	// _collection_rate_month_lines drops and creates get_collection_rate and
	// revokes service_role too, so the replayed stack holds production's ACL
	// (written in by hand: the migration-replay job is the first run that
	// prints it).
	"privileges-get_collection_rate": {
		...replayedExecute(true),
		service_role: false,
	},
	"privileges-get_lease_ledger_summary": replayedExecute(true),
	"privileges-reverse_charge": replayedExecute(true),
	"privileges-reverse_receipt": replayedExecute(true),
	"privileges-js_trim": replayedExecute(true),
	"privileges-owner_local_day": replayedExecute(true),
	"privileges-normalize_unit_number": replayedExecute(false),
	"privileges-normalize_property_name": replayedExecute(false),
	"old-signatures-present": { count: 0, present: null },
};

function localDayLine(patch: Record<string, unknown> = {}): string {
	return JSON.stringify({ ...REPLAYED_LOCAL_DAY, ...patch });
}

/** A value of the same kind that is not `value`. */
function otherThan(value: unknown): unknown {
	if (typeof value === "number") return value + 1;
	if (typeof value === "boolean") return !value;
	if (typeof value === "string") return `${value}x`;
	return "unexpected";
}

/** Every `[label, key, wrong value]` the replayed line could print instead. */
const LOCAL_DAY_WRONG_VALUES: ReadonlyArray<
	readonly [string, string, unknown]
> = Object.entries(REPLAYED_LOCAL_DAY).flatMap(([label, payload]) =>
	Object.entries(payload as Record<string, unknown>).map(
		([key, value]) => [label, key, otherThan(value)] as const,
	),
);

const JS_TRIM_GRANT_DEFECT =
	"an authenticated owner cannot insert a unit: public.js_trim lacks EXECUTE for authenticated (U-4)";

describe("assertLocalDayAndTrim", () => {
	it("passes on the line the replayed stack printed", () => {
		const result = assertLocalDayAndTrim(`${localDayLine()}\n`);
		expect(result.ok).toBe(true);
		expect(result.message).toContain("owner_local_day keeps a day");
	});

	it("names every label the fixture prints in its SQL", () => {
		const sql = readFileSync(
			join(process.cwd(), "scripts/migration-replay-local-day-and-trim.sql"),
			"utf8",
		);
		for (const label of Object.keys(REPLAYED_LOCAL_DAY)) {
			const name = label.replace(/^privileges-/, "");
			expect(sql, label).toContain(
				label.startsWith("privileges-") ? `('${name}', ` : `'${label}'`,
			);
		}
	});

	it.each(LOCAL_DAY_WRONG_VALUES)(
		"fails when %s.%s reads %j",
		(label, key, value) => {
			const payload = {
				...(REPLAYED_LOCAL_DAY[label] as Record<string, unknown>),
				[key]: value,
			};
			const result = assertLocalDayAndTrim(localDayLine({ [label]: payload }));
			expect(result.ok).toBe(false);
			expect(result.message).toContain(`${label}.${key}: expected`);
			expect(result.message).toContain("EXPECTED_LOCAL_DAY_AND_TRIM");
		},
	);

	it.each(Object.keys(REPLAYED_LOCAL_DAY))(
		"fails when %s is missing",
		(label) => {
			const line = JSON.parse(localDayLine());
			delete line[label];
			const result = assertLocalDayAndTrim(JSON.stringify(line));
			expect(result.ok).toBe(false);
			expect(result.message).toContain(`${label}: absent or not an object`);
		},
	);

	it("fails when a far p_today is kept instead of falling back to the UTC day", () => {
		const result = assertLocalDayAndTrim(
			localDayLine({
				"day-far": { offset: -9832 },
				"overview-window-far": { offset: -9832 },
				"reversal-far": { offset: -9832 },
			}),
		);
		expect(result.ok).toBe(false);
		expect(result.message).toContain("day-far.offset: expected 0");
		expect(result.message).toContain("overview-window-far.offset: expected 0");
		expect(result.message).toContain("reversal-far.offset: expected 0");
	});

	it("fails when the owner RPCs ignore p_today (the UTC day everywhere)", () => {
		const result = assertLocalDayAndTrim(
			localDayLine({
				"overview-window-in-range": { offset: 0 },
				"reversal-in-range": { offset: 0 },
			}),
		);
		expect(result.ok).toBe(false);
		expect(result.message).toContain(
			"overview-window-in-range.offset: expected -1",
		);
		expect(result.message).toContain("reversal-in-range.offset: expected -1");
	});

	it("fails when the index is still on btrim (the no-break-space variant inserts)", () => {
		const result = assertLocalDayAndTrim(
			localDayLine({
				"unit-insert-nbsp-variant": { state: "00000", constraint: null },
			}),
		);
		expect(result.ok).toBe(false);
		expect(result.message).toContain(
			'unit-insert-nbsp-variant.state: expected "23505"',
		);
	});

	it("fails when a recreated RPC is executable by anon or PUBLIC", () => {
		const result = assertLocalDayAndTrim(
			localDayLine({
				"privileges-reverse_receipt": {
					...replayedExecute(true),
					anon: true,
					public: true,
				},
			}),
		);
		expect(result.ok).toBe(false);
		expect(result.message).toContain(
			"privileges-reverse_receipt.anon: expected false",
		);
		expect(result.message).toContain(
			"privileges-reverse_receipt.public: expected false",
		);
	});

	it("fails when a new signature does not exist", () => {
		const result = assertLocalDayAndTrim(
			localDayLine({ "privileges-get_lease_stats": { exists: false } }),
		);
		expect(result.ok).toBe(false);
		expect(result.message).toContain(
			"privileges-get_lease_stats.exists: expected true",
		);
	});

	it("fails when an old identity survives, naming it", () => {
		const result = assertLocalDayAndTrim(
			localDayLine({
				"old-signatures-present": {
					count: 1,
					present: "public.reverse_receipt(uuid)",
				},
			}),
		);
		expect(result.ok).toBe(false);
		expect(result.message).toContain(
			"old-signatures-present.count: expected 0, got 1",
		);
		expect(result.message).toContain("public.reverse_receipt(uuid)");
	});

	it("names the missing js_trim grant before any other mismatch", () => {
		const result = assertLocalDayAndTrim(
			localDayLine({
				"unit-insert-tab": { state: "42501", stored: null },
				"property-name-trim": { state: "42501", stored: null },
				"day-far": { offset: 5 },
			}),
		);
		expect(result.ok).toBe(false);
		expect(result.message).toContain(JS_TRIM_GRANT_DEFECT);
		expect(result.message).not.toContain("EXPECTED_LOCAL_DAY_AND_TRIM");
		expect(result.message).not.toContain("day-far");
	});

	it("reports any other unit-insert failure as a mismatch, not as the grant", () => {
		const result = assertLocalDayAndTrim(
			localDayLine({ "unit-insert-tab": { state: "P0001", stored: null } }),
		);
		expect(result.ok).toBe(false);
		expect(result.message).not.toContain(JS_TRIM_GRANT_DEFECT);
		expect(result.message).toContain('unit-insert-tab.state: expected "00000"');
	});

	it.each([
		["", "empty local-day-and-trim output: the fixture did not run"],
		["   \n", "empty local-day-and-trim output: the fixture did not run"],
		["not json", "did not print a JSON object"],
		["[]", "did not print a JSON object"],
		["null", "did not print a JSON object"],
	])("refuses %j as a broken fixture", (raw, phrase) => {
		const result = assertLocalDayAndTrim(raw);
		expect(result.ok).toBe(false);
		expect(result.message).toContain(phrase);
	});
});

/** A refused write as the expenses fixture records it. */
function refusedWrite(
	state: string,
	constraint: string | null,
	message: string,
): Record<string, string | null> {
	return { state, constraint, message };
}

/**
 * What scripts/migration-replay-expenses.sql prints on a chain that carries
 * the expense migrations (M1 to M10), the storage cleanup queue (M11), its
 * attempt cap (M13) and its parking (M14). Written out by hand rather than
 * built from EXPECTED_EXPENSES, so a changed expectation fails here.
 */
const REPLAYED_EXPENSES: Readonly<Record<string, unknown>> = {
	"property-expense-insert": {
		state: "00000",
		category: "insurance",
		unit_is_null: true,
	},
	"old-client-insert": {
		state: "00000",
		owner_is_a: true,
		property_is_pa1: true,
		unit_is_ua1: true,
		category: "repairs",
	},
	"mismatched-property-insert": refusedWrite(
		"42501",
		null,
		"The expense must match its maintenance request",
	),
	"cross-owner-property-insert": refusedWrite(
		"42501",
		null,
		"Cannot record an expense on a property owned by a different account",
	),
	"foreign-unit-insert": refusedWrite(
		"23514",
		null,
		"The unit is not on this property",
	),
	"foreign-request-insert": refusedWrite(
		"42501",
		null,
		'new row violates row-level security policy for table "expenses"',
	),
	"amount-zero-insert": refusedWrite(
		"23514",
		"expenses_amount_positive_check",
		'new row for relation "expenses" violates check constraint "expenses_amount_positive_check"',
	),
	"bad-category-insert": refusedWrite(
		"23514",
		"expenses_category_check",
		'new row for relation "expenses" violates check constraint "expenses_category_check"',
	),
	"b-select-a": { state: "00000", rows: 0 },
	"b-update-a": { state: "00000", rows: 0 },
	"b-delete-a": { state: "00000", rows: 0 },
	"lapsed-insert": {
		state: "42501",
		message: "Your plan is inactive. Choose a plan to add new records.",
		hint: "subscription_inactive",
	},
	"request-unit-move": {
		state: "00000",
		rows: 1,
		unit_is_ua2: true,
		property_is_pa2: true,
	},
	"unit-hard-delete": {
		state: "00000",
		request_expenses: 0,
		property_expense_kept: true,
		property_expense_unit_is_null: true,
	},
	"property-hard-delete": {
		state: "00000",
		generated: 1,
		seeded_expenses: 3,
		expenses_left: 0,
		rules_left: 0,
	},
	"property-vanished-update": {
		state: "00000",
		expense_state: "00000",
		rule_state: "00000",
		expense_move_state: "42501",
		rule_move_state: "42501",
		orphans_undone: true,
		triggers_undone: true,
	},
	"receipt-upload-a": { state: "00000", visible: 1 },
	"receipt-upload-b": { state: "42501" },
	"receipt-select-b": { state: "00000", rows: 0 },
	"receipt-owner": { state: "00000", is_owner_a: true },
	"orphan-cleanup": { state: "00000", orphan_kept: false, live_kept: true },
	"occurrence-dates": {
		state: "00000",
		monthly: "2026-01-31,2026-02-28,2026-03-31,2026-04-30",
		quarterly: "2025-11-30,2026-02-28,2026-05-30",
		yearly: "2024-02-29,2025-02-28,2026-02-28",
	},
	"create-catch-up": {
		state: "00000",
		rows: 3,
		months: "-2,-1,0",
		days: "1,1,1",
		next_due_month: 1,
		next_due_day: 1,
	},
	"create-future": { state: "00000", rows: 0, next_due_offset: 10 },
	"create-cap": {
		state: "22023",
		message: "The first date can be at most 12 months ago.",
	},
	"create-cross-owner": { state: "42501", message: "Access denied" },
	"create-anon": { state: "42501" },
	"direct-rule-insert": { state: "42501" },
	"rule-update-amount": { state: "00000", rows: 1 },
	"rule-update-frequency": { state: "42501" },
	"rule-reactivate": {
		stop_rows: 1,
		state: "42501",
		message: "A stopped recurring expense cannot be restarted",
	},
	"b-select-rule": { state: "00000", rows: 0 },
	"b-squat-recurrence": { state: "42501" },
	"generator-no-resurrect": {
		state: "00000",
		first: 0,
		second: 0,
		status: "inactive",
		rows_on_date: 1,
		hard_deleted_rows: 0,
		next_due_month: 1,
		next_due_day: 1,
	},
	"generator-catch-up": {
		state: "00000",
		first: 3,
		second: 0,
		returned: 3,
		active_rows: 3,
		stopped_rows: 0,
		ended_rows: 0,
		inactive_property_rows: 0,
		lapsed_owner_rows: 0,
		returned_owner_rows: 3,
	},
	"generator-auth": { state: "42501" },
	"generator-isolates-failure": {
		state: "00000",
		inserted: 3,
		failing_rows: 0,
		other_rows: 3,
		failing_next_due_month: -2,
		logs: 1,
		logged_failed: 1,
		logged_rule_is_failing: true,
		logged_sqlstate: "23514",
		undone: true,
	},
	"unit-move": {
		state: "00000",
		rows: 1,
		parked_state: "P0001",
		parked_rows: 1,
		request_expense_moved: true,
		unitless_request_expense_moved: true,
		unit_expense_moved: true,
		rule_moved: true,
		parked_rule_moved: true,
		parked_rule_active: false,
		soft_delete_state: "00000",
		soft_deleted_rows: 2,
		stop_state: "00000",
	},
	"rule-ended-extend": {
		state: "00000",
		clear_state: "42501",
		clear_message: "An ended recurring expense cannot be extended",
		extend_state: "42501",
		shorten_state: "00000",
		amount_state: "00000",
		running_extend_state: "00000",
		stop_state: "00000",
	},
	"property-soft-delete-stops-rules": {
		state: "00000",
		rule_active_after_delete: false,
		restore_state: "P0001",
		rule_active_after_restore: false,
		rows_after_run: 0,
		other_rule_active: true,
	},
	"unit-move-cross-owner": { state: "42501" },
	"unit-soft-delete-stops-rules": {
		state: "00000",
		rows: 1,
		rule_active_after_delete: false,
		restore_state: "P0001",
		restart_state: "42501",
		other_rule_active: true,
		rule_active_after_restore: false,
		rows_after_run: 0,
	},
	"rule-on-deleted-unit": {
		state: "00000",
		create_state: "23514",
		create_message: "The unit has been deleted",
		point_state: "23514",
		point_message: "The unit has been deleted",
		live_unit_state: "00000",
		rules_on_deleted_unit: 0,
	},
	"unit-hard-delete-stops-rules": {
		state: "00000",
		rows: 1,
		rule_kept: true,
		rule_unit_is_null: true,
		rule_active: false,
	},
	"generator-skips-deleted-unit": {
		state: "00000",
		rows: 0,
		next_due_month: -2,
		undone: true,
	},
	"category-defaults": {
		state: "00000",
		found: true,
		delete_default_rows: 0,
		flip_state: "42501",
		slug_state: "42501",
		label_rows: 1,
		reorder_state: "00000",
		delete_custom_rows: 1,
		receipt_kept: true,
	},
	"rule-last-date-before-entry": {
		state: "00000",
		monthly_rows: 3,
		before_state: "22023",
		before_message:
			"The last date must be on or after <date>, the date of the last entry already added.",
		before_message_date_is_entry: true,
		on_entry_state: "00000",
		quarterly_rows: 2,
		quarterly_before_state: "22023",
		quarterly_on_entry_state: "00000",
		no_entry_state: "00000",
		no_entry_before_start_state: "23514",
		legacy_edit_state: "00000",
	},
	"entry-location-locked": {
		state: "00000",
		unit_clear_state: "23514",
		unit_clear_message:
			"An entry of a recurring expense stays on its property and unit",
		unit_change_state: "23514",
		property_change_state: "23514",
		property_change_message:
			"An entry of a recurring expense stays on its property and unit",
		same_location_state: "00000",
		request_state: "23514",
		rule_unit_state: "00000",
		old_entry_edit_state: "00000",
		old_entry_delete_state: "00000",
		clear_state: "00000",
		move_after_clear_state: "00000",
		relink_state: "42501",
		relink_message: "Only a recurring expense adds its own entries",
		insert_link_state: "42501",
		entries_on_l11: 2,
	},
	"entry-follows-unit-move": {
		state: "00000",
		rows: 1,
		entries: 2,
		entries_moved: 2,
		rule_moved: true,
		edit_state: "00000",
	},
	"entry-unit-hard-delete": {
		state: "00000",
		rows: 1,
		entries_kept: 2,
		entries_unit_is_null: 2,
		rule_active: false,
	},
	"privileged-entry-link": {
		state: "00000",
		mismatch_state: "23514",
		link_state: "00000",
	},
	"entry-date-before-next-due": {
		state: "00000",
		rule_next_is_next_month: true,
		on_next_state: "22023",
		on_next_message:
			"The date must be before <date>, the date of the next entry this recurring expense adds.",
		on_next_message_date_is_next: true,
		after_next_state: "22023",
		day_before_state: "00000",
		before_first_date_state: "00000",
		taken_slot_state: "23505",
		same_date_state: "00000",
		past_last_date_state: "22023",
		past_last_date_message:
			"The date must be before <date>, the date of the next entry this recurring expense adds.",
		stopped_rule_state: "00000",
		ended_rule_state: "22023",
		ended_rule_message:
			"The date must be on or before <date>, the last date of this recurring expense.",
		ended_rule_message_date_is_end: true,
		ended_earlier_state: "00000",
		stopped_end_within_state: "00000",
		stopped_end_after_state: "22023",
		stopped_end_after_message_date_is_end: true,
		entries: 3,
		entries_on_or_after_next: 0,
	},
	"rule-last-date-after-moved-entry": {
		state: "00000",
		moved_state: "00000",
		between_state: "22023",
		between_message:
			"The last date must be on or after <date>, the date of the last entry already added.",
		between_message_date_is_entry: true,
		on_entry_state: "00000",
		deleted_entry_state: "22023",
		earlier_entry_state: "22023",
		earlier_message_date_is_occurrence: true,
		end_date_is_entry: true,
	},
	"entry-date-privileged": {
		state: "00000",
		move_state: "22023",
		insert_state: "00000",
		same_date_state: "00000",
		later_state: "22023",
		back_state: "00000",
	},
	"recurrence-bounds": {
		keys: "entry_bound,entry_bound_date,entry_latest_date,latest_entry_date",
		state: "00000",
		ended_bound: "last_date",
		future_bound: "next_entry",
		no_auth_state: "42501",
		running_bound: "next_entry",
		missing_is_null: true,
		no_auth_message: "Access denied",
		stopped_end_bound: "last_date",
		stopped_open_bound: "null",
		end_on_latest_state: "00000",
		ended_latest_is_end: true,
		future_latest_entry: "null",
		other_owner_is_null: true,
		stopped_open_latest: "null",
		entry_at_bound_state: "00000",
		future_latest_is_eve: true,
		running_latest_is_eve: true,
		entry_past_bound_state: "22023",
		end_before_latest_state: "22023",
		ended_bound_date_is_end: true,
		stopped_open_bound_date: "null",
		stopped_end_latest_is_end: true,
		running_bound_date_is_next: true,
		moved_latest_entry_is_moved: true,
		stopped_end_bound_date_is_end: true,
		running_latest_entry_is_occurrence: true,
		stopped_open_latest_entry_is_occurrence: true,
	},
	"refusal-hints": {
		state: "00000",
		first_date_cap: "22023 expense_recurrence_first_date_cap",
		last_date_order: "22023 expense_recurrence_last_date_order",
		entry_on_next_is_next: true,
		entry_past_end_is_end: true,
		last_date_before_entry_is_entry: true,
	},
	"privileges-create_expense_recurrence": replayedExecute(true),
	"privileges-generate_recurring_expenses": replayedExecute(false),
	"privileges-expenses_derive_and_check": replayedExecute(false),
	"privileges-propagate_maintenance_unit_to_expenses": replayedExecute(false),
	"privileges-expense_recurrences_check": replayedExecute(false),
	"privileges-expenses_check_recurrence_owner": replayedExecute(false),
	"privileges-expense_occurrence_date": replayedExecute(true),
	"privileges-propagate_unit_property_to_expenses": replayedExecute(false),
	"privileges-stop_expense_recurrences_on_property_delete":
		replayedExecute(false),
	"privileges-stop_expense_recurrences_on_unit_delete": replayedExecute(false),
	"privileges-expenses_check_recurrence_writer": replayedExecute(false),
	"privileges-expense_recurrence_running": replayedExecute(true),
	"privileges-expense_recurrence_latest_entry_date": replayedExecute(true),
	"privileges-get_expense_recurrence_bounds": replayedExecute(true),
	"privileges-enqueue_deleted_document_files": replayedExecute(false),
	"privileges-enqueue_deleted_maintenance_photo_files": replayedExecute(false),
	"privileges-delete_documents_of_deleted_parents": replayedExecute(false),
	"privileges-claim_storage_object_deletions": replayedExecute(false),
	"privileges-settle_storage_object_deletions": replayedExecute(false),
	"privileges-invoke_storage_cleanup": replayedExecute(false),
	"storage-queue-document-delete": { state: "00000", deleted: 1, queued: 1 },
	"storage-queue-blank-path": { state: "00000", deleted: 1 },
	"storage-queue-photo-delete": { state: "00000", deleted: 1, queued: 1 },
	"storage-queue-request-delete": {
		state: "00000",
		deleted: 1,
		expenses_left: 0,
		photos_left: 0,
		documents_left: 0,
		queued_request_document: 1,
		queued_receipt: 1,
		queued_photo: 1,
		other_document_kept: true,
	},
	"storage-queue-cross-owner": {
		document_state: "00000",
		document_deleted: 1,
		document_queued: 0,
		document_object_kept: true,
		photo_state: "00000",
		photo_deleted: 1,
		photo_queued: 0,
		photo_object_kept: true,
	},
	"storage-queue-server-actor": {
		actor_is_null: true,
		photo_deleted: 1,
		photo_queued: 1,
		document_deleted: 1,
		document_queued: 1,
	},
	"storage-queue-ownerless": {
		state: "00000",
		deleted: 4,
		path_owner_is_actor_queued: 1,
		path_owner_is_other_queued: 0,
		owner_id_is_actor_queued: 1,
		unparseable_path_queued: 0,
	},
	"storage-queue-missing-object": { state: "00000", deleted: 1, queued: 0 },
	"storage-queue-owner": {
		user_document_owner_is_a: true,
		user_photo_owner_is_a: true,
		user_path_owner_is_a: true,
		user_owner_id_is_a: true,
		server_photo_owner_is_b: true,
		server_document_owner_is_b: true,
		server_ownerless_deleted: 2,
		server_path_owner_is_b: true,
		server_unparseable_queued: 1,
		server_unparseable_owner_is_null: true,
	},
	"storage-queue-rolled-back": {
		rolled_back: true,
		object_exists: true,
		document_kept: true,
		queued: 0,
	},
	"storage-claim": {
		first_count: 2,
		first_paths: "claim/one.pdf,claim/two.jpg",
		first_buckets_match: true,
		live_paths_left: 0,
		backoff_count: 0,
		due_count: 1,
		due_path: "claim/one.pdf",
		limit_0: "22023",
		limit_1001: "22023",
		limit_null: "22023",
	},
	"storage-settle": {
		state: "00000",
		done_gone: true,
		failed_kept: true,
		failed_attempts: 2,
		parked: 0,
		failed_parked_at_is_null: true,
		failed_error: "boom",
		blank_error: "storage remove failed",
	},
	"storage-invoke": {
		url_seeded_blank: true,
		secret_is_64_hex: true,
		blank_url_requests: 0,
		set_url_requests: 1,
		request_is_bearer_post: true,
		empty_queue_requests: 0,
	},
	"storage-parking": {
		claim_result: "TABLE(id bigint, bucket_id text, object_path text)",
		settle_result: "integer",
		first_paths: "cap/fresh.jpg,cap/lost.pdf,cap/nine.pdf",
		settle_parked: 1,
		resettle_parked: 0,
		nine_attempts: 10,
		nine_parked: true,
		fresh_parked: false,
		second_paths: "cap/fresh.jpg,cap/lost.pdf",
		lost_attempts: 10,
		lost_parked: false,
		nine_second_claims: 0,
		parked_claims: 0,
		parked_kept: 2,
		live_parked_left: 0,
	},
	"storage-invoke-parked": {
		parked_queued: 1,
		parked_only_requests: 0,
		retry_requests: 1,
		retry_claimed: "cap/parked.pdf",
		retry_attempts: 0,
	},
	"storage-claim-order": {
		claimed: "order/never-claimed.pdf",
		attempts_after_claim: "0,0",
	},
	"storage-claim-owner": {
		claimed: 3,
		foreign_document_queued: true,
		foreign_document_claimed: true,
		own_document_queued: false,
		unknown_owner_queued: false,
		server_document_queued: false,
		foreign_lease_queued: true,
		own_lease_queued: false,
		foreign_photo_queued: true,
		own_photo_queued: false,
		unknown_photo_queued: false,
	},
	"storage-queue-access": {
		rls: true,
		policies: "service_role_only ALL {service_role}",
		client_table_privileges: 0,
		client_sequence_privileges: 0,
	},
	"storage-queue-triggers": {
		statement_level_with_old_table:
			"trg_documents_enqueue_deleted_files documents enqueue_deleted_document_files, trg_expenses_delete_documents expenses delete_documents_of_deleted_parents, trg_maintenance_request_photos_enqueue_deleted_files maintenance_request_photos enqueue_deleted_maintenance_photo_files, trg_maintenance_requests_delete_documents maintenance_requests delete_documents_of_deleted_parents, trg_property_images_enqueue_deleted_files property_images enqueue_deleted_property_image_files",
	},
	"storage-cleanup-job": {
		schedule: "2-59/10 * * * *",
		command: "select public.invoke_storage_cleanup()",
		active: true,
	},
	"readers-once": {
		state: "00000",
		summary_total: 1305,
		summary_insurance: 1200,
		summary_utilities: 75,
		overview_total: 1305,
		monthly: 1305,
		property_pa1: 1275,
		maintenance_total: 50,
		maintenance_delta: 0,
		lease_expenses: 75,
		lease_rows: 1,
	},
	"readers-future": {
		state: "00000",
		summary_total: 40,
		summary_series: 40,
		metrics_series: 40,
	},
};

function expensesLine(patch: Record<string, unknown> = {}): string {
	return JSON.stringify({ ...REPLAYED_EXPENSES, ...patch });
}

/** `label`'s replayed payload with `patch` applied. */
function expensesCase(
	label: string,
	patch: Record<string, unknown>,
): Record<string, unknown> {
	return { ...(REPLAYED_EXPENSES[label] as Record<string, unknown>), ...patch };
}

/**
 * A wrong value that reaches the expectation loop: a number goes DOWN, so a
 * zero never turns into the positive count a named defect answers first.
 */
function expensesOtherThan(value: unknown): unknown {
	return typeof value === "number" ? value - 1 : otherThan(value);
}

/** Every `[label, key, wrong value]` the replayed line could print instead. */
const EXPENSES_WRONG_VALUES: ReadonlyArray<readonly [string, string, unknown]> =
	Object.entries(REPLAYED_EXPENSES).flatMap(([label, payload]) =>
		Object.entries(payload as Record<string, unknown>).map(
			([key, value]) => [label, key, expensesOtherThan(value)] as const,
		),
	);

const OLD_CLIENT_DEFECT =
	"the deployed client's maintenance expense insert is refused";
const MAINTENANCE_SPEND_DEFECT =
	"get_maintenance_analytics counts a property expense as maintenance spend";
const RESURRECT_DEFECT =
	"generate_recurring_expenses re-creates or duplicates occurrences";

describe("assertExpenses", () => {
	it("passes on the line the replayed stack printed", () => {
		const result = assertExpenses(`${expensesLine()}\n`);
		expect(result.ok).toBe(true);
		expect(result.message).toContain(
			"the deployed client's maintenance insert is derived",
		);
	});

	it("names every label the fixture prints in its SQL", () => {
		const sql = readFileSync(
			join(process.cwd(), "scripts/migration-replay-expenses.sql"),
			"utf8",
		);
		for (const label of Object.keys(REPLAYED_EXPENSES)) {
			const name = label.replace(/^privileges-/, "");
			expect(sql, label).toContain(
				label.startsWith("privileges-") ? `('${name}', ` : `'${label}'`,
			);
		}
	});

	it.each(EXPENSES_WRONG_VALUES)(
		"fails when %s.%s reads %j",
		(label, key, value) => {
			const result = assertExpenses(
				expensesLine({ [label]: expensesCase(label, { [key]: value }) }),
			);
			expect(result.ok).toBe(false);
			expect(result.message).toContain(`${label}.${key}: expected`);
			expect(result.message).toContain("EXPECTED_EXPENSES");
		},
	);

	it.each(Object.keys(REPLAYED_EXPENSES))(
		"fails when %s is missing",
		(label) => {
			const line = JSON.parse(expensesLine());
			delete line[label];
			const result = assertExpenses(JSON.stringify(line));
			expect(result.ok).toBe(false);
			expect(result.message).toContain(`${label}: absent or not an object`);
		},
	);

	it.each(["23502", "42501"])(
		"names the refused old-client insert (%s) before any other mismatch",
		(state) => {
			const result = assertExpenses(
				expensesLine({
					"old-client-insert": {
						state,
						owner_is_a: null,
						property_is_pa1: null,
						unit_is_ua1: null,
						category: null,
					},
					"create-cap": { state: "00000", message: null },
				}),
			);
			expect(result.ok).toBe(false);
			expect(result.message).toContain(OLD_CLIENT_DEFECT);
			expect(result.message).not.toContain("EXPECTED_EXPENSES");
			expect(result.message).not.toContain("create-cap");
		},
	);

	it("reports any other old-client failure as a mismatch, not as the deployed client", () => {
		const result = assertExpenses(
			expensesLine({
				"old-client-insert": expensesCase("old-client-insert", {
					state: "23514",
				}),
			}),
		);
		expect(result.ok).toBe(false);
		expect(result.message).not.toContain(OLD_CLIENT_DEFECT);
		expect(result.message).toContain(
			'old-client-insert.state: expected "00000"',
		);
	});

	it("fails when the old-client insert is stored on the wrong owner, property or category", () => {
		const result = assertExpenses(
			expensesLine({
				"old-client-insert": expensesCase("old-client-insert", {
					property_is_pa1: false,
					category: null,
				}),
			}),
		);
		expect(result.ok).toBe(false);
		expect(result.message).toContain(
			"old-client-insert.property_is_pa1: expected true",
		);
		expect(result.message).toContain(
			'old-client-insert.category: expected "repairs"',
		);
	});

	it("names maintenance spend that swallowed the property expense", () => {
		const result = assertExpenses(
			expensesLine({
				"readers-once": expensesCase("readers-once", {
					maintenance_total: 2585,
					maintenance_delta: 1305,
				}),
				"create-cap": { state: "00000", message: null },
			}),
		);
		expect(result.ok).toBe(false);
		expect(result.message).toContain(MAINTENANCE_SPEND_DEFECT);
		expect(result.message).not.toContain("EXPECTED_EXPENSES");
	});

	it("reports maintenance spend that lost the request-linked row as a mismatch", () => {
		const result = assertExpenses(
			expensesLine({
				"readers-once": expensesCase("readers-once", { maintenance_total: 0 }),
			}),
		);
		expect(result.ok).toBe(false);
		expect(result.message).not.toContain(MAINTENANCE_SPEND_DEFECT);
		expect(result.message).toContain(
			"readers-once.maintenance_total: expected 50",
		);
	});

	it("fails when a reader counts the property expense twice or not at all", () => {
		const result = assertExpenses(
			expensesLine({
				"readers-once": expensesCase("readers-once", {
					summary_total: 2610,
					overview_total: 105,
					monthly: 0,
					property_pa1: 2550,
				}),
			}),
		);
		expect(result.ok).toBe(false);
		expect(result.message).toContain(
			"readers-once.summary_total: expected 1305",
		);
		expect(result.message).toContain(
			"readers-once.overview_total: expected 1305",
		);
		expect(result.message).toContain("readers-once.monthly: expected 1305");
		expect(result.message).toContain(
			"readers-once.property_pa1: expected 1275",
		);
	});

	it("fails when a lease is charged the whole-property cost (D-24)", () => {
		const result = assertExpenses(
			expensesLine({
				"readers-once": expensesCase("readers-once", { lease_expenses: 1275 }),
			}),
		);
		expect(result.ok).toBe(false);
		expect(result.message).toContain(
			"readers-once.lease_expenses: expected 75, got 1275",
		);
	});

	it.each([
		["the soft-deleted occurrence is active again", { status: "active" }],
		["the hard-deleted occurrence is back", { hard_deleted_rows: 1 }],
		["the first run re-inserted from the first date", { first: 1 }],
		["the second run inserted rows", { second: 2 }],
	])("names the generator when %s", (_case, patch) => {
		const result = assertExpenses(
			expensesLine({
				"generator-no-resurrect": expensesCase("generator-no-resurrect", patch),
				"create-cap": { state: "00000", message: null },
			}),
		);
		expect(result.ok).toBe(false);
		expect(result.message).toContain(RESURRECT_DEFECT);
		expect(result.message).not.toContain("EXPECTED_EXPENSES");
	});

	it("fails when the generator adds a lapsed owner's entries (issue #1158) or runs a stopped rule", () => {
		const result = assertExpenses(
			expensesLine({
				"generator-catch-up": expensesCase("generator-catch-up", {
					first: 6,
					lapsed_owner_rows: 3,
					stopped_rows: 3,
				}),
			}),
		);
		expect(result.ok).toBe(false);
		expect(result.message).toContain(
			"generator-catch-up.lapsed_owner_rows: expected 0, got 3",
		);
		expect(result.message).toContain(
			"generator-catch-up.stopped_rows: expected 0, got 3",
		);
	});

	it("fails when the clamp chains from the previous date", () => {
		const result = assertExpenses(
			expensesLine({
				"occurrence-dates": expensesCase("occurrence-dates", {
					monthly: "2026-01-31,2026-02-28,2026-03-28,2026-04-28",
				}),
			}),
		);
		expect(result.ok).toBe(false);
		expect(result.message).toContain("occurrence-dates.monthly: expected");
	});

	it("fails when the generator or a trigger function is executable by a client role", () => {
		const result = assertExpenses(
			expensesLine({
				"privileges-generate_recurring_expenses": {
					...replayedExecute(false),
					authenticated: true,
				},
				"privileges-expenses_derive_and_check": {
					...replayedExecute(false),
					anon: true,
					public: true,
				},
			}),
		);
		expect(result.ok).toBe(false);
		expect(result.message).toContain(
			"privileges-generate_recurring_expenses.authenticated: expected false",
		);
		expect(result.message).toContain(
			"privileges-expenses_derive_and_check.anon: expected false",
		);
		expect(result.message).toContain(
			"privileges-expenses_derive_and_check.public: expected false",
		);
	});

	it("fails when owner B reaches owner A's rows, receipts or rule", () => {
		const result = assertExpenses(
			expensesLine({
				"b-select-a": { state: "00000", rows: 4 },
				"receipt-upload-b": { state: "00000" },
				"b-squat-recurrence": { state: "00000" },
			}),
		);
		expect(result.ok).toBe(false);
		expect(result.message).toContain("b-select-a.rows: expected 0, got 4");
		expect(result.message).toContain(
			'receipt-upload-b.state: expected "42501", got "00000"',
		);
		expect(result.message).toContain(
			'b-squat-recurrence.state: expected "42501", got "00000"',
		);
	});

	it("fails when a claim parks a row, a settled failure does not, or a parked row is claimed again or still calls the drainer (M14)", () => {
		const result = assertExpenses(
			expensesLine({
				"storage-parking": expensesCase("storage-parking", {
					// M13's claim-time cap: the lost row parked by its claims, the
					// tenth failure not parked by its settle.
					claim_result:
						"TABLE(id bigint, bucket_id text, object_path text, final_attempt boolean)",
					settle_result: "void",
					settle_parked: null,
					nine_parked: false,
					second_paths: "cap/fresh.jpg",
					lost_parked: true,
					parked_claims: 1,
				}),
				"storage-invoke-parked": expensesCase("storage-invoke-parked", {
					parked_only_requests: 1,
				}),
			}),
		);
		expect(result.ok).toBe(false);
		expect(result.message).toContain(
			"storage-parking.settle_parked: expected 1, got null",
		);
		expect(result.message).toContain(
			"storage-parking.nine_parked: expected true, got false",
		);
		expect(result.message).toContain(
			"storage-parking.lost_parked: expected false, got true",
		);
		expect(result.message).toContain(
			"storage-parking.parked_claims: expected 0, got 1",
		);
		expect(result.message).toContain(
			"storage-invoke-parked.parked_only_requests: expected 0, got 1",
		);
		expect(result.message).toContain("_storage_cleanup_parking");
		expect(result.message).toContain("_storage_cleanup_caller_waits");
	});

	it("fails when a claim counts an attempt or takes a row its lost run claimed first (M16)", () => {
		const result = assertExpenses(
			expensesLine({
				// M14's claim: attempts + 1 on every claim, order by attempts, id.
				"storage-settle": expensesCase("storage-settle", {
					failed_attempts: 1,
				}),
				"storage-parking": expensesCase("storage-parking", {
					lost_attempts: 12,
				}),
				"storage-claim-order": expensesCase("storage-claim-order", {
					claimed: "order/claimed-before.pdf",
					attempts_after_claim: "1,0",
				}),
				"storage-invoke-parked": expensesCase("storage-invoke-parked", {
					retry_attempts: 1,
				}),
			}),
		);
		expect(result.ok).toBe(false);
		expect(result.message).toContain(
			"storage-settle.failed_attempts: expected 2, got 1",
		);
		expect(result.message).toContain(
			"storage-parking.lost_attempts: expected 10, got 12",
		);
		expect(result.message).toContain(
			'storage-claim-order.claimed: expected "order/never-claimed.pdf", got "order/claimed-before.pdf"',
		);
		expect(result.message).toContain(
			'storage-claim-order.attempts_after_claim: expected "0,0", got "1,0"',
		);
		expect(result.message).toContain(
			"storage-invoke-parked.retry_attempts: expected 0, got 1",
		);
		expect(result.message).toContain("_storage_cleanup_attempts_at_settle");
	});

	it("fails when a monthly series counts an expense dated after today (M17)", () => {
		const result = assertExpenses(
			expensesLine({
				// The bodies before M17: this month read whole.
				"readers-future": expensesCase("readers-future", {
					summary_series: 940,
					metrics_series: 940,
				}),
			}),
		);
		expect(result.ok).toBe(false);
		expect(result.message).toContain(
			"readers-future.summary_series: expected 40, got 940",
		);
		expect(result.message).toContain(
			"readers-future.metrics_series: expected 40, got 940",
		);
		expect(result.message).toContain("_expense_series_through_today");
	});

	it("fails when a case's payload is missing (M16, M17)", () => {
		const replayed = JSON.parse(expensesLine()) as Record<string, unknown>;
		delete replayed["storage-claim-order"];
		delete replayed["readers-future"];
		const result = assertExpenses(JSON.stringify(replayed));
		expect(result.ok).toBe(false);
		expect(result.message).toContain("storage-claim-order");
		expect(result.message).toContain("readers-future");
	});

	it("fails when another owner's live row keeps a queued file, or the queue drops the object's owner (M14)", () => {
		const result = assertExpenses(
			expensesLine({
				// M13's sweep: any live row naming the path drops it.
				"storage-claim-owner": expensesCase("storage-claim-owner", {
					claimed: 0,
					foreign_document_queued: false,
					foreign_document_claimed: false,
					foreign_lease_queued: false,
					foreign_photo_queued: false,
				}),
				// M11's enqueue: no owner recorded.
				"storage-queue-owner": expensesCase("storage-queue-owner", {
					user_document_owner_is_a: null,
					server_photo_owner_is_b: null,
					server_path_owner_is_b: null,
					server_unparseable_owner_is_null: true,
				}),
			}),
		);
		expect(result.ok).toBe(false);
		expect(result.message).toContain(
			"storage-claim-owner.foreign_document_queued: expected true, got false",
		);
		expect(result.message).toContain(
			"storage-claim-owner.foreign_lease_queued: expected true, got false",
		);
		expect(result.message).toContain(
			"storage-claim-owner.foreign_photo_queued: expected true, got false",
		);
		expect(result.message).toContain(
			"storage-queue-owner.user_document_owner_is_a: expected true, got null",
		);
		expect(result.message).toContain(
			"storage-queue-owner.server_photo_owner_is_b: expected true, got null",
		);
		expect(result.message).not.toContain("server_unparseable_owner_is_null");
	});

	it("fails when the sweep removes a file a live row of its own owner, or a server-written row, names (M14)", () => {
		const result = assertExpenses(
			expensesLine({
				"storage-claim-owner": expensesCase("storage-claim-owner", {
					claimed: 9,
					own_document_queued: true,
					unknown_owner_queued: true,
					server_document_queued: true,
					own_lease_queued: true,
					own_photo_queued: true,
					unknown_photo_queued: true,
				}),
			}),
		);
		expect(result.ok).toBe(false);
		for (const key of [
			"own_document_queued",
			"unknown_owner_queued",
			"server_document_queued",
			"own_lease_queued",
			"own_photo_queued",
			"unknown_photo_queued",
		]) {
			expect(result.message).toContain(
				`storage-claim-owner.${key}: expected false, got true`,
			);
		}
	});

	it.each([
		["", "empty expenses output: the fixture did not run"],
		["   \n", "empty expenses output: the fixture did not run"],
		["not json", "did not print a JSON object"],
		["[]", "did not print a JSON object"],
		["null", "did not print a JSON object"],
	])("refuses %j as a broken fixture", (raw, phrase) => {
		const result = assertExpenses(raw);
		expect(result.ok).toBe(false);
		expect(result.message).toContain(phrase);
	});
});

/**
 * What `scripts/migration-replay-rent-roll.sql` printed on the local replayed
 * stack on 2026-12-14 (the owner's day passed as the day after). Every
 * negative control below plants one defect in a copy of it. The 66.5
 * follow-up (_rent_late_followups) added L2's undated 60 charge and the
 * l2_summary key; both are written in by hand (L2's Charged, Month balance
 * and Total owed, Alpha Court's subtotal and the totals each 60 higher, L2
 * still not late, the summary 1 late line of 300), not yet printed by a local
 * stack: the migration-replay job is the first run that prints them. So is
 * each totals object's `collected` (_collection_rate_month_lines, fix list
 * P0-2: each line's payments capped at its amount), written in by hand after
 * `received` as Postgres orders jsonb keys (by length, then bytes): 1200.00,
 * 900.00 and 0.00, equal to Received because no line of this seed is
 * overpaid.
 */
const REPLAYED_RENT_ROLL_LINE =
	'{"today": "2026-12-14", "late_on": {"l1": "2026-11-04", "l5": "2026-12-01", "lb": "2026-12-01"}, "a_current": {"month": "2026-12-01", "today": "2026-12-15", "totals": {"units": 5, "charged": 2710.00, "received": 1200.00, "collected": 1200.00, "properties": 2, "total_owed": 2810.00, "late_leases": 2, "vacant_units": 1, "month_balance": 1510.00, "tracked_leases": 3, "earlier_balance": 1300.00, "untracked_leases": 2}, "properties": [{"rows": [{"kind": "lease", "charged": 950.00, "tracked": true, "unit_id": "e2000000-0000-4000-8000-000000000101", "lease_id": "e4000000-0000-4000-8000-000000000001", "received": 400.00, "days_late": 41, "total_owed": 1850.00, "rent_amount": 1000, "tenant_name": "Ann Alpha", "unit_number": "101", "lease_status": "active", "month_balance": 550.00, "earlier_balance": 1300.00, "has_month_charge": true}, {"kind": "vacant", "charged": null, "tracked": null, "unit_id": "e2000000-0000-4000-8000-000000000102", "lease_id": null, "received": null, "days_late": null, "total_owed": null, "rent_amount": null, "tenant_name": null, "unit_number": "102", "lease_status": null, "month_balance": null, "earlier_balance": null, "has_month_charge": null}, {"kind": "lease", "charged": 860.00, "tracked": true, "unit_id": "e2000000-0000-4000-8000-000000000103", "lease_id": "e4000000-0000-4000-8000-000000000002", "received": 800.00, "days_late": null, "total_owed": 60.00, "rent_amount": 800, "tenant_name": "Bo Alpha", "unit_number": "103", "lease_status": "ended", "month_balance": 60.00, "earlier_balance": 0.00, "has_month_charge": true}, {"kind": "lease", "charged": null, "tracked": false, "unit_id": "e2000000-0000-4000-8000-000000000103", "lease_id": "e4000000-0000-4000-8000-000000000003", "received": null, "days_late": null, "total_owed": null, "rent_amount": 850, "tenant_name": "Cy Alpha", "unit_number": "103", "lease_status": "active", "month_balance": null, "earlier_balance": null, "has_month_charge": null}, {"kind": "lease", "charged": 900.00, "tracked": true, "unit_id": "e2000000-0000-4000-8000-000000000105", "lease_id": "e4000000-0000-4000-8000-000000000005", "received": 0.00, "days_late": 14, "total_owed": 900.00, "rent_amount": 900, "tenant_name": "Ed Alpha", "unit_number": "105", "lease_status": "active", "month_balance": 900.00, "earlier_balance": 0.00, "has_month_charge": true}], "subtotal": {"charged": 2710.00, "received": 1200.00, "total_owed": 2810.00, "month_balance": 1510.00, "tracked_leases": 3, "earlier_balance": 1300.00, "untracked_leases": 1}, "unit_count": 4, "property_id": "e1000000-0000-4000-8000-0000000000a1", "address_line1": "1 Roll St", "property_name": "Alpha Court"}, {"rows": [{"kind": "lease", "charged": null, "tracked": false, "unit_id": "e2000000-0000-4000-8000-000000000201", "lease_id": "e4000000-0000-4000-8000-000000000004", "received": null, "days_late": null, "total_owed": null, "rent_amount": 1500, "tenant_name": "Di Beta", "unit_number": "201", "lease_status": "active", "month_balance": null, "earlier_balance": null, "has_month_charge": null}], "subtotal": {"charged": null, "received": null, "total_owed": null, "month_balance": null, "tracked_leases": 0, "earlier_balance": null, "untracked_leases": 1}, "unit_count": 1, "property_id": "e1000000-0000-4000-8000-0000000000a2", "address_line1": "2 Roll St", "property_name": "Beta House"}], "earliest_month": "2026-11-01"}, "b_current": {"month": "2026-12-01", "today": "2026-12-15", "totals": {"units": 1, "charged": 700.00, "received": 0.00, "collected": 0.00, "properties": 1, "total_owed": 700.00, "late_leases": 1, "vacant_units": 0, "month_balance": 700.00, "tracked_leases": 1, "earlier_balance": 0.00, "untracked_leases": 0}, "properties": [{"rows": [{"kind": "lease", "charged": 700.00, "tracked": true, "unit_id": "e2000000-0000-4000-8000-0000000000b1", "lease_id": "e4000000-0000-4000-8000-0000000000b1", "received": 0.00, "days_late": 14, "total_owed": 700.00, "rent_amount": 700, "tenant_name": "Jo West", "unit_number": "W1", "lease_status": "active", "month_balance": 700.00, "earlier_balance": 0.00, "has_month_charge": true}], "subtotal": {"charged": 700.00, "received": 0.00, "total_owed": 700.00, "month_balance": 700.00, "tracked_leases": 1, "earlier_balance": 0.00, "untracked_leases": 0}, "unit_count": 1, "property_id": "e1000000-0000-4000-8000-0000000000b1", "address_line1": "4 Roll St", "property_name": "West Place"}], "earliest_month": "2026-11-01"}, "a_previous": {"month": "2026-11-01", "today": "2026-12-15", "totals": {"units": 5, "charged": 1900.00, "received": 900.00, "collected": 900.00, "properties": 2, "total_owed": 1300.00, "late_leases": 1, "vacant_units": 1, "month_balance": 1000.00, "tracked_leases": 2, "earlier_balance": 300.00, "untracked_leases": 2}, "properties": [{"rows": [{"kind": "lease", "charged": 1000.00, "tracked": true, "unit_id": "e2000000-0000-4000-8000-000000000101", "lease_id": "e4000000-0000-4000-8000-000000000001", "received": 0.00, "days_late": 41, "total_owed": 1300.00, "rent_amount": 1000, "tenant_name": "Ann Alpha", "unit_number": "101", "lease_status": "active", "month_balance": 1000.00, "earlier_balance": 300.00, "has_month_charge": true}, {"kind": "vacant", "charged": null, "tracked": null, "unit_id": "e2000000-0000-4000-8000-000000000102", "lease_id": null, "received": null, "days_late": null, "total_owed": null, "rent_amount": null, "tenant_name": null, "unit_number": "102", "lease_status": null, "month_balance": null, "earlier_balance": null, "has_month_charge": null}, {"kind": "lease", "charged": null, "tracked": false, "unit_id": "e2000000-0000-4000-8000-000000000103", "lease_id": "e4000000-0000-4000-8000-000000000002", "received": null, "days_late": null, "total_owed": null, "rent_amount": 800, "tenant_name": "Bo Alpha", "unit_number": "103", "lease_status": "ended", "month_balance": null, "earlier_balance": null, "has_month_charge": null}, {"kind": "lease", "charged": 900.00, "tracked": true, "unit_id": "e2000000-0000-4000-8000-000000000105", "lease_id": "e4000000-0000-4000-8000-000000000005", "received": 900.00, "days_late": null, "total_owed": 0.00, "rent_amount": 900, "tenant_name": "Ed Alpha", "unit_number": "105", "lease_status": "active", "month_balance": 0.00, "earlier_balance": 0.00, "has_month_charge": true}], "subtotal": {"charged": 1900.00, "received": 900.00, "total_owed": 1300.00, "month_balance": 1000.00, "tracked_leases": 2, "earlier_balance": 300.00, "untracked_leases": 1}, "unit_count": 4, "property_id": "e1000000-0000-4000-8000-0000000000a1", "address_line1": "1 Roll St", "property_name": "Alpha Court"}, {"rows": [{"kind": "lease", "charged": null, "tracked": false, "unit_id": "e2000000-0000-4000-8000-000000000201", "lease_id": "e4000000-0000-4000-8000-000000000004", "received": null, "days_late": null, "total_owed": null, "rent_amount": 1500, "tenant_name": "Di Beta", "unit_number": "201", "lease_status": "active", "month_balance": null, "earlier_balance": null, "has_month_charge": null}], "subtotal": {"charged": null, "received": null, "total_owed": null, "month_balance": null, "tracked_leases": 0, "earlier_balance": null, "untracked_leases": 1}, "unit_count": 1, "property_id": "e1000000-0000-4000-8000-0000000000a2", "address_line1": "2 Roll St", "property_name": "Beta House"}], "earliest_month": "2026-11-01"}, "anon_error": "42501", "l2_summary": {"late_count": 1, "late_amount": 300}}';

interface RentRollRowJson {
	kind: string;
	unit_id: string;
	lease_id: string | null;
	[key: string]: unknown;
}

interface RentRollPropertyJson {
	property_id: string;
	rows: RentRollRowJson[];
	subtotal: Record<string, unknown>;
	[key: string]: unknown;
}

interface RentRollJson {
	month: string;
	today: string;
	earliest_month: string | null;
	totals: Record<string, unknown>;
	properties: RentRollPropertyJson[];
}

interface RentRollLine {
	today: string;
	late_on: Record<string, string>;
	a_current: RentRollJson;
	a_previous: RentRollJson;
	b_current: RentRollJson;
	anon_error: string;
	l2_summary: Record<string, number>;
}

const RENT_ROLL_L1 = "e4000000-0000-4000-8000-000000000001";
const RENT_ROLL_L2 = "e4000000-0000-4000-8000-000000000002";
const RENT_ROLL_L3 = "e4000000-0000-4000-8000-000000000003";
const RENT_ROLL_L5 = "e4000000-0000-4000-8000-000000000005";
const RENT_ROLL_L7 = "e4000000-0000-4000-8000-000000000007";
const RENT_ROLL_U102 = "e2000000-0000-4000-8000-000000000102";

function rentRollLine(): RentRollLine {
	return JSON.parse(REPLAYED_RENT_ROLL_LINE);
}

/** The row of `roll` for `leaseId`; a missing row is a broken test. */
function rentRollRow(roll: RentRollJson, leaseId: string): RentRollRowJson {
	const row = roll.properties
		.flatMap((property) => property.rows)
		.find((candidate) => candidate.lease_id === leaseId);
	if (row === undefined) throw new Error(`no row for ${leaseId}`);
	return row;
}

/** `ymd` moved by `days`, as 'YYYY-MM-DD'. */
function rentRollShift(ymd: string, days: number): string {
	const at = new Date(`${ymd}T00:00:00Z`);
	at.setUTCDate(at.getUTCDate() + days);
	return at.toISOString().slice(0, 10);
}

/** The first day of the month `offset` months from `ymd`'s. */
function rentRollMonth(ymd: string, offset: number): string {
	const at = new Date(`${ymd}T00:00:00Z`);
	return new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth() + offset, 1))
		.toISOString()
		.slice(0, 10);
}

/**
 * The line a correct roll prints on `today`, built from EXPECTED_RENT_ROLL
 * and the fixture's late dates (the previous month's 1st plus L1's grace, and
 * this month's 1st for the grace-0 leases), so the verdict is exercised on
 * days the stack was not run.
 */
function builtRentRollLine(today: string): RentRollLine {
	const ownerDay = rentRollShift(today, 1);
	const lateOn: Record<string, string> = {
		l1: rentRollShift(rentRollMonth(today, -1), RENT_ROLL_SEED.l1.grace),
		l5: rentRollMonth(today, 0),
		lb: rentRollMonth(today, 0),
	};
	const daysLate = (key: string | null): number | null => {
		const from = key === null ? undefined : lateOn[key];
		return from === undefined
			? null
			: (Date.parse(`${ownerDay}T00:00:00Z`) -
					Date.parse(`${from}T00:00:00Z`)) /
					86_400_000;
	};
	const roll = (label: keyof typeof EXPECTED_RENT_ROLL): RentRollJson => {
		const expected = EXPECTED_RENT_ROLL[label];
		return {
			month: rentRollMonth(today, expected.monthOffset),
			today: ownerDay,
			earliest_month:
				expected.earliestMonthOffset === null
					? null
					: rentRollMonth(today, expected.earliestMonthOffset),
			totals: { ...expected.totals },
			properties: expected.properties.map((property) => ({
				property_id: String(property.fields["property_id"]),
				...property.fields,
				subtotal: { ...property.subtotal },
				rows: property.rows.map((row) => ({
					kind: String(row.fields["kind"]),
					unit_id: String(row.fields["unit_id"]),
					lease_id:
						row.fields["lease_id"] === null
							? null
							: String(row.fields["lease_id"]),
					...row.fields,
					days_late: daysLate(row.lateOn),
				})),
			})),
		};
	};
	return {
		today,
		late_on: lateOn,
		a_current: roll("a_current"),
		a_previous: roll("a_previous"),
		b_current: roll("b_current"),
		anon_error: "42501",
		l2_summary: { ...EXPECTED_RENT_ROLL_L2_SUMMARY },
	};
}

describe("assertRentRoll", () => {
	it("passes on the line the replayed stack printed", () => {
		const result = assertRentRoll(`${REPLAYED_RENT_ROLL_LINE}\n`);
		expect(result.message).toContain("get_rent_roll returns");
		expect(result.ok).toBe(true);
	});

	it("expects exactly the roll the replayed stack printed", () => {
		expect(builtRentRollLine("2026-12-14")).toEqual(rentRollLine());
	});

	it.each([
		"2027-03-01",
		"2027-02-28",
		"2028-03-01",
		"2026-12-31",
		"2027-01-15",
	])("passes on the roll a correct stack prints on %s", (today) => {
		const result = assertRentRoll(JSON.stringify(builtRentRollLine(today)));
		expect(result.message).toContain("get_rent_roll returns");
		expect(result.ok).toBe(true);
	});

	it("derives the expected roll from the seed, not from copied totals", () => {
		const l1 = RENT_ROLL_SEED.l1;
		const l2 = RENT_ROLL_SEED.l2;
		const l5 = RENT_ROLL_SEED.l5;
		const current = EXPECTED_RENT_ROLL.a_current.totals;
		expect(current["charged"]).toBe(
			l1.monthRent +
				l1.lateFee +
				l1.credit +
				l2.monthRent +
				l2.undatedCharge +
				l5.monthRent,
		);
		expect(current["received"]).toBe(
			l1.monthReceipt + l2.receipt + l2.receiptOnL1,
		);
		expect(current["earlier_balance"]).toBe(
			l1.opening + l1.lastMonthRent + l5.lastMonthRent - l5.lastMonthReceipt,
		);
		expect(current["total_owed"]).toBe(
			Number(current["month_balance"]) + Number(current["earlier_balance"]),
		);
		expect(current["untracked_leases"]).toBe(2);
		expect(current["vacant_units"]).toBe(1);
		expect(current["properties"]).toBe(2);
		// Collected caps each month line at its amount: no line here is
		// overpaid, so it is Received (P0-2).
		expect(current["collected"]).toBe(
			Math.min(l1.monthReceipt, l1.monthRent) +
				Math.min(l2.receipt + l2.receiptOnL1, l2.monthRent),
		);
		expect(EXPECTED_RENT_ROLL.a_previous.totals["collected"]).toBe(
			Math.min(l5.lastMonthReceipt, l5.lastMonthRent),
		);
		expect(EXPECTED_RENT_ROLL.b_current.totals["collected"]).toBe(0);
	});

	it("reports a totals Collected the roll does not print", () => {
		const line = rentRollLine();
		delete line.a_current.totals["collected"];
		const result = assertRentRoll(JSON.stringify(line));
		expect(result.ok).toBe(false);
		expect(result.message).toContain(
			"a_current.totals.collected: expected 1200, got undefined",
		);
	});

	it("names the fixture as broken on empty output", () => {
		const result = assertRentRoll("  \n");
		expect(result.ok).toBe(false);
		expect(result.message).toContain("empty rent roll output");
		expect(result.message).toContain("NOT a decision about the roll");
	});

	it("names the fixture as broken on output that is not a JSON object", () => {
		for (const raw of ["not json", "[1, 2]", "42"]) {
			const result = assertRentRoll(raw);
			expect(result.ok).toBe(false);
			expect(result.message).toContain(
				"the rent roll fixture did not print a JSON object",
			);
		}
	});

	it("names the fixture as broken when it prints no day", () => {
		const line = rentRollLine();
		const result = assertRentRoll(
			JSON.stringify({ ...line, today: "2026-02-30" }),
		);
		expect(result.ok).toBe(false);
		expect(result.message).toContain("printed no calendar day as today");
	});

	it.each([
		["a figure of 0", 0, "untracked lease shown as $0"],
		["a figure", 70, "untracked lease shows a ledger figure"],
	])("names an untracked lease with %s (ROLL-04)", (_case, value, text) => {
		const line = rentRollLine();
		rentRollRow(line.a_current, RENT_ROLL_L3)["charged"] = value;
		const result = assertRentRoll(JSON.stringify(line));
		expect(result.ok).toBe(false);
		expect(result.message).toContain(text);
		expect(result.message).toContain("ROLL-04");
		expect(result.message).not.toContain("EXPECTED_RENT_ROLL");
	});

	it("names an untracked-only property whose subtotal reads $0 (ROLL-04)", () => {
		const line = rentRollLine();
		const beta = line.a_previous.properties[1];
		if (beta === undefined) throw new Error("no Beta House");
		beta.subtotal["total_owed"] = 0;
		const result = assertRentRoll(JSON.stringify(line));
		expect(result.ok).toBe(false);
		expect(result.message).toContain("untracked lease shown as $0");
	});

	it("names a dropped vacant unit (D-01)", () => {
		const line = rentRollLine();
		const alpha = line.a_current.properties[0];
		if (alpha === undefined) throw new Error("no Alpha Court");
		alpha.rows = alpha.rows.filter((row) => row.unit_id !== RENT_ROLL_U102);
		const result = assertRentRoll(JSON.stringify(line));
		expect(result.ok).toBe(false);
		expect(result.message).toContain("vacant unit dropped");
		expect(result.message).toContain("D-01");
	});

	it("names a move-out and move-in merged into one row (D-01)", () => {
		const line = rentRollLine();
		const alpha = line.a_current.properties[0];
		if (alpha === undefined) throw new Error("no Alpha Court");
		alpha.rows = alpha.rows.filter((row) => row.lease_id !== RENT_ROLL_L3);
		const result = assertRentRoll(JSON.stringify(line));
		expect(result.ok).toBe(false);
		expect(result.message).toContain("move-out and move-in merged");
	});

	it.each([RENT_ROLL_SEED.l1.voidedCharge, -RENT_ROLL_SEED.l1.voidedCharge])(
		"names a voided manual charge counted in Charged (%d)",
		(delta) => {
			const line = rentRollLine();
			const l1 = rentRollRow(line.a_current, RENT_ROLL_L1);
			l1["charged"] = Number(l1["charged"]) + delta;
			const result = assertRentRoll(JSON.stringify(line));
			expect(result.ok).toBe(false);
			expect(result.message).toContain(
				"voided manual charge counted in Charged",
			);
		},
	);

	it("names an opening balance counted in Month balance, not Earlier balance", () => {
		const line = rentRollLine();
		const l1 = rentRollRow(line.a_previous, RENT_ROLL_L1);
		const opening = RENT_ROLL_SEED.l1.opening;
		l1["charged"] = Number(l1["charged"]) + opening;
		l1["month_balance"] = Number(l1["month_balance"]) + opening;
		l1["earlier_balance"] = Number(l1["earlier_balance"]) - opening;
		const result = assertRentRoll(JSON.stringify(line));
		expect(result.ok).toBe(false);
		expect(result.message).toContain(
			"opening balance counted in Month balance",
		);
	});

	it.each([
		["charged", 1],
		["month_balance", 1],
		["earlier_balance", -1],
	] as const)(
		"names an opening line moved into a_previous's %s alone",
		(key, sign) => {
			const line = rentRollLine();
			const l1 = rentRollRow(line.a_previous, RENT_ROLL_L1);
			l1[key] = Number(l1[key]) + sign * RENT_ROLL_SEED.l1.opening;
			const result = assertRentRoll(JSON.stringify(line));
			expect(result.ok).toBe(false);
			expect(result.message).toContain(
				"opening balance counted in Month balance",
			);
		},
	);

	it("names a receipt attributed by lease_id (Pitfall 6)", () => {
		const line = rentRollLine();
		const moved = RENT_ROLL_SEED.l2.receiptOnL1;
		const l1 = rentRollRow(line.a_current, RENT_ROLL_L1);
		const l2 = rentRollRow(line.a_current, RENT_ROLL_L2);
		l1["received"] = Number(l1["received"]) + moved;
		l2["received"] = Number(l2["received"]) - moved;
		const result = assertRentRoll(JSON.stringify(line));
		expect(result.ok).toBe(false);
		expect(result.message).toContain("receipt attributed by lease_id");
		expect(result.message).toContain("Pitfall 6");
	});

	it.each([
		[RENT_ROLL_L1, 1],
		[RENT_ROLL_L2, -1],
	])("names a receipt attributed by lease_id on %s alone", (leaseId, sign) => {
		const line = rentRollLine();
		const row = rentRollRow(line.a_current, leaseId);
		row["received"] =
			Number(row["received"]) + sign * RENT_ROLL_SEED.l2.receiptOnL1;
		const result = assertRentRoll(JSON.stringify(line));
		expect(result.ok).toBe(false);
		expect(result.message).toContain("receipt attributed by lease_id");
	});

	it("names a cross-owner row in owner A's roll", () => {
		const line = rentRollLine();
		const west = line.b_current.properties[0];
		if (west === undefined) throw new Error("no West Place");
		line.a_current.properties.push(west);
		const result = assertRentRoll(JSON.stringify(line));
		expect(result.ok).toBe(false);
		expect(result.message).toContain("cross-owner row");
	});

	it("names a cross-owner row in owner B's roll", () => {
		const line = rentRollLine();
		const alpha = line.a_current.properties[0];
		if (alpha === undefined) throw new Error("no Alpha Court");
		line.b_current.properties.push(alpha);
		const result = assertRentRoll(JSON.stringify(line));
		expect(result.ok).toBe(false);
		expect(result.message).toContain("cross-owner row");
	});

	it.each(["none", "42883", "22023"])(
		"names a caller with no user that does not get 42501 (%s)",
		(state) => {
			const result = assertRentRoll(
				JSON.stringify({ ...rentRollLine(), anon_error: state }),
			);
			expect(result.ok).toBe(false);
			expect(result.message).toContain("a caller with no user got");
			expect(result.message).toContain(state);
		},
	);

	it("names a past month's days late counting a charge due after its end (D-28)", () => {
		const line = rentRollLine();
		rentRollRow(line.a_previous, RENT_ROLL_L5)["days_late"] = 14;
		const result = assertRentRoll(JSON.stringify(line));
		expect(result.ok).toBe(false);
		expect(result.message).toContain(
			"counts a charge due after the month's end",
		);
		expect(result.message).toContain("D-28");
	});

	it("names an undated charge counted late (D-05)", () => {
		const line = rentRollLine();
		rentRollRow(line.a_current, RENT_ROLL_L2)["days_late"] = 14;
		const result = assertRentRoll(JSON.stringify(line));
		expect(result.ok).toBe(false);
		expect(result.message).toContain("undated charge counted late");
		expect(result.message).toContain(
			"never counts a line without a due date late (it reports 300 late for L2",
		);
		expect(result.message).toContain("D-05");
		expect(result.message).not.toContain("EXPECTED_RENT_ROLL");
	});

	it.each([
		["late_count", 2, "l2_summary.late_count: expected 1, got 2"],
		["late_amount", 360, "l2_summary.late_amount: expected 300, got 360"],
	] as const)(
		"reports a ledger summary that counts L2's undated line late (%s)",
		(key, value, text) => {
			const line = rentRollLine();
			line.l2_summary[key] = value;
			const result = assertRentRoll(JSON.stringify(line));
			expect(result.ok).toBe(false);
			expect(result.message).toContain("EXPECTED_RENT_ROLL_L2_SUMMARY");
			expect(result.message).toContain(text);
		},
	);

	it("reports a missing ledger summary", () => {
		const line: Record<string, unknown> = { ...rentRollLine() };
		delete line["l2_summary"];
		const result = assertRentRoll(JSON.stringify(line));
		expect(result.ok).toBe(false);
		expect(result.message).toContain("l2_summary: absent or not an object");
	});

	it("names a lease's rent_amount inside a row's total", () => {
		const line = rentRollLine();
		const l1 = rentRollRow(line.a_current, RENT_ROLL_L1);
		l1["total_owed"] = Number(l1["total_owed"]) + Number(l1["rent_amount"]);
		const result = assertRentRoll(JSON.stringify(line));
		expect(result.ok).toBe(false);
		expect(result.message).toContain("rent_amount inside a total");
	});

	it("names a lease's rent_amount inside the grand total", () => {
		const line = rentRollLine();
		line.a_current.totals["charged"] =
			Number(line.a_current.totals["charged"]) + 1000 + 800 + 900;
		const result = assertRentRoll(JSON.stringify(line));
		expect(result.ok).toBe(false);
		expect(result.message).toContain("rent_amount inside a total");
	});

	it("names a soft-deleted unit's lease in the roll", () => {
		const line = rentRollLine();
		const alpha = line.a_current.properties[0];
		const l5 = rentRollRow(line.a_current, RENT_ROLL_L5);
		if (alpha === undefined) throw new Error("no Alpha Court");
		alpha.rows.push({ ...l5, lease_id: RENT_ROLL_L7 });
		const result = assertRentRoll(JSON.stringify(line));
		expect(result.ok).toBe(false);
		expect(result.message).toContain(
			"a soft-deleted unit, property or lease, or a draft lease, is in the roll",
		);
	});

	it("reports a planted wrong grand total through EXPECTED_RENT_ROLL", () => {
		const line = rentRollLine();
		line.a_current.totals["total_owed"] =
			Number(line.a_current.totals["total_owed"]) + 1;
		const result = assertRentRoll(JSON.stringify(line));
		expect(result.ok).toBe(false);
		expect(result.message).toContain(
			"a_current.totals.total_owed: expected 2810, got 2811",
		);
		expect(result.message).toContain("EXPECTED_RENT_ROLL");
	});

	it("reports a days_late that is not the owner's day minus the late date", () => {
		const line = rentRollLine();
		rentRollRow(line.a_current, RENT_ROLL_L1)["days_late"] = 40;
		const result = assertRentRoll(JSON.stringify(line));
		expect(result.ok).toBe(false);
		expect(result.message).toContain("days_late: expected 41, got 40");
	});

	it("reports a roll whose day is not the owner's day passed in", () => {
		const line = rentRollLine();
		line.b_current.today = "2026-12-14";
		const result = assertRentRoll(JSON.stringify(line));
		expect(result.ok).toBe(false);
		expect(result.message).toContain(
			'b_current.today: expected "2026-12-15", got "2026-12-14"',
		);
	});

	it("reports a late date the fixture moved", () => {
		const line = rentRollLine();
		line.late_on["l1"] = "2026-11-01";
		const result = assertRentRoll(JSON.stringify(line));
		expect(result.ok).toBe(false);
		expect(result.message).toContain(
			'late_on.l1: expected "2026-11-04", got "2026-11-01"',
		);
	});

	it("reports a missing roll", () => {
		const line: Record<string, unknown> = { ...rentRollLine() };
		delete line["a_previous"];
		const result = assertRentRoll(JSON.stringify(line));
		expect(result.ok).toBe(false);
		expect(result.message).toContain("a_previous: absent or not an object");
	});

	it("reports an extra property", () => {
		const line = rentRollLine();
		const beta = line.a_current.properties[1];
		if (beta === undefined) throw new Error("no Beta House");
		line.a_current.properties.push(beta);
		const result = assertRentRoll(JSON.stringify(line));
		expect(result.ok).toBe(false);
		expect(result.message).toContain("a_current.properties: expected 2, got 3");
	});

	it("reports an extra row", () => {
		const line = rentRollLine();
		const alpha = line.a_current.properties[0];
		if (alpha === undefined) throw new Error("no Alpha Court");
		alpha.rows.push({ ...rentRollRow(line.a_current, RENT_ROLL_L5) });
		const result = assertRentRoll(JSON.stringify(line));
		expect(result.ok).toBe(false);
		expect(result.message).toContain(
			"a_current.properties[0].rows: expected 5, got 6",
		);
	});

	it("reports a row out of order", () => {
		const line = rentRollLine();
		const alpha = line.a_current.properties[0];
		if (alpha === undefined) throw new Error("no Alpha Court");
		alpha.rows.reverse();
		const result = assertRentRoll(JSON.stringify(line));
		expect(result.ok).toBe(false);
		expect(result.message).toContain("a_current.properties[0].rows[0].unit_id");
	});

	it("names every key the fixture prints in its SQL", () => {
		const sql = readFileSync(
			join(process.cwd(), "scripts/migration-replay-rent-roll.sql"),
			"utf8",
		);
		for (const label of Object.keys(rentRollLine())) {
			expect(sql, label).toContain(`'${label}'`);
		}
	});
});

/**
 * What `scripts/migration-replay-rent-late-alerts.sql` printed on the local
 * replayed stack on 2026-12-15 (UTC). Every negative control below plants one
 * defect in a copy of it. The 66.5 follow-up (_rent_late_followups) changed
 * the notification text to "... has not been paid in full." and added the
 * batch key (R1's 400 part payment prints nowhere), and the overflow guard
 * (_rent_late_overflow_guard) added the overflow key; all three are written
 * in by hand, not yet printed by a local stack: the migration-replay job is
 * the first run that prints them.
 */
const REPLAYED_RENT_LATE_ALERTS_LINE =
	'{"batch": {"count": 1, "r13_alerted": true}, "today": "2026-12-15", "alerts": {"R1": {"lease": "L1", "owner": "a", "attempt_count": 1, "late_on_offset": -2, "delivery_status": "claimed", "notified_at_set": true}, "R7": {"lease": "L2", "owner": "a", "attempt_count": 0, "late_on_offset": -1, "delivery_status": "expired", "notified_at_set": true}, "R8": {"lease": "LB", "owner": "b", "attempt_count": 1, "late_on_offset": -1, "delivery_status": "claimed", "notified_at_set": true}, "R9": {"lease": "L2", "owner": "a", "attempt_count": 0, "late_on_offset": -2, "delivery_status": "expired", "notified_at_set": false}, "R10": {"lease": "L2", "owner": "a", "attempt_count": 1, "late_on_offset": -3, "delivery_status": "claimed", "notified_at_set": true}, "R11": {"lease": "L1", "owner": "a", "attempt_count": 0, "late_on_offset": -3, "delivery_status": "pending", "notified_at_set": true}, "R12": {"lease": "L1", "owner": "a", "attempt_count": 0, "late_on_offset": -4, "delivery_status": "expired", "notified_at_set": false}}, "counts": {"count1": 3, "count2": 0, "scoped": 1, "global_after": 1}, "labels": [{"input": "4B", "label": "Unit 4B"}, {"input": "Main House", "label": "Main House"}, {"input": "   ", "label": "Unnamed unit"}, {"input": "PH-A", "label": "Unit PH-A"}, {"input": "b2", "label": "Unit b2"}, {"input": "Loft", "label": "Loft"}, {"input": "#12", "label": "Unit #12"}, {"input": "\u00a04B", "label": "Unit 4B"}, {"input": null, "label": "Unnamed unit"}], "expired": ["R12", "R7", "R9"], "overflow": {"alerted": ["R14"], "claimed": ["R11", "R14"], "rx_alert": "expired", "claim_error": "none", "queue_count": 1, "queue_error": "none", "grace_30_error": "none", "grace_31_error": "23514", "due_infinite_error": "23514", "ledger_start_9999_error": "none", "ledger_start_294277_error": "23514"}, "claim_all": [{"ref": "R1", "owner": "a", "amount": 1000.00, "due_offset": -4, "grace_days": 2, "unit_label": "Unit 4B", "tenant_name": "Ada Lane", "attempt_count": 1, "property_name": "Elm Court", "late_on_offset": -2, "subscription_status": "active"}, {"ref": "R8", "owner": "b", "amount": 800.00, "due_offset": -1, "grace_days": 0, "unit_label": "Unit PH-A", "tenant_name": "Cy Moss", "attempt_count": 1, "property_name": "Oak Row", "late_on_offset": -1, "subscription_status": "canceled"}], "claim_scoped": ["R10"], "notifications": [{"type": "rent_late", "lease": "L1", "owner": "a", "title": "Rent is late", "message": "Rent of $1,000.00 due Dec 10, 2026 for Ada Lane at Elm Court, Unit 4B has not been paid in full.", "action_url": "/leases/f4000000-0000-4000-8000-000000000001?tab=ledger", "entity_type": "lease"}, {"type": "rent_late", "lease": "L1", "owner": "a", "title": "Rent is late", "message": "Rent of $1,000.00 due Dec 11, 2026 for Ada Lane at Elm Court, Unit 4B has not been paid in full.", "action_url": "/leases/f4000000-0000-4000-8000-000000000001?tab=ledger", "entity_type": "lease"}, {"type": "rent_late", "lease": "L2", "owner": "a", "title": "Rent is late", "message": "Rent of $900.00 due Dec 12, 2026 for Bo Reyes at Elm Court, Main House has not been paid in full.", "action_url": "/leases/f4000000-0000-4000-8000-000000000002?tab=ledger", "entity_type": "lease"}, {"type": "rent_late", "lease": "L2", "owner": "a", "title": "Rent is late", "message": "Rent of $900.00 due Dec 14, 2026 for Bo Reyes at Elm Court, Main House has not been paid in full.", "action_url": "/leases/f4000000-0000-4000-8000-000000000002?tab=ledger", "entity_type": "lease"}, {"type": "rent_late", "lease": "LB", "owner": "b", "title": "Rent is late", "message": "Rent of $800.00 due Dec 14, 2026 for Cy Moss at Oak Row, Unit PH-A has not been paid in full.", "action_url": "/leases/f4000000-0000-4000-8000-0000000000b1?tab=ledger", "entity_type": "lease"}], "scoped_alerted": ["R10"], "owner_a_visible": {"total": 6, "foreign": 0}, "owner_a_claim_error": "42501", "owner_a_queue_error": "42501", "owner_a_insert_error": "42501"}';

interface RentLateNotificationJson {
	owner: string;
	type: string;
	title: string;
	message: string;
	entity_type: string;
	lease: string;
	action_url: string;
}

interface RentLateAlertsLine {
	today: string;
	counts: Record<string, number>;
	alerts: Record<string, Record<string, unknown>>;
	notifications: RentLateNotificationJson[];
	claim_all: Record<string, unknown>[];
	claim_scoped: string[];
	expired: string[];
	scoped_alerted: string[];
	labels: { input: string | null; label: string }[];
	owner_a_visible: Record<string, number>;
	owner_a_insert_error: string;
	owner_a_queue_error: string;
	owner_a_claim_error: string;
	overflow: Record<string, unknown>;
	batch: Record<string, number | boolean>;
}

function rentLateLine(): RentLateAlertsLine {
	return JSON.parse(REPLAYED_RENT_LATE_ALERTS_LINE);
}

/** The `index`-th printed notification for `lease` (0, the first); throws when there is none. */
function rentLateNotification(
	line: RentLateAlertsLine,
	lease: string,
	index = 0,
): RentLateNotificationJson {
	const found = line.notifications.filter((n) => n.lease === lease)[index];
	if (found === undefined) throw new Error(`no notification for ${lease}`);
	return found;
}

/** The tenant, property, unit and lease id of each alerting lease. */
const RENT_LATE_TEST_LEASES: Readonly<
	Record<string, { owner: string; id: string; where: string }>
> = {
	L1: {
		owner: "a",
		id: "f4000000-0000-4000-8000-000000000001",
		where: "for Ada Lane at Elm Court, Unit 4B",
	},
	L2: {
		owner: "a",
		id: "f4000000-0000-4000-8000-000000000002",
		where: "for Bo Reyes at Elm Court, Main House",
	},
	LB: {
		owner: "b",
		id: "f4000000-0000-4000-8000-0000000000b1",
		where: "for Cy Moss at Oak Row, Unit PH-A",
	},
};

/**
 * The line a correct stack prints on `today`, built here from the expected
 * alert rows with Intl's own date and money formatting (not the module's), so
 * the verdict is exercised on days the stack was not run, across a month and
 * a year end.
 */
function builtRentLateAlertsLine(today: string): RentLateAlertsLine {
	const due = (offset: number) =>
		new Date(
			Date.parse(`${today}T00:00:00Z`) + offset * 86_400_000,
		).toLocaleDateString("en-US", {
			month: "short",
			day: "numeric",
			year: "numeric",
			timeZone: "UTC",
		});
	const money = (amount: number) =>
		new Intl.NumberFormat("en-US", {
			style: "currency",
			currency: "USD",
		}).format(amount);
	const notifications = Object.entries(EXPECTED_RENT_LATE_ALERTS.charges)
		.map(([, charge]) => {
			const lease = RENT_LATE_TEST_LEASES[charge.lease];
			if (lease === undefined) throw new Error(charge.lease);
			return {
				owner: lease.owner,
				type: "rent_late",
				title: "Rent is late",
				message: `Rent of ${money(charge.amount)} due ${due(charge.dueOffset)} ${lease.where} has not been paid in full.`,
				entity_type: "lease",
				lease: charge.lease,
				action_url: `/leases/${lease.id}?tab=ledger`,
			};
		})
		.sort((left, right) =>
			left.lease === right.lease
				? left.message < right.message
					? -1
					: 1
				: left.lease < right.lease
					? -1
					: 1,
		);
	return {
		today,
		counts: { ...EXPECTED_RENT_LATE_ALERTS.counts },
		alerts: Object.fromEntries(
			Object.entries(EXPECTED_RENT_LATE_ALERTS.alerts).map(([ref, row]) => [
				ref,
				{ ...row },
			]),
		),
		notifications,
		claim_all: EXPECTED_RENT_LATE_ALERTS.claimAll.map((row) => ({ ...row })),
		claim_scoped: [...EXPECTED_RENT_LATE_ALERTS.claimScoped],
		expired: [...EXPECTED_RENT_LATE_ALERTS.expired],
		scoped_alerted: [...EXPECTED_RENT_LATE_ALERTS.scopedAlerted],
		labels: EXPECTED_RENT_LATE_ALERTS.labels.map((entry) => ({ ...entry })),
		owner_a_visible: { ...EXPECTED_RENT_LATE_ALERTS.ownerAVisible },
		...EXPECTED_RENT_LATE_ALERTS.errors,
		overflow: {
			...EXPECTED_RENT_LATE_ALERTS.overflow,
			alerted: [...EXPECTED_RENT_LATE_ALERTS.overflow.alerted],
			claimed: [...EXPECTED_RENT_LATE_ALERTS.overflow.claimed],
		},
		batch: { ...EXPECTED_RENT_LATE_ALERTS.batch },
	};
}

/** `line` through the verdict; the reason text when it fails. */
function rentLateVerdict(line: unknown): { ok: boolean; message: string } {
	return assertRentLateAlerts(JSON.stringify(line));
}

describe("assertRentLateAlerts", () => {
	it("passes on the line the replayed stack printed", () => {
		const result = assertRentLateAlerts(`${REPLAYED_RENT_LATE_ALERTS_LINE}\n`);
		expect(result.message).toContain("queue_rent_late_alerts alerts each");
		expect(result.ok).toBe(true);
	});

	it("expects exactly the line the replayed stack printed", () => {
		expect(builtRentLateAlertsLine("2026-12-15")).toEqual(rentLateLine());
	});

	it.each([
		"2027-01-02",
		"2027-03-01",
		"2028-03-02",
		"2026-12-31",
		"2027-06-15",
	])("passes on the line a correct stack prints on %s", (today) => {
		const result = rentLateVerdict(builtRentLateAlertsLine(today));
		expect(result.message).toContain("queue_rent_late_alerts alerts each");
		expect(result.ok).toBe(true);
	});

	it("expects formatUnitName's label for every unit_display_label input", () => {
		expect(EXPECTED_RENT_LATE_ALERTS.labels.length).toBeGreaterThanOrEqual(9);
		for (const { input, label } of EXPECTED_RENT_LATE_ALERTS.labels) {
			expect(label, JSON.stringify(input)).toBe(formatUnitName(input));
		}
		expect(
			EXPECTED_RENT_LATE_ALERTS.labels.some(({ input }) =>
				input?.startsWith(" "),
			),
		).toBe(true);
	});

	it("names the fixture as broken on empty output", () => {
		const result = assertRentLateAlerts(" \n");
		expect(result.ok).toBe(false);
		expect(result.message).toContain("empty late-rent alerts output");
		expect(result.message).toContain("NOT a decision about the alerts");
	});

	it.each(["not json", "[1, 2]", "42"])(
		"names the fixture as broken on output that is not a JSON object (%s)",
		(raw) => {
			const result = assertRentLateAlerts(raw);
			expect(result.ok).toBe(false);
			expect(result.message).toContain(
				"the late-rent alerts fixture did not print a JSON object",
			);
		},
	);

	it("names the fixture as broken when it prints no day", () => {
		const result = rentLateVerdict({ ...rentLateLine(), today: "2026-02-30" });
		expect(result.ok).toBe(false);
		expect(result.message).toContain("printed no calendar day as today");
	});

	it.each([1, 2, 3])(
		"names a second queue run that alerted again (%d, ROLL-02)",
		(count2) => {
			const line = rentLateLine();
			line.counts["count2"] = count2;
			const result = rentLateVerdict(line);
			expect(result.ok).toBe(false);
			expect(result.message).toContain("queue alerted twice");
			expect(result.message).toContain("ROLL-02");
		},
	);

	it("names an in-app alert made twice for one charge", () => {
		const line = rentLateLine();
		line.notifications.push({ ...rentLateNotification(line, "L1") });
		const result = rentLateVerdict(line);
		expect(result.ok).toBe(false);
		expect(result.message).toContain("in-app alert duplicated");
	});

	it.each([
		["R3", "late fee alerted", "D-12"],
		["R4", "reversed charge alerted", "reversal"],
		["R5", "paid charge alerted", "receipts"],
		["R6", "alert before the grace period ended", "grace"],
		["R2", "alert outside the 3-day window", "1 to 3 days"],
		["RD", "draft lease alerted", "draft"],
	])("names %s alerted: %s", (ref, defect, rule) => {
		const line = rentLateLine();
		line.alerts[ref] = { ...line.alerts["R1"] };
		const result = rentLateVerdict(line);
		expect(result.ok).toBe(false);
		expect(result.message).toContain(defect);
		expect(result.message).toContain(rule);
		expect(result.message).not.toContain("EXPECTED_RENT_LATE_ALERTS");
	});

	it("names an excluded charge for its rule before a duplicate notification", () => {
		const line = rentLateLine();
		line.alerts["R4"] = { ...line.alerts["R1"] };
		line.notifications.push({ ...rentLateNotification(line, "L1") });
		const result = rentLateVerdict(line);
		expect(result.ok).toBe(false);
		expect(result.message).toContain("reversed charge alerted");
	});

	it("names a lapsed owner's alert row dropped (D-25)", () => {
		const line = rentLateLine();
		delete line.alerts["R8"];
		const result = rentLateVerdict(line);
		expect(result.ok).toBe(false);
		expect(result.message).toContain("lapsed owner's in-app alert dropped");
		expect(result.message).toContain("no rent_late_alerts row");
		expect(result.message).toContain("D-25");
	});

	it("names a lapsed owner's notification dropped (D-25)", () => {
		const line = rentLateLine();
		line.notifications = line.notifications.filter((n) => n.lease !== "LB");
		const result = rentLateVerdict(line);
		expect(result.ok).toBe(false);
		expect(result.message).toContain("lapsed owner's in-app alert dropped");
		expect(result.message).toContain("no rent_late notification");
	});

	it("names a since-paid alert the claim returned", () => {
		const line = rentLateLine();
		line.claim_all.push({ ...line.claim_all[0], ref: "R7" });
		const result = rentLateVerdict(line);
		expect(result.ok).toBe(false);
		expect(result.message).toContain("since-paid alert emailed");
		expect(result.message).toContain("returned it");
	});

	it("names a since-paid alert the claim did not expire", () => {
		const line = rentLateLine();
		line.expired = line.expired.filter((ref) => ref !== "R7");
		const result = rentLateVerdict(line);
		expect(result.ok).toBe(false);
		expect(result.message).toContain("since-paid alert emailed");
		expect(result.message).toContain("did not expire it");
	});

	it("names a stale backlog row the claim returned (Pitfall 8)", () => {
		const line = rentLateLine();
		line.claim_all.push({ ...line.claim_all[0], ref: "R9" });
		const result = rentLateVerdict(line);
		expect(result.ok).toBe(false);
		expect(result.message).toContain("stale backlog emailed");
		expect(result.message).toContain("Pitfall 8");
	});

	it("names an out-of-window row the claim returned", () => {
		const line = rentLateLine();
		line.claim_all.push({ ...line.claim_all[0], ref: "R12" });
		const result = rentLateVerdict(line);
		expect(result.ok).toBe(false);
		expect(result.message).toContain("out-of-window alert emailed");
	});

	it.each([[["R10", "R11"]], [["R11"]]])(
		"names a single-charge claim that took another alert (%j)",
		(claimed) => {
			const line = rentLateLine();
			line.claim_scoped = claimed;
			const result = rentLateVerdict(line);
			expect(result.ok).toBe(false);
			expect(result.message).toContain(
				"the single-charge claim took another alert",
			);
		},
	);

	it("names an action URL without ?tab=ledger", () => {
		const line = rentLateLine();
		const n = rentLateNotification(line, "L2");
		n.action_url = n.action_url.replace("?tab=ledger", "");
		const result = rentLateVerdict(line);
		expect(result.ok).toBe(false);
		expect(result.message).toContain("action URL without ?tab=ledger");
	});

	it("names a notification that says unpaid rent", () => {
		const line = rentLateLine();
		const n = rentLateNotification(line, "L1");
		n.message = n.message.replace(
			"has not been paid in full",
			"is unpaid rent",
		);
		const result = rentLateVerdict(line);
		expect(result.ok).toBe(false);
		expect(result.message).toContain('a notification says "unpaid rent"');
		expect(result.message).toContain("UI-27");
	});

	it.each(["L1", "L2", "LB"])(
		"names a notification for %s that calls a part-paid charge unpaid",
		(lease) => {
			const line = rentLateLine();
			const n = rentLateNotification(line, lease);
			n.message = n.message.replace(
				/ (for .*) has not been paid in full\.$/,
				" is unpaid $1.",
			);
			expect(n.message).toContain(" is unpaid for ");
			const result = rentLateVerdict(line);
			expect(result.ok).toBe(false);
			expect(result.message).toContain(
				"a late-rent notification calls the charge unpaid",
			);
			expect(result.message).toContain("has not been paid in full");
			expect(result.message).not.toContain("EXPECTED_RENT_LATE_ALERTS");
		},
	);

	it.each([
		[{ count: 0, r13_alerted: false }],
		[{ count: 1, r13_alerted: false }],
		[{ count: 0 }],
	])("names alerted charges that filled the queue's batch (%j)", (batch) => {
		const line = rentLateLine();
		line.batch = batch;
		const result = rentLateVerdict(line);
		expect(result.ok).toBe(false);
		expect(result.message).toContain(
			"alerted charges filled the queue's batch",
		);
		expect(result.message).toContain("NOT EXISTS");
		expect(result.message).not.toContain("EXPECTED_RENT_LATE_ALERTS");
	});

	it("names the global queue stopped by an owner's row, as before the guard", () => {
		const line = rentLateLine();
		line.overflow = {
			alerted: [],
			claimed: [],
			rx_alert: "pending",
			claim_error: "22008",
			queue_count: null,
			queue_error: "22008",
			grace_30_error: "none",
			grace_31_error: "none",
			due_infinite_error: "none",
			ledger_start_9999_error: "none",
			ledger_start_294277_error: "none",
		};
		const result = rentLateVerdict(line);
		expect(result.ok).toBe(false);
		expect(result.message).toContain("an owner's row stopped the global queue");
		expect(result.message).toContain('gave "22008"');
		expect(result.message).toContain("_rent_late_overflow_guard.sql");
		expect(result.message).not.toContain("EXPECTED_RENT_LATE_ALERTS");
	});

	it("names the global claim stopped by an owner's row", () => {
		const line = rentLateLine();
		line.overflow["claim_error"] = "22008";
		line.overflow["claimed"] = [];
		const result = rentLateVerdict(line);
		expect(result.ok).toBe(false);
		expect(result.message).toContain("an owner's row stopped the global claim");
		expect(result.message).toContain("answer 500 for every owner");
		expect(result.message).not.toContain("EXPECTED_RENT_LATE_ALERTS");
	});

	it("names a grace past 30 days accepted", () => {
		const line = rentLateLine();
		line.overflow["grace_31_error"] = "none";
		const result = rentLateVerdict(line);
		expect(result.ok).toBe(false);
		expect(result.message).toContain(
			'a grace period past 30 days was accepted: setting L2\'s grace_period_days to 31 gave "none", not 23514.',
		);
		expect(result.message).toContain("leases_grace_period_days_check");
		expect(result.message).not.toContain("was refused");
		expect(result.message).not.toContain("EXPECTED_RENT_LATE_ALERTS");
	});

	it("names a grace past 30 days refused by something other than its CHECK (23505)", () => {
		const line = rentLateLine();
		line.overflow["grace_31_error"] = "23505";
		const result = rentLateVerdict(line);
		expect(result.ok).toBe(false);
		expect(result.message).toContain(
			'a grace period past 30 days was refused with "23505", not 23514, so leases_grace_period_days_check did not decide it',
		);
		expect(result.message).toContain('gave "23505"');
		expect(result.message).not.toContain("was accepted");
		expect(result.message).not.toContain("EXPECTED_RENT_LATE_ALERTS");
	});

	it("names a rent line due -infinity accepted", () => {
		const line = rentLateLine();
		line.overflow["due_infinite_error"] = "none";
		const result = rentLateVerdict(line);
		expect(result.ok).toBe(false);
		expect(result.message).toContain("a rent line due -infinity was accepted");
		expect(result.message).toContain('gave "none"');
		expect(result.message).toContain("rent_charges_due_date_finite");
		expect(result.message).not.toContain("was refused");
		expect(result.message).not.toContain("EXPECTED_RENT_LATE_ALERTS");
	});

	it("names a rent line due -infinity refused by something other than its CHECK (22008)", () => {
		const line = rentLateLine();
		line.overflow["due_infinite_error"] = "22008";
		const result = rentLateVerdict(line);
		expect(result.ok).toBe(false);
		expect(result.message).toContain(
			'a rent line due -infinity was refused with "22008", not 23514, so rent_charges_due_date_finite did not decide it',
		);
		expect(result.message).toContain('gave "22008"');
		expect(result.message).not.toContain("was accepted");
		expect(result.message).not.toContain("EXPECTED_RENT_LATE_ALERTS");
	});

	it("names a ledger start past a four-digit year accepted", () => {
		const line = rentLateLine();
		line.overflow["ledger_start_294277_error"] = "none";
		const result = rentLateVerdict(line);
		expect(result.ok).toBe(false);
		expect(result.message).toContain(
			"a ledger start date past a four-digit year was accepted",
		);
		expect(result.message).toContain('gave "none"');
		expect(result.message).toContain("leases_ledger_start_date_check");
		expect(result.message).not.toContain("was refused");
		expect(result.message).not.toContain("EXPECTED_RENT_LATE_ALERTS");
	});

	it("names a ledger start past a four-digit year refused by something other than its CHECK (22008)", () => {
		const line = rentLateLine();
		line.overflow["ledger_start_294277_error"] = "22008";
		const result = rentLateVerdict(line);
		expect(result.ok).toBe(false);
		expect(result.message).toContain(
			'a ledger start date past a four-digit year was refused with "22008", not 23514, so leases_ledger_start_date_check did not decide it',
		);
		expect(result.message).toContain('gave "22008"');
		expect(result.message).not.toContain("was accepted");
		expect(result.message).not.toContain("EXPECTED_RENT_LATE_ALERTS");
	});

	it.each([
		["grace_31_error", "a grace period past 30 days"],
		["due_infinite_error", "a rent line due -infinity"],
		["ledger_start_294277_error", "a ledger start date past a four-digit year"],
	])(
		"names no SQLSTATE printed for %s, neither accepted nor refused",
		(key, subject) => {
			const line = rentLateLine();
			line.overflow[key] = null;
			const result = rentLateVerdict(line);
			expect(result.ok).toBe(false);
			expect(result.message).toContain(
				`no SQLSTATE was printed for ${subject}:`,
			);
			expect(result.message).toContain("gave null, not 23514");
			expect(result.message).not.toContain("was accepted");
			expect(result.message).not.toContain("was refused");
			expect(result.message).not.toContain("EXPECTED_RENT_LATE_ALERTS");
		},
	);

	it.each([
		["the far-future charge alerted", { alerted: ["R14", "RX"] }],
		["the late charge beside it not alerted", { alerted: [], queue_count: 0 }],
		["its alert row left pending", { rx_alert: "pending" }],
		["a late charge left unclaimed", { claimed: ["R11"] }],
		["a grace of 30 refused", { grace_30_error: "23514" }],
		[
			"a ledger start of 9999-12-31 refused",
			{ ledger_start_9999_error: "23514" },
		],
	])("reports the overflow block with %s", (_case, planted) => {
		const line = rentLateLine();
		line.overflow = { ...line.overflow, ...planted };
		const result = rentLateVerdict(line);
		expect(result.ok).toBe(false);
		expect(result.message).toContain("EXPECTED_RENT_LATE_ALERTS");
		expect(result.message).toContain("overflow: expected {");
		expect(result.message).toContain("_rent_late_overflow_guard");
	});

	it.each([
		[7, "Unit  4B"],
		[1, "Unit Main House"],
		[8, "Unit"],
	])(
		"names a unit label that differs from formatUnitName (input %d)",
		(index, label) => {
			const line = rentLateLine();
			const entry = line.labels[index];
			if (entry === undefined) throw new Error(`no label ${index}`);
			entry.label = label;
			const result = rentLateVerdict(line);
			expect(result.ok).toBe(false);
			expect(result.message).toContain(
				"unit label differs from formatUnitName",
			);
			expect(result.message).toContain(JSON.stringify(label));
		},
	);

	it.each(["none", "42883", "22023"])(
		"names an owner that can run the queue (%s)",
		(state) => {
			const result = rentLateVerdict({
				...rentLateLine(),
				owner_a_queue_error: state,
			});
			expect(result.ok).toBe(false);
			expect(result.message).toContain("an owner can run the queue");
			expect(result.message).toContain(state);
		},
	);

	it("names an owner that reads another owner's alert", () => {
		const line = rentLateLine();
		line.owner_a_visible = { total: 7, foreign: 1 };
		const result = rentLateVerdict(line);
		expect(result.ok).toBe(false);
		expect(result.message).toContain("an owner reads another owner's alert");
	});

	it.each([
		[
			"an owner's insert accepted",
			(line: RentLateAlertsLine) => {
				line.owner_a_insert_error = "none";
			},
			'errors.owner_a_insert_error: expected "42501", got "none"',
		],
		[
			"an owner's claim accepted",
			(line: RentLateAlertsLine) => {
				line.owner_a_claim_error = "none";
			},
			'errors.owner_a_claim_error: expected "42501", got "none"',
		],
		[
			"a late_on without the grace period",
			(line: RentLateAlertsLine) => {
				const r1 = line.alerts["R1"];
				if (r1 !== undefined) r1["late_on_offset"] = -4;
			},
			"alerts.R1.late_on_offset: expected -2, got -4",
		],
		[
			"an alert the queue did not notify",
			(line: RentLateAlertsLine) => {
				const r11 = line.alerts["R11"];
				if (r11 !== undefined) r11["notified_at_set"] = false;
			},
			"alerts.R11.notified_at_set: expected true, got false",
		],
		[
			"a claim that did not count its attempt",
			(line: RentLateAlertsLine) => {
				const r10 = line.alerts["R10"];
				if (r10 !== undefined) r10["attempt_count"] = 0;
			},
			"alerts.R10.attempt_count: expected 1, got 0",
		],
		[
			"a single-charge claim that left its alert pending",
			(line: RentLateAlertsLine) => {
				const r10 = line.alerts["R10"];
				if (r10 !== undefined) r10["delivery_status"] = "pending";
			},
			'alerts.R10.delivery_status: expected "claimed", got "pending"',
		],
		[
			"an alert row for an unknown charge",
			(line: RentLateAlertsLine) => {
				line.alerts["R99"] = { ...line.alerts["R11"] };
			},
			"alerts: unexpected rows R99",
		],
		[
			"the claim hiding a lapsed owner's status",
			(line: RentLateAlertsLine) => {
				const b = line.claim_all[1];
				if (b !== undefined) b["subscription_status"] = "active";
			},
			'claim_all[1].subscription_status: expected "canceled", got "active"',
		],
		[
			"the claim's unit label",
			(line: RentLateAlertsLine) => {
				const a = line.claim_all[0];
				if (a !== undefined) a["unit_label"] = "4B";
			},
			'claim_all[0].unit_label: expected "Unit 4B", got "4B"',
		],
		[
			"a notification amount printed without cents",
			(line: RentLateAlertsLine) => {
				const n = rentLateNotification(line, "LB");
				n.message = n.message.replace("$800.00", "$800");
			},
			"notifications: none for R8",
		],
		[
			"a notification for the wrong lease",
			(line: RentLateAlertsLine) => {
				const n = rentLateNotification(line, "L2", 1);
				n.action_url = n.action_url.replace("000000000002", "000000000001");
			},
			"notifications: none for R7",
		],
		[
			"a notification of another type",
			(line: RentLateAlertsLine) => {
				rentLateNotification(line, "L1", 1).type = "payment_overdue";
			},
			"notifications: none for R1",
		],
		[
			"an extra notification",
			(line: RentLateAlertsLine) => {
				line.notifications.push({
					...rentLateNotification(line, "L1"),
					message: "Rent is late.",
				});
			},
			"notifications: expected 5, got 6",
		],
		[
			"a scoped queue that alerted another lease",
			(line: RentLateAlertsLine) => {
				line.counts["scoped"] = 2;
				line.scoped_alerted = ["R10", "R11"];
			},
			"counts.scoped: expected 1, got 2",
		],
		[
			"a claim that returned nothing",
			(line: RentLateAlertsLine) => {
				line.claim_all = [];
			},
			"claim_all: expected 2 rows, got 0",
		],
		[
			"a batch run that alerted more than R13",
			(line: RentLateAlertsLine) => {
				line.batch["count"] = 2;
			},
			"batch.count: expected 1, got 2",
		],
		[
			"no batch outcome",
			(line: RentLateAlertsLine) => {
				Reflect.deleteProperty(line, "batch");
			},
			"batch: absent or not an object",
		],
		[
			"an owner that sees fewer of its own alerts",
			(line: RentLateAlertsLine) => {
				line.owner_a_visible = { total: 0, foreign: 0 };
			},
			"owner_a_visible.total: expected 6, got 0",
		],
	])("reports %s through EXPECTED_RENT_LATE_ALERTS", (_case, plant, text) => {
		const line = rentLateLine();
		plant(line);
		const result = rentLateVerdict(line);
		expect(result.ok).toBe(false);
		expect(result.message).toContain("EXPECTED_RENT_LATE_ALERTS");
		expect(result.message).toContain(text);
	});

	it.each([
		[
			"claim_scoped",
			(line: RentLateAlertsLine) => {
				line.claim_scoped = [];
			},
			'claim_scoped: expected ["R10"], got []',
		],
		[
			"scoped_alerted",
			(line: RentLateAlertsLine) => {
				line.scoped_alerted = ["R10", "R11"];
			},
			'scoped_alerted: expected ["R10"], got ["R10","R11"]',
		],
		[
			"labels",
			(line: RentLateAlertsLine) => {
				line.labels = [];
			},
			"labels: expected [",
		],
	])("reports a wrong %s list", (_key, plant, text) => {
		const line = rentLateLine();
		plant(line);
		const result = rentLateVerdict(line);
		expect(result.ok).toBe(false);
		expect(result.message).toContain("EXPECTED_RENT_LATE_ALERTS");
		expect(result.message).toContain(text);
	});

	it("reports a missing key", () => {
		const line: Record<string, unknown> = { ...rentLateLine() };
		delete line["counts"];
		delete line["expired"];
		delete line["overflow"];
		const result = rentLateVerdict(line);
		expect(result.ok).toBe(false);
		expect(result.message).toContain("counts: absent or not an object");
		expect(result.message).toContain('expired: expected ["R12","R7","R9"]');
		expect(result.message).toContain("overflow: expected {");
		expect(result.message).toContain("got undefined");
	});

	it("names every key the fixture prints in its SQL", () => {
		const sql = readFileSync(
			join(process.cwd(), "scripts/migration-replay-rent-late-alerts.sql"),
			"utf8",
		);
		// The one select that prints the line: a key must be built there, not
		// only named somewhere else in the file.
		const printed = sql.slice(sql.lastIndexOf("select jsonb_build_object("));
		expect(sql.split("select jsonb_build_object(")).toHaveLength(2);
		for (const label of [
			...Object.keys(rentLateLine()),
			...Object.keys(rentLateLine().counts),
		]) {
			expect(printed, label).toContain(`'${label}', `);
		}
		for (const ref of [
			...Object.keys(EXPECTED_RENT_LATE_ALERTS.alerts),
			"R2",
			"R3",
			"R4",
			"R5",
			"R6",
			"RD",
			"R14",
			"RX",
		]) {
			expect(sql, ref).toContain(`('${ref}', `);
		}
		for (const key of Object.keys(EXPECTED_RENT_LATE_ALERTS.overflow)) {
			expect(sql, key).toContain(`'${key}', v_`);
		}
	});
});

/**
 * What `scripts/migration-replay-collection-rate.sql` prints on a chain that
 * carries _collection_rate_month_lines, written by hand in Postgres's key
 * order (jsonb keys by length, then bytes) and its numeric scales: the
 * migration-replay job is the first run that prints it, and it must then
 * equal this.
 */
const REPLAYED_COLLECTION_RATE_LINE =
	'{"a_current": {"rate": 78.3, "collected": 1800.00, "scheduled": 2300.00, "tracked_leases": 3, "untracked_leases": 1}, "a_default": {"rate": 78.3, "collected": 1800.00, "scheduled": 2300.00, "tracked_leases": 3, "untracked_leases": 1}, "b_current": {"rate": 100.0, "collected": 500.00, "scheduled": 500.00, "tracked_leases": 1, "untracked_leases": 0}, "a_previous": {"rate": 100.0, "collected": 1000.00, "scheduled": 1000.00, "tracked_leases": 3, "untracked_leases": 1}, "anon_error": "42501", "b_previous": {"rate": 0, "collected": 0, "scheduled": 0, "tracked_leases": 0, "untracked_leases": 1}, "a_for_b_error": "42501", "roll_a_current": {"charged": 2300.00, "received": 1900.00, "collected": 1800.00, "tracked_leases": 3, "untracked_leases": 1}, "roll_b_current": {"charged": 500.00, "received": 700.00, "collected": 700.00, "tracked_leases": 1, "untracked_leases": 0}, "roll_a_previous": {"charged": 1000.00, "received": 1000.00, "collected": 1000.00, "tracked_leases": 3, "untracked_leases": 1}, "roll_b_previous": {"charged": null, "received": null, "collected": null, "tracked_leases": 0, "untracked_leases": 1}}';

/**
 * What the body before _collection_rate_month_lines prints on the same seed
 * (production's, md5(prosrc) 780c1c70661f7cc2a7e90aac908d9ca8): three
 * columns, scheduled the tracked leases' rent_amount (2400), collected the
 * receipts dated in the month (2550 in M0, 850 in MP), so 106.3 and 35.4; no
 * roll Collected; and a caller with no user answered, since `!=` against a
 * null user is null.
 */
const PRODUCTION_COLLECTION_RATE_LINE =
	'{"a_current": {"rate": 106.3, "collected": 2550.00, "scheduled": 2400.00}, "a_default": {"rate": 106.3, "collected": 2550.00, "scheduled": 2400.00}, "b_current": {"rate": 100.0, "collected": 700.00, "scheduled": 700.00}, "a_previous": {"rate": 35.4, "collected": 850.00, "scheduled": 2400.00}, "anon_error": "none", "b_previous": {"rate": 0, "collected": 0.00, "scheduled": 0.00}, "a_for_b_error": "42501", "roll_a_current": {"charged": 2300.00, "received": 1900.00, "collected": null, "tracked_leases": 3, "untracked_leases": 1}, "roll_b_current": {"charged": 500.00, "received": 700.00, "collected": null, "tracked_leases": 1, "untracked_leases": 0}, "roll_a_previous": {"charged": 1000.00, "received": 1000.00, "collected": null, "tracked_leases": 3, "untracked_leases": 1}, "roll_b_previous": {"charged": null, "received": null, "collected": null, "tracked_leases": 0, "untracked_leases": 1}}';

type CollectionRateLine = Record<string, Record<string, unknown> | string>;

function collectionRateLine(): CollectionRateLine {
	return JSON.parse(REPLAYED_COLLECTION_RATE_LINE);
}

function rateLineWith(patch: CollectionRateLine): string {
	return JSON.stringify({ ...collectionRateLine(), ...patch });
}

describe("assertCollectionRate", () => {
	it("passes on the line a correct stack prints", () => {
		const result = assertCollectionRate(`${REPLAYED_COLLECTION_RATE_LINE}\n`);
		expect(result.message).toContain("get_collection_rate reads get_rent_roll");
		expect(result.ok).toBe(true);
	});

	it("derives every expected figure from the seed, through the roll", () => {
		const { la1, la2, la3, lb1 } = COLLECTION_RATE_SEED;
		expect(EXPECTED_COLLECTION_RATE.a_current).toEqual({
			scheduled: la1.monthRent + la2.monthRent + la3.monthRent + la3.credit,
			collected: la1.monthRent + la2.prepayment,
			rate: 78.3,
			tracked_leases: 3,
			untracked_leases: 1,
		});
		expect(EXPECTED_COLLECTION_RATE.a_current.scheduled).toBe(2300);
		expect(EXPECTED_COLLECTION_RATE.a_current.collected).toBe(1800);
		expect(EXPECTED_COLLECTION_RATE.a_previous).toEqual({
			scheduled: 1000,
			collected: 1000,
			rate: 100,
			tracked_leases: 3,
			untracked_leases: 1,
		});
		expect(EXPECTED_COLLECTION_RATE.a_default).toEqual(
			EXPECTED_COLLECTION_RATE.a_current,
		);
		expect(EXPECTED_COLLECTION_RATE.b_current).toEqual({
			scheduled: lb1.monthRent + lb1.credit,
			collected: lb1.monthRent + lb1.credit,
			rate: 100,
			tracked_leases: 1,
			untracked_leases: 0,
		});
		expect(EXPECTED_COLLECTION_RATE.b_previous).toEqual({
			scheduled: 0,
			collected: 0,
			rate: 0,
			tracked_leases: 0,
			untracked_leases: 1,
		});
	});

	it("names production's body: above 100 and the receipts dated in the month", () => {
		const result = assertCollectionRate(PRODUCTION_COLLECTION_RATE_LINE);
		expect(result.ok).toBe(false);
		expect(result.message).toContain(
			"a_current reads a rate of 106.3, outside 0 to 100",
		);
		expect(result.message).toContain(
			"a_current reads 2550 collected of 2400 due",
		);
		expect(result.message).toContain(
			"a_current's collected is 2550, the receipts dated in the month",
		);
		expect(result.message).toContain(
			"a_previous's collected is 850, the receipts dated in the month",
		);
		expect(result.message).toContain('anon_error is "none", not 42501');
		expect(result.message).not.toContain("EXPECTED_COLLECTION_RATE");
	});

	it("names an overpaid line counted in full (1900 / 82.6)", () => {
		const uncapped = {
			rate: 82.6,
			collected: 1900,
			scheduled: 2300,
			tracked_leases: 3,
			untracked_leases: 1,
		};
		const result = assertCollectionRate(
			rateLineWith({ a_current: uncapped, a_default: uncapped }),
		);
		expect(result.ok).toBe(false);
		expect(result.message).toContain(
			"a_current's collected is the roll's Received (1900), not its Collected (1800)",
		);
	});

	it("names collected left uncapped by what was due (700 / 140.0)", () => {
		const result = assertCollectionRate(
			rateLineWith({
				b_current: {
					rate: 140,
					collected: 700,
					scheduled: 500,
					tracked_leases: 1,
					untracked_leases: 0,
				},
			}),
		);
		expect(result.ok).toBe(false);
		expect(result.message).toContain(
			"b_current reads a rate of 140, outside 0 to 100",
		);
		expect(result.message).toContain(
			"b_current reads 700 collected of 500 due",
		);
	});

	it("names counts that are not the roll's", () => {
		const line = collectionRateLine();
		const current = line["a_current"];
		if (typeof current !== "object") throw new Error("no a_current");
		const result = assertCollectionRate(
			rateLineWith({ a_current: { ...current, tracked_leases: 2 } }),
		);
		expect(result.ok).toBe(false);
		expect(result.message).toContain(
			"a_current.tracked_leases is 2 where the roll counts 3",
		);
	});

	it.each([
		["anon_error", "none"],
		["anon_error", "P0001"],
		["a_for_b_error", "none"],
		["a_for_b_error", "22023"],
	])("names %s %j, which is not a 42501 refusal", (key, state) => {
		const result = assertCollectionRate(rateLineWith({ [key]: state }));
		expect(result.ok).toBe(false);
		expect(result.message).toContain(
			`${key} is ${JSON.stringify(state)}, not 42501`,
		);
	});

	it("reports a rate that is not its roll's, though the roll and the seed agree", () => {
		const line = collectionRateLine();
		const previous = line["a_previous"];
		if (typeof previous !== "object") throw new Error("no a_previous");
		const result = assertCollectionRate(
			rateLineWith({ a_previous: { ...previous, rate: 99.9 } }),
		);
		expect(result.ok).toBe(false);
		expect(result.message).toContain(
			"a_previous (from roll_a_previous).rate: expected 100, got 99.9",
		);
		expect(result.message).toContain("EXPECTED_COLLECTION_RATE");
	});

	it("reports a roll and a rate that agree with each other but not with the seed", () => {
		const line = collectionRateLine();
		const roll = line["roll_a_current"];
		const current = line["a_current"];
		if (typeof roll !== "object" || typeof current !== "object") {
			throw new Error("no roll_a_current");
		}
		const moved = { ...current, collected: 1700, rate: 73.9 };
		const result = assertCollectionRate(
			rateLineWith({
				roll_a_current: { ...roll, collected: 1700 },
				a_current: moved,
				a_default: moved,
			}),
		);
		expect(result.ok).toBe(false);
		expect(result.message).toContain(
			"roll_a_current.collected: expected 1800, got 1700",
		);
		expect(result.message).toContain(
			"a_current.collected: expected 1800, got 1700",
		);
	});

	it("floors a negative due at 0 when it binds the rate to its roll", () => {
		const line = collectionRateLine();
		const roll = line["roll_b_current"];
		if (typeof roll !== "object") throw new Error("no roll_b_current");
		const result = assertCollectionRate(
			rateLineWith({
				roll_b_current: { ...roll, charged: -100, collected: 0 },
				b_current: {
					rate: 0,
					collected: 0,
					scheduled: 0,
					tracked_leases: 1,
					untracked_leases: 0,
				},
			}),
		);
		expect(result.ok).toBe(false);
		// The seed's figures differ; the binding to the printed roll holds.
		expect(result.message).toContain(
			"roll_b_current.charged: expected 500, got -100",
		);
		expect(result.message).not.toContain("b_current (from roll_b_current)");
	});

	it("reports a missing call", () => {
		const line: Record<string, unknown> = collectionRateLine();
		delete line["b_previous"];
		const result = assertCollectionRate(JSON.stringify(line));
		expect(result.ok).toBe(false);
		expect(result.message).toContain("b_previous: absent or not an object");
	});

	it.each([
		["", "empty collection-rate output: the fixture did not run"],
		["  \n", "empty collection-rate output: the fixture did not run"],
		["not json", "did not print a JSON object"],
		["[1, 2]", "did not print a JSON object"],
	])("refuses %j as a broken fixture", (raw, phrase) => {
		const result = assertCollectionRate(raw);
		expect(result.ok).toBe(false);
		expect(result.message).toContain(phrase);
	});

	it("names every key the fixture prints in its SQL", () => {
		const sql = readFileSync(
			join(process.cwd(), "scripts/migration-replay-collection-rate.sql"),
			"utf8",
		);
		for (const label of Object.keys(collectionRateLine())) {
			expect(sql, label).toContain(`'${label}'`);
		}
	});
});

/**
 * What `scripts/migration-replay-revenue-trends.sql` prints on 2026-12-20 on
 * a chain that carries _revenue_trends_calendar_months, written by hand in
 * Postgres's key order and numeric scales; the migration-replay job is the
 * first run that prints the fixture, on its own day, and the model below
 * builds that day's line.
 */
const REPLAYED_REVENUE_TRENDS_LINE =
	'{"today": "2026-12-20", "trends_a": [{"month": "2026-12", "revenue": 1850, "collections": 1000.00, "outstanding": 850.00}, {"month": "2026-11", "revenue": 850, "collections": 850.00, "outstanding": 0.00}, {"month": "2026-10", "revenue": 850, "collections": 0, "outstanding": 850}, {"month": "2026-09", "revenue": 1450, "collections": 0, "outstanding": 1450}, {"month": "2026-08", "revenue": 1400, "collections": 800.00, "outstanding": 600.00}, {"month": "2026-07", "revenue": 1400, "collections": 0, "outstanding": 1400}, {"month": "2026-06", "revenue": 1400, "collections": 0, "outstanding": 1400}, {"month": "2026-05", "revenue": 600, "collections": 0, "outstanding": 600}, {"month": "2026-04", "revenue": 600, "collections": 0, "outstanding": 600}, {"month": "2026-03", "revenue": 0, "collections": 0, "outstanding": 0}, {"month": "2026-02", "revenue": 0, "collections": 0, "outstanding": 0}, {"month": "2026-01", "revenue": 0, "collections": 0, "outstanding": 0}], "dashboard_6mo_a": [{"month": "2026-07", "value": 1400}, {"month": "2026-08", "value": 1400}, {"month": "2026-09", "value": 1450}, {"month": "2026-10", "value": 850}, {"month": "2026-11", "value": 850}, {"month": "2026-12", "value": 1850}], "guard_refuses_another_owner": true}';

/**
 * What the body before _revenue_trends_calendar_months (production's,
 * md5(prosrc) 3a5fbaaed0c390a20b5045aa92685ae0) prints on 2026-12-20: each
 * "month" the window from the 20th to the 19th, labelled by its start, the
 * leases overlapping it, terminated ones left out and the soft-deleted unit's
 * counted. LA (from Dec 1) lands in 2026-11, and LB (from Jan 1) and LH
 * (from Dec 31) in 2026-12; LF's 7 is in every row. The collections and the
 * Dashboard's series are the same.
 */
const PRODUCTION_REVENUE_TRENDS_LINE =
	'{"today": "2026-12-20", "trends_a": [{"month": "2026-12", "revenue": 2890, "collections": 1000.00, "outstanding": 1890.00}, {"month": "2026-11", "revenue": 1857, "collections": 850.00, "outstanding": 1007.00}, {"month": "2026-10", "revenue": 857, "collections": 0, "outstanding": 857}, {"month": "2026-09", "revenue": 857, "collections": 0, "outstanding": 857}, {"month": "2026-08", "revenue": 1657, "collections": 800.00, "outstanding": 857.00}, {"month": "2026-07", "revenue": 807, "collections": 0, "outstanding": 807}, {"month": "2026-06", "revenue": 807, "collections": 0, "outstanding": 807}, {"month": "2026-05", "revenue": 807, "collections": 0, "outstanding": 807}, {"month": "2026-04", "revenue": 7, "collections": 0, "outstanding": 7}, {"month": "2026-03", "revenue": 7, "collections": 0, "outstanding": 7}, {"month": "2026-02", "revenue": 7, "collections": 0, "outstanding": 7}, {"month": "2026-01", "revenue": 7, "collections": 0, "outstanding": 7}], "dashboard_6mo_a": [{"month": "2026-07", "value": 1400}, {"month": "2026-08", "value": 1400}, {"month": "2026-09", "value": 1450}, {"month": "2026-10", "value": 850}, {"month": "2026-11", "value": 850}, {"month": "2026-12", "value": 1850}], "guard_refuses_another_owner": true}';

interface RevenueTrendsLine {
	today: string;
	trends_a: Array<Record<string, unknown>>;
	dashboard_6mo_a: Array<Record<string, unknown>>;
	guard_refuses_another_owner: unknown;
}

function revenueTrendsLine(): RevenueTrendsLine {
	return JSON.parse(REPLAYED_REVENUE_TRENDS_LINE);
}

/** The line a correct stack prints on `today`, from the model. */
function builtRevenueTrendsLine(today: string): RevenueTrendsLine {
	const rows = expectedRevenueTrends(today);
	return {
		today,
		trends_a: rows.map((row) => ({ ...row })),
		dashboard_6mo_a: rows
			.slice(0, 6)
			.reverse()
			.map((row) => ({ month: row.month, value: row.revenue })),
		guard_refuses_another_owner: true,
	};
}

describe("assertRevenueTrends", () => {
	it("passes on the line a correct stack prints", () => {
		const result = assertRevenueTrends(`${REPLAYED_REVENUE_TRENDS_LINE}\n`);
		expect(result.message).toContain("get_revenue_trends_optimized returns");
		expect(result.ok).toBe(true);
	});

	it("models exactly the line written for 2026-12-20", () => {
		expect(builtRevenueTrendsLine("2026-12-20")).toEqual(revenueTrendsLine());
	});

	it.each([
		"2026-12-20",
		"2027-01-01",
		"2027-01-15",
		"2028-02-29",
		"2027-03-31",
	])("passes on the line a correct stack prints on %s", (today) => {
		const result = assertRevenueTrends(
			JSON.stringify(builtRevenueTrendsLine(today)),
		);
		expect(result.message).toContain("get_revenue_trends_optimized returns");
		expect(result.ok).toBe(true);
	});

	it("counts a lease from the month it starts in, never the month before", () => {
		// 2026-12-20: LA (from Dec 1) is December's, LB (from Jan 1) no month's.
		const december = expectedRevenueTrends("2026-12-20");
		expect(december[0]).toEqual({
			month: "2026-12",
			revenue: 1850,
			collections: 1000,
			outstanding: 850,
		});
		expect(december[1]?.month).toBe("2026-11");
		expect(december[1]?.revenue).toBe(850);
		// 2027-01-01, the 1st: the months are January back to February 2026.
		const first = expectedRevenueTrends("2027-01-01");
		expect(first.map((row) => row.month)).toEqual([
			"2027-01",
			"2026-12",
			"2026-11",
			"2026-10",
			"2026-09",
			"2026-08",
			"2026-07",
			"2026-06",
			"2026-05",
			"2026-04",
			"2026-03",
			"2026-02",
		]);
		expect(first[0]?.revenue).toBe(1000 + 850);
		expect(first[1]?.revenue).toBe(850);
	});

	it("counts the renewal once and the terminated lease in the months it ran", () => {
		const rows = expectedRevenueTrends("2027-01-15");
		// M-3 is October: LC ends on its 15th, LD runs from the 16th, so its
		// last day counts LD alone; LE ran until the 10th of November.
		expect(rows[3]).toMatchObject({ month: "2026-10", revenue: 850 + 600 });
		expect(rows[2]).toMatchObject({ month: "2026-11", revenue: 850 });
		expect(rows[4]).toMatchObject({ month: "2026-09", revenue: 800 + 600 });
		// A leap day: February 2028's last day is the 29th, today, so LH,
		// from that day, counts.
		const leap = expectedRevenueTrends("2028-02-29");
		expect(leap[0]).toMatchObject({ month: "2028-02", revenue: 1850 + 333 });
		expect(leap[4]).toMatchObject({ month: "2027-10", collections: 800 });
	});

	it("counts this month's leases on today, not on its last day", () => {
		// LH starts on the last day of T's month: not yet on the 29th or the
		// 30th of December, counted on the 31st.
		expect(expectedRevenueTrends("2026-12-29")[0]?.revenue).toBe(1850);
		expect(expectedRevenueTrends("2026-12-30")[0]?.revenue).toBe(1850);
		expect(expectedRevenueTrends("2026-12-31")[0]?.revenue).toBe(1850 + 333);
		// February 2027 has 28 days.
		expect(expectedRevenueTrends("2027-02-27")[0]?.revenue).toBe(1850);
		expect(expectedRevenueTrends("2027-02-28")[0]?.revenue).toBe(1850 + 333);
	});

	it("names production's body: a lease counted in the month before it starts", () => {
		const result = assertRevenueTrends(PRODUCTION_REVENUE_TRENDS_LINE);
		expect(result.ok).toBe(false);
		expect(result.message).toContain(
			"a lease counted in the month before it starts",
		);
		expect(result.message).toContain(
			"row for 2026-11 reads 1857, which takes in LA's 1000",
		);
	});

	it("reports the revenue shifted a month early", () => {
		const line = revenueTrendsLine();
		const revenues = line.trends_a.map((row) => row["revenue"]);
		line.trends_a.forEach((row, index) => {
			row["revenue"] = index === 0 ? 0 : revenues[index - 1];
		});
		const result = assertRevenueTrends(JSON.stringify(line));
		expect(result.ok).toBe(false);
		expect(result.message).toContain(
			"a lease counted in the month before it starts",
		);
	});

	it("reports one month off by the soft-deleted unit's 7", () => {
		const line = revenueTrendsLine();
		const march = line.trends_a[9];
		if (march === undefined) throw new Error("no 2026-03");
		march["revenue"] = 7;
		const result = assertRevenueTrends(JSON.stringify(line));
		expect(result.ok).toBe(false);
		expect(result.message).toContain("trends_a[9].revenue: expected 0, got 7");
		expect(result.message).toContain("expectedRevenueTrends");
	});

	it("reports a receipt on the wrong month", () => {
		const line = revenueTrendsLine();
		const november = line.trends_a[1];
		const october = line.trends_a[2];
		if (november === undefined || october === undefined) {
			throw new Error("no 2026-11 or 2026-10");
		}
		november["collections"] = 0;
		october["collections"] = 850;
		const result = assertRevenueTrends(JSON.stringify(line));
		expect(result.ok).toBe(false);
		expect(result.message).toContain(
			"trends_a[1].collections: expected 850, got 0",
		);
		expect(result.message).toContain(
			"trends_a[2].collections: expected 0, got 850",
		);
	});

	it("reports a Dashboard series that differs in one month", () => {
		const line = revenueTrendsLine();
		const september = line.dashboard_6mo_a[2];
		if (september === undefined) throw new Error("no 2026-09");
		september["value"] = 850;
		const result = assertRevenueTrends(JSON.stringify(line));
		expect(result.ok).toBe(false);
		expect(result.message).toContain(
			'dashboard_6mo_a "2026-09": the Dashboard reads 850, the trends 1450',
		);
	});

	it("aligns the Dashboard's series by month, oldest first", () => {
		const line = revenueTrendsLine();
		line.dashboard_6mo_a.reverse();
		const result = assertRevenueTrends(JSON.stringify(line));
		expect(result.ok).toBe(false);
		expect(result.message).toContain(
			'dashboard_6mo_a: expected the months ["2026-07","2026-08","2026-09","2026-10","2026-11","2026-12"]',
		);
	});

	it("reports months out of order", () => {
		const line = revenueTrendsLine();
		line.trends_a.reverse();
		const result = assertRevenueTrends(JSON.stringify(line));
		expect(result.ok).toBe(false);
		expect(result.message).toContain(
			'trends_a[0].month: expected "2026-12", got "2026-01"',
		);
	});

	it("reports a row too few", () => {
		const line = revenueTrendsLine();
		line.trends_a.pop();
		const result = assertRevenueTrends(JSON.stringify(line));
		expect(result.ok).toBe(false);
		expect(result.message).toContain("printed 11 rows, not 12 months");
	});

	it("names a guard that let owner A read owner B's months", () => {
		const result = assertRevenueTrends(
			JSON.stringify({
				...revenueTrendsLine(),
				guard_refuses_another_owner: false,
			}),
		);
		expect(result.ok).toBe(false);
		expect(result.message).toContain(
			"owner A was not refused owner B's months",
		);
	});

	it("reports a missing key", () => {
		const line: Record<string, unknown> = { ...revenueTrendsLine() };
		delete line["dashboard_6mo_a"];
		const result = assertRevenueTrends(JSON.stringify(line));
		expect(result.ok).toBe(false);
		expect(result.message).toContain(
			"dashboard_6mo_a: expected the Dashboard's six months, got undefined",
		);
	});

	it.each([
		["", "empty revenue-trends output: the fixture did not run"],
		["not json", "did not print a JSON object"],
		["[]", "did not print a JSON object"],
		[
			JSON.stringify({
				...JSON.parse(REPLAYED_REVENUE_TRENDS_LINE),
				today: "2026-02-30",
			}),
			"printed no calendar day as today",
		],
	])("refuses %j as a broken fixture", (raw, phrase) => {
		const result = assertRevenueTrends(raw);
		expect(result.ok).toBe(false);
		expect(result.message).toContain(phrase);
	});

	it("names every key the fixture prints in its SQL", () => {
		const sql = readFileSync(
			join(process.cwd(), "scripts/migration-replay-revenue-trends.sql"),
			"utf8",
		);
		for (const label of Object.keys(revenueTrendsLine())) {
			expect(sql, label).toContain(`'${label}'`);
		}
	});
});

/**
 * What `scripts/migration-replay-occupancy-trends.sql` prints on 2026-12-20
 * on a chain that carries _occupancy_trends_calendar_months. Not printed by a
 * replayed stack: the migration's body, dashboard_lease_position and the
 * Dashboard's two figures computed as get_dashboard_data_v2 computes them
 * (the tile over the counted units, the daily series the helper on each of
 * the last 30 days), run in PGlite (PostgreSQL 17.5) on the fixture's seed,
 * in Postgres's key order and scales. The migration-replay job is the first
 * run that prints the fixture, on its own day, and the model below builds
 * that day's line.
 */
const REPLAYED_OCCUPANCY_TRENDS_LINE =
	'{"today": "2026-12-20", "trends_a": [{"month": "2026-12", "total_units": 5, "occupancy_rate": 40.00, "occupied_units": 2}, {"month": "2026-11", "total_units": 5, "occupancy_rate": 60.00, "occupied_units": 3}, {"month": "2026-10", "total_units": 5, "occupancy_rate": 40.00, "occupied_units": 2}, {"month": "2026-09", "total_units": 5, "occupancy_rate": 40.00, "occupied_units": 2}, {"month": "2026-08", "total_units": 5, "occupancy_rate": 40.00, "occupied_units": 2}, {"month": "2026-07", "total_units": 5, "occupancy_rate": 40.00, "occupied_units": 2}, {"month": "2026-06", "total_units": 5, "occupancy_rate": 60.00, "occupied_units": 3}, {"month": "2026-05", "total_units": 5, "occupancy_rate": 60.00, "occupied_units": 3}, {"month": "2026-04", "total_units": 5, "occupancy_rate": 60.00, "occupied_units": 3}, {"month": "2026-03", "total_units": 5, "occupancy_rate": 40.00, "occupied_units": 2}, {"month": "2026-02", "total_units": 5, "occupancy_rate": 20.00, "occupied_units": 1}, {"month": "2026-01", "total_units": 5, "occupancy_rate": 20.00, "occupied_units": 1}], "dashboard_tile_a": 40.00, "position_months_a": [{"months_ago": 1, "occupancy_rate": 60.00}, {"months_ago": 2, "occupancy_rate": 40.00}, {"months_ago": 3, "occupancy_rate": 40.00}, {"months_ago": 4, "occupancy_rate": 40.00}, {"months_ago": 5, "occupancy_rate": 40.00}, {"months_ago": 6, "occupancy_rate": 60.00}, {"months_ago": 7, "occupancy_rate": 60.00}, {"months_ago": 8, "occupancy_rate": 60.00}, {"months_ago": 9, "occupancy_rate": 40.00}, {"months_ago": 10, "occupancy_rate": 20.00}, {"months_ago": 11, "occupancy_rate": 20.00}], "dashboard_occupancy_a": [{"date": "2026-11-21", "value": 60.00}, {"date": "2026-11-22", "value": 60.00}, {"date": "2026-11-23", "value": 60.00}, {"date": "2026-11-24", "value": 60.00}, {"date": "2026-11-25", "value": 60.00}, {"date": "2026-11-26", "value": 60.00}, {"date": "2026-11-27", "value": 60.00}, {"date": "2026-11-28", "value": 60.00}, {"date": "2026-11-29", "value": 60.00}, {"date": "2026-11-30", "value": 60.00}, {"date": "2026-12-01", "value": 80.00}, {"date": "2026-12-02", "value": 80.00}, {"date": "2026-12-03", "value": 80.00}, {"date": "2026-12-04", "value": 80.00}, {"date": "2026-12-05", "value": 80.00}, {"date": "2026-12-06", "value": 80.00}, {"date": "2026-12-07", "value": 80.00}, {"date": "2026-12-08", "value": 80.00}, {"date": "2026-12-09", "value": 80.00}, {"date": "2026-12-10", "value": 80.00}, {"date": "2026-12-11", "value": 80.00}, {"date": "2026-12-12", "value": 80.00}, {"date": "2026-12-13", "value": 80.00}, {"date": "2026-12-14", "value": 80.00}, {"date": "2026-12-15", "value": 80.00}, {"date": "2026-12-16", "value": 80.00}, {"date": "2026-12-17", "value": 80.00}, {"date": "2026-12-18", "value": 80.00}, {"date": "2026-12-19", "value": 80.00}, {"date": "2026-12-20", "value": 80.00}], "guard_refuses_another_owner": true}';

/**
 * The same seed under the body before _occupancy_trends_calendar_months
 * (production's, md5(prosrc) f7700f1e4c0dc67b3248aa18cd7f085a), run the same
 * way on 2026-12-20: each "month" the window from the 20th to the 19th,
 * labelled by its start, a unit occupied if a lease overlapped it. Each
 * lease that starts on a month's 1st lands in the month before as well: Q1
 * (OA, from Dec 1) in 2026-11, OB's Q2 (from Jun 1) in 2026-05, OD's Q3
 * (from Apr 1) in 2026-03 and OE's Q5 (from Mar 1) in 2026-02. The helper's
 * months, the tile and the Dashboard's days are the same.
 */
const PRODUCTION_OCCUPANCY_TRENDS_LINE =
	'{"today": "2026-12-20", "trends_a": [{"month": "2026-12", "total_units": 5, "occupancy_rate": 40.00, "occupied_units": 2}, {"month": "2026-11", "total_units": 5, "occupancy_rate": 80.00, "occupied_units": 4}, {"month": "2026-10", "total_units": 5, "occupancy_rate": 40.00, "occupied_units": 2}, {"month": "2026-09", "total_units": 5, "occupancy_rate": 40.00, "occupied_units": 2}, {"month": "2026-08", "total_units": 5, "occupancy_rate": 40.00, "occupied_units": 2}, {"month": "2026-07", "total_units": 5, "occupancy_rate": 40.00, "occupied_units": 2}, {"month": "2026-06", "total_units": 5, "occupancy_rate": 60.00, "occupied_units": 3}, {"month": "2026-05", "total_units": 5, "occupancy_rate": 80.00, "occupied_units": 4}, {"month": "2026-04", "total_units": 5, "occupancy_rate": 60.00, "occupied_units": 3}, {"month": "2026-03", "total_units": 5, "occupancy_rate": 60.00, "occupied_units": 3}, {"month": "2026-02", "total_units": 5, "occupancy_rate": 40.00, "occupied_units": 2}, {"month": "2026-01", "total_units": 5, "occupancy_rate": 20.00, "occupied_units": 1}], "dashboard_tile_a": 40.00, "position_months_a": [{"months_ago": 1, "occupancy_rate": 60.00}, {"months_ago": 2, "occupancy_rate": 40.00}, {"months_ago": 3, "occupancy_rate": 40.00}, {"months_ago": 4, "occupancy_rate": 40.00}, {"months_ago": 5, "occupancy_rate": 40.00}, {"months_ago": 6, "occupancy_rate": 60.00}, {"months_ago": 7, "occupancy_rate": 60.00}, {"months_ago": 8, "occupancy_rate": 60.00}, {"months_ago": 9, "occupancy_rate": 40.00}, {"months_ago": 10, "occupancy_rate": 20.00}, {"months_ago": 11, "occupancy_rate": 20.00}], "dashboard_occupancy_a": [{"date": "2026-11-21", "value": 60.00}, {"date": "2026-11-22", "value": 60.00}, {"date": "2026-11-23", "value": 60.00}, {"date": "2026-11-24", "value": 60.00}, {"date": "2026-11-25", "value": 60.00}, {"date": "2026-11-26", "value": 60.00}, {"date": "2026-11-27", "value": 60.00}, {"date": "2026-11-28", "value": 60.00}, {"date": "2026-11-29", "value": 60.00}, {"date": "2026-11-30", "value": 60.00}, {"date": "2026-12-01", "value": 80.00}, {"date": "2026-12-02", "value": 80.00}, {"date": "2026-12-03", "value": 80.00}, {"date": "2026-12-04", "value": 80.00}, {"date": "2026-12-05", "value": 80.00}, {"date": "2026-12-06", "value": 80.00}, {"date": "2026-12-07", "value": 80.00}, {"date": "2026-12-08", "value": 80.00}, {"date": "2026-12-09", "value": 80.00}, {"date": "2026-12-10", "value": 80.00}, {"date": "2026-12-11", "value": 80.00}, {"date": "2026-12-12", "value": 80.00}, {"date": "2026-12-13", "value": 80.00}, {"date": "2026-12-14", "value": 80.00}, {"date": "2026-12-15", "value": 80.00}, {"date": "2026-12-16", "value": 80.00}, {"date": "2026-12-17", "value": 80.00}, {"date": "2026-12-18", "value": 80.00}, {"date": "2026-12-19", "value": 80.00}, {"date": "2026-12-20", "value": 80.00}], "guard_refuses_another_owner": true}';

interface OccupancyTrendsLine {
	today: string;
	trends_a: Array<Record<string, unknown>>;
	dashboard_tile_a: unknown;
	position_months_a: Array<Record<string, unknown>>;
	dashboard_occupancy_a: Array<Record<string, unknown>>;
	guard_refuses_another_owner: unknown;
}

function occupancyTrendsLine(): OccupancyTrendsLine {
	return JSON.parse(REPLAYED_OCCUPANCY_TRENDS_LINE);
}

/** `ymd` moved by `days` days ('YYYY-MM-DD', UTC). */
function occupancyDay(ymd: string, days: number): string {
	const at = new Date(`${ymd}T00:00:00Z`);
	at.setUTCDate(at.getUTCDate() + days);
	return at.toISOString().slice(0, 10);
}

/** The last day of the month `monthsAgo` months before `today`'s. */
function occupancyMonthLastDay(today: string, monthsAgo: number): string {
	const [year, month] = today.split("-").map(Number);
	return new Date(Date.UTC(year ?? 0, (month ?? 1) - monthsAgo, 0))
		.toISOString()
		.slice(0, 10);
}

/** The line a correct stack prints on `today`, from the model. */
function builtOccupancyTrendsLine(today: string): OccupancyTrendsLine {
	const rows = expectedOccupancyTrends(today);
	return {
		today,
		trends_a: rows.map((row) => ({ ...row })),
		dashboard_tile_a: rows[0]?.occupancy_rate,
		position_months_a: Array.from({ length: 11 }, (_, at) => ({
			months_ago: at + 1,
			occupancy_rate: expectedOccupancyOn(
				today,
				occupancyMonthLastDay(today, at + 1),
			),
		})),
		dashboard_occupancy_a: Array.from({ length: 30 }, (_, at) => {
			const date = occupancyDay(today, at - 29);
			return { date, value: expectedOccupancyOn(today, date) };
		}),
		guard_refuses_another_owner: true,
	};
}

describe("assertOccupancyTrends", () => {
	it("passes on the line a correct stack prints", () => {
		const result = assertOccupancyTrends(`${REPLAYED_OCCUPANCY_TRENDS_LINE}\n`);
		expect(result.message).toContain("get_occupancy_trends_optimized returns");
		expect(result.message).toContain("on the 1 month-end day it shows");
		expect(result.ok).toBe(true);
	});

	it("models exactly the line written for 2026-12-20", () => {
		expect(builtOccupancyTrendsLine("2026-12-20")).toEqual(
			occupancyTrendsLine(),
		);
	});

	it.each([
		["2026-12-20", 1],
		["2026-12-01", 1],
		["2026-12-31", 0],
		["2027-01-01", 1],
		["2027-01-15", 1],
		["2027-03-01", 2],
		["2027-03-31", 0],
		["2028-02-29", 1],
		// A leap year: T-29 is February 1st, so February 29th alone.
		["2028-03-01", 1],
	])(
		"passes on the line a correct stack prints on %s (%i month ends shown)",
		(today, shown) => {
			const result = assertOccupancyTrends(
				JSON.stringify(builtOccupancyTrendsLine(today)),
			);
			expect(result.message).toContain(
				"get_occupancy_trends_optimized returns",
			);
			expect(result.message).toContain(
				`on the ${shown} month-end ${shown === 1 ? "day" : "days"} it shows`,
			);
			expect(result.ok).toBe(true);
		},
	);

	it("counts a unit from the month its lease starts in, never the month before", () => {
		// 2026-12-20: OA (Q1, from Dec 1) is no past month's; OH (Q6, from
		// Nov 20) is November's; OI (Q3, from Oct 31) is October's.
		const december = expectedOccupancyTrends("2026-12-20");
		expect(december[0]).toEqual({
			month: "2026-12",
			occupancy_rate: 40,
			total_units: 5,
			occupied_units: 2,
		});
		expect(december[1]).toMatchObject({ month: "2026-11", occupied_units: 3 });
		expect(december[2]).toMatchObject({ month: "2026-10", occupied_units: 2 });
		// 2027-01-01, the 1st: the months are January back to February 2026.
		const first = expectedOccupancyTrends("2027-01-01");
		expect(first.map((row) => row.month)).toEqual([
			"2027-01",
			"2026-12",
			"2026-11",
			"2026-10",
			"2026-09",
			"2026-08",
			"2026-07",
			"2026-06",
			"2026-05",
			"2026-04",
			"2026-03",
			"2026-02",
		]);
		expect(first[1]?.occupied_units).toBe(3);
	});

	it("counts each past month on its last day: a lease that ends before it is out", () => {
		const rows = expectedOccupancyTrends("2026-12-20");
		// September: OB (Q2) ends on the 15th, OC renews it from the 16th, so
		// Q2 counts once; OE (Q5, terminated on the 10th of October) counts.
		expect(rows[3]).toMatchObject({ month: "2026-09", occupied_units: 2 });
		// July: OD (Q3) ended on the 10th, so Q3 is out of July.
		expect(rows[5]).toMatchObject({ month: "2026-07", occupied_units: 2 });
		// May: OJ (Q6) ends on its last day, the 31st, and counts.
		expect(rows[7]).toMatchObject({ month: "2026-05", occupied_units: 3 });
		// The leap day: February 2028 ends on the 29th.
		expect(expectedOccupancyOn("2028-03-15", "2028-02-29")).toBe(
			expectedOccupancyTrends("2028-03-15")[1]?.occupancy_rate,
		);
	});

	it("names production's body: a unit counted in the month before its lease starts", () => {
		const result = assertOccupancyTrends(PRODUCTION_OCCUPANCY_TRENDS_LINE);
		expect(result.ok).toBe(false);
		expect(result.message).toContain(
			"a unit counted in the month before its lease starts",
		);
		expect(result.message).toContain(
			"row for 2026-11 counts 4 occupied units where 3 counted units have a lease running on its last day, so it takes in Q1",
		);
	});

	it("does not call it the month before when a soft-deleted unit's lease raises every month", () => {
		const line = occupancyTrendsLine();
		for (const row of line.trends_a.slice(1)) {
			row["occupied_units"] = Number(row["occupied_units"]) + 1;
		}
		const result = assertOccupancyTrends(JSON.stringify(line));
		expect(result.ok).toBe(false);
		expect(result.message).not.toContain("the month before its lease starts");
		expect(result.message).toContain(
			"trends_a[11].occupied_units: expected 1, got 2",
		);
	});

	it("reports the overlap rule on calendar months", () => {
		// October and July by overlap: Q5 (OE, to Oct 10) and Q3 (OD, to Jul
		// 10) were let for part of the month, not on its last day.
		const line = occupancyTrendsLine();
		const october = line.trends_a[2];
		const july = line.trends_a[5];
		if (october === undefined || july === undefined) {
			throw new Error("no 2026-10 or 2026-07");
		}
		october["occupied_units"] = 3;
		july["occupied_units"] = 3;
		const result = assertOccupancyTrends(JSON.stringify(line));
		expect(result.ok).toBe(false);
		expect(result.message).toContain(
			"trends_a[2].occupied_units: expected 2, got 3",
		);
		expect(result.message).toContain(
			"trends_a[5].occupied_units: expected 2, got 3",
		);
	});

	it("reports this month read from the leases, not the stored occupancy", () => {
		const line = occupancyTrendsLine();
		const december = line.trends_a[0];
		if (december === undefined) throw new Error("no 2026-12");
		december["occupied_units"] = 4;
		december["occupancy_rate"] = 80;
		const result = assertOccupancyTrends(JSON.stringify(line));
		expect(result.ok).toBe(false);
		expect(result.message).toContain(
			"trends_a[0].occupancy_rate: expected 40, got 80",
		);
		expect(result.message).toContain(
			"dashboard_tile_a: the Dashboard's occupancy tile reads 40 and the trends' this month 80",
		);
	});

	it("reports a helper month that disagrees with the trends", () => {
		const line = occupancyTrendsLine();
		const august = line.position_months_a[3];
		if (august === undefined) throw new Error("no 4 months ago");
		august["occupancy_rate"] = 60;
		const result = assertOccupancyTrends(JSON.stringify(line));
		expect(result.ok).toBe(false);
		expect(result.message).toContain(
			"occupancy 4 months ago: dashboard_lease_position on 2026-08-31 reads 60 (months_ago 4) and the trends 40",
		);
	});

	it("reports the helper's months out of order", () => {
		const line = occupancyTrendsLine();
		line.position_months_a.reverse();
		const result = assertOccupancyTrends(JSON.stringify(line));
		expect(result.ok).toBe(false);
		expect(result.message).toContain(
			"occupancy 1 month ago: dashboard_lease_position on 2026-11-30 reads 20 (months_ago 11) and the trends 60",
		);
	});

	it("reports the helper's months a month short", () => {
		const line = occupancyTrendsLine();
		line.position_months_a.pop();
		const result = assertOccupancyTrends(JSON.stringify(line));
		expect(result.ok).toBe(false);
		expect(result.message).toContain(
			"position_months_a: expected dashboard_lease_position on the last day of each of the 11 months before 2026-12, got [",
		);
	});

	it("reports a helper month labelled with another month", () => {
		// Two and three months ago both read 40.00: only the label differs.
		const line = occupancyTrendsLine();
		const [, second, third] = line.position_months_a;
		if (second === undefined || third === undefined) {
			throw new Error("no 2 or 3 months ago");
		}
		second["months_ago"] = 3;
		third["months_ago"] = 2;
		const result = assertOccupancyTrends(JSON.stringify(line));
		expect(result.ok).toBe(false);
		expect(result.message).toContain(
			"occupancy 2 months ago: dashboard_lease_position on 2026-10-31 reads 40 (months_ago 3) and the trends 40",
		);
	});

	it("reports a helper month and a trends month that both lack a rate", () => {
		const line = occupancyTrendsLine();
		const helper = line.position_months_a[0];
		const november = line.trends_a[1];
		if (helper === undefined || november === undefined) {
			throw new Error("no 1 month ago");
		}
		delete helper["occupancy_rate"];
		delete november["occupancy_rate"];
		const result = assertOccupancyTrends(JSON.stringify(line));
		expect(result.ok).toBe(false);
		expect(result.message).toContain(
			"occupancy 1 month ago: dashboard_lease_position on 2026-11-30 reads undefined (months_ago 1) and the trends undefined",
		);
	});

	it("reports the Dashboard's days a day short", () => {
		const line = occupancyTrendsLine();
		line.dashboard_occupancy_a.shift();
		const result = assertOccupancyTrends(JSON.stringify(line));
		expect(result.ok).toBe(false);
		expect(result.message).toContain(
			"dashboard_occupancy_a: expected the Dashboard's 30 days, got [",
		);
	});

	it("reports the Dashboard's day on a month's last day that differs", () => {
		const line = occupancyTrendsLine();
		const november30 = line.dashboard_occupancy_a.find(
			(day) => day["date"] === "2026-11-30",
		);
		if (november30 === undefined) throw new Error("no 2026-11-30");
		november30["value"] = 80;
		const result = assertOccupancyTrends(JSON.stringify(line));
		expect(result.ok).toBe(false);
		expect(result.message).toContain(
			"dashboard_occupancy_a 2026-11-30: the Dashboard reads 80, the trends' 2026-11 60",
		);
	});

	it("compares only the Dashboard's month-end days", () => {
		const line = occupancyTrendsLine();
		const december1 = line.dashboard_occupancy_a.find(
			(day) => day["date"] === "2026-12-01",
		);
		if (december1 === undefined) throw new Error("no 2026-12-01");
		december1["value"] = 0;
		expect(assertOccupancyTrends(JSON.stringify(line)).ok).toBe(true);
	});

	it.each([
		[
			"dashboard_occupancy_a",
			"dashboard_occupancy_a: expected the Dashboard's 30 days, got undefined",
		],
		[
			"position_months_a",
			"position_months_a: expected dashboard_lease_position on the last day of each of the 11 months before 2026-12, got undefined",
		],
		[
			"dashboard_tile_a",
			"dashboard_tile_a: the Dashboard's occupancy tile reads undefined and the trends' this month 40",
		],
	])("reports a missing %s", (key, phrase) => {
		const line: Record<string, unknown> = { ...occupancyTrendsLine() };
		delete line[key];
		const result = assertOccupancyTrends(JSON.stringify(line));
		expect(result.ok).toBe(false);
		expect(result.message).toContain(phrase);
	});

	it("reports a Dashboard day that is no calendar day", () => {
		const line = occupancyTrendsLine();
		const first = line.dashboard_occupancy_a[0];
		if (first === undefined) throw new Error("no first day");
		first["date"] = "2026-11-31";
		const result = assertOccupancyTrends(JSON.stringify(line));
		expect(result.ok).toBe(false);
		expect(result.message).toContain(
			"dashboard_occupancy_a: a day that is no calendar day",
		);
	});

	it("reports months out of order", () => {
		const line = occupancyTrendsLine();
		line.trends_a.reverse();
		const result = assertOccupancyTrends(JSON.stringify(line));
		expect(result.ok).toBe(false);
		expect(result.message).toContain(
			'trends_a[0].month: expected "2026-12", got "2026-01"',
		);
	});

	it("reports a row too few", () => {
		const line = occupancyTrendsLine();
		line.trends_a.pop();
		const result = assertOccupancyTrends(JSON.stringify(line));
		expect(result.ok).toBe(false);
		expect(result.message).toContain("printed 11 rows, not 12 months");
	});

	it("names a guard that let owner A read owner B's months", () => {
		const result = assertOccupancyTrends(
			JSON.stringify({
				...occupancyTrendsLine(),
				guard_refuses_another_owner: false,
			}),
		);
		expect(result.ok).toBe(false);
		expect(result.message).toContain(
			"owner A was not refused owner B's occupancy months",
		);
	});

	it.each([
		["", "empty occupancy-trends output: the fixture did not run"],
		["not json", "did not print a JSON object"],
		["[]", "did not print a JSON object"],
		[
			JSON.stringify({
				...JSON.parse(REPLAYED_OCCUPANCY_TRENDS_LINE),
				today: "2026-02-30",
			}),
			"printed no calendar day as today",
		],
	])("refuses %j as a broken fixture", (raw, phrase) => {
		const result = assertOccupancyTrends(raw);
		expect(result.ok).toBe(false);
		expect(result.message).toContain(phrase);
	});

	it("names every key the fixture prints in its SQL", () => {
		const sql = readFileSync(
			join(process.cwd(), "scripts/migration-replay-occupancy-trends.sql"),
			"utf8",
		);
		for (const label of Object.keys(occupancyTrendsLine())) {
			expect(sql, label).toContain(`'${label}'`);
		}
	});
});

describe("the assertions module's exports", () => {
	it("exports only what a script beside it imports", () => {
		const dir = join(process.cwd(), "scripts");
		const exported = [
			...readFileSync(
				join(dir, "migration-replay-assertions.ts"),
				"utf8",
			).matchAll(/^export (?:const|function|interface|type) (\w+)/gm),
		].map((match) => match[1] ?? "");
		const imported = new Set(
			readdirSync(dir)
				.filter((file) => file.endsWith(".ts"))
				.flatMap((file) => [
					// The path is this repository's own file, never input.
					// nosemgrep: AIK_ts_generic_path_traversal
					...readFileSync(join(dir, file), "utf8").matchAll(
						/import\s*\{([^}]*)\}\s*from\s*"\.\/migration-replay-assertions"/g,
					),
				])
				.flatMap((match) => (match[1] ?? "").split(","))
				.map((name) => name.trim().replace(/^type\s+/, ""))
				.filter((name) => name !== ""),
		);
		expect(exported.length).toBeGreaterThan(10);
		expect(exported.filter((name) => !imported.has(name))).toEqual([]);
	});
});
