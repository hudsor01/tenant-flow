/**
 * The migration-replay gate's assertions, as pure functions.
 *
 * They started as inline bash in `.github/workflows/migration-replay.yml`,
 * where nothing could exercise them -- and that cost a real defect on the day
 * the gate was written. The seeded-cast expectation was spelled `t`/`f`, because
 * `psql -tAc` prints a boolean that way for a COLUMN; the query concatenates the
 * boolean with `||`, and through `||` psql prints `true`/`false`. The gate would
 * have failed EVERY run while reporting that the synthetic users were
 * misconfigured. It was caught by running it against a live stack, not by
 * reading it, and nothing in the repo would have caught it again on the next
 * edit.
 *
 * Moving the comparisons here makes them ordinary tested code:
 * `migration-replay-assertions.test.ts` feeds each one correct input and every
 * wrong input that matters, that `t`/`f` regression included. The workflow keeps
 * the querying -- the part that genuinely needs a database -- and hands what it
 * read to `scripts/assert-migration-replay.ts`.
 *
 * Every function here is total: it takes the raw strings a shell captured,
 * refuses anything it cannot parse rather than comparing nonsense, and never
 * throws.
 */

import type { AssertionResult } from "./assertion-result";

/**
 * The state every suite requires of the synthetic cast, as the gate's query
 * renders it: `<email>|<is_admin>|<subscription_status>|<auth.identities count>`.
 *
 * `true`/`false`, NOT `t`/`f` -- see the file header. The identity count is
 * load-bearing: the seed.sql this replaced wrote auth rows with hand-rolled
 * crypt() and ZERO `auth.identities`, so its users could never have signed in.
 * Owner A must be `active` or the proxy's subscription gate sends every e2e run
 * to /pricing.
 *
 * The gate's query wraps `subscription_status` in `coalesce`, and that is not
 * cosmetic: it is nullable, and `||` with a NULL operand yields NULL, so psql
 * printed an empty line for the whole row and `normalizeRows` dropped it. A
 * single unset column therefore came back as "the three e2e users do not
 * exist". A `<null-status>` in a failure here is an unset column, not a missing
 * user. (`u.email` needs no coalesce -- the query's own `like` already excludes
 * a NULL email -- and `is_admin` is NOT NULL.)
 */
export const EXPECTED_SEEDED_CAST: readonly string[] = [
	"e2e-admin@tenantflow.app|true|active|1",
	"e2e-owner-a@tenantflow.app|false|active|1",
	"e2e-owner-b@tenantflow.app|false|active|1",
];

/** A count a shell captured from `wc -l` or `psql -tAc`, or null if unusable. */
function parseCount(raw: string): number | null {
	const trimmed = raw.trim();
	return /^\d+$/.test(trimmed) ? Number(trimmed) : null;
}

/**
 * Drop all whitespace, then all blank lines.
 *
 * Broader than the shell's `tr -d ' '` that this replaced -- tabs and carriage
 * returns go too, which is what makes it indifferent to how psql pads output.
 */
function normalizeRows(raw: string): string[] {
	return raw
		.split("\n")
		.map((line) => line.replace(/\s+/g, ""))
		.filter((line) => line !== "")
		.sort();
}

/**
 * Applied ledger rows must equal the number of migration files in the tree.
 *
 * Counted from the tree rather than hardcoded, so the assertion stays correct
 * as migrations are added.
 */
export function assertEveryMigrationApplied(
	expectedRaw: string,
	appliedRaw: string,
): AssertionResult {
	const expected = parseCount(expectedRaw);
	const applied = parseCount(appliedRaw);

	if (expected === null) {
		return {
			ok: false,
			message: `could not count the migration files: expected a number, read ${JSON.stringify(expectedRaw)}. The find/wc pipeline in the workflow is broken, so the gate cannot tell whether the replay was complete.`,
		};
	}
	// The workflow reads this with `psql -tAc` inside the stack's container. If
	// that returns nothing -- a renamed container, a database that never came
	// up -- the old inline comparison put "348" against "" and reported an
	// incomplete replay, blaming the migrations for a broken query.
	if (applied === null) {
		return {
			ok: false,
			message: `could not read the applied-migration count out of the database: expected a number, read ${JSON.stringify(appliedRaw)}. The psql query returned no count, so this is a broken query, NOT an incomplete replay. Check that the stack came up and that the container is still named \`supabase_db_tenant-flow\` before touching any migration.`,
		};
	}
	// Zero files cannot be a pass. A glob that stops matching (a renamed
	// directory, a changed extension) would otherwise make 0 == 0 and report
	// that the whole chain applies.
	if (expected === 0) {
		return {
			ok: false,
			message:
				"counted zero migration files, so there is nothing to prove. The gate would pass vacuously: fix the path it globs instead of accepting this.",
		};
	}
	if (expected !== applied) {
		return {
			ok: false,
			message: `migration replay is incomplete: ${applied} of ${expected} applied. A migration in this chain cannot run against an empty database -- usually because it depends on something that was done to production by hand and is described by no migration. Fix the migration, not this check.`,
		};
	}
	return {
		ok: true,
		message: `the full chain applies from empty (${applied} of ${expected})`,
	};
}

/**
 * No migration may call out to Stripe.
 *
 * `install_stripe_wrapper`'s step 4 runs `import foreign schema stripe from
 * server stripe_server`, which is a LIVE Stripe API call, and its step 2 creates
 * the server from a Vault secret that exists only on production. Both are
 * guarded on that secret. This asserts the guard held: the `wrappers` extension
 * SHOULD be installed (step 0 ran), while the server and the imported foreign
 * tables should NOT exist here.
 */
export function assertNoMigrationReachedTheNetwork(
	wrappersRaw: string,
	serverRaw: string,
	tablesRaw: string,
): AssertionResult {
	const wrappers = parseCount(wrappersRaw);
	const server = parseCount(serverRaw);
	const tables = parseCount(tablesRaw);

	if (wrappers === null || server === null || tables === null) {
		return {
			ok: false,
			message: `could not read the Stripe FDW state: expected three counts, read ${JSON.stringify([wrappersRaw, serverRaw, tablesRaw])}. The psql query or the \`tr\`/\`read\` split in the workflow is broken, so this cannot tell whether a migration called Stripe.`,
		};
	}
	if (wrappers !== 1) {
		return {
			ok: false,
			message:
				"the wrappers extension is absent, so install_stripe_wrapper did not run its step 0. Replay would have failed at that migration.",
		};
	}
	if (server !== 0 || tables !== 0) {
		return {
			ok: false,
			message: `a migration created stripe_server (${server}) or imported foreign tables (${tables}) in CI. That means it bound a Vault secret and called the Stripe API from a migration. The guard in install_stripe_wrapper has stopped holding.`,
		};
	}
	return {
		ok: true,
		message: "the Stripe FDW steps correctly skipped; no migration called out",
	};
}

/** One owner's figures as `get_billing_insights` returns them, in dollars. */
interface BillingInsightsFigures {
	readonly totalRevenue: number;
	readonly mrr: number;
	readonly churnRate: number;
	readonly tenantCount: number;
	readonly unpaidTotal: number;
	readonly unpaidCount: number;
	readonly lateFeeTotal: number;
	readonly collectedTotal: number;
	readonly creditBalanceTotal: number;
	readonly chargedTotal: number;
	readonly openingTotal: number;
	readonly rentChargedTotal: number;
	readonly lateFeeChargedTotal: number;
	readonly manualChargedTotal: number;
	readonly creditTotal: number;
}

/** The calls the fixture makes, one key each in its JSON line. */
type BillingInsightsCall =
	| "owner_a"
	| "owner_a_february"
	| "owner_a_as_of_march"
	| "owner_a_as_of_january"
	| "owner_b";

/**
 * What `scripts/migration-replay-billing-insights.sql` must print: one JSON
 * object, a key per call. The fixture's header lists the ledger it seeds; the
 * arithmetic for each figure is here. Owner A's leases are A1 and A2 (A3 is
 * inactive and counts for nothing: it would add 930 owed and 930 charged).
 *
 * owner_a, the whole ledger as it stands:
 *   unpaidTotal 1185.50. Lease A1's balance is 2585.50 of charges (300 opening
 *     + 1000 + 60 + 1000 + 75 + 250.50 + 1000 + 50 + 35 - 100 credit, then the
 *     three reversals, -1000, -50 and -35) less 1400.00 received (1000 + 400 +
 *     1000 + 75, then the reversals of the March receipt, -1000, and of the
 *     late-fee receipt, -75). Lease A2's is 1640 (1500 + 40, the 200 opening
 *     and its reversal, the 80 manual charge, its reversal and the reversal
 *     of that reversal, +80 - 80 + 80, and the 20 late fee the same way,
 *     +20 - 20 + 20) - 2040 = -400, floored to 0: summing it would give
 *     785.50. The two rows on A1 that carry owner B's id count for nobody
 *     (they would add 999 and take off 600).
 *   unpaidCount 4: on A1 the January manual charge, February's rent (400 of
 *     1000 paid), the February 6 late fee (its 75 receipt was reversed) and the
 *     February 28 manual charge. Not January's rent (paid), not the three
 *     reversed charges, not the opening balances or the credit (no paid state),
 *     nothing on A2 (paid, overpaid; its 80 manual charge and its 20 late fee
 *     have been reversed, so they are no invoices, though its balance counts
 *     the 100 the double reversals restored) and nothing on A3 (which would
 *     add 2).
 *   lateFeeTotal 115.00: 75 on A1 plus A2's 40, which was paid and still counts.
 *     Not the reversed 50 and 35, nor their reversal rows (counting the
 *     reversal rows instead gives 30), not A2's reversed 20, and not A3's 30.
 *   collectedTotal 3440.00: A1's 1400 and A2's 2040, every receipt and every
 *     reversal at its sign.
 *   creditBalanceTotal 400.00: A2's 2040 received less 1640 charged. A1 owes,
 *     so it adds nothing here. Summing only the charges that stand (no
 *     reversal, not reversed) would drop the restored 80 and 20 and give 500.
 *   chargedTotal 4225.50: A1's 2585.50 and A2's 1640.
 *   openingTotal 300.00: A1's 300, and A2's 200 with its reversal, -200.
 *   The partition: 3440 + 1185.50 - 400 = 4225.50.
 *   By type, the rest of chargedTotal: rentChargedTotal 3500.00 (A1's three
 *     1000s less the reversed March one, and A2's 1500), lateFeeChargedTotal
 *     135.00 (A1's 75 + 50 - 50 + 35 - 35, and A2's 40 + 20 - 20 + 20: here it
 *     parts from lateFeeTotal, which is 20 less, the reversed 20 not standing),
 *     manualChargedTotal 390.50 (A1's 60 + 250.50, A2's 80 - 80 + 80),
 *     creditTotal -100.00. With openingTotal they sum to chargedTotal:
 *     3500 + 135 + 390.50 - 100 + 300 = 4225.50.
 * owner_a_february, the period 2026-02-01 to 2026-02-28, as of February 28:
 *   the period's charges that stand that day are February's rent (on the start
 *   date), the February 6 late fee, the manual charge (on the end date) and the
 *   35.00 late fee dated February 15, whose reversal is dated the day the gate
 *   runs, after the end date: as of February 28 it stood. 1360.50 charged, 400
 *   received against them (the 75 against the late fee came on March 31), so
 *   960.50 owed, 4 outstanding, 75 + 35 = 110.00 of late fees, 400.00
 *   collected, no credit balance and no opening balance. A2 has no charge in
 *   the period, so its January overpayment is not netted in. Reading today's
 *   reversals instead of the ones on the ledger by February 28 would drop the
 *   35 (925.50, 3, 75.00). By type: 1000 rent, 110 of late fees, 250.50 of
 *   manual charges, no credit.
 * owner_a_as_of_march, the end date 2026-03-31 alone, an as-of date:
 *   the ledger as it stood at the end of March 31. A1 has every charge except
 *   the 35.00 late fee's reversal (dated the day the gate runs): 2620.50
 *   charged. It has every receipt up to and including March 31's 75 against
 *   the late fee, but neither reversal (both dated the day the gate runs):
 *   1000 + 400 + 1000 + 75 = 2475.00 received. So A1 owed 145.50; A2 is
 *   unchanged (-400). 145.50 unpaid, 4515.00 collected, 400.00 in credit,
 *   4260.50 charged, 300.00 opening; 4515 + 145.50 - 400 = 4260.50.
 *   Outstanding that day: the January manual charge, February's rent, the
 *   February 28 manual charge and the 35.00 late fee, 4 (the February 6 late
 *   fee was paid; the March rent and late fee were already reversed, their
 *   reversals dated March 1 and 6). Late fees 75 + 35 + 40 = 150.00. By type:
 *   3500 rent, 170 of late fees (A1's 75 + 50 - 50 + 35, the 35 still
 *   standing, and A2's 60), 390.50 manual, -100 credit:
 *   3500 + 170 + 390.50 - 100 + 300 = 4260.50.
 * owner_a_as_of_january, the end date 2026-01-31 alone, as the income
 *   statement and the cash flow ask for the day before February 1:
 *   A1 has its opening 300, January's rent and the 60 manual charge (1360
 *   charged) and January's 1000 received: it owes 360. A2 has all of its
 *   charges (every one is dated in January: 1640) and all of its receipts
 *   (2040): 400 in credit. 360.00 unpaid, 1 outstanding (the manual charge),
 *   40.00 of late fees (A2's), 3040.00 collected, 400.00 in credit, 3000.00
 *   charged, 300.00 opening; 3040 + 360 - 400 = 3000. By type: 2500 rent, 60
 *   of late fees (A2's 40, and its 20 restored), 140 manual (60, and A2's
 *   80), no credit: 2500 + 60 + 140 + 300 = 3000.
 *   So February 1 to March 31, the difference of the two as-of calls, is
 *   1000 rent, 110 of late fees, 250.50 manual and -100 of credit charged
 *   (1260.50 of revenue, every line the income statement shows), and
 *   4515 - 3040 = 1475.00 received (400 on February 5, 1000 on March 2 and 75
 *   on March 31: the cash flow's inflow).
 * owner_b: B1's 700 rent and 20 late fee, both unpaid, nothing received; none
 *   of owner A's rows, and not the two rows owner B's id was stamped on in
 *   owner A's lease.
 *
 * The other four keys are the function's unchanged point-in-time figures:
 * active scheduled rent (A: 1000 + 1500; B: 700), twelve times that, no
 * ended, terminated or expired lease, and one tenant per active lease. The
 * dates do not touch them.
 */
export const EXPECTED_BILLING_INSIGHTS: Readonly<
	Record<BillingInsightsCall, BillingInsightsFigures>
> = {
	owner_a: {
		totalRevenue: 30000,
		mrr: 2500,
		churnRate: 0,
		tenantCount: 2,
		unpaidTotal: 1185.5,
		unpaidCount: 4,
		lateFeeTotal: 115,
		collectedTotal: 3440,
		creditBalanceTotal: 400,
		chargedTotal: 4225.5,
		openingTotal: 300,
		rentChargedTotal: 3500,
		lateFeeChargedTotal: 135,
		manualChargedTotal: 390.5,
		creditTotal: -100,
	},
	owner_a_february: {
		totalRevenue: 30000,
		mrr: 2500,
		churnRate: 0,
		tenantCount: 2,
		unpaidTotal: 960.5,
		unpaidCount: 4,
		lateFeeTotal: 110,
		collectedTotal: 400,
		creditBalanceTotal: 0,
		chargedTotal: 1360.5,
		openingTotal: 0,
		rentChargedTotal: 1000,
		lateFeeChargedTotal: 110,
		manualChargedTotal: 250.5,
		creditTotal: 0,
	},
	owner_a_as_of_march: {
		totalRevenue: 30000,
		mrr: 2500,
		churnRate: 0,
		tenantCount: 2,
		unpaidTotal: 145.5,
		unpaidCount: 4,
		lateFeeTotal: 150,
		collectedTotal: 4515,
		creditBalanceTotal: 400,
		chargedTotal: 4260.5,
		openingTotal: 300,
		rentChargedTotal: 3500,
		lateFeeChargedTotal: 170,
		manualChargedTotal: 390.5,
		creditTotal: -100,
	},
	owner_a_as_of_january: {
		totalRevenue: 30000,
		mrr: 2500,
		churnRate: 0,
		tenantCount: 2,
		unpaidTotal: 360,
		unpaidCount: 1,
		lateFeeTotal: 40,
		collectedTotal: 3040,
		creditBalanceTotal: 400,
		chargedTotal: 3000,
		openingTotal: 300,
		rentChargedTotal: 2500,
		lateFeeChargedTotal: 60,
		manualChargedTotal: 140,
		creditTotal: 0,
	},
	owner_b: {
		totalRevenue: 8400,
		mrr: 700,
		churnRate: 0,
		tenantCount: 1,
		unpaidTotal: 720,
		unpaidCount: 2,
		lateFeeTotal: 20,
		collectedTotal: 0,
		creditBalanceTotal: 0,
		chargedTotal: 720,
		openingTotal: 0,
		rentChargedTotal: 700,
		lateFeeChargedTotal: 20,
		manualChargedTotal: 0,
		creditTotal: 0,
	},
};

/**
 * EXECUTE on the function, as the migration grants it: the owner's session and
 * the service role (export-report, generate-pdf), never anon. A PUBLIC grant
 * would show here as anon=true.
 */
const EXPECTED_BILLING_INSIGHTS_EXECUTE: Readonly<
	Record<"anon" | "authenticated" | "service_role", boolean>
> = { anon: false, authenticated: true, service_role: true };

/** A plain JSON object, or null for anything else (arrays included). */
function asJsonObject(value: unknown): Record<string, unknown> | null {
	if (value === null || typeof value !== "object" || Array.isArray(value)) {
		return null;
	}
	return Object.fromEntries(Object.entries(value));
}

/** `raw` as a JSON object, or null when it is not JSON or not an object. */
function parseJsonObject(raw: string): Record<string, unknown> | null {
	try {
		return asJsonObject(JSON.parse(raw));
	} catch {
		return null;
	}
}

/** Push a line for every key of `expected` that `actual` does not equal. */
function collectMismatches(
	label: string,
	actual: Record<string, unknown> | null,
	expected: Readonly<Record<string, number | boolean | string | null>>,
	mismatches: string[],
): void {
	if (actual === null) {
		mismatches.push(`${label}: absent or not an object`);
		return;
	}
	for (const [key, value] of Object.entries(expected)) {
		if (actual[key] !== value) {
			mismatches.push(
				`${label}.${key}: expected ${JSON.stringify(value)}, got ${JSON.stringify(actual[key])}`,
			);
		}
	}
}

/** A dollar figure as whole cents, or null when it is not a number. */
function cents(value: unknown): number | null {
	return typeof value === "number" ? Math.round(value * 100) : null;
}

/**
 * Push a line when a call's four balance-sheet figures do not partition the
 * ledger: collectedTotal + unpaidTotal - creditBalanceTotal must equal
 * chargedTotal. The balance sheet balances on that identity, so a break here is
 * an unbalanced sheet. Compared in whole cents, because a sum of 2-decimal
 * dollar figures is not exact in floating point. A figure that is absent or
 * not a number is left to collectMismatches, which already names it.
 */
function collectPartitionBreaks(
	label: string,
	actual: Record<string, unknown> | null,
	mismatches: string[],
): void {
	if (actual === null) return;
	const collected = cents(actual["collectedTotal"]);
	const unpaid = cents(actual["unpaidTotal"]);
	const credit = cents(actual["creditBalanceTotal"]);
	const charged = cents(actual["chargedTotal"]);
	if (
		collected === null ||
		unpaid === null ||
		credit === null ||
		charged === null
	) {
		return;
	}
	if (collected + unpaid - credit !== charged) {
		mismatches.push(
			`${label}: collectedTotal + unpaidTotal - creditBalanceTotal is ${(collected + unpaid - credit) / 100} but chargedTotal is ${charged / 100}. The four figures must partition the ledger, or the balance sheet built on them does not balance.`,
		);
	}
}

/**
 * Push a line when a call's by-type figures do not partition chargedTotal:
 * rentChargedTotal + lateFeeChargedTotal + manualChargedTotal + creditTotal +
 * openingTotal must equal chargedTotal. The income statement's revenue lines
 * are those four figures as of two dates, differenced, and the balance sheet's
 * Year-to-Date Income and Retained Earnings are chargedTotal less openingTotal
 * differenced over the same dates, so a break here is an income statement that
 * does not tie to the balance sheet. In whole cents, as above; an absent figure
 * is left to collectMismatches.
 */
function collectTypeSplitBreaks(
	label: string,
	actual: Record<string, unknown> | null,
	mismatches: string[],
): void {
	if (actual === null) return;
	const parts = [
		cents(actual["rentChargedTotal"]),
		cents(actual["lateFeeChargedTotal"]),
		cents(actual["manualChargedTotal"]),
		cents(actual["creditTotal"]),
		cents(actual["openingTotal"]),
	];
	const charged = cents(actual["chargedTotal"]);
	if (charged === null || parts.some((part) => part === null)) return;
	const sum = parts.reduce<number>((total, part) => total + (part ?? 0), 0);
	if (sum !== charged) {
		mismatches.push(
			`${label}: rentChargedTotal + lateFeeChargedTotal + manualChargedTotal + creditTotal + openingTotal is ${sum / 100} but chargedTotal is ${charged / 100}. The by-type figures must partition chargedTotal, or the income statement built on them does not tie to the balance sheet.`,
		);
	}
}

/**
 * `get_billing_insights` must compute the Payment Summary and the statements'
 * ledger figures from the rent ledger.
 *
 * From 20260528231201_repair_analytics_rpcs.sql until
 * 20261110123114_billing_insights_from_rent_ledger.sql it returned
 * `unpaidTotal`, `unpaidCount` and `lateFeeTotal` as the literal 0, so every
 * owner's Payment Summary cards and export rows read 0 while the ledger held the
 * real figures, and nothing in CI could see it: no job ran the function against
 * a ledger. `rls-security` runs against production and asserts only who may
 * call it. This checks the figures, the as-of date, the period, the partition
 * the balance sheet balances on, the by-type split the income statement ties
 * to it with, the owner scoping, the guard and the grants, against the
 * fixture's seeded ledger, in the stack this workflow replayed.
 */
export function assertBillingInsightsFromLedger(raw: string): AssertionResult {
	const trimmed = raw.trim();
	if (trimmed === "") {
		return {
			ok: false,
			message:
				"the billing-insights fixture printed nothing. psql ran scripts/migration-replay-billing-insights.sql without producing its one JSON line, so this is a broken fixture or query (an owner it looks up was not seeded?), NOT a wrong figure.",
		};
	}
	const parsed = parseJsonObject(trimmed);
	if (parsed === null) {
		return {
			ok: false,
			message: `the billing-insights fixture did not print a JSON object, read ${JSON.stringify(trimmed)}. The fixture's final select or the psql flags (-t -A -q) changed, so nothing here can compare a figure.`,
		};
	}

	// THE DEFECT THIS CHECK EXISTS FOR. All three ledger figures at 0 against a
	// ledger that owes money is the hard-coded body, not an arithmetic slip.
	const ownerA = asJsonObject(parsed["owner_a"]);
	if (
		ownerA !== null &&
		ownerA["unpaidTotal"] === 0 &&
		ownerA["unpaidCount"] === 0 &&
		ownerA["lateFeeTotal"] === 0
	) {
		return {
			ok: false,
			message:
				"get_billing_insights returned unpaidTotal, unpaidCount and lateFeeTotal as 0 for an owner whose seeded ledger owes 1185.50: that is the hard-coded body, not a ledger computation. The migration that computes them from rent_charges / rent_receipts did not apply, or a later one replaced it with a copy of an older body.",
		};
	}

	const mismatches: string[] = [];
	for (const [label, expected] of Object.entries(EXPECTED_BILLING_INSIGHTS)) {
		const actual = asJsonObject(parsed[label]);
		collectMismatches(label, actual, { ...expected }, mismatches);
		collectPartitionBreaks(label, actual, mismatches);
		collectTypeSplitBreaks(label, actual, mismatches);
	}
	collectMismatches(
		"execute",
		asJsonObject(parsed["execute"]),
		EXPECTED_BILLING_INSIGHTS_EXECUTE,
		mismatches,
	);
	if (parsed["guard_refuses_another_owner"] !== true) {
		mismatches.push(
			`guard_refuses_another_owner: expected true, got ${JSON.stringify(parsed["guard_refuses_another_owner"])}. Owner A asked for owner B's figures and was not refused with 'Access denied'.`,
		);
	}

	if (mismatches.length > 0) {
		return {
			ok: false,
			message: `get_billing_insights does not return the figures the seeded ledger implies. EXPECTED_BILLING_INSIGHTS in scripts/migration-replay-assertions.ts shows the arithmetic for each; fix the function (or, if the fixture changed, both files together), not this check.\n${mismatches.join("\n")}`,
		};
	}
	return {
		ok: true,
		message:
			"get_billing_insights computes the ledger figures (owner A 1185.50 unpaid, 4 outstanding, 115.00 late fees, 3440.00 collected, 400.00 in credit, 4225.50 charged, of it 3500.00 rent, 135.00 late fees, 390.50 manual, -100.00 credit; the February period 960.50, 4, 110.00; as of March 31 145.50 unpaid and 4515.00 collected; as of January 31 360.00 unpaid and 3040.00 collected; owner B 720.00, 2, 20.00), each call's figures partition the ledger and chargedTotal by type, it refuses another owner, and is executable by authenticated and service_role only",
	};
}

/** One row of `get_property_performance_analytics`, as the fixture prints it. */
interface PropertyPerformanceRow {
	readonly property_id: string;
	readonly property_name: string;
	readonly occupancy_rate: number;
	readonly total_revenue: number;
	readonly total_expenses: number;
	readonly net_income: number;
	readonly timeframe: string;
}

/** The calls the property-performance fixture makes, one key each. */
type PropertyPerformanceCall =
	| "owner_a_tax_2025"
	| "owner_a_30d"
	| "owner_a_default"
	| "owner_a_beta_2025"
	| "owner_a_limit_1"
	| "owner_b_tax_2025";

/** The tax-year window the fixture asks for, and the one the body must state. */
const TAX_2025_REQUEST = "2025-01-01..2025-12-31";
const TAX_2025_WINDOW = "2025-01-01/2025-12-31";

/** `ymd` moved by `days` calendar days, or null when `ymd` is no calendar day. */
function shiftYmd(ymd: string, days: number): string | null {
	const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd);
	if (!match) return null;
	const [year, month, day] = [match[1], match[2], match[3]].map(Number);
	if (year === undefined || month === undefined || day === undefined) {
		return null;
	}
	const at = (offset: number) =>
		new Date(Date.UTC(year, month - 1, day + offset))
			.toISOString()
			.slice(0, 10);
	// 2026-02-30 would roll over to March: it is no calendar day.
	return at(0) === ymd ? at(days) : null;
}

/**
 * What `scripts/migration-replay-property-performance.sql` must print for each
 * call, given the trailing window the day the gate runs implies. The fixture's
 * header lists the portfolio; the arithmetic is here.
 *
 * owner_a_tax_2025, 2025-01-01..2025-12-31, by name:
 *   Alpha Court: rent received 2750.50 = 1000 (Jan 1, the first day) + 1250.50
 *     (Dec 31, the last) + 500 (Jun 15; its reversal is dated the day the gate
 *     runs, after the year). Not the 1000 of Dec 31, 2024 or the 800 of Jan 1,
 *     2026 (an exclusive edge or no window adds or drops one), not the 600
 *     stamped with owner B's id, not the 444 on the soft-deleted lease.
 *     Expenses 200.25 (Mar 10), not the soft-deleted 15 or 2026's 50. Net
 *     2550.25. Occupancy 50.00: A1 occupied of A1 and A2 (A3 is inactive and
 *     out of the denominator).
 *   Beta House: 750.00 received, not the 222 stamped with owner A's id on
 *     owner B's lease (reading the receipt's owner alone would count it).
 *     Expenses 100.00 (Dec 31). Net 650.00. Occupancy 100.00.
 *   Delta Lot: no units, so 0 everywhere.
 *   Echo Barn, soft-deleted, spent 12.00 in the year (not the soft-deleted
 *     9.99) and received nothing: listed, 0.00 received, 12.00 spent, -12.00
 *     net, 0.00 occupied (H1 available).
 *   Gamma Flats, soft-deleted after the year, received 333.00 in it: listed,
 *     333.00 received, nothing spent, 333.00 net, 100.00 occupied (G1). A
 *     tax year's rent received is never dropped because the property was
 *     deleted later. (Its 33.00 of T-2 is in no trailing window: there a
 *     deleted property is not listed.)
 *   Foxtrot Mews, soft-deleted, has nothing in the year (its 44.00 was
 *     received in 2024, its 8.00 is soft-deleted, its 6.00 is 2026's): no row.
 *   Every row's timeframe is 2025-01-01/2025-12-31: the body before this one
 *     echoes the request, 2025-01-01..2025-12-31.
 * owner_a_30d and owner_a_default, the trailing 30 days [T-30, T]:
 *   Alpha Court: 300.00 (T-30) + 120.25 (T) - 500.00 (the reversal, posted T)
 *     = -79.75: the money handed back in the window. Not 999 (T-31), not 77
 *     (T+1, a receipt dated in the future), not the soft-deleted lease's 55.
 *     Expenses 40.00 (T-3), not the 66 dated T+10 (the body before this one
 *     had no upper bound and counted it). Net -119.75.
 *   Beta House: 200.00 (T-5), expenses 25.00 (T-30, the first day). Net
 *     175.00.
 *   Delta Lot: 0.
 * owner_a_beta_2025: p_property_id = Beta House: that one row.
 * owner_a_limit_1: p_limit 1: Alpha Court's row alone.
 * owner_b_tax_2025: Bravo Place, 700.00 received (not the 111 stamped with
 *   owner A's id), 10.00 of expenses, 690.00 net, 100.00 occupied; Cedar Row,
 *   400.00 + 100.00 - 100.00 (a reversal in the year) + 250.00 (on C2, a
 *   soft-deleted unit) = 650.00, not LC3's 90.00 (a soft-deleted lease) nor
 *   2024's 55.00, no expenses, 100.00 occupied (C1 of C1; C2 is out of the
 *   denominator); none of owner A's properties.
 */
export function expectedPropertyPerformance(
	trailingWindow: string,
): Readonly<
	Record<PropertyPerformanceCall, readonly PropertyPerformanceRow[]>
> {
	const row = (
		id: string,
		name: string,
		occupancy: number,
		revenue: number,
		expenses: number,
		net: number,
		timeframe: string,
	): PropertyPerformanceRow => ({
		property_id: id,
		property_name: name,
		occupancy_rate: occupancy,
		total_revenue: revenue,
		total_expenses: expenses,
		net_income: net,
		timeframe,
	});
	const ALPHA = "c1000000-0000-4000-8000-00000000a001";
	const BETA = "c1000000-0000-4000-8000-00000000a002";
	const DELTA = "c1000000-0000-4000-8000-00000000a003";
	const GAMMA = "c1000000-0000-4000-8000-00000000a004";
	const ECHO = "c1000000-0000-4000-8000-00000000a005";
	const BRAVO = "c1000000-0000-4000-8000-00000000b001";
	const CEDAR = "c1000000-0000-4000-8000-00000000b002";
	const alpha2025 = row(
		ALPHA,
		"Alpha Court",
		50,
		2750.5,
		200.25,
		2550.25,
		TAX_2025_WINDOW,
	);
	const beta2025 = row(BETA, "Beta House", 100, 750, 100, 650, TAX_2025_WINDOW);
	const trailing = [
		row(ALPHA, "Alpha Court", 50, -79.75, 40, -119.75, trailingWindow),
		row(BETA, "Beta House", 100, 200, 25, 175, trailingWindow),
		row(DELTA, "Delta Lot", 0, 0, 0, 0, trailingWindow),
	];
	return {
		owner_a_tax_2025: [
			alpha2025,
			beta2025,
			row(DELTA, "Delta Lot", 0, 0, 0, 0, TAX_2025_WINDOW),
			row(ECHO, "Echo Barn", 0, 0, 12, -12, TAX_2025_WINDOW),
			row(GAMMA, "Gamma Flats", 100, 333, 0, 333, TAX_2025_WINDOW),
		],
		owner_a_30d: trailing,
		owner_a_default: trailing,
		owner_a_beta_2025: [beta2025],
		owner_a_limit_1: [alpha2025],
		owner_b_tax_2025: [
			row(BRAVO, "Bravo Place", 100, 700, 10, 690, TAX_2025_WINDOW),
			row(CEDAR, "Cedar Row", 100, 650, 0, 650, TAX_2025_WINDOW),
		],
	};
}

/** The grants the migration keeps: the owner's session and the service role. */
const EXPECTED_PROPERTY_PERFORMANCE_EXECUTE: Readonly<
	Record<"anon" | "authenticated" | "service_role", boolean>
> = { anon: false, authenticated: true, service_role: true };

/** The two ledger helpers both functions read (20261110123114). */
const LEDGER_HELPERS = [
	"public.rent_ledger_leases(uuid)",
	"public.rent_ledger_receipts(uuid)",
] as const;

/**
 * A helper's EXECUTE. The functions that call it run as their caller since
 * _narrow_function_rights, so the caller needs it; the helper runs as the
 * caller too and shows only the caller's rows.
 */
const HELPER_EXECUTE: Readonly<
	Record<"anon" | "authenticated" | "service_role", boolean>
> = { anon: false, authenticated: true, service_role: true };

/**
 * Owner C's 101 properties, all listed with p_limit NULL ("Lot 101" sorts
 * last), and p_limit 5 still five.
 */
const EVERY_PROPERTY_LISTED: Readonly<Record<string, number | string>> = {
	owner_c_all_count: 101,
	owner_c_last_name: "Lot 101",
	owner_c_limit_5_count: 5,
};

/**
 * The keyset pages (20261208125834), as export-report and generate-pdf read
 * them: p_keyset with p_limit, then p_after_property_id set to each page's
 * last id until a page is empty. Owner C's 101 properties come once each, in
 * id order, and the same set as the default call: one a page (101 pages and
 * the empty one) and fifty a page (50, 50, 1 and the empty one). Owner A's
 * five tax-year rows (two soft-deleted properties with activity in 2025
 * among them) read with p_keyset, in one page and one a page, equal the
 * default call's, every column.
 */
const EXPECTED_KEYSET_PAGES: Readonly<
	Record<string, Readonly<Record<string, number | boolean>>>
> = {
	owner_c_keyset_1: {
		rows: 101,
		distinct: 101,
		calls: 102,
		largest_page: 1,
		last_page: 1,
		in_id_order: true,
		every_property_once: true,
	},
	owner_c_keyset_50: {
		rows: 101,
		distinct: 101,
		calls: 4,
		largest_page: 50,
		last_page: 1,
		in_id_order: true,
		every_property_once: true,
	},
	owner_a_keyset: {
		rows: 5,
		one_page_matches_default: true,
		one_a_page_matches_default: true,
	},
};

/** What a cursor without p_keyset must raise: invalid_parameter_value. */
const KEYSET_CURSOR_SQLSTATE = "22023";

/**
 * Each owner's 2025 rent received and expenses, to the cent, from the year-end
 * summary and from its table. Owner A: 2750.50 + 750.00 + 333.00 (Gamma
 * Flats, deleted after the year) received, 200.25 + 100.00 + 12.00 (Echo
 * Barn, deleted) spent. Owner B: 700.00 + 650.00, and 10.00.
 */
const YEAR_END_TIES_2025_CENTS: Readonly<
	Record<string, { readonly received: number; readonly expenses: number }>
> = {
	owner_a_tie: { received: 383_350, expenses: 31_225 },
	owner_b_tie: { received: 135_000, expenses: 1_000 },
};

/**
 * Push a line unless an owner's year-end summary and tax table tie: the
 * summary's rent received (collectedTotal as of 2025-12-31 less as of
 * 2024-12-31, get_billing_insights) must equal the table's total (the sum of
 * get_property_performance_analytics' total_revenue over 2025), and the
 * summary's expenses (get_expense_summary for the year) the table's, each the
 * figure YEAR_END_TIES_2025_CENTS states, in whole cents: across a reversal,
 * a soft-deleted unit, a soft-deleted lease and soft-deleted properties.
 */
function collectYearEndTie(
	label: string,
	value: unknown,
	problems: string[],
): void {
	const expected = YEAR_END_TIES_2025_CENTS[label];
	const tie = asJsonObject(value);
	const end = cents(tie?.["collected_2025_end"]);
	const start = cents(tie?.["collected_2024_end"]);
	const table = cents(tie?.["table_total"]);
	const spent = cents(tie?.["expense_total"]);
	const tableSpent = cents(tie?.["table_expenses"]);
	if (
		expected === undefined ||
		end === null ||
		start === null ||
		table === null ||
		spent === null ||
		tableSpent === null
	) {
		problems.push(
			`${label}: expected five numbers, got ${JSON.stringify(value)}`,
		);
		return;
	}
	if (end - start !== table || table !== expected.received) {
		problems.push(
			`${label}: the year-end summary reads ${(end - start) / 100} of 2025 rent received and its table ${table / 100}; both must be ${expected.received / 100}. The two functions must count the same receipts, a property deleted later included.`,
		);
	}
	if (spent !== tableSpent || tableSpent !== expected.expenses) {
		problems.push(
			`${label}: the year-end summary reads ${spent / 100} of 2025 expenses and its table ${tableSpent / 100}; both must be ${expected.expenses / 100}. The table must list every property that spent in the year, a deleted one included.`,
		);
	}
}

/** What a backwards range must raise: invalid_parameter_value. */
const BACKWARDS_RANGE_SQLSTATE = "22023";

/**
 * `get_property_performance_analytics` must report each property's rent
 * received from the rent ledger, over the window asked for, and say which.
 *
 * From 20260528231201_repair_analytics_rpcs.sql until
 * 20261110123116_property_performance_rent_received.sql it returned the
 * literal 0 as `total_revenue` (`0::bigint`, and `0::numeric` from
 * 20260708131721), so every property's revenue read $0 and its
 * net income was its expenses negated, on the analytics page, the property
 * page, the property export, the year-end report and its tax exports, while
 * the ledger held what each property received; and it could not be asked for a
 * tax year. No job could see it: none ran the function against a ledger. This
 * checks every column of every row for the tax year, the trailing window and
 * the default, the window's edges, reversals, the owner scoping, soft-deleted
 * leases and properties, p_property_id, p_limit, a refused range, the guard
 * and the grants, against the fixture's seeded portfolio; and, since
 * 20261208125834, the keyset pages (each property once, by id, with the
 * default call's figures) and the refused cursor without p_keyset.
 */
export function assertPropertyPerformanceRentReceived(
	raw: string,
): AssertionResult {
	const line = raw.trim();
	if (line === "") {
		return {
			ok: false,
			message:
				"the property-performance fixture printed nothing. psql ran scripts/migration-replay-property-performance.sql without producing its one JSON line, so this is a broken fixture or query (an owner it looks up was not seeded?), NOT a wrong figure.",
		};
	}
	const printed = parseJsonObject(line);
	if (printed === null) {
		return {
			ok: false,
			message: `the property-performance fixture did not print a JSON object, read ${JSON.stringify(line)}. The fixture's final select or the psql flags (-t -A -q) changed, so nothing here can compare a figure.`,
		};
	}
	const today = printed["today"];
	const trailingStart = typeof today === "string" ? shiftYmd(today, -30) : null;
	if (typeof today !== "string" || trailingStart === null) {
		return {
			ok: false,
			message: `the property-performance fixture printed no usable \`today\` (read ${JSON.stringify(today)}), so the trailing window it implies cannot be computed. The fixture's first insert changed; fix it, not this check.`,
		};
	}

	// THE DEFECT THIS CHECK EXISTS FOR. The body before this migration echoes
	// p_timeframe and returns 0 as every property's revenue.
	const taxRows = printed["owner_a_tax_2025"];
	if (
		Array.isArray(taxRows) &&
		taxRows.length > 0 &&
		taxRows.every((entry) => {
			const rowObject = asJsonObject(entry);
			return (
				rowObject !== null &&
				rowObject["total_revenue"] === 0 &&
				rowObject["timeframe"] === TAX_2025_REQUEST
			);
		})
	) {
		return {
			ok: false,
			message: `get_property_performance_analytics returned 0 as every property's revenue and echoed the window it was asked for (${TAX_2025_REQUEST}) for an owner whose seeded ledger received 3833.50 in 2025: that is the hard-coded body before 20261110123116, not a ledger computation. The migration that computes rent received did not apply, or a later one replaced it with a copy of an older body.`,
		};
	}

	const problems: string[] = [];
	const expected = expectedPropertyPerformance(`${trailingStart}/${today}`);
	for (const [label, rows] of Object.entries(expected)) {
		const actual = printed[label];
		if (!Array.isArray(actual)) {
			problems.push(`${label}: absent or not an array of rows`);
			continue;
		}
		if (actual.length !== rows.length) {
			problems.push(
				`${label}: expected ${rows.length} rows, got ${actual.length}: ${JSON.stringify(actual)}`,
			);
			continue;
		}
		for (const [index, row] of rows.entries()) {
			collectMismatches(
				`${label}[${index}]`,
				asJsonObject(actual[index]),
				{ ...row },
				problems,
			);
		}
	}
	collectMismatches(
		"execute",
		asJsonObject(printed["execute"]),
		EXPECTED_PROPERTY_PERFORMANCE_EXECUTE,
		problems,
	);
	const helpers = asJsonObject(printed["execute_ledger_helpers"]);
	for (const helper of LEDGER_HELPERS) {
		collectMismatches(
			`execute_ledger_helpers.${helper}`,
			asJsonObject(helpers?.[helper]),
			HELPER_EXECUTE,
			problems,
		);
	}
	for (const label of Object.keys(YEAR_END_TIES_2025_CENTS)) {
		collectYearEndTie(label, printed[label], problems);
	}
	for (const [key, value] of Object.entries(EVERY_PROPERTY_LISTED)) {
		if (printed[key] !== value) {
			problems.push(
				`${key}: expected ${JSON.stringify(value)}, got ${JSON.stringify(printed[key])}. With p_limit NULL every one of owner C's 101 properties must be listed (the body before returned 100), and p_limit 5 must still return 5.`,
			);
		}
	}
	for (const [label, page] of Object.entries(EXPECTED_KEYSET_PAGES)) {
		collectMismatches(label, asJsonObject(printed[label]), page, problems);
	}
	if (
		printed["keyset_cursor_without_keyset_sqlstate"] !== KEYSET_CURSOR_SQLSTATE
	) {
		problems.push(
			`keyset_cursor_without_keyset_sqlstate: expected ${JSON.stringify(KEYSET_CURSOR_SQLSTATE)}, got ${JSON.stringify(printed["keyset_cursor_without_keyset_sqlstate"])}. A p_after_property_id without p_keyset must be refused, never ignored (20261208125834).`,
		);
	}
	if (printed["backwards_range_sqlstate"] !== BACKWARDS_RANGE_SQLSTATE) {
		problems.push(
			`backwards_range_sqlstate: expected ${JSON.stringify(BACKWARDS_RANGE_SQLSTATE)}, got ${JSON.stringify(printed["backwards_range_sqlstate"])}. A range that starts after it ends (2025-12-31..2025-01-01) must be refused, not read as some other window.`,
		);
	}
	const guard = printed["guard_refuses_another_owner"];
	if (guard !== true) {
		problems.push(
			`guard_refuses_another_owner: expected true, got ${JSON.stringify(guard)}. Owner A asked for owner B's rows and was not refused with 'Access denied'.`,
		);
	}

	if (problems.length > 0) {
		return {
			ok: false,
			message: `get_property_performance_analytics does not return the rows the seeded portfolio implies. expectedPropertyPerformance in scripts/migration-replay-assertions.ts shows the arithmetic for each; fix the function (or, if the fixture changed, both files together), not this check.\n${problems.join("\n")}`,
		};
	}
	return {
		ok: true,
		message: `get_property_performance_analytics reports rent received (owner A in 2025: Alpha Court 2750.50 received, 200.25 spent, 2550.25 net; Beta House 750.00, 100.00, 650.00; Gamma Flats, deleted, 333.00; Echo Barn, deleted, 12.00 spent; tying to the year-end summary's 3833.50 and 312.25; over ${trailingStart}/${today}: Alpha Court -79.75, Beta House 200.00, no deleted property; owner B 700.00 and 650.00, tying to the year-end summary's 1350.00 and 10.00), lists all 101 of owner C's properties, pages them by id with p_keyset (each once, one or fifty a page) with owner A's figures unchanged, states each window, refuses a backwards range, a cursor without p_keyset and another owner, and is executable by authenticated and service_role only; so are the ledger helpers`,
	};
}

/** `ymd`'s calendar parts, or null when it is no calendar day. */
function ymdParts(ymd: string): [number, number, number] | null {
	return shiftYmd(ymd, 0) === null
		? null
		: [
				Number(ymd.slice(0, 4)),
				Number(ymd.slice(5, 7)),
				Number(ymd.slice(8, 10)),
			];
}

/** A UTC calendar day as 'YYYY-MM-DD'. */
function utcYmd(year: number, monthIndex: number, day: number): string {
	return new Date(Date.UTC(year, monthIndex, day)).toISOString().slice(0, 10);
}

/**
 * `ymd` a year earlier, as Postgres's `date - interval '1 year'` moves it: the
 * same month and day, February 29 becoming February 28.
 */
function yearBeforeYmd(ymd: string): string {
	const [year, month, day] = ymdParts(ymd) ?? [0, 1, 1];
	const lastDay = new Date(Date.UTC(year - 1, month, 0)).getUTCDate();
	return utcYmd(year - 1, month - 1, Math.min(day, lastDay));
}

/** The first day of the month `offset` months from `ymd`'s, as 'YYYY-MM-DD'. */
function monthStartYmd(ymd: string, offset: number): string {
	const [year, month] = ymdParts(ymd) ?? [0, 1, 1];
	return utcYmd(year, month - 1 + offset, 1);
}

/**
 * One of owner A's leases, as the fixture's header lists it: days from T, and
 * its monthly rent.
 */
interface OccupancyModelLease {
	readonly unit: string;
	readonly status: string;
	readonly start: number;
	readonly end: number;
	readonly rent: number;
}

/** Owner A's leases, L1..L15 (L7 is unused), in the fixture's order. */
const OWNER_A_LEASES: readonly OccupancyModelLease[] = [
	{ unit: "N1", status: "active", start: -400, end: 300, rent: 1000 },
	{ unit: "N2", status: "ended", start: -400, end: -10, rent: 800 },
	{ unit: "N3", status: "active", start: -5, end: 360, rent: 1200 },
	{ unit: "N4", status: "pending_signature", start: -60, end: 300, rent: 999 },
	{ unit: "N3", status: "terminated", start: -100, end: -1, rent: 555 },
	{ unit: "N4", status: "expired", start: -200, end: -20, rent: 600 },
	{ unit: "S1", status: "active", start: -400, end: 300, rent: 5000 },
	{ unit: "N2", status: "inactive", start: -400, end: 300, rent: 4444 },
	{ unit: "N3", status: "ended", start: -30, end: -29, rent: 300 },
	{ unit: "N2", status: "ended", start: -500, end: -30, rent: 50 },
	{ unit: "N1", status: "ended", start: -2, end: 0, rent: 250 },
	{ unit: "N2", status: "expired", start: 0, end: 0, rent: 20 },
	{ unit: "N5", status: "expired", start: -400, end: 0, rent: 7 },
	{ unit: "N4", status: "ended", start: -300, end: -250, rent: 450 },
];

/**
 * Owner A's counted units: N5 is soft-deleted and S1 is on a soft-deleted
 * property, so neither is in the denominator and no lease on them counts.
 */
const OWNER_A_COUNTED_UNITS: ReadonlySet<string> = new Set([
	"N1",
	"N2",
	"N3",
	"N4",
]);

/**
 * The statuses of a lease that ran, whatever it is now: Terminate ends a lease
 * early as 'terminated', and it ran until then.
 */
const RUNNING_STATUSES: ReadonlySet<string> = new Set([
	"active",
	"ended",
	"expired",
	"terminated",
]);

/**
 * Owner A's leases that ran on any day of `from`..`to` (both 'YYYY-MM-DD',
 * inclusive) by the one rule the series and the helper share: on a counted
 * unit, in a status of a lease that ran, and overlapping those days.
 */
function ownerARunningLeases(
	today: string,
	from: string,
	to: string,
): readonly OccupancyModelLease[] {
	return OWNER_A_LEASES.filter((lease) => {
		const start = shiftYmd(today, lease.start) ?? "";
		const end = shiftYmd(today, lease.end) ?? "";
		return (
			OWNER_A_COUNTED_UNITS.has(lease.unit) &&
			RUNNING_STATUSES.has(lease.status) &&
			start <= to &&
			end >= from
		);
	});
}

/**
 * Owner A's occupancy over `from`..`to`: the counted units with a running
 * lease (ownerARunningLeases), over the counted units, in percent to two
 * decimals.
 */
function ownerAOccupancy(today: string, from: string, to: string): number {
	const occupied = new Set(
		ownerARunningLeases(today, from, to).map((lease) => lease.unit),
	);
	return (
		Math.round((occupied.size / OWNER_A_COUNTED_UNITS.size) * 10_000) / 100
	);
}

/** Owner A's scheduled rent on `day`: the rent of the leases running then. */
function ownerARent(today: string, day: string): number {
	return ownerARunningLeases(today, day, day).reduce(
		(total, lease) => total + lease.rent,
		0,
	);
}

/**
 * The first and last day of the occupancy series' month `monthsAgo` months
 * before T's: a calendar month (_occupancy_trends_calendar_months), whose
 * last day is the day a past month is counted on.
 */
export function occupancySeriesMonth(
	today: string,
	monthsAgo: number,
): [string, string] {
	return [
		monthStartYmd(today, -monthsAgo),
		shiftYmd(monthStartYmd(today, 1 - monthsAgo), -1) ?? "",
	];
}

/** Whole days from `from` to `to`, both 'YYYY-MM-DD'. */
function daysBetween(from: string, to: string): number {
	return (
		(Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) /
		86_400_000
	);
}

/** The calls the owner-figures fixture makes, and what each must return. */
interface OwnerFiguresExpectation {
	/** Flat figures: `<call>.<path>` (dots into nested objects) -> value. */
	readonly figures: Readonly<Record<string, number | string | null>>;
	/** Arrays compared element by element, every key of every element. */
	readonly series: Readonly<
		Record<
			string,
			readonly Readonly<Record<string, number | boolean | string | null>>[]
		>
	>;
	/** Objects whose keys must be exactly these (no literal left behind). */
	readonly keys: Readonly<Record<string, readonly string[]>>;
}

/**
 * What `scripts/migration-replay-owner-figures.sql` must print, given the day
 * the gate runs (T, `today`; M0 the first of its month). The fixture's header
 * lists what it seeds; the arithmetic is here.
 *
 * Dashboard trends, owner A (both functions, and the helper): on T the
 *   running leases are L1, L3, L12 (ends on T) and L13 (starts on T), on N1,
 *   N2 and N3, 3 of the 4 counted units (N5 is inactive; S1 is on the
 *   inactive South House), 75.00%, and 1000 + 1200 + 250 + 20 = 2470 of
 *   scheduled rent; on T-30 L1, L2 (ended T-10), L5 (terminated, ended
 *   T-1), L6 (expired T-20), L10 (starts on T-30) and L11 (ends on T-30), on
 *   all 4, 100.00%, and 1000 + 800 + 555 + 600 + 300 + 50 = 3305. Not L4
 *   (pending), L8 (its property is inactive), L9 (soft-deleted). So
 *   occupancyChange 75 - 100 = -25.00 points and growth
 *   (2470 - 3305) / 3305 = -25.26%. The body before compares only leases
 *   active TODAY on T-30 (L1 alone: +25.00 and, in integer division, +100%)
 *   and get_dashboard_stats returns 0 and 0. In get_dashboard_data_v2 the
 *   occupancy trend reads the same 75 and 100 and the revenue trend 2470 and
 *   3305. Both windows are T-30/T. With nothing at all (NOBODY) the helper
 *   reads 0 and 0. L14 runs on both days but on N5, soft-deleted: never
 *   counted (the helper before counted it, 4 of 4 today and 5 of 4 then).
 *   Tenants (get_dashboard_data_v2's active_tenants, by the helper's rule):
 *   Ann, Bea, Cy and Di today (L1, L3, L12, L13: two on N1), Ann, Bea and
 *   Di 30 days ago (L1, L2, L5, L6, L10, L11: Ann on N1 and N3, Di on N3 and
 *   N4): 4 against 3, +33.33%, never the units (3 and 4). The body before
 *   compared today's active leases (L1, L3: 2) with the leases still active
 *   today that ran then (L1: 1), +100%. Every trend states T-30/T as its
 *   window, and its percentChange is the change over the earlier figure
 *   (occupancy -25.00, revenue -25.26).
 * The occupancy series, owner A (get_occupancy_trends_optimized, calendar
 *   months since _occupancy_trends_calendar_months): this month is the
 *   stored occupancy, N1 and N3 of the 4 counted units, 50.00; each past
 *   month the counted units with a lease running on the month's last day
 *   (ownerAOccupancy over that one day). The fixture reads the helper on
 *   that same day, the Dashboard's rule, so the two agree on every past
 *   month. The body before 20261110123126 counted L14 on N5 in every past
 *   month: 5 of 4 in the latest.
 * The dashboard's series, owner A (get_dashboard_data_v2's time_series,
 *   20261110123118): each of the last 30 days, T-29 .. T, is the rule on that
 *   day (ownerAOccupancy over the one day, and ownerARent), the last of them
 *   the trends' current figures, 75.00 and 2470; each of the six calendar
 *   months to M0's is the scheduled rent on its last day, T for M0's (2470).
 *   The body before counted only the leases active today on every day (L1
 *   alone, 25.00 and 1000, until L3 starts on T-5) and summed every active
 *   lease that overlapped each month.
 * Owner B: LB1 started T-3, so 100.00% today and none 30 days ago: +100.00
 *   points, and growth NULL (nothing was scheduled then), never 0. The
 *   occupancy, revenue and tenant trends have no earlier figure (no lease or
 *   tenant 30 days ago): percentChange NULL, never 0.
 * Open maintenance (get_dashboard_data_v2, 20261110123118): one count, the
 *   requests not completed or cancelled, in `stats.maintenance.open`, the
 *   open_maintenance trend's current figure and each property's
 *   open_maintenance. Owner A: R3, R5 (in progress) and R8, 3 (status 'open'
 *   alone is 2), all on North Court. Owner B: RB1 (open, created today) and
 *   RB2 (on hold, created T-40), 2 (status 'open' alone is 1, and 'open' or
 *   'in_progress' 1), on West Place, against 1 thirty days ago (RB2): +1,
 *   +100.00%. The body before put 2 and 1 in `stats.maintenance.open` and
 *   3 and 1 in the property rows beside trends of 3 and 2. Owner C:
 *   1 of 3 units, 33.33 points (two decimals), and growth NULL.
 * Expenses, owner B: 2025-03-01..2025-06-30 is 100 + 50 = 150.00 (not the
 *   soft-deleted 25 or 2025-07-01's 999) against 2024-03-01..2024-06-30's
 *   80 + 40 = 120.00 (not 2024-02-29's 7 or 2024-07-01's 9): +25.00%.
 *   2024-02-29 alone is 7.00 against 2023-02-28, which has none: NULL. As the
 *   soft-deleted 30 of 2024-04-10 is not in the prior total either. As the
 *   balance sheet asks ('-infinity'..2025-06-30) every expense up to it,
 *   286.00, has no year before it: NULL change and NULL prior period; nor
 *   has 2025-03-01..'infinity', 100 + 50 + 999 = 1149.00. Every expense of
 *   owner B's is on a request and names no category, so the derive trigger
 *   (_expenses_any_property_cost) files it under repairs: each call's one
 *   category, repairs, holds all of its total.
 * Expenses, owner C, the year to date (no dates): January 1 of T's year's
 *   300, 12, 3, 2.50, 20 and 30, and T's 20, 387.50, not T+5's 66 (the body
 *   before had no end), against January 1 of the year before .. T a year
 *   earlier, 200 + 40 = 240.00: +61.46%. By category slug (_expense_readers
 *   groups by expenses.category, largest first; the vendor no longer decides
 *   it): repairs 357.50 (92.26%), every expense the trigger derived from
 *   request RC1, whatever its vendor (a named one, "Other", empty, NULL,
 *   spaces), and supplies 30.00 (7.74%), the one RC1 expense the fixture
 *   files under supplies itself.
 * Maintenance, owner A: total_cost 200 + 50.50 + 100 + 10 + 30 + 400 =
 *   790.50 (not the soft-deleted 15, nor T+40's 77 or T+1's 5, dated in the
 *   future), on
 *   4 requests (R1, R2, R3, R5): average 197.625, 197.63. By vendor, largest
 *   first: Roof Co 400.00 on 1, Plumber 260.50 on 2 (R1, R2), Heat Co 100.00
 *   on 1, and no vendor (NULL, R3's empty vendor) 30.00 on 1. Monthly, M0-11..M0: M0-2
 *   250.50, M0-1 110.00, M0 30.00, the rest 0 (R5's 400 is M0-12). Trends:
 *   completed in M0-2 R1, in M0-1 R7 (at its first instant) and in M0 R2 (at
 *   its first instant, so not in M0-1); R6 has no completed_at and R8 was
 *   reopened. Open at each month's end: R5 throughout, R8 from M0-4 (open
 *   now, so open throughout), R3 from M0-3, R7 at the ends of M0-3 and M0-2
 *   (completed at the instant M0-2 ends, which is not before it), and R2 at
 *   the end of M0-1 (likewise): 1 a month to M0-5, then 2, 4, 4, 4, 3. Never
 *   R4 (cancelled), R6 (completed, no completed_at) or R1 (completed in the
 *   month it was opened). Resolution: M0-2 R1's 48 h 20 min, 48.33; M0-1
 *   R7's hours (M0-3 + 2 days 10:00 to M0-1); M0 R2's (M0-1 10:00 to M0). With nothing at all (NOBODY, as the service role reads
 *   it): 0 spent, 0 requests with costs, no average (NULL), no vendor, and
 *   12 empty months.
 * Financial overview, owner A: total_revenue is the active leases'
 *   scheduled rent times twelve, (1000 + 1200 + 5000) x 12 = 86400 (unchanged:
 *   it counts L8, on the inactive property). M0-2mo .. M0-1mo+5d holds
 *   200 + 50.50 + 100 + 10 = 360.50 of expenses; from M0 with no end, 30.00,
 *   not T+40's 77 or T+1's 5 (dated in the future). The body before had no
 *   end and counted every expense on owner A's properties: 30 + 77 + 5 =
 *   112.00 (107.00 on a month's last day, which has no T+1 row). net_income
 *   is the difference. Only those three keys
 *   remain in `overview`, beside `lease_profitability`.
 * Lease profitability (get_financial_overview, 20261110123124), largest net
 *   first. Owner A, M0-2mo .. M0-1mo+5d: L8 on South House (soft-deleted
 *   property: listed, and says so) 5000.00 received; L1 2000.00 received
 *   (M0-2mo+2d, M0-1mo+2d) less 360.50 of N1's expenses (R1 200 + 50.50,
 *   R2 100 + 10; not the soft-deleted 15), each on a day L1 ran and L12 did
 *   not, 1639.50; L2 800.00. Not L9's 4444.00 (a soft-deleted lease). From
 *   M0 to T: L1's 1000.00 of M0, and R3's 30.00 of M0 on the lease that ran
 *   on N1 that day and started later: L12 (T-2 .. T) when T-2 is on or
 *   before M0, so L1 1000.00 and L12 -30.00; else L1 alone, 970.00. Owner B,
 *   2025: LB2 700.00 less 100.00 (2025-03-01), 600.00; LB3 640.00 (the
 *   100.00 and its reversal net) less 50.00 (2025-06-30, a day LB2 and LB3
 *   both ran: the later-starting LB3's alone; LB9, later still, is
 *   soft-deleted), 590.00. The 999.00 of
 *   2025-07-01 is no lease's (both had ended), nor are 2024's (none had
 *   begun). Not LB1 (nothing in 2025).
 *   2025-03-01 .. 2025-06-30: LB3 -50.00, LB2 -100.00, nothing received.
 *   Owner A, T+199 .. T+201: nothing (no expense is dated then). An expense
 *   on request RX, which carries owner C's id on owner A's N1, cannot be
 *   written at all since _expenses_any_property_cost: its derive trigger
 *   refuses an expense on another account's property (the expenses fixture's
 *   cross-owner-property-insert proves it).
 */
const PENDING_AT_MONTH_END: readonly number[] = [
	1, 1, 1, 1, 1, 1, 1, 2, 4, 4, 4, 3,
];

export function expectedOwnerFigures(today: string): OwnerFiguresExpectation {
	const window = `${shiftYmd(today, -30)}/${today}`;
	const months = Array.from({ length: 12 }, (_, at) =>
		monthStartYmd(today, at - 11).slice(0, 7),
	);
	const cost: Record<number, number> = { 9: 250.5, 10: 110, 11: 30 };
	// R7 from M0-3mo + 2 days 10:00 to M0-1mo 00:00; R2 from M0-1mo 10:00 to
	// M0 00:00. Each is a whole number of hours.
	const r7Hours =
		daysBetween(monthStartYmd(today, -3), monthStartYmd(today, -1)) * 24 - 58;
	const r2Hours =
		daysBetween(monthStartYmd(today, -1), monthStartYmd(today, 0)) * 24 - 10;
	const completed: Record<number, number> = { 9: 1, 10: 1, 11: 1 };
	const resolution: Record<number, number> = {
		9: 48.33,
		10: r7Hours,
		11: r2Hours,
	};
	const trend = {
		units: { occupancyChange: -25, occupancyChangeWindow: window },
		revenue: { growth: -25.26, growthWindow: window },
	};
	const flatten = (
		prefix: string,
		object: Record<string, Record<string, number | string | null>>,
	) =>
		Object.fromEntries(
			Object.entries(object).flatMap(([group, values]) =>
				Object.entries(values).map(([key, value]) => [
					`${prefix}.${group}.${key}`,
					value,
				]),
			),
		);
	const ownerB = {
		units: { occupancyChange: 100, occupancyChangeWindow: window },
		revenue: { growth: null, growthWindow: window },
	};
	const ownerC = {
		units: { occupancyChange: 33.33, occupancyChangeWindow: window },
		revenue: { growth: null, growthWindow: window },
	};
	const fromNothing = (current: number) => ({
		current,
		previous: 0,
		change: current,
		percentChange: null,
		window,
	});
	const seriesRows = Array.from({ length: 12 }, (_, monthsAgo) => {
		const [from, lastDay] = occupancySeriesMonth(today, monthsAgo);
		const occupancy =
			monthsAgo === 0 ? 50 : ownerAOccupancy(today, lastDay, lastDay);
		return {
			month: from.slice(0, 7),
			occupancy_rate: occupancy,
			total_units: 4,
			occupied_units: (occupancy / 100) * 4,
		};
	});
	const lease = (
		id: string,
		property: string,
		deleted: boolean,
		unit: string,
		tenant: string,
		received: number,
		expenses: number,
	) => ({
		lease_id: id,
		property_name: property,
		property_deleted: deleted,
		unit_number: unit,
		tenant_name: tenant,
		rent_received: received,
		expenses,
		net: Math.round((received - expenses) * 100) / 100,
	});
	const L1 = "d4000000-0000-4000-8000-0000000000a1";
	const lb2 = (received: number, expenses: number) =>
		lease(
			"d4000000-0000-4000-8000-0000000000b2",
			"West Place",
			false,
			"W1",
			"Flo West",
			received,
			expenses,
		);
	const lb3 = (received: number, expenses: number) =>
		lease(
			"d4000000-0000-4000-8000-0000000000b3",
			"West Place",
			false,
			"W1",
			"Hal West",
			received,
			expenses,
		);
	const l12RanOnM0 = (shiftYmd(today, -2) ?? "") <= monthStartYmd(today, 0);
	// The dashboard's series: the last 30 days, and the six calendar months to
	// M0's on their last day (T for M0's), by the helper's rule.
	const seriesDays = Array.from(
		{ length: 30 },
		(_, at) => shiftYmd(today, at - 29) ?? "",
	);
	const monthlyRent = Array.from({ length: 6 }, (_, at) => {
		const lastDay = shiftYmd(monthStartYmd(today, at - 4), -1) ?? "";
		const day = lastDay < today ? lastDay : today;
		return {
			month: monthStartYmd(today, at - 5).slice(0, 7),
			value: ownerARent(today, day),
		};
	});
	const helperMonths = Array.from({ length: 11 }, (_, at) => {
		const [, lastDay] = occupancySeriesMonth(today, at + 1);
		return {
			months_ago: at + 1,
			occupancy_rate: ownerAOccupancy(today, lastDay, lastDay),
		};
	});
	return {
		figures: {
			...flatten("dashboard_stats_a", trend),
			...flatten("dashboard_v2_a", {
				...trend,
				trend_occupancy: {
					current: 75,
					previous: 100,
					change: -25,
					percentChange: -25,
					window,
				},
				trend_revenue: {
					current: 2470,
					previous: 3305,
					change: -835,
					percentChange: -25.26,
					window,
				},
				trend_tenants: {
					current: 4,
					previous: 3,
					change: 1,
					percentChange: 33.33,
					window,
				},
				// Calendar-stable: the requests open today. 30 days ago depends on
				// where T falls against R2's and R7's month boundaries.
				trend_maintenance: { current: 3, window },
			}),
			...flatten("dashboard_stats_b", ownerB),
			...flatten("dashboard_v2_b", {
				...ownerB,
				trend_occupancy: fromNothing(100),
				trend_revenue: fromNothing(700),
				trend_tenants: fromNothing(1),
				trend_maintenance: {
					current: 2,
					previous: 1,
					change: 1,
					percentChange: 100,
					window,
				},
			}),
			...flatten("dashboard_stats_c", ownerC),
			...flatten("dashboard_v2_c", ownerC),
			"position_a_today.occupancy_rate": 75,
			"position_a_today.scheduled_rent": 2470,
			"position_a_today.tenant_count": 4,
			"position_a_then.occupancy_rate": 100,
			"position_a_then.scheduled_rent": 3305,
			"position_a_then.tenant_count": 3,
			"dashboard_v2_a.maintenance_open": 3,
			"dashboard_stats_a.maintenance_open": 3,
			"dashboard_v2_a.property_open_maintenance.North Court": 3,
			"dashboard_v2_b.maintenance_open": 2,
			"dashboard_stats_b.maintenance_open": 2,
			"dashboard_v2_b.property_open_maintenance.West Place": 2,
			"position_nobody.occupancy_rate": 0,
			"position_nobody.scheduled_rent": 0,
			"position_nobody.tenant_count": 0,
			"expenses_b_spring_2025.total_amount": 150,
			"expenses_b_spring_2025.year_over_year_change": 25,
			"expenses_b_spring_2025.year_over_year_prior_period":
				"2024-03-01/2024-06-30",
			"expenses_b_leap_day.total_amount": 7,
			"expenses_b_leap_day.year_over_year_change": null,
			"expenses_b_leap_day.year_over_year_prior_period":
				"2023-02-28/2023-02-28",
			"expenses_b_unbounded.total_amount": 286,
			"expenses_b_unbounded.year_over_year_change": null,
			"expenses_b_unbounded.year_over_year_prior_period": null,
			"expenses_b_open_ended.total_amount": 1149,
			"expenses_b_open_ended.year_over_year_change": null,
			"expenses_b_open_ended.year_over_year_prior_period": null,
			"expenses_c_year_to_date.total_amount": 387.5,
			"expenses_c_year_to_date.year_over_year_change": 61.46,
			"expenses_c_year_to_date.year_over_year_prior_period": `${Number(today.slice(0, 4)) - 1}-01-01/${yearBeforeYmd(today)}`,
			"maintenance_a.total_cost": 790.5,
			"maintenance_a.costed_requests": 4,
			"maintenance_a.average_cost": 197.63,
			"maintenance_nobody.total_cost": 0,
			"maintenance_nobody.costed_requests": 0,
			"maintenance_nobody.average_cost": null,
			"overview_a_window.overview.total_revenue": 86400,
			"overview_a_window.overview.total_expenses": 360.5,
			"overview_a_window.overview.net_income": 86039.5,
			"overview_a_open_end.overview.total_revenue": 86400,
			"overview_a_open_end.overview.total_expenses": 30,
			"overview_a_open_end.overview.net_income": 86370,
			"overview_a_window.lease_profitability.window": `${monthStartYmd(today, -2)}/${shiftYmd(monthStartYmd(today, -1), 5)}`,
			"overview_a_open_end.lease_profitability.window": `${monthStartYmd(today, 0)}/${today}`,
			"overview_b_2025.lease_profitability.window": "2025-01-01/2025-12-31",
			"overview_a_future.lease_profitability.window": `${shiftYmd(today, 199)}/${shiftYmd(today, 201)}`,
			"overview_b_spring_2025.lease_profitability.window":
				"2025-03-01/2025-06-30",
		},
		series: {
			"overview_a_window.lease_profitability.leases": [
				lease(
					"d4000000-0000-4000-8000-0000000000a8",
					"South House",
					true,
					"S1",
					"Ed South",
					5000,
					0,
				),
				lease(L1, "North Court", false, "N1", "Ann North", 2000, 360.5),
				lease(
					"d4000000-0000-4000-8000-0000000000a2",
					"North Court",
					false,
					"N2",
					"Bea North",
					800,
					0,
				),
			],
			"overview_a_open_end.lease_profitability.leases": l12RanOnM0
				? [
						lease(L1, "North Court", false, "N1", "Ann North", 1000, 0),
						lease(
							"d4000000-0000-4000-8000-00000000a012",
							"North Court",
							false,
							"N1",
							"Bea North",
							0,
							30,
						),
					]
				: [lease(L1, "North Court", false, "N1", "Ann North", 1000, 30)],
			"overview_b_2025.lease_profitability.leases": [
				lb2(700, 100),
				lb3(640, 50),
			],
			"overview_a_future.lease_profitability.leases": [],
			"overview_b_spring_2025.lease_profitability.leases": [
				lb3(0, 50),
				lb2(0, 100),
			],
			occupancy_series_a: seriesRows,
			position_a_months: helperMonths,
			"dashboard_v2_a.time_series.occupancy_rate": seriesDays.map((date) => ({
				date,
				value: ownerAOccupancy(today, date, date),
			})),
			"dashboard_v2_a.time_series.monthly_revenue": seriesDays.map((date) => ({
				date,
				value: ownerARent(today, date),
			})),
			"dashboard_v2_a.time_series.monthly_revenue_6mo": monthlyRent,
			"expenses_b_spring_2025.categories": [
				{ category: "repairs", amount: 150, percentage: 100 },
			],
			"expenses_b_open_ended.categories": [
				{ category: "repairs", amount: 1149, percentage: 100 },
			],
			"expenses_c_year_to_date.categories": [
				{ category: "repairs", amount: 357.5, percentage: 92.26 },
				{ category: "supplies", amount: 30, percentage: 7.74 },
			],
			"maintenance_a.vendor_performance": [
				{ vendor_name: "Roof Co", total_spend: 400, jobs: 1 },
				{ vendor_name: "Plumber", total_spend: 260.5, jobs: 2 },
				{ vendor_name: "Heat Co", total_spend: 100, jobs: 1 },
				{ vendor_name: null, total_spend: 30, jobs: 1 },
			],
			"maintenance_a.monthly_cost": months.map((month, at) => ({
				month,
				cost: cost[at] ?? 0,
			})),
			"maintenance_a.trendsOverTime": months.map((month, at) => ({
				month,
				completed: completed[at] ?? 0,
				pending: PENDING_AT_MONTH_END[at] ?? 0,
				avg_resolution_hours: resolution[at] ?? null,
			})),
			"maintenance_nobody.vendor_performance": [],
			"maintenance_nobody.monthly_cost": months.map((month) => ({
				month,
				cost: 0,
			})),
			"maintenance_nobody.trendsOverTime": months.map((month) => ({
				month,
				completed: 0,
				pending: 0,
				avg_resolution_hours: null,
			})),
		},
		keys: {
			overview_a_window: ["lease_profitability", "overview"],
			"overview_a_window.lease_profitability": ["leases", "window"],
			"overview_a_window.overview": [
				"net_income",
				"total_expenses",
				"total_revenue",
			],
		},
	};
}

/** The seven functions' EXECUTE grants: the owner's session and the service role. */
const EXPECTED_OWNER_FIGURES_EXECUTE: Readonly<
	Record<
		string,
		Readonly<Record<"anon" | "authenticated" | "service_role", boolean>>
	>
> = {
	"public.dashboard_lease_position(uuid,date)": HELPER_EXECUTE,
	"public.get_dashboard_stats(uuid,date)": {
		anon: false,
		authenticated: true,
		service_role: true,
	},
	"public.get_dashboard_data_v2(uuid,date)": {
		anon: false,
		authenticated: true,
		service_role: true,
	},
	"public.get_expense_summary(uuid,date,date,date)": {
		anon: false,
		authenticated: true,
		service_role: true,
	},
	"public.get_maintenance_analytics(uuid,date)": {
		anon: false,
		authenticated: true,
		service_role: true,
	},
	"public.get_financial_overview(uuid,date,date,date)": {
		anon: false,
		authenticated: true,
		service_role: true,
	},
	"public.get_occupancy_trends_optimized(uuid,integer,date)": {
		anon: false,
		authenticated: true,
		service_role: true,
	},
};

/** The functions whose guard the fixture tries, owner A asking for owner B. */
const OWNER_FIGURES_GUARDED = [
	"get_dashboard_stats",
	"get_dashboard_data_v2",
	"get_expense_summary",
	"get_maintenance_analytics",
	"get_financial_overview",
	"get_occupancy_trends_optimized",
] as const;

/** The value at a dotted path, or undefined when any step is not an object. */
function atPath(root: Record<string, unknown>, path: string): unknown {
	let at: unknown = root;
	for (const step of path.split(".")) {
		const object = asJsonObject(at);
		if (object === null) return undefined;
		at = object[step];
	}
	return at;
}

/** Whether `object` has `key` of its own (a JSON null counts; absence not). */
function hasKey(object: unknown, key: string): boolean {
	const record = asJsonObject(object);
	return record !== null && Object.hasOwn(record, key);
}

/**
 * The bodies before 20261110123118..20261110123124 and 20261110123126 (and
 * the bodies this PR had before part N extended them), named by what only they
 * return. One line per such marker, so a body left behind is named, never read
 * as an arithmetic slip; a function can be named twice, as production's
 * get_dashboard_stats and get_dashboard_data_v2 are (each returns two
 * markers, and migration-replay-assertions.test.ts requires both lines).
 */
function oldBodyDiagnoses(printed: Record<string, unknown>): string[] {
	const found: string[] = [];
	const stats = atPath(printed, "dashboard_stats_a.units");
	if (
		atPath(printed, "dashboard_stats_a.units.occupancyChange") === 0 &&
		atPath(printed, "dashboard_stats_a.revenue.growth") === 0 &&
		!hasKey(stats, "occupancyChangeWindow")
	) {
		found.push(
			"get_dashboard_stats returned occupancyChange and growth as the literal 0 with no window for an owner whose occupancy fell from 100.00% to 75.00%: that is the body before 20261110123118.",
		);
	}
	if (
		asJsonObject(atPath(printed, "dashboard_v2_a.units")) !== null &&
		!hasKey(atPath(printed, "dashboard_v2_a.units"), "occupancyChangeWindow")
	) {
		found.push(
			"get_dashboard_data_v2 returned no occupancyChangeWindow: that is the body before 20261110123118, which compares today's leases with only the leases still active today.",
		);
	}
	const trendOccupancy = atPath(printed, "dashboard_v2_a.trend_occupancy");
	// Production's body is named above; this is the body this PR had before.
	if (
		hasKey(atPath(printed, "dashboard_v2_a.units"), "occupancyChangeWindow") &&
		asJsonObject(trendOccupancy) !== null &&
		!hasKey(trendOccupancy, "window")
	) {
		found.push(
			"get_dashboard_data_v2's trends state no window: that is a body before 20261110123118 as this PR leaves it, whose percentChange is 0 with no earlier figure and whose active_tenants compares only the leases still active today.",
		);
	}
	const series = atPath(printed, "occupancy_series_a");
	if (
		Array.isArray(series) &&
		series.some((entry) => {
			const month = asJsonObject(entry);
			return (
				typeof month?.["occupied_units"] === "number" &&
				typeof month["total_units"] === "number" &&
				month["occupied_units"] > month["total_units"]
			);
		})
	) {
		found.push(
			"get_occupancy_trends_optimized counted more occupied units than units in a month: a lease on a soft-deleted unit counted outside the denominator. That is the body before 20261110123126.",
		);
	}
	const ytd = atPath(printed, "expenses_c_year_to_date");
	// A missing call is no old body: its change reads undefined, not null.
	if (
		atPath(printed, "expenses_c_year_to_date.year_over_year_change") === null &&
		!hasKey(ytd, "year_over_year_prior_period")
	) {
		found.push(
			"get_expense_summary returned year_over_year_change as the literal null with no prior period, for an owner who spent 240.00 a year earlier: that is the body before 20261110123120.",
		);
	}
	const maintenance = atPath(printed, "maintenance_a");
	if (
		atPath(printed, "maintenance_a.total_cost") === 0 &&
		!hasKey(maintenance, "costed_requests")
	) {
		found.push(
			"get_maintenance_analytics returned total_cost as the literal 0 with no costed_requests, for an owner with 790.50 of maintenance expenses: that is the body before 20261110123122.",
		);
	}
	if (
		atPath(printed, "dashboard_v2_a.maintenance_open") === 2 &&
		atPath(printed, "dashboard_v2_a.trend_maintenance.current") === 3
	) {
		found.push(
			"get_dashboard_data_v2 counted only status 'open' in stats.maintenance.open beside a trend of every request not completed or cancelled: that is the body before 20261110123118 as part Q extends it.",
		);
	}
	if (
		atPath(printed, "dashboard_stats_a.maintenance_open") === 2 &&
		atPath(printed, "dashboard_v2_a.trend_maintenance.current") === 3
	) {
		found.push(
			"get_dashboard_stats counted only status 'open' in maintenance.open where get_dashboard_data_v2 counts every request not completed or cancelled: that is the body before 20261110123118 as part R extends it.",
		);
	}
	const overview = atPath(printed, "overview_a_window");
	if (
		asJsonObject(overview) !== null &&
		!hasKey(
			atPath(printed, "overview_a_window.overview"),
			"accounts_receivable",
		) &&
		!hasKey(overview, "lease_profitability")
	) {
		found.push(
			"get_financial_overview returned no lease_profitability: that is a body before 20261110123124 as this PR leaves it, which reports no lease's rent received or expenses.",
		);
	}
	if (
		hasKey(atPath(printed, "overview_a_window.overview"), "accounts_receivable")
	) {
		found.push(
			"get_financial_overview still returns accounts_receivable (and the other literals no caller reads): that is the body before 20261110123124.",
		);
	}
	return found;
}

/**
 * The owner-figure functions must compute the figures they returned as literals, from
 * one definition, and say over which days.
 *
 * Before 20261110123118..20261110123124, get_dashboard_stats returned
 * occupancyChange and growth as 0 and get_dashboard_data_v2 computed them,
 * and drew its 30-day and 6-month series, from only the leases still active
 * today; get_expense_summary returned year_over_year_change as null;
 * get_maintenance_analytics returned every cost as 0 or [];
 * get_financial_overview returned accounts receivable and payable as 0 and
 * trends as null, and reported no lease's profitability;
 * get_occupancy_trends_optimized, until 20261110123126, counted a lease on a
 * soft-deleted unit outside its denominator. No job ran any of them against
 * data. This checks every computed figure, the windows and markers the app
 * keys its "unavailable" states on, that the two dashboard functions agree
 * with each other and with their helper, every point of the dashboard's
 * series, the period ends, the soft-deleted rows, the owner scoping, the
 * guards and the grants, against the fixture's portfolio.
 */
export function assertOwnerFiguresComputed(raw: string): AssertionResult {
	const text = raw.trim();
	if (text === "") {
		return {
			ok: false,
			message:
				"the owner-figures fixture printed nothing. psql ran scripts/migration-replay-owner-figures.sql without producing its one JSON line, so this is a broken fixture or query (an owner it looks up was not seeded?), NOT a wrong figure.",
		};
	}
	const parsedFigures = parseJsonObject(text);
	if (parsedFigures === null) {
		return {
			ok: false,
			message: `the owner-figures fixture did not print a JSON object, read ${JSON.stringify(text)}. The fixture's final select or the psql flags (-t -A -q) changed, so nothing here can compare a figure.`,
		};
	}
	const today = parsedFigures["today"];
	if (typeof today !== "string" || shiftYmd(today, 0) === null) {
		return {
			ok: false,
			message: `the owner-figures fixture printed no usable \`today\` (read ${JSON.stringify(today)}), so the windows and months it implies cannot be computed. The fixture's first insert changed; fix it, not this check.`,
		};
	}

	// THE DEFECT THIS CHECK EXISTS FOR, per function.
	const diagnoses = oldBodyDiagnoses(parsedFigures);
	if (diagnoses.length > 0) {
		return {
			ok: false,
			message: `the owner-figures fixture reached a body that returns a literal, not a figure. The migration that computes it did not apply, or a later one replaced it with a copy of an older body.\n${diagnoses.join("\n")}`,
		};
	}

	const failures: string[] = [];
	const expected = expectedOwnerFigures(today);
	for (const [path, value] of Object.entries(expected.figures)) {
		const dot = path.lastIndexOf(".");
		const parent = atPath(parsedFigures, path.slice(0, dot));
		const key = path.slice(dot + 1);
		if (!hasKey(parent, key)) {
			failures.push(`${path}: expected ${JSON.stringify(value)}, absent`);
			continue;
		}
		const actual = atPath(parsedFigures, path);
		if (actual !== value) {
			failures.push(
				`${path}: expected ${JSON.stringify(value)}, got ${JSON.stringify(actual)}`,
			);
		}
	}
	for (const [path, rows] of Object.entries(expected.series)) {
		const actual = atPath(parsedFigures, path);
		if (!Array.isArray(actual) || actual.length !== rows.length) {
			failures.push(
				`${path}: expected ${rows.length} rows, got ${JSON.stringify(actual)}`,
			);
			continue;
		}
		for (const [index, expectedRow] of rows.entries()) {
			collectMismatches(
				`${path}[${index}]`,
				asJsonObject(actual[index]),
				{ ...expectedRow },
				failures,
			);
		}
	}
	for (const [path, keys] of Object.entries(expected.keys)) {
		const object = asJsonObject(atPath(parsedFigures, path));
		const actualKeys = object === null ? null : Object.keys(object).sort();
		if (JSON.stringify(actualKeys) !== JSON.stringify(keys)) {
			failures.push(
				`${path}: expected exactly the keys ${JSON.stringify(keys)}, got ${JSON.stringify(actualKeys)}`,
			);
		}
	}

	// One definition: the two dashboard functions and the trend agree with the
	// helper's two positions, in whole hundredths of a point.
	const now = cents(atPath(parsedFigures, "position_a_today.occupancy_rate"));
	const then = cents(atPath(parsedFigures, "position_a_then.occupancy_rate"));
	if (now !== null && then !== null) {
		for (const path of [
			"dashboard_stats_a.units.occupancyChange",
			"dashboard_v2_a.units.occupancyChange",
			"dashboard_v2_a.trend_occupancy.change",
		]) {
			if (cents(atPath(parsedFigures, path)) !== now - then) {
				failures.push(
					`${path}: ${JSON.stringify(atPath(parsedFigures, path))} is not the helper's ${(now - then) / 100}, its occupancy today less its occupancy 30 days ago. Both functions must read one definition.`,
				);
			}
		}
	}

	// The tile and the chart: on every past month the helper on the month's
	// last day must equal the series' month, both as printed: since
	// _occupancy_trends_calendar_months a past month is the helper's rule on
	// its last day. One rule in two functions.
	const printedSeries = atPath(parsedFigures, "occupancy_series_a");
	const printedHelper = atPath(parsedFigures, "position_a_months");
	for (const at of expected.series["position_a_months"]?.keys() ?? []) {
		const monthsAgo = at + 1;
		const helperRate = Array.isArray(printedHelper)
			? asJsonObject(printedHelper[at])?.["occupancy_rate"]
			: undefined;
		const seriesRate = Array.isArray(printedSeries)
			? asJsonObject(printedSeries[monthsAgo])?.["occupancy_rate"]
			: undefined;
		if (helperRate === undefined || helperRate !== seriesRate) {
			failures.push(
				`occupancy ${monthsAgo === 1 ? "1 month" : `${monthsAgo} months`} ago: the helper on ${occupancySeriesMonth(today, monthsAgo)[1]} reads ${JSON.stringify(helperRate)} and the series ${JSON.stringify(seriesRate)}; a past month is the helper's rule on its last day, so the tile's rule and the chart's must agree.`,
			);
		}
	}

	// One count of open maintenance: the tile shows stats.maintenance.open
	// beside the open_maintenance trend's change, and the portfolio table each
	// property's open_maintenance, so the three must be the same requests; and
	// get_dashboard_stats' maintenance.open, the same name in the other
	// function, the same figure.
	for (const [owner, statsOwner] of [
		["dashboard_v2_a", "dashboard_stats_a"],
		["dashboard_v2_b", "dashboard_stats_b"],
	] as const) {
		const tileOpen = atPath(parsedFigures, `${owner}.maintenance_open`);
		const statsOpen = atPath(parsedFigures, `${statsOwner}.maintenance_open`);
		const trendOpen = atPath(
			parsedFigures,
			`${owner}.trend_maintenance.current`,
		);
		const byProperty = asJsonObject(
			atPath(parsedFigures, `${owner}.property_open_maintenance`),
		);
		const propertyOpen =
			byProperty === null ||
			Object.values(byProperty).some((count) => typeof count !== "number")
				? null
				: Object.values(byProperty).reduce<number>(
						(total, count) => total + Number(count),
						0,
					);
		if (
			typeof tileOpen !== "number" ||
			tileOpen !== trendOpen ||
			tileOpen !== propertyOpen
		) {
			failures.push(
				`${owner}: stats.maintenance.open is ${JSON.stringify(tileOpen)}, the open_maintenance trend's current figure ${JSON.stringify(trendOpen)} and the properties' open_maintenance ${JSON.stringify(propertyOpen)}. They must be one count: the tile shows the first beside the trend's change.`,
			);
		}
		if (typeof tileOpen === "number" && statsOpen !== tileOpen) {
			failures.push(
				`${statsOwner}: get_dashboard_stats' maintenance.open is ${JSON.stringify(statsOpen)} where get_dashboard_data_v2's is ${tileOpen}. One name, one definition: the requests not completed or cancelled.`,
			);
		}
	}

	for (const [signature, grants] of Object.entries(
		EXPECTED_OWNER_FIGURES_EXECUTE,
	)) {
		collectMismatches(
			`execute.${signature}`,
			asJsonObject(asJsonObject(parsedFigures["execute"])?.[signature]),
			grants,
			failures,
		);
	}
	const guard = asJsonObject(parsedFigures["guard_refuses_another_owner"]);
	for (const name of OWNER_FIGURES_GUARDED) {
		if (guard?.[name] !== true) {
			failures.push(
				`guard_refuses_another_owner.${name}: expected true, got ${JSON.stringify(guard?.[name])}. Owner A asked for owner B's figures and was not refused with 'Access denied'.`,
			);
		}
	}

	if (failures.length > 0) {
		return {
			ok: false,
			message: `the owner-figure functions do not return what the seeded portfolio implies. expectedOwnerFigures in scripts/migration-replay-assertions.ts shows the arithmetic for each; fix the function (or, if the fixture changed, both files together), not this check.\n${failures.join("\n")}`,
		};
	}
	return {
		ok: true,
		message: `the owner figures are computed (owner A: occupancy -25.00 points and scheduled rent -25.26% over ${expected.figures["dashboard_stats_a.units.occupancyChangeWindow"]}, the same in both dashboard functions and their helper; tenants 4 against 3, +33.33%; the occupancy series by the helper's rule on each past month's last day (migration occupancy_trends_calendar_months), a soft-deleted unit's lease never counted, equal to the helper on every past month; the dashboard's 30-day occupancy and scheduled rent series and its 6-month scheduled rent by the same rule, day by day and month by month; owner B's occupancy, revenue and tenant trends with no earlier figure, percentChange null; open maintenance one count in the tile, the trend, each property and get_dashboard_stats (3; 2 against 1, +100%); owners B and C's growth null; expenses +25.00% against 2024-03-01/2024-06-30 and the year to date +61.46%, grouped by category slug largest first (repairs 357.50, supplies 30.00), never by vendor; maintenance 790.50 on 4 requests, 197.63 average, 4 vendors, 12 months; the financial overview's three figures, and each lease's rent received less its expenses, a deleted property's lease listed and an expense on a day two leases ran counted once), every guard refuses another owner, and anon can call none of them`,
	};
}

/** The rows the seeder produced must be exactly what the suites require. */
export function assertSeededCast(rowsRaw: string): AssertionResult {
	const received = normalizeRows(rowsRaw);
	const expected = [...EXPECTED_SEEDED_CAST].sort();

	if (received.length === 0) {
		return {
			ok: false,
			message:
				"the seeded-cast query returned no rows at all. Either scripts/seed-test-users.ts did not run or it wrote to a different database -- the three e2e users do not exist.",
		};
	}
	if (received.join("\n") === expected.join("\n")) {
		return { ok: true, message: "the test cast is correct" };
	}

	// THE REGRESSION THIS FILE EXISTS FOR. If the only difference is `t`/`f`
	// where `true`/`false` belongs, say so: psql prints a boolean as t/f for a
	// COLUMN but true/false when it is concatenated with `||`, as the gate's
	// query does. Without this branch the failure reads as "the users are
	// misconfigured", which is what made the original bug so expensive.
	const widened = received.map((row) =>
		row
			.replace(/^([^|]*)\|t\|/, "$1|true|")
			.replace(/^([^|]*)\|f\|/, "$1|false|"),
	);
	if ([...widened].sort().join("\n") === expected.join("\n")) {
		return {
			ok: false,
			message: `the seeded rows differ from the expectation ONLY in how the boolean is spelled: got t/f, expected true/false. psql -tAc prints a boolean as t/f for a COLUMN but true/false when the boolean is concatenated with \`||\`, which is what the gate's query does. The users are fine; the expectation or the query changed. Received:\n${received.join("\n")}`,
		};
	}

	const missing = expected.filter((row) => !received.includes(row));
	const unexpected = received.filter((row) => !expected.includes(row));
	// Duplicates are the one difference the two filters above cannot see: every
	// row is present on both sides, so both come back empty and the annotation
	// would be its static preamble with nothing in it about what differed.
	const duplicated = [
		...new Set(
			received.filter((row, index) => received.indexOf(row) !== index),
		),
	];
	return {
		ok: false,
		message: `seeded users are not in the state the suites require. Owner A must be subscription_status=active or the proxy gate sends e2e to /pricing, the admin must have is_admin=true, and each must have exactly 1 auth.identities row.${missing.length > 0 ? `\nmissing:\n${missing.join("\n")}` : ""}${unexpected.length > 0 ? `\nunexpected:\n${unexpected.join("\n")}` : ""}${duplicated.length > 0 ? `\nreturned more than once (the join matched extra rows):\n${duplicated.join("\n")}` : ""}`,
	};
}

/** What one fixture statement of the blog-banlist fixture must end in. */
interface BlogBanlistOutcome {
	/** The SQLSTATE: `00000` for an accepted statement, `23514` for a gate's. */
	readonly state: "00000" | "23514";
	/** The gate's message, exactly, when it is rejected. */
	readonly message?: string;
}

function personaHit(field: string): BlogBanlistOutcome {
	return {
		state: "23514",
		message: `banlist hit: property owner (persona word found in ${field})`,
	};
}

function phraseHit(phrase: string, field: string): BlogBanlistOutcome {
	return {
		state: "23514",
		message: `banlist hit: ${phrase} (Phase 4 banlist phrase found in ${field})`,
	};
}

const ACCEPTED: BlogBanlistOutcome = { state: "00000" };

/**
 * Each case of scripts/migration-replay-blog-banlist.sql (its header lists
 * them), as validate_blog_post must decide it. Every post but the two slug
 * cases passes the other gates, so a rejection is the banlist's, and its
 * message names the phrase and the field: the title, the excerpt and the content are each checked, at
 * in-review and at published, for the phrases (a substring, case ignored) and
 * the persona word with persona-consistency.spec.ts's semantics
 * (/property owners?\b/i: "single-property owner", "multiproperty owners",
 * "Property Owners" and a content ending "PROPERTY OWNER" match; "property
 * ownership", "property owner_id" and "property owners2" do not).
 */
export const EXPECTED_BLOG_BANLIST: Readonly<
	Record<string, BlogBanlistOutcome>
> = {
	"persona-title-in-review": personaHit("title"),
	"persona-excerpt-in-review": personaHit("excerpt"),
	"persona-content-in-review": personaHit("content"),
	"persona-title-published": personaHit("title"),
	"persona-excerpt-published": personaHit("excerpt"),
	"persona-content-published": personaHit("content"),
	"phrase-title-in-review": phraseHit("rent collection", "title"),
	"phrase-excerpt-in-review": phraseHit("autopay", "excerpt"),
	"phrase-content-in-review": phraseHit("tenant portal", "content"),
	"phrase-title-published": phraseHit("rent collection", "title"),
	"phrase-excerpt-published": phraseHit("autopay", "excerpt"),
	"phrase-content-published": phraseHit("tenant portal", "content"),
	"ownership-every-field": ACCEPTED,
	"word-character-after": ACCEPTED,
	"clean-in-review": ACCEPTED,
	"clean-published": ACCEPTED,
	// Drafts are not gated.
	"persona-draft": ACCEPTED,
	// Since 20261115173654 an UPDATE of an in-review or published row is gated
	// whenever it changes a field a gate reads (title, slug, content, excerpt,
	// meta_description, category), and then every gate runs: a post that
	// predates a gate cannot be edited past it. An UPDATE that changes none of
	// them, and an UPDATE out of in-review/published, is not gated.
	"update-published-to-published": personaHit("title"),
	"update-in-review-to-in-review": phraseHit("autopay", "excerpt"),
	"update-published-clean-edit": ACCEPTED,
	"update-published-ungated-field": ACCEPTED,
	"update-published-legacy-edit": personaHit("title"),
	"update-published-legacy-slug": personaHit("title"),
	"update-published-legacy-meta": personaHit("title"),
	"update-published-legacy-category": personaHit("title"),
	"update-published-to-draft": ACCEPTED,
	// A NULL status is another status: moving such a row to published is gated.
	"update-null-status-to-published": personaHit("title"),
	"update-draft-to-published": personaHit("excerpt"),
	// Since 20261123162023 (gate 4b) an error-<digits> slug is a failed
	// generation, never a post; a slug that only starts with "error" is a post.
	"error-slug-published": {
		state: "23514",
		message:
			"slug pattern invalid: error-1773361842137 (error-<digits> is a failed generation, not a post)",
	},
	"error-word-slug-published": ACCEPTED,
};

/**
 * The function's privileges as production has them: EXECUTE for its owner
 * only. The chain through 20261005215446 left PUBLIC and service_role with
 * EXECUTE; 20261110123049 revokes both, as 20261110123128's own REVOKE does.
 * The fixture's inserts run as service_role, so a rejection above also proves
 * the trigger fires without it.
 */
const EXPECTED_BLOG_BANLIST_PRIVILEGES: Readonly<
	Record<string, string | boolean>
> = {
	acl: "{postgres=X/postgres}",
	volatility: "v",
	security_definer: true,
	config: '["search_path=public, pg_temp"]',
};

/** The trigger: BEFORE INSERT OR UPDATE, FOR EACH ROW (1 + 2 + 4 + 16), enabled. */
const EXPECTED_BLOG_BANLIST_TRIGGER: Readonly<Record<string, string | number>> =
	{ function: "validate_blog_post()", type: 23, enabled: "O" };

/**
 * `validate_blog_post` must reject a banned phrase or persona word in a post's
 * title, excerpt or content.
 *
 * Until 20261110123128_blog_banlist_persona_and_fields.sql gate 8 read
 * NEW.content only and carried no persona word, so a post whose excerpt said
 * "single-property owner" published to /blog, where
 * persona-consistency.spec.ts bans it, and nothing in CI ran the trigger. This
 * checks every case's outcome and message, the function's privileges and the
 * trigger, in the stack this workflow replayed.
 */
export function assertBlogBanlistGate(raw: string): AssertionResult {
	const blogText = raw.trim();
	if (blogText === "") {
		return {
			ok: false,
			message:
				"the blog-banlist fixture printed nothing. psql ran scripts/migration-replay-blog-banlist.sql without producing its one JSON line, so this is a broken fixture or query, NOT a gate decision.",
		};
	}
	const blogParsed = parseJsonObject(blogText);
	if (blogParsed === null) {
		return {
			ok: false,
			message: `the blog-banlist fixture did not print a JSON object, read ${JSON.stringify(blogText)}. The fixture's final select or the psql flags (-t -A -q) changed, so nothing here can compare an outcome.`,
		};
	}

	// THE DEFECT THIS CHECK EXISTS FOR. A phrase in the content rejected while
	// the same gate passes it in the title and the excerpt is the body that read
	// NEW.content only.
	const contentCase = asJsonObject(blogParsed["phrase-content-published"]);
	const titleCase = asJsonObject(blogParsed["phrase-title-published"]);
	const excerptCase = asJsonObject(blogParsed["phrase-excerpt-published"]);
	if (
		contentCase?.["state"] === "23514" &&
		titleCase?.["state"] === "00000" &&
		excerptCase?.["state"] === "00000"
	) {
		return {
			ok: false,
			message:
				"validate_blog_post rejected a banlist phrase in a post's content but published the same kind of phrase in its title and its excerpt: that is the gate that read NEW.content only. 20261110123128_blog_banlist_persona_and_fields.sql did not apply, or a later migration replaced it with an older body.",
		};
	}

	// The body from before 20261115173654 gated a draft's move to published but
	// no UPDATE of a row already in-review or published: an edit added the
	// persona word to a published title, a banlist phrase to an in-review
	// excerpt, and carried an older post's violation through, all accepted.
	const editCase = asJsonObject(blogParsed["update-published-to-published"]);
	const inReviewEditCase = asJsonObject(
		blogParsed["update-in-review-to-in-review"],
	);
	const legacyEditCase = asJsonObject(
		blogParsed["update-published-legacy-edit"],
	);
	const draftCase = asJsonObject(blogParsed["update-draft-to-published"]);
	if (
		editCase?.["state"] === "00000" &&
		inReviewEditCase?.["state"] === "00000" &&
		legacyEditCase?.["state"] === "00000" &&
		draftCase?.["state"] === "23514"
	) {
		return {
			ok: false,
			message:
				"validate_blog_post gated a draft's move to published but accepted every edit of an in-review or published post that broke a gate: that is the body that gated no UPDATE of a row already in-review or published. 20261115173654_validate_blog_post_gate_published_edits.sql did not apply, or a later migration replaced it with an older body.",
		};
	}

	const mismatches: string[] = [];
	for (const [label, expected] of Object.entries(EXPECTED_BLOG_BANLIST)) {
		const actual = asJsonObject(blogParsed[label]);
		collectMismatches(
			label,
			actual,
			{ state: expected.state, message: expected.message ?? null },
			mismatches,
		);
	}
	const privileges = asJsonObject(blogParsed["privileges"]);
	collectMismatches(
		"privileges",
		privileges === null
			? null
			: { ...privileges, config: JSON.stringify(privileges["config"]) },
		EXPECTED_BLOG_BANLIST_PRIVILEGES,
		mismatches,
	);
	collectMismatches(
		"trigger",
		asJsonObject(blogParsed["trigger"]),
		EXPECTED_BLOG_BANLIST_TRIGGER,
		mismatches,
	);

	if (mismatches.length > 0) {
		return {
			ok: false,
			message: `validate_blog_post does not decide the fixture's posts as the banlist requires. EXPECTED_BLOG_BANLIST in scripts/migration-replay-assertions.ts gives each case's outcome; fix the function (or, if the fixture changed, both files together), not this check.\n${mismatches.join("\n")}`,
		};
	}
	return {
		ok: true,
		message:
			"validate_blog_post rejects a banlist phrase and the persona word in the title, the excerpt and the content at in-review and at published (as service_role, which holds no EXECUTE), with the spec's semantics (no word start, case ignored, an optional plural, a word end), accepts \"property ownership\", a word character after the word, a clean post and a draft, gates an edit of a gated field on an in-review or published post (an older post's own violation included) but not an edit of an ungated field or an unpublish, gates a draft's (and a status-less row's) UPDATE to published, rejects an error-<digits> slug but not a slug that only starts with \"error\", and its privileges are production's",
	};
}

/** The refusal `assert_owner_can_write()` raises (20261129032703). */
const SUBSCRIPTION_INACTIVE_REFUSAL: Readonly<Record<string, string | null>> = {
	state: "42501",
	message: "Your plan is inactive. Choose a plan to add new records.",
	hint: "subscription_inactive",
};

/** A statement the guard lets through. */
const WRITE_ACCEPTED: Readonly<Record<string, string | null>> = {
	state: "00000",
	message: null,
	hint: null,
};

/**
 * What `scripts/migration-replay-subscription-write-guard.sql` must print for
 * each statement. Owner B is canceled with its Max slug kept (as
 * customer-subscription-deleted.ts leaves it), then past_due; the admin is
 * canceled with no plan; owner A is active.
 */
const EXPECTED_WRITE_GUARD_STATEMENTS: Readonly<
	Record<string, Readonly<Record<string, string | null>>>
> = {
	"a-insert-property": WRITE_ACCEPTED,
	"b-insert-property": SUBSCRIPTION_INACTIVE_REFUSAL,
	"b-insert-unit": SUBSCRIPTION_INACTIVE_REFUSAL,
	"b-insert-tenant": SUBSCRIPTION_INACTIVE_REFUSAL,
	"b-insert-lease": SUBSCRIPTION_INACTIVE_REFUSAL,
	"b-insert-vendor": SUBSCRIPTION_INACTIVE_REFUSAL,
	// The SECURITY DEFINER RPCs run as postgres, past RLS: each checks itself.
	"b-bulk-import-lease": SUBSCRIPTION_INACTIVE_REFUSAL,
	"b-create-application-link": SUBSCRIPTION_INACTIVE_REFUSAL,
	"b-start-lease-ledger": SUBSCRIPTION_INACTIVE_REFUSAL,
	"b-create-expense-recurrence": SUBSCRIPTION_INACTIVE_REFUSAL,
	// The storage policy is the boolean owner_can_write(): a plain RLS denial.
	// Its message (which names the policy) is PostgreSQL's, so only the code
	// and the absent hint are compared.
	"b-upload-tenant-document": { state: "42501", hint: null },
	// avatars stay open: a lapsed owner still edits their profile.
	"b-upload-avatar": WRITE_ACCEPTED,
	// past_due is dunning grace: the proxy admits it, so writes stay open.
	"b-past-due-insert-tenant": WRITE_ACCEPTED,
	// Admins bypass the gate whatever their status.
	"admin-insert-property": WRITE_ACCEPTED,
};

/** Every other key the fixture prints, and its exact payload. */
const EXPECTED_WRITE_GUARD_VALUES: Readonly<
	Record<string, Readonly<Record<string, number | boolean | string | null>>>
> = {
	"a-can-write": { value: true },
	"b-can-write": { value: false },
	"admin-can-write": { value: true },
	// Correcting and removing existing records stays open.
	"b-update-property": { state: "00000", rows: 1 },
	"b-delete-vendor": { state: "00000", rows: 1 },
	// get_esign_usage_current_month (20261229015407): 5 for Starter and 25 for
	// Growth and Max while active or trialing (Max also unlimited), else 0.
	"b-esign-usage": { used: 0, cap: 0, unlimited: false },
	"b-past-due-esign-usage": { used: 0, cap: 0, unlimited: false },
	"esign-active-max": { used: 0, cap: 25, unlimited: true },
	"esign-trialing-max-price": { used: 0, cap: 25, unlimited: true },
	"esign-past-due-max": { used: 0, cap: 0, unlimited: false },
	"esign-active-growth": { used: 0, cap: 25, unlimited: false },
	"esign-trialing-growth-price": { used: 0, cap: 25, unlimited: false },
	"esign-canceled-growth": { used: 0, cap: 0, unlimited: false },
	"esign-active-starter": { used: 0, cap: 5, unlimited: false },
	"esign-expired-no-plan": { used: 0, cap: 0, unlimited: false },
	"esign-trialing-no-plan": { used: 0, cap: 0, unlimited: false },
	"esign-no-status-growth": { used: 0, cap: 0, unlimited: false },
	// The Free plan (free_plan migration): the plan slug that ended counts for
	// nothing, writes stay open, and only an owner this small is moved to it.
	"esign-free-growth": { used: 0, cap: 0, unlimited: false },
	"limits-free-growth": {
		properties: 3,
		units: 3,
		is_admin: false,
		storage_gb: 1,
	},
	"free-can-write": { value: true },
	"ended-small": { status: "free" },
	"ended-large": { status: "canceled" },
	"ended-admin": { status: "canceled" },
	// get_user_plan_limits + get_owner_storage_limit_gb: the plan counts only
	// while the status is one the proxy admits; admins get unlimited storage.
	"limits-canceled-max": {
		properties: 1,
		units: 5,
		is_admin: false,
		storage_gb: 1,
	},
	"limits-admin": { properties: 1, units: 5, is_admin: true, storage_gb: -1 },
	"limits-active-max": {
		properties: -1,
		units: -1,
		is_admin: false,
		storage_gb: -1,
	},
	"limits-trialing-max-price": {
		properties: -1,
		units: -1,
		is_admin: false,
		storage_gb: -1,
	},
	"limits-past-due-max": {
		properties: -1,
		units: -1,
		is_admin: false,
		storage_gb: -1,
	},
	"limits-active-growth": {
		properties: 20,
		units: 100,
		is_admin: false,
		storage_gb: 50,
	},
	"limits-trialing-growth-price": {
		properties: 20,
		units: 100,
		is_admin: false,
		storage_gb: 50,
	},
	"limits-canceled-growth": {
		properties: 1,
		units: 5,
		is_admin: false,
		storage_gb: 1,
	},
	"limits-active-starter": {
		properties: 10,
		units: 25,
		is_admin: false,
		storage_gb: 10,
	},
	"limits-expired-no-plan": {
		properties: 1,
		units: 5,
		is_admin: false,
		storage_gb: 1,
	},
	// The free trial: Starter's properties and units, its own 1GB of storage.
	"limits-trialing-no-plan": {
		properties: 10,
		units: 25,
		is_admin: false,
		storage_gb: 1,
	},
	"limits-no-status-growth": {
		properties: 1,
		units: 5,
		is_admin: false,
		storage_gb: 1,
	},
	"privileges-owner_can_write": {
		acl: "{postgres=X/postgres,service_role=X/postgres,authenticated=X/postgres}",
		volatility: "s",
		security_definer: false,
		config: '["search_path=public, pg_temp"]',
	},
	"privileges-assert_owner_can_write": {
		acl: "{postgres=X/postgres,service_role=X/postgres,authenticated=X/postgres}",
		volatility: "s",
		security_definer: false,
		config: '["search_path=public, pg_temp"]',
	},
};

/**
 * The tables with a restrictive `<table>_insert_requires_active_plan` policy,
 * exactly: the owner data tables (never users or the settings tables) and
 * storage.objects.
 */
const GUARDED_PUBLIC_TABLES: readonly string[] = [
	"properties",
	"units",
	"tenants",
	"leases",
	"lease_tenants",
	"maintenance_requests",
	"maintenance_request_photos",
	"expenses",
	"expense_recurrences",
	"documents",
	"inspections",
	"inspection_rooms",
	"inspection_photos",
	"vendors",
	"property_images",
	"rent_charges",
	"rent_receipts",
	"reports",
	"document_template_definitions",
	"tenant_communications",
	"property_key_dates",
];

const TABLE_POLICY_CHECK =
	"( SELECT assert_owner_can_write() AS assert_owner_can_write)";
const STORAGE_POLICY_CHECK =
	"((bucket_id <> ALL (ARRAY['tenant-documents'::text, 'property-images'::text, 'maintenance-photos'::text, 'inspection-photos'::text])) OR ( SELECT owner_can_write() AS owner_can_write))";

/** Each gated table's policy as the fixture prints it, roles stringified. */
function expectedWriteGuardPolicies(): Record<
	string,
	Readonly<Record<string, boolean | string>>
> {
	const policy = (check: string) => ({
		permissive: false,
		command: "a",
		roles: '["authenticated"]',
		check,
	});
	return {
		...Object.fromEntries(
			GUARDED_PUBLIC_TABLES.map((table) => [
				`public.${table}`,
				policy(TABLE_POLICY_CHECK),
			]),
		),
		"storage.objects": policy(STORAGE_POLICY_CHECK),
	};
}

/**
 * A lapsed non-admin owner must not add records, through PostgREST, the
 * Storage API or the owner RPCs, and the plan limits must stop honouring an
 * ended subscription's plan.
 *
 * Until 20261129032703_owner_writes_require_active_plan.sql only the proxy
 * (src/proxy.ts step 7) knew about the subscription: a canceled owner's JWT
 * still inserted every kind of owner record, and a canceled Max owner kept
 * unlimited limits. This checks every statement's outcome and message, the
 * plan limits and the e-sign meter per status and plan, every restrictive
 * policy (and that no other table carries one), and the two functions'
 * privileges, in the stack this workflow replayed.
 */
export function assertSubscriptionWriteGuard(raw: string): AssertionResult {
	const text = raw.trim();
	if (text === "") {
		return {
			ok: false,
			message:
				"the subscription write-guard fixture printed nothing. psql ran scripts/migration-replay-subscription-write-guard.sql without producing its one JSON line, so this is a broken fixture or query (an owner it looks up was not seeded?), NOT a guard decision.",
		};
	}
	const parsed = parseJsonObject(text);
	if (parsed === null) {
		return {
			ok: false,
			message: `the subscription write-guard fixture did not print a JSON object, read ${JSON.stringify(text)}. The fixture's final select or the psql flags (-t -A -q) changed, so nothing here can compare an outcome.`,
		};
	}

	// THE DEFECT THIS CHECK EXISTS FOR: the canceled owner inserted a record
	// straight through PostgREST.
	const directInserts = [
		"b-insert-property",
		"b-insert-unit",
		"b-insert-tenant",
		"b-insert-lease",
		"b-insert-vendor",
	];
	if (
		directInserts.every(
			(label) => asJsonObject(parsed[label])?.["state"] === "00000",
		)
	) {
		return {
			ok: false,
			message:
				"a canceled non-admin owner inserted a property, a unit, a tenant, a lease and a vendor through PostgREST: no INSERT policy reads the subscription. 20261129032703_owner_writes_require_active_plan.sql did not apply, or a later migration dropped its restrictive policies.",
		};
	}
	const canceledMax = asJsonObject(parsed["limits-canceled-max"]);
	if (
		canceledMax?.["properties"] === -1 &&
		canceledMax?.["units"] === -1 &&
		canceledMax?.["storage_gb"] === -1
	) {
		return {
			ok: false,
			message:
				"a canceled Max owner still gets unlimited properties, units and storage: get_user_plan_limits and get_owner_storage_limit_gb read subscription_plan without the status. 20261129032703_owner_writes_require_active_plan.sql did not apply, or a later migration replaced them with production's older bodies.",
		};
	}

	const mismatches: string[] = [];
	for (const [label, expected] of Object.entries(
		EXPECTED_WRITE_GUARD_STATEMENTS,
	)) {
		collectMismatches(label, asJsonObject(parsed[label]), expected, mismatches);
	}
	for (const [label, expected] of Object.entries(EXPECTED_WRITE_GUARD_VALUES)) {
		const actual = asJsonObject(parsed[label]);
		collectMismatches(
			label,
			actual !== null && label.startsWith("privileges-")
				? { ...actual, config: JSON.stringify(actual["config"]) }
				: actual,
			expected,
			mismatches,
		);
	}

	const policies = asJsonObject(parsed["policies"]);
	if (policies === null) {
		mismatches.push("policies: absent or not an object");
	} else {
		const expectedPolicies = expectedWriteGuardPolicies();
		for (const [table, expected] of Object.entries(expectedPolicies)) {
			const actual = asJsonObject(policies[table]);
			collectMismatches(
				`policies.${table}`,
				actual === null
					? null
					: { ...actual, roles: JSON.stringify(actual["roles"]) },
				expected,
				mismatches,
			);
		}
		for (const table of Object.keys(policies)) {
			if (!(table in expectedPolicies)) {
				mismatches.push(
					`policies.${table}: carries an insert_requires_active_plan policy, and only the owner data tables and storage.objects may (a settings table gated would lock a lapsed owner out of Settings)`,
				);
			}
		}
	}

	if (mismatches.length > 0) {
		return {
			ok: false,
			message: `the subscription write guard does not decide the fixture's statements as 20261129032703 and 20261129032710 require. EXPECTED_WRITE_GUARD_STATEMENTS and EXPECTED_WRITE_GUARD_VALUES in scripts/migration-replay-assertions.ts give each case's outcome; fix the migration (or, if the fixture changed, both files together), not this check.\n${mismatches.join("\n")}`,
		};
	}
	return {
		ok: true,
		message:
			"a canceled non-admin owner is refused every new record (PostgREST inserts and the four owner RPCs that insert as postgres with the plan message, an owner-bucket upload by RLS) while it still uploads an avatar, updates and deletes its records; past_due and admins still write; the plan limits and the e-sign meter follow the status; exactly the owner data tables and storage.objects carry the restrictive policy; and both functions' privileges are as written",
	};
}

/** EXECUTE as the replayed stack grants it, per role (see the fixture's header). */
function localDayExecute(
	authenticated: boolean,
): Readonly<Record<string, boolean>> {
	return {
		exists: true,
		public: false,
		anon: false,
		authenticated,
		service_role: true,
	};
}

/**
 * What scripts/migration-replay-local-day-and-trim.sql prints for each label.
 *
 * Days are offsets from the replay's current_date: owner_local_day keeps a day
 * within one of the UTC day and falls back to the UTC day (offset 0) for a far
 * date or null, and an owner RPC's window and a reversal's date follow it.
 *
 * service_role is true on every function but get_collection_rate: the local
 * stack's default privileges grant it EXECUTE on each new public function,
 * and of these migrations only _collection_rate_month_lines (fix list P0-2),
 * which drops and creates get_collection_rate again, revokes it, so that the
 * function's ACL is production's, {postgres=X/postgres,
 * authenticated=X/postgres}, on any stack. Production has no function default
 * privileges, so there the four ledger RPCs and the trim trigger functions
 * carry no service_role grant. PUBLIC and anon must be false everywhere;
 * authenticated must be false on the two trigger functions (a trigger function
 * needs no EXECUTE to fire) and on the three RPCs no page calls, closed to
 * owners by _narrow_function_rights. That migration also opens owner_local_day
 * to authenticated: the RPCs that call it now run as their caller.
 */
const EXPECTED_LOCAL_DAY_AND_TRIM: Readonly<
	Record<string, Readonly<Record<string, number | boolean | string | null>>>
> = {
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
	"privileges-get_dashboard_data_v2": localDayExecute(true),
	"privileges-get_dashboard_stats": localDayExecute(true),
	"privileges-get_dashboard_time_series": localDayExecute(false),
	"privileges-get_lease_stats": localDayExecute(false),
	"privileges-calculate_monthly_metrics": localDayExecute(false),
	"privileges-get_expense_summary": localDayExecute(true),
	"privileges-get_financial_overview": localDayExecute(true),
	"privileges-get_revenue_trends_optimized": localDayExecute(true),
	"privileges-get_occupancy_trends_optimized": localDayExecute(true),
	"privileges-get_maintenance_analytics": localDayExecute(true),
	"privileges-get_property_performance_analytics": localDayExecute(true),
	"privileges-get_collection_rate": {
		...localDayExecute(true),
		service_role: false,
	},
	"privileges-get_lease_ledger_summary": localDayExecute(true),
	"privileges-reverse_charge": localDayExecute(true),
	"privileges-reverse_receipt": localDayExecute(true),
	"privileges-js_trim": localDayExecute(true),
	"privileges-owner_local_day": localDayExecute(true),
	"privileges-normalize_unit_number": localDayExecute(false),
	"privileges-normalize_property_name": localDayExecute(false),
	"old-signatures-present": { count: 0, present: null },
};

/**
 * The owner RPCs must follow the owner's day within the clamp and the UTC day
 * outside it, and an authenticated owner's unit and property writes must be
 * trimmed by public.js_trim.
 *
 * 20261203000149..20261203010229 re-create fifteen owner RPCs with
 * `p_today`, read through public.owner_local_day; 20261203022837 adds js_trim,
 * the trim triggers and units_property_unit_number_key on
 * lower(js_trim(unit_number)). Postgres checks EXECUTE on an index
 * expression's function as the writing role, so without js_trim's grant to
 * authenticated every unit insert from the app fails with 42501. This checks
 * the clamp, a window and a reversal driven by p_today, the three writes, the
 * EXECUTE grants of every new signature and that no old identity survives, in
 * the stack this workflow replayed.
 */
export function assertLocalDayAndTrim(raw: string): AssertionResult {
	const localDayText = raw.trim();
	if (localDayText === "") {
		return {
			ok: false,
			message:
				"empty local-day-and-trim output: the fixture did not run. psql ran scripts/migration-replay-local-day-and-trim.sql without producing its one JSON line, so this is a broken fixture or query (owner A not seeded, or a signature it calls missing?), NOT a decision about the owner day or js_trim.",
		};
	}
	const localDayParsed = parseJsonObject(localDayText);
	if (localDayParsed === null) {
		return {
			ok: false,
			message: `the local-day-and-trim fixture did not print a JSON object, read ${JSON.stringify(localDayText)}. The fixture's final select or the psql flags (-t -A -q) changed, so nothing here can compare an outcome.`,
		};
	}

	// THE DEFECT THIS CHECK EXISTS FOR: the app's unit insert refused because
	// the writing role cannot execute the function the trigger and the index
	// call.
	const tabInsert = asJsonObject(localDayParsed["unit-insert-tab"]);
	if (tabInsert?.["state"] === "42501") {
		return {
			ok: false,
			message:
				"an authenticated owner cannot insert a unit: public.js_trim lacks EXECUTE for authenticated (U-4). normalize_unit_number and units_property_unit_number_key both call it as the writing role; 20261203022837_js_trim_units_properties.sql must grant it to authenticated and service_role, and no later migration may revoke it.",
		};
	}

	const localDayMismatches: string[] = [];
	for (const [label, expected] of Object.entries(EXPECTED_LOCAL_DAY_AND_TRIM)) {
		collectMismatches(
			label,
			asJsonObject(localDayParsed[label]),
			expected,
			localDayMismatches,
		);
	}

	if (localDayMismatches.length > 0) {
		return {
			ok: false,
			message: `the owner-day RPCs or js_trim do not behave as 20261203000149..20261203022837 require. EXPECTED_LOCAL_DAY_AND_TRIM in scripts/migration-replay-assertions.ts gives each case's outcome; fix the migration (or, if the fixture changed, both files together), not this check.\n${localDayMismatches.join("\n")}`,
		};
	}
	return {
		ok: true,
		message:
			"owner_local_day keeps a day within one of the UTC day and falls back otherwise; get_financial_overview's window and reverse_receipt's date follow p_today inside the bound and the UTC day outside it; an authenticated owner's unit number and property name are stored js_trim-trimmed and a no-break-space variant is refused 23505 on units_property_unit_number_key; every new signature's EXECUTE grants are as written and no old identity remains",
	};
}

/** A write the expenses fixture expects refused, and the guard that refuses it. */
function refusedExpenseWrite(
	state: string,
	constraint: string | null,
	message: string,
): Readonly<Record<string, string | null>> {
	return { state, constraint, message };
}

/**
 * What scripts/migration-replay-expenses.sql prints for each label, on a chain
 * that carries the expense migrations (_expenses_any_property_cost,
 * _expense_recurrences, _expense_receipts, _expense_readers,
 * _expense_rule_safety, _expense_lifecycle_safety, _expense_invariants,
 * _expense_entry_date_guard, _expense_recurrence_bounds,
 * _expense_refusal_hints), the storage cleanup queue
 * (_storage_cleanup_queue), its attempt cap (_storage_cleanup_attempt_cap)
 * and its parking (_storage_cleanup_parking).
 *
 * The refusals name the guard that must refuse: the BEFORE trigger
 * expenses_derive_and_check (its own messages, no constraint), the policy's
 * WITH CHECK (another owner's request: the trigger derives owner B, then RLS
 * refuses), or a named CHECK. Counts, month offsets from current_date's month
 * and days of the month, never dates (the fixture's "WHY THE DAYS ARE
 * RELATIVE"); the clamp cases are pure, so their dates are fixed.
 *
 * readers-once holds before/after differences around three inserts on one day
 * (1200 whole-property insurance and 75 utilities on the leased unit, both on
 * property A1; 30 supplies on a unit of A2), plus two absolute figures only
 * fixture rows decide: maintenance spend (the old-client row, 50, is the only
 * active request-linked expense) and the new lease's attributed expenses (its
 * unit's 75 only, D-24).
 *
 * property-hard-delete seeds three expenses on a property (a request cost, a
 * unit-linked cost and a unit-linked rule's one generated entry) and must
 * delete it, its rule and all three. property-vanished-update is the write
 * the two check triggers' vanished-property return exists for: an expense
 * and a rule whose property is gone have their unit cleared (00000), neither
 * may move to owner B's property (42501), and the block then undoes itself,
 * the trigger mode included (orphans_undone, triggers_undone).
 *
 * generator-catch-up's first run is 3, all for the due rule: none for the
 * stopped, the ended and the soft-deleted-property rule, and none for the
 * lapsed owner's rule, which waits while the plan is lapsed (issue #1158,
 * replacing C-2). Once the owner's plan returns, the next run adds its three
 * missed occurrences, each on its own date.
 *
 * The M5 cases (_expense_rule_safety): generator-isolates-failure runs the
 * generator over owner A's rule whose entry is refused 23514 and owner B's
 * rule due since two months back; B's three entries are the run's whole
 * count, A's rule keeps nothing (next due still two months back), and one
 * user_errors row names A's rule and its SQLSTATE. unit-move: owner A moves a
 * unit to another of A's properties; its request costs (one with its unit
 * cleared), its unit cost and its rule follow, and both request costs can
 * then be soft-deleted and the rule stopped (each refused before M5); a unit
 * moved onto a soft-deleted property is refused to the owner (P0001,
 * 20261230185101) and, moved by the server, stops its rule. rule-ended-extend: an
 * ended rule's last date cannot be cleared or moved to its next due date or
 * later (42501), and can move earlier, take an edit and be stopped; a running
 * rule's last date can move later. property-soft-delete-stops-rules: the
 * soft delete stops the property's rule, setting the property back to active
 * is refused to the owner (P0001) and, by the server, does not restart it, and the next run back-fills nothing; another
 * property's rule stays active. unit-move-cross-owner: a unit with costs
 * cannot move onto another account's property.
 *
 * The M6 cases (_expense_lifecycle_safety): unit-soft-delete-stops-rules: the
 * owner's unit soft delete stops the unit's rule (not a whole-property rule),
 * setting the unit back to available is refused to the owner (P0001) and, by
 * the server, neither restarts it nor lets the owner
 * restart it (42501), and the next run back-fills nothing.
 * rule-on-deleted-unit: a rule created on, or a live rule moved onto, a
 * soft-deleted unit is refused (23514, "The unit has been deleted"), and no
 * rule is left on it; moving onto a live unit is allowed.
 * unit-hard-delete-stops-rules: a hard-deleted unit's rule is kept, stopped
 * and with no unit. generator-skips-deleted-unit: with the rule check off, the
 * generator's own skip keeps a live rule on a soft-deleted unit from
 * generating (no entry, next due still two months back). category-defaults:
 * the owner cannot delete the default receipt category (0 rows), unmark it or
 * rename its slug (42501, no column grant); can rename its label, reorder it
 * through the RPC and delete a custom category.
 *
 * The M7 cases (_expense_invariants): rule-last-date-before-entry: a monthly
 * rule that has added this month's entry refuses a last date the day before
 * it (22023, the edit form's words with the entry's date as the app prints
 * it) and takes that date; a quarterly rule refuses a last date before last
 * month's entry; a rule that has added nothing takes its first date (the
 * table CHECK still refuses an earlier one, 23514); a rule already past the
 * invariant takes an edit that sends its unchanged last date, and a stop.
 * entry-location-locked: an entry cannot lose or change its unit, a
 * whole-property entry cannot move property (23514), and an entry cannot
 * take a maintenance request (the CHECK, 23514); an edit that sends the
 * unchanged location passes, and after the rule moves to another unit its
 * older entries can still be edited and soft-deleted; clearing the link
 * frees the location, and setting it again or inserting with it is refused
 * (42501, "Only a recurring expense adds its own entries"); two entries stay
 * on the first unit. entry-follows-unit-move: a moved unit takes its rule's
 * two entries and the rule along, and an entry can be edited after.
 * entry-unit-hard-delete: a hard-deleted unit's rule keeps both entries, with
 * no unit, and stops. privileged-entry-link: a privileged insert may link an
 * entry, but only on the rule's property and unit (23514 otherwise).
 *
 * The M8 cases (_expense_entry_date_guard): entry-date-before-next-due: an
 * entry of a live rule cannot move onto its rule's next due date or later,
 * past the rule's last date included (22023, the dialog's words with the
 * next due date as the app prints it), so no entry is left there; it can
 * move to the day before, before the rule's first date, and take an edit
 * that keeps its date; a taken slot is refused by the unique index (23505);
 * past a live rule's last date the next-due refusal is the one raised (the
 * tighter bound); a stopped rule's entries may move later, up to its last
 * date when it has one (after it: 22023, "The date must be on or before
 * <date>, the last date of this recurring expense.", with the last date); an
 * ended rule's entry may not move after its last date (the same refusal) and
 * may move earlier.
 * rule-last-date-after-moved-entry: with this month's entry moved to the day
 * before the next due date, a last date between this month's occurrence and
 * that entry is refused (22023, M7's words with the entry's date), the
 * entry's date is allowed, and soft-deleting the entry does not free the
 * earlier date; with an entry moved earlier, a last date before this month's
 * occurrence is still refused with the occurrence's date. entry-date-privileged:
 * postgres is refused the same move; its insert past the next due date is not
 * a date change and goes through, and that entry takes an edit that keeps its
 * date, is refused a later date and may move back before the next due date.
 *
 * The M9 case (_expense_recurrence_bounds): recurrence-bounds reads
 * get_expense_recurrence_bounds as owner A. A running rule bounds its entries
 * by its next due date (next_entry, the day before it, the date itself) and
 * names this month's occurrence as its latest entry; an entry moved to that
 * day is accepted and one day later refused (22023), and with it moved there
 * the latest entry is the moved date, a last date the day before it is
 * refused (22023) and on it accepted: the RPC's limits are the triggers'. A
 * stopped rule with a last date and an ended rule bound by the last date
 * (last_date); a stopped rule without one bounds nothing (all three null) and
 * still names its occurrence; a rule that has added nothing has no latest
 * entry. A missing id and owner B reading A's rule answer null; a session with
 * no user is refused (42501, "Access denied").
 *
 * The M10 case (_expense_refusal_hints): refusal-hints reads each date
 * refusal's HINT as owner A, as PostgREST does. create_expense_recurrence's
 * first-date cap and last-date order carry their tokens alone; moving a
 * running rule's entry to its next due date carries
 * expense_entry_not_before_next_entry with that date, moving an ended rule's
 * entry past its last date carries expense_entry_after_last_date with the
 * last date, and a last date before this month's entry carries
 * expense_recurrence_last_date_before_entry with the entry's date (each as
 * YYYY-MM-DD).
 *
 * The M11 cases (_storage_cleanup_queue): owner A deletes a document (its
 * path queued once, never attempted), a document with a blank path (deleted,
 * nothing queued), a photo (queued in maintenance-photos), and a maintenance request
 * in one statement (its photo and expense cascade; its document and the
 * expense's receipt are dropped by the delete triggers; all three files
 * queued, another document of the owner kept); a document delete rolled back
 * queues nothing. Every queued path has an object owned by A (the drainer
 * removes with the service role, so the queue never trusts a client-written
 * path): storage-queue-cross-owner, A's document row and A's photo row (on
 * A's own request) naming owner B's objects queue nothing and B's objects
 * stay; storage-queue-server-actor, a session with no user deleting a photo
 * that names B's object and a server-written document (owner_user_id NULL)
 * queues both (trusted); storage-queue-ownerless, objects with no owner
 * recorded queue when the path resolves to A (storage_object_owner) or
 * owner_id is A's, and not when it resolves to B or does not parse (the
 * delete still succeeds); storage-queue-missing-object, a row with no
 * object queues nothing. As service_role, storage-claim seeds a clean queue with two
 * paths to remove and three a live document, lease and photo name again: the
 * first claim returns the two, with their buckets, and drops the three; a
 * second claim at once returns nothing (claimed a moment ago); once both are
 * due again claim(1) returns the lower id; p_limit 0, 1001 and NULL are
 * refused 22023. storage-settle deletes the done row and keeps the failed
 * one with its error ("boom", and the default for a blank one), and (M14)
 * returns 0 parked: a first attempt's failure parks nothing; its row reads
 * two attempts, one per recorded failure (M16: the claims counted none).
 * storage-invoke: the seeded URL is blank and the secret 64 hex characters;
 * with a queue but no URL nothing is requested, with a URL one POST carrying
 * Bearer <the secret> and a 5 s timeout, with an empty queue nothing.
 * storage-queue-access: RLS on, one policy, for service_role (added by
 * _narrow_function_rights), and no anon or authenticated privilege on the
 * table or its sequence. storage-queue-triggers names the four AFTER DELETE FOR EACH STATEMENT triggers with an OLD TABLE, and
 * storage-cleanup-job the job every 10 minutes.
 *
 * M13 (_storage_cleanup_attempt_cap) parked a row at claim time; M14
 * (_storage_cleanup_parking) replaces that, so its cases assert M14's rules.
 * storage-queue-owner: every queued row records its object's owner, A's for
 * owner A's deletes (the object's owner, owner_id, or the path's), B's for a
 * server actor's delete of B's object (recorded, or derived from the path of
 * an ownerless object), and NULL, still queued, for a server actor's
 * ownerless object whose path does not parse. storage-parking seeds a clean
 * queue with a row at 9 attempts, a row at 10 whose last claim was lost (not
 * parked), a parked row, a fresh row and a parked row a live document names
 * again; the claim returns three columns (claim_result) and the settle an
 * integer (settle_result); the first claim takes the fresh, the lost and the
 * nine row and drops the live-named one; settling the nine row and the
 * fresh row failed takes the nine row to 10 and parks it alone
 * (settle_parked 1), and settling it again parks nothing new and counts
 * nothing (resettle_parked 0, nine_attempts 10); with every row due again
 * the second claim takes the fresh and the lost row (still at 10 attempts,
 * never parked: since M16 a lost claim neither parks nor counts), never the
 * parked ones, which stay queued with their error. storage-claim-order
 * (M16): of two rows with no recorded failure, a claim of one takes the row
 * never claimed over the lower id claimed 10 minutes earlier, and neither
 * claim changes attempts. storage-invoke-parked: with only the two parked
 * rows queued and a URL set the invoker requests nothing; after the
 * documented retry (parked_at and attempts cleared) it requests once and the
 * claim takes that row again (still at 0 attempts), leaving one parked row. storage-claim-owner: queued paths named by live rows; owner
 * A's document, lease and photo (on A's request) naming paths queued with
 * owner B keep them queued (and the claim takes them), while B's own
 * document and photo, A's own lease, a server-written document (no owner)
 * and any live row naming a path queued with no owner drop theirs.
 *
 * Privileges as the replayed stack grants them (localDayExecute): service_role
 * is true on every new function because the local stack's default privileges
 * grant it and no migration revokes it. In production create_expense_recurrence,
 * get_expense_recurrence_bounds, the two M9 helpers and the trigger functions
 * carry no service_role grant; generate_recurring_expenses carries only
 * service_role's, and of M11's functions only claim_storage_object_deletions
 * and settle_storage_object_deletions carry it.
 *
 * readers-future (M17, _expense_series_through_today): as A, an expense
 * dated today (40) and one dated tomorrow (900) raise get_expense_summary's
 * year to date total, its monthly series and calculate_monthly_metrics's
 * series by 40 each: a series counts nothing dated after the owner's day.
 */
const EXPECTED_EXPENSES: Readonly<
	Record<string, Readonly<Record<string, number | boolean | string | null>>>
> = {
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
	"mismatched-property-insert": refusedExpenseWrite(
		"42501",
		null,
		"The expense must match its maintenance request",
	),
	"cross-owner-property-insert": refusedExpenseWrite(
		"42501",
		null,
		"Cannot record an expense on a property owned by a different account",
	),
	"foreign-unit-insert": refusedExpenseWrite(
		"23514",
		null,
		"The unit is not on this property",
	),
	"foreign-request-insert": refusedExpenseWrite(
		"42501",
		null,
		'new row violates row-level security policy for table "expenses"',
	),
	"amount-zero-insert": refusedExpenseWrite(
		"23514",
		"expenses_amount_positive_check",
		'new row for relation "expenses" violates check constraint "expenses_amount_positive_check"',
	),
	"bad-category-insert": refusedExpenseWrite(
		"23514",
		"expenses_category_check",
		'new row for relation "expenses" violates check constraint "expenses_category_check"',
	),
	"b-select-a": { state: "00000", rows: 0 },
	"b-update-a": { state: "00000", rows: 0 },
	"b-delete-a": { state: "00000", rows: 0 },
	"lapsed-insert": SUBSCRIPTION_INACTIVE_REFUSAL,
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
		state: "00000",
		keys: "entry_bound,entry_bound_date,entry_latest_date,latest_entry_date",
		running_bound: "next_entry",
		running_latest_is_eve: true,
		running_bound_date_is_next: true,
		running_latest_entry_is_occurrence: true,
		entry_at_bound_state: "00000",
		entry_past_bound_state: "22023",
		moved_latest_entry_is_moved: true,
		end_before_latest_state: "22023",
		end_on_latest_state: "00000",
		stopped_end_bound: "last_date",
		stopped_end_latest_is_end: true,
		stopped_end_bound_date_is_end: true,
		stopped_open_bound: "null",
		stopped_open_latest: "null",
		stopped_open_bound_date: "null",
		stopped_open_latest_entry_is_occurrence: true,
		ended_bound: "last_date",
		ended_latest_is_end: true,
		ended_bound_date_is_end: true,
		future_bound: "next_entry",
		future_latest_is_eve: true,
		future_latest_entry: "null",
		missing_is_null: true,
		other_owner_is_null: true,
		no_auth_state: "42501",
		no_auth_message: "Access denied",
	},
	"refusal-hints": {
		state: "00000",
		first_date_cap: "22023 expense_recurrence_first_date_cap",
		last_date_order: "22023 expense_recurrence_last_date_order",
		entry_on_next_is_next: true,
		entry_past_end_is_end: true,
		last_date_before_entry_is_entry: true,
	},
	"privileges-create_expense_recurrence": localDayExecute(true),
	"privileges-generate_recurring_expenses": localDayExecute(false),
	"privileges-expenses_derive_and_check": localDayExecute(false),
	"privileges-propagate_maintenance_unit_to_expenses": localDayExecute(false),
	"privileges-expense_recurrences_check": localDayExecute(false),
	"privileges-expenses_check_recurrence_owner": localDayExecute(false),
	"privileges-expense_occurrence_date": localDayExecute(true),
	"privileges-propagate_unit_property_to_expenses": localDayExecute(false),
	"privileges-stop_expense_recurrences_on_property_delete":
		localDayExecute(false),
	"privileges-stop_expense_recurrences_on_unit_delete": localDayExecute(false),
	"privileges-expenses_check_recurrence_writer": localDayExecute(false),
	"privileges-expense_recurrence_running": localDayExecute(true),
	"privileges-expense_recurrence_latest_entry_date": localDayExecute(true),
	"privileges-get_expense_recurrence_bounds": localDayExecute(true),
	"privileges-enqueue_deleted_document_files": localDayExecute(false),
	"privileges-enqueue_deleted_maintenance_photo_files": localDayExecute(false),
	"privileges-delete_documents_of_deleted_parents": localDayExecute(false),
	"privileges-claim_storage_object_deletions": localDayExecute(false),
	"privileges-settle_storage_object_deletions": localDayExecute(false),
	"privileges-invoke_storage_cleanup": localDayExecute(false),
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

/** Whether `value` is a number above zero (a JSON null or absence is not). */
function isPositiveCount(value: unknown): boolean {
	return typeof value === "number" && value > 0;
}

/**
 * The expense migrations must let an owner record any property cost, keep
 * every owner to its own rows, generate recurring entries when due and never
 * again, attach receipts, and count each cost once in every reader; the
 * storage cleanup migrations must queue a deleted row's file and drain it,
 * parking a row whose remove failed on its tenth attempt or later, and
 * keeping a file only for a live row of its owner.
 *
 * Production has no staging: this replay, as the authenticated role, is where
 * the derive trigger, the RLS swap, the recurrences, the receipt branch and
 * the readers are proven before the owner-gated apply. Three defects are named
 * before the expectation loop because each has a cause a mismatch line would
 * not say.
 */
export function assertExpenses(raw: string): AssertionResult {
	const expensesText = raw.trim();
	if (expensesText === "") {
		return {
			ok: false,
			message:
				"empty expenses output: the fixture did not run. psql ran scripts/migration-replay-expenses.sql without producing its one JSON line, so this is a broken fixture or query (an owner not seeded, or a seed insert refused outside a case), NOT a decision about expenses.",
		};
	}
	const expensesParsed = parseJsonObject(expensesText);
	if (expensesParsed === null) {
		return {
			ok: false,
			message: `the expenses fixture did not print a JSON object, read ${JSON.stringify(expensesText)}. The fixture's final select or the psql flags (-t -A -q) changed, so nothing here can compare an outcome.`,
		};
	}

	// THE DEFECT THIS CHECK EXISTS FOR (Pitfall 2): between the production
	// apply and the Vercel deploy, the deployed client inserts a maintenance
	// expense with the old columns only. If the BEFORE trigger does not fill
	// owner, property, unit and category, NOT NULL (23502) or the policy's
	// WITH CHECK (42501) refuses every maintenance expense the app records.
	const oldClient = asJsonObject(expensesParsed["old-client-insert"]);
	if (oldClient?.["state"] === "23502" || oldClient?.["state"] === "42501") {
		return {
			ok: false,
			message: `the deployed client's maintenance expense insert is refused (${String(oldClient["state"])}): an insert sending only maintenance_request_id, amount, expense_date and vendor_name must succeed with the request's owner, property and unit and category repairs (D-04, Pitfall 2). expenses_derive_and_check in _expenses_any_property_cost.sql must run BEFORE INSERT and fill them from the request before NOT NULL and the policy's WITH CHECK are evaluated.`,
		};
	}

	// THE DEFECT THIS CHECK EXISTS FOR (Pitfall 1, C-1): get_maintenance_analytics
	// keyed on the owner alone counts a mortgage or insurance cost as
	// maintenance spend and inflates the per-request average.
	const readers = asJsonObject(expensesParsed["readers-once"]);
	if (isPositiveCount(readers?.["maintenance_delta"])) {
		return {
			ok: false,
			message: `get_maintenance_analytics counts a property expense as maintenance spend: total_cost rose by ${String(readers?.["maintenance_delta"])} when only expenses with no maintenance request were added. Every expense read in get_maintenance_analytics (_expense_readers.sql) must filter e.maintenance_request_id IS NOT NULL (C-1).`,
		};
	}

	// THE DEFECT THIS CHECK EXISTS FOR (D-11, Anti-Patterns): a generator that
	// works from start_date, or updates on conflict, brings back an occurrence
	// the owner deleted; one that does not advance next_due_date inserts again
	// on the next run.
	const noResurrect = asJsonObject(expensesParsed["generator-no-resurrect"]);
	if (
		noResurrect !== null &&
		(noResurrect["status"] === "active" ||
			isPositiveCount(noResurrect["first"]) ||
			isPositiveCount(noResurrect["hard_deleted_rows"]) ||
			isPositiveCount(noResurrect["second"]))
	) {
		return {
			ok: false,
			message: `generate_recurring_expenses re-creates or duplicates occurrences: after the owner soft-deleted this month's entry and hard-deleted last month's, the runs returned ${String(noResurrect["first"])} then ${String(noResurrect["second"])}, this month's entry reads ${JSON.stringify(noResurrect["status"])} and last month's has ${String(noResurrect["hard_deleted_rows"])} row(s). The generator in _expense_recurrences.sql must insert from next_due_date only, with ON CONFLICT (recurrence_id, expense_date) DO NOTHING, and advance next_due_date past the UTC day.`,
		};
	}

	const expensesMismatches: string[] = [];
	for (const [label, expected] of Object.entries(EXPECTED_EXPENSES)) {
		collectMismatches(
			label,
			asJsonObject(expensesParsed[label]),
			expected,
			expensesMismatches,
		);
	}

	if (expensesMismatches.length > 0) {
		return {
			ok: false,
			message: `the expense migrations do not behave as phase 66.4 requires (_expenses_any_property_cost, _expense_recurrences, _expense_receipts, _expense_readers, _expense_rule_safety, _expense_lifecycle_safety, _expense_invariants, _expense_entry_date_guard, _expense_recurrence_bounds, _expense_refusal_hints, _storage_cleanup_queue, _storage_cleanup_attempt_cap, _storage_cleanup_parking, _storage_cleanup_caller_waits, _storage_cleanup_attempts_at_settle, _expense_series_through_today). EXPECTED_EXPENSES in scripts/migration-replay-assertions.ts gives each case's outcome; fix the migration (or, if the fixture changed, both files together), not this check.\n${expensesMismatches.join("\n")}`,
		};
	}
	return {
		ok: true,
		message:
			"an authenticated owner records a property expense with no request, and the deployed client's maintenance insert is derived (owner, property, unit, category repairs); cross-owner properties, units and requests, a zero amount and an unknown category are refused by the guard meant for each; owner B can neither read, change, delete nor link to owner A's expenses, receipts or rules, and a lapsed owner is refused; a moved request moves its costs, a deleted unit keeps a whole-property cost, and a hard-deleted property takes its expenses and rules with it, and an expense or rule left without its property can still be updated but not moved to another owner's property; receipts upload under expense/<id>/ for the owner only, are charged to the owner and are cleaned up with their expense; recurrences clamp to the month's end, catch up to the owner's day within 12 months, generate when due for an owner whose plan admits them, wait while it has lapsed and catch up when it returns and never re-create a deleted entry; the client can neither insert a rule, change its schedule, restart it, extend an ended one nor run the generator; one failing rule is skipped and logged while every other rule generates; a moved unit moves its expenses and rules; soft deleting a property stops its rules for good, and so does soft or hard deleting a unit, while the generator skips and the rule check refuses a live rule on a soft-deleted unit; a default document category cannot be deleted, unmarked or renamed; a rule's last date cannot fall before an entry it added, an entry keeps the property and unit it was added at (moving only with its unit, clearing its unit only when the unit is deleted) and takes no maintenance request, and only the recurring expense itself links an entry to it, and an entry of a live rule never takes a date its rule still adds, no entry is ever dated after its rule's last date, whichever side moves, and the owner reads a rule's date limits from the same helpers the triggers refuse by; each reader counts a property expense once, maintenance spend not at all, and a lease only its unit's costs, and no monthly series counts an expense dated after today; deleting a document or a photo queues its file only when the object exists and the deleting owner owns it (another owner's object, an unprovable owner, a missing object or a blank path queue nothing; a server actor is trusted), deleting a maintenance request drops its documents and its cascaded expenses' receipts and queues all three files in the one statement, and a rolled-back delete queues nothing; the storage-cleanup claim drops a path a live document, lease or photo names again, refuses a p_limit outside 1..1000 and does not retake a row it just claimed, the settle removes what was removed and records the error on the rest, the invoker sends nothing without a URL or a queue and otherwise one Bearer POST with a 5 s timeout, and the queue is service_role only; a row is parked only by the settle that records its tenth failure or a later one (the settle counts it once), and only a settle counts an attempt, so a run lost between claim and settle parks nothing and spends nothing, and a claim takes a row never claimed before one whose run was lost; a parked row is never claimed again, is still dropped when a live row names its path, the invoker sends nothing for a queue of parked rows, and clearing parked_at makes it claimable again; the queue records each object's owner and the claim keeps a queued file only for a live document, lease or photo of that owner (any live row when the owner is unknown, and a server-written document); every new function's EXECUTE grants are as written",
	};
}

/**
 * The ledger amounts `scripts/migration-replay-rent-roll.sql` seeds, in
 * dollars, as its header lists them. EXPECTED_RENT_ROLL is derived from these,
 * never copied, so a fixture amount changes in one place.
 */
export const RENT_ROLL_SEED = {
	l1: {
		rent: 1000,
		grace: 3,
		opening: 300,
		lastMonthRent: 1000,
		monthRent: 1000,
		monthReceipt: 400,
		lateFee: 50,
		voidedCharge: 25,
		credit: -100,
	},
	l2: {
		rent: 800,
		monthRent: 800,
		receipt: 500,
		receiptOnL1: 300,
		undatedCharge: 60,
	},
	l3: { rent: 850 },
	l4: { rent: 1500 },
	l5: {
		rent: 900,
		lastMonthRent: 900,
		lastMonthReceipt: 900,
		monthRent: 900,
	},
	lb: { rent: 700, monthRent: 700 },
} as const;

/** The fixture's fixed ids. */
const RENT_ROLL_IDS = {
	alphaCourt: "e1000000-0000-4000-8000-0000000000a1",
	betaHouse: "e1000000-0000-4000-8000-0000000000a2",
	gammaLofts: "e1000000-0000-4000-8000-0000000000a3",
	westPlace: "e1000000-0000-4000-8000-0000000000b1",
	u101: "e2000000-0000-4000-8000-000000000101",
	u102: "e2000000-0000-4000-8000-000000000102",
	u103: "e2000000-0000-4000-8000-000000000103",
	u104: "e2000000-0000-4000-8000-000000000104",
	u105: "e2000000-0000-4000-8000-000000000105",
	u201: "e2000000-0000-4000-8000-000000000201",
	u301: "e2000000-0000-4000-8000-000000000301",
	uW1: "e2000000-0000-4000-8000-0000000000b1",
	l1: "e4000000-0000-4000-8000-000000000001",
	l2: "e4000000-0000-4000-8000-000000000002",
	l3: "e4000000-0000-4000-8000-000000000003",
	l4: "e4000000-0000-4000-8000-000000000004",
	l5: "e4000000-0000-4000-8000-000000000005",
	l6: "e4000000-0000-4000-8000-000000000006",
	l7: "e4000000-0000-4000-8000-000000000007",
	l8: "e4000000-0000-4000-8000-000000000008",
	ld: "e4000000-0000-4000-8000-000000000009",
	lb: "e4000000-0000-4000-8000-0000000000b1",
} as const;

/** Owner B's ids: never in owner A's roll. */
const RENT_ROLL_OWNER_B_IDS: ReadonlySet<string> = new Set([
	RENT_ROLL_IDS.westPlace,
	RENT_ROLL_IDS.uW1,
	RENT_ROLL_IDS.lb,
]);

/** Owner A's ids, the excluded ones included: never in owner B's roll. */
const RENT_ROLL_OWNER_A_IDS: ReadonlySet<string> = new Set(
	Object.entries(RENT_ROLL_IDS)
		.filter(([, id]) => !RENT_ROLL_OWNER_B_IDS.has(id))
		.map(([, id]) => id),
);

/**
 * Owner A's rows no roll may show: the soft-deleted property and its unit and
 * lease, the soft-deleted unit and its lease, the soft-deleted lease and the
 * draft lease.
 */
const RENT_ROLL_EXCLUDED_IDS: ReadonlySet<string> = new Set([
	RENT_ROLL_IDS.gammaLofts,
	RENT_ROLL_IDS.u301,
	RENT_ROLL_IDS.l6,
	RENT_ROLL_IDS.u104,
	RENT_ROLL_IDS.l7,
	RENT_ROLL_IDS.l8,
	RENT_ROLL_IDS.ld,
]);

/** The ledger figures of a row; null on an untracked row, never 0. */
const RENT_ROLL_MONEY = [
	"charged",
	"received",
	"month_balance",
	"earlier_balance",
	"total_owed",
] as const;

/**
 * What get_lease_ledger_summary must print for L2 on the roll's owner's day:
 * one late line of 300, never the undated 60 charge (that would read 2 and
 * 360). The summary passes the raw due_date to rent_charge_is_late, so a line
 * with no due date is never late, the rule the roll must share (D-05).
 *
 * The 300 is the part of L2's rent paid by the receipt the fixture files
 * under L1's lease_id (Pitfall 6): the summary reads receipts by lease_id and
 * misses it, while the roll matches by charge_id and shows L2 paid. Only that
 * legacy shape splits them; production holds no such receipt (0 rows on
 * 2026-12-15), and rent_receipts_insert has refused one since D-29.
 */
export const EXPECTED_RENT_ROLL_L2_SUMMARY = {
	late_count: 1,
	late_amount: 300,
} as const;

/** Which of the fixture's printed late dates a row's days late count from. */
type RentRollLateKey = "l1" | "l5" | "lb";

type RentRollValue = number | boolean | string | null;

interface RentRollRowExpectation {
	/** Every key the row prints except days_late. */
	readonly fields: Readonly<Record<string, RentRollValue>>;
	/** days_late = the owner's day minus this late date; null when not late. */
	readonly lateOn: RentRollLateKey | null;
	/**
	 * What was paid toward the row's month lines, each line's payments capped
	 * at its amount (a credit adding nothing): null on an untracked or vacant
	 * row. Rows do not print it; the totals' `collected` sums it
	 * (_collection_rate_month_lines, fix list P0-2).
	 */
	readonly collected: number | null;
}

interface RentRollPropertyExpectation {
	readonly fields: Readonly<Record<string, RentRollValue>>;
	readonly subtotal: Readonly<Record<string, RentRollValue>>;
	readonly rows: readonly RentRollRowExpectation[];
}

interface RentRollExpectation {
	/** `month` = the 1st of the month this many months from today's. */
	readonly monthOffset: number;
	/** `earliest_month`, likewise. */
	readonly earliestMonthOffset: number | null;
	readonly totals: Readonly<Record<string, RentRollValue>>;
	readonly properties: readonly RentRollPropertyExpectation[];
}

interface RentRollLease {
	readonly unitId: string;
	readonly unitNumber: string;
	readonly leaseId: string;
	readonly status: string;
	readonly tenant: string;
	readonly rent: number;
}

interface RentRollLedger {
	readonly charged: number;
	readonly received: number;
	/** Received toward each month line, capped at the line's amount. */
	readonly collected: number;
	readonly earlier: number;
	readonly lateOn: RentRollLateKey | null;
}

/** A lease row: tracked with its ledger figures, or untracked (null). */
function rentRollLeaseRow(
	lease: RentRollLease,
	ledger: RentRollLedger | null,
): RentRollRowExpectation {
	const base = {
		kind: "lease",
		unit_id: lease.unitId,
		unit_number: lease.unitNumber,
		lease_id: lease.leaseId,
		lease_status: lease.status,
		tenant_name: lease.tenant,
		rent_amount: lease.rent,
	};
	if (ledger === null) {
		return {
			fields: {
				...base,
				tracked: false,
				charged: null,
				received: null,
				month_balance: null,
				earlier_balance: null,
				total_owed: null,
				has_month_charge: null,
			},
			lateOn: null,
			collected: null,
		};
	}
	const monthBalance = ledger.charged - ledger.received;
	return {
		fields: {
			...base,
			tracked: true,
			charged: ledger.charged,
			received: ledger.received,
			month_balance: monthBalance,
			earlier_balance: ledger.earlier,
			total_owed: monthBalance + ledger.earlier,
			has_month_charge: true,
		},
		lateOn: ledger.lateOn,
		collected: ledger.collected,
	};
}

/** A Vacant row: every lease field null. */
function rentRollVacantRow(
	unitId: string,
	unitNumber: string,
): RentRollRowExpectation {
	return {
		fields: {
			kind: "vacant",
			unit_id: unitId,
			unit_number: unitNumber,
			lease_id: null,
			lease_status: null,
			tenant_name: null,
			rent_amount: null,
			tracked: null,
			charged: null,
			received: null,
			month_balance: null,
			earlier_balance: null,
			total_owed: null,
			has_month_charge: null,
		},
		lateOn: null,
		collected: null,
	};
}

/** A figure summed over the tracked rows: null when there is none (D-04). */
function rentRollTrackedSum(
	rows: readonly RentRollRowExpectation[],
	key: string,
): number | null {
	const tracked = rows.filter((row) => row.fields["tracked"] === true);
	return tracked.length === 0
		? null
		: tracked.reduce((sum, row) => sum + Number(row.fields[key]), 0);
}

/** The rows' Collected summed over the tracked rows: null with none (D-04). */
function rentRollTrackedCollected(
	rows: readonly RentRollRowExpectation[],
): number | null {
	const tracked = rows.filter((row) => row.fields["tracked"] === true);
	return tracked.length === 0
		? null
		: tracked.reduce((sum, row) => sum + Number(row.collected), 0);
}

function rentRollCount(
	rows: readonly RentRollRowExpectation[],
	tracked: boolean,
): number {
	return rows.filter(
		(row) =>
			row.fields["kind"] === "lease" && row.fields["tracked"] === tracked,
	).length;
}

function rentRollProperty(
	id: string,
	name: string,
	address: string,
	rows: readonly RentRollRowExpectation[],
): RentRollPropertyExpectation {
	return {
		fields: {
			property_id: id,
			property_name: name,
			address_line1: address,
			unit_count: new Set(rows.map((row) => row.fields["unit_id"])).size,
		},
		subtotal: {
			...Object.fromEntries(
				RENT_ROLL_MONEY.map((key) => [key, rentRollTrackedSum(rows, key)]),
			),
			tracked_leases: rentRollCount(rows, true),
			untracked_leases: rentRollCount(rows, false),
		},
		rows,
	};
}

function rentRollExpectation(
	monthOffset: number,
	earliestMonthOffset: number | null,
	properties: readonly RentRollPropertyExpectation[],
): RentRollExpectation {
	const rows = properties.flatMap((property) => property.rows);
	return {
		monthOffset,
		earliestMonthOffset,
		totals: {
			...Object.fromEntries(
				RENT_ROLL_MONEY.map((key) => [key, rentRollTrackedSum(rows, key)]),
			),
			collected: rentRollTrackedCollected(rows),
			late_leases: rows.filter((row) => row.lateOn !== null).length,
			tracked_leases: rentRollCount(rows, true),
			untracked_leases: rentRollCount(rows, false),
			vacant_units: rows.filter((row) => row.fields["kind"] === "vacant")
				.length,
			units: new Set(rows.map((row) => row.fields["unit_id"])).size,
			properties: properties.length,
		},
		properties,
	};
}

const RENT_ROLL_L1: RentRollLease = {
	unitId: RENT_ROLL_IDS.u101,
	unitNumber: "101",
	leaseId: RENT_ROLL_IDS.l1,
	status: "active",
	tenant: "Ann Alpha",
	rent: RENT_ROLL_SEED.l1.rent,
};
const RENT_ROLL_L2: RentRollLease = {
	unitId: RENT_ROLL_IDS.u103,
	unitNumber: "103",
	leaseId: RENT_ROLL_IDS.l2,
	status: "ended",
	tenant: "Bo Alpha",
	rent: RENT_ROLL_SEED.l2.rent,
};
const RENT_ROLL_L3: RentRollLease = {
	unitId: RENT_ROLL_IDS.u103,
	unitNumber: "103",
	leaseId: RENT_ROLL_IDS.l3,
	status: "active",
	tenant: "Cy Alpha",
	rent: RENT_ROLL_SEED.l3.rent,
};
const RENT_ROLL_L4: RentRollLease = {
	unitId: RENT_ROLL_IDS.u201,
	unitNumber: "201",
	leaseId: RENT_ROLL_IDS.l4,
	status: "active",
	tenant: "Di Beta",
	rent: RENT_ROLL_SEED.l4.rent,
};
const RENT_ROLL_L5: RentRollLease = {
	unitId: RENT_ROLL_IDS.u105,
	unitNumber: "105",
	leaseId: RENT_ROLL_IDS.l5,
	status: "active",
	tenant: "Ed Alpha",
	rent: RENT_ROLL_SEED.l5.rent,
};
const RENT_ROLL_LB: RentRollLease = {
	unitId: RENT_ROLL_IDS.uW1,
	unitNumber: "W1",
	leaseId: RENT_ROLL_IDS.lb,
	status: "active",
	tenant: "Jo West",
	rent: RENT_ROLL_SEED.lb.rent,
};

const { l1: SEED_L1, l2: SEED_L2, l5: SEED_L5, lb: SEED_LB } = RENT_ROLL_SEED;

/**
 * What `scripts/migration-replay-rent-roll.sql` must print, by call; every
 * figure is the seed's arithmetic (the fixture's header lists the seed):
 *
 * a_current (this month, as owner A):
 *   Alpha Court
 *     101 L1: Charged = this month's rent + the late fee + the credit (the
 *       voided manual charge and its reversal net out: neither counts);
 *       Received = the 400 receipt; Earlier = the opening line (always
 *       Earlier) + last month's unpaid rent; days late from last month's
 *       rent, the oldest late line (its 1st + grace 3).
 *     102 Vacant: its only lease is a draft.
 *     103 L2 then L3 (move-out, move-in: two rows, by start date): L2's rent
 *       paid in full by its own 500 and the 300 whose lease_id names L1 (by
 *       charge_id, Pitfall 6), and tracked though its ledger starts on
 *       the month's 5th; its 60 manual charge has no due date, so it is
 *       charged this month (placed by its period, the 1st) and owed, but never
 *       late, so L2 adds no days late; the ledger summary leaves that line out
 *       too, though it reports one late line of 300 for L2: the part of its
 *       rent paid by the receipt filed under L1's lease_id, which the summary,
 *       reading receipts by lease_id, misses (Pitfall 6); L3 untracked, every
 *       figure null.
 *     105 L5: this month's rent unpaid, late from the 2nd (due the 1st,
 *       grace 0); last month's paid in full.
 *   Beta House
 *     201 L4: tracked only from next month, so untracked (its 70 charge is
 *       never read) and the subtotal figures are null, not 0.
 *   Gamma Lofts (soft-deleted), unit 104 (soft-deleted), L8 (soft-deleted
 *   lease) and the draft lease: no row. Totals over tracked rows only;
 *   untracked L3 and L4 counted.
 * a_previous (last month, as owner A): L1's Charged = last month's rent, its
 *   Earlier = the opening line dated in that month (never Month balance); L2
 *   untracked (tracked from this month's 5th); L5 paid in full and NOT late, though
 *   this month's rent is (D-28: lines due by the month's end only).
 * b_current (this month, as owner B): West Place only.
 * earliest_month: the 1st of last month (L8's earlier start is a soft-deleted
 * lease's).
 * totals.collected (_collection_rate_month_lines, fix list P0-2): each tracked
 * row's receipts toward its month lines, capped at each line's amount, a
 * credit adding nothing. No line of this seed is overpaid, so it equals
 * Received (1200, 900, 0); the collection-rate fixture carries the cap.
 */
export const EXPECTED_RENT_ROLL: Readonly<
	Record<"a_current" | "a_previous" | "b_current", RentRollExpectation>
> = {
	a_current: rentRollExpectation(0, -1, [
		rentRollProperty(RENT_ROLL_IDS.alphaCourt, "Alpha Court", "1 Roll St", [
			rentRollLeaseRow(RENT_ROLL_L1, {
				charged: SEED_L1.monthRent + SEED_L1.lateFee + SEED_L1.credit,
				received: SEED_L1.monthReceipt,
				collected: Math.min(SEED_L1.monthReceipt, SEED_L1.monthRent),
				earlier: SEED_L1.opening + SEED_L1.lastMonthRent,
				lateOn: "l1",
			}),
			rentRollVacantRow(RENT_ROLL_IDS.u102, "102"),
			rentRollLeaseRow(RENT_ROLL_L2, {
				charged: SEED_L2.monthRent + SEED_L2.undatedCharge,
				received: SEED_L2.receipt + SEED_L2.receiptOnL1,
				collected: Math.min(
					SEED_L2.receipt + SEED_L2.receiptOnL1,
					SEED_L2.monthRent,
				),
				earlier: 0,
				lateOn: null,
			}),
			rentRollLeaseRow(RENT_ROLL_L3, null),
			rentRollLeaseRow(RENT_ROLL_L5, {
				charged: SEED_L5.monthRent,
				received: 0,
				collected: 0,
				earlier: SEED_L5.lastMonthRent - SEED_L5.lastMonthReceipt,
				lateOn: "l5",
			}),
		]),
		rentRollProperty(RENT_ROLL_IDS.betaHouse, "Beta House", "2 Roll St", [
			rentRollLeaseRow(RENT_ROLL_L4, null),
		]),
	]),
	a_previous: rentRollExpectation(-1, -1, [
		rentRollProperty(RENT_ROLL_IDS.alphaCourt, "Alpha Court", "1 Roll St", [
			rentRollLeaseRow(RENT_ROLL_L1, {
				charged: SEED_L1.lastMonthRent,
				received: 0,
				collected: 0,
				earlier: SEED_L1.opening,
				lateOn: "l1",
			}),
			rentRollVacantRow(RENT_ROLL_IDS.u102, "102"),
			rentRollLeaseRow(RENT_ROLL_L2, null),
			rentRollLeaseRow(RENT_ROLL_L5, {
				charged: SEED_L5.lastMonthRent,
				received: SEED_L5.lastMonthReceipt,
				collected: Math.min(SEED_L5.lastMonthReceipt, SEED_L5.lastMonthRent),
				earlier: 0,
				lateOn: null,
			}),
		]),
		rentRollProperty(RENT_ROLL_IDS.betaHouse, "Beta House", "2 Roll St", [
			rentRollLeaseRow(RENT_ROLL_L4, null),
		]),
	]),
	b_current: rentRollExpectation(0, -1, [
		rentRollProperty(RENT_ROLL_IDS.westPlace, "West Place", "4 Roll St", [
			rentRollLeaseRow(RENT_ROLL_LB, {
				charged: SEED_LB.monthRent,
				received: 0,
				collected: 0,
				earlier: 0,
				lateOn: "lb",
			}),
		]),
	]),
};

/** The rows of a printed roll, each a JSON object; [] when it has none. */
function rentRollRows(
	roll: Record<string, unknown> | null,
): Record<string, unknown>[] {
	const properties = roll?.["properties"];
	if (!Array.isArray(properties)) return [];
	return properties.flatMap((property) => {
		const rows = asJsonObject(property)?.["rows"];
		return Array.isArray(rows)
			? rows.flatMap((row) => {
					const object = asJsonObject(row);
					return object === null ? [] : [object];
				})
			: [];
	});
}

/** The property objects of a printed roll; [] when it has none. */
function rentRollProperties(
	roll: Record<string, unknown> | null,
): Record<string, unknown>[] {
	const properties = roll?.["properties"];
	if (!Array.isArray(properties)) return [];
	return properties.flatMap((property) => {
		const object = asJsonObject(property);
		return object === null ? [] : [object];
	});
}

/** The ids a printed roll names: properties, units and leases. */
function rentRollNamedIds(roll: Record<string, unknown> | null): string[] {
	return [
		...rentRollProperties(roll).map((property) => property["property_id"]),
		...rentRollRows(roll).flatMap((row) => [row["unit_id"], row["lease_id"]]),
	].filter((id): id is string => typeof id === "string");
}

/** The printed row for `leaseId`, or null. */
function rentRollRowFor(
	roll: Record<string, unknown> | null,
	leaseId: string,
): Record<string, unknown> | null {
	return rentRollRows(roll).find((row) => row["lease_id"] === leaseId) ?? null;
}

/** The expected row for `leaseId` in `label`'s roll. */
function expectedRentRollRow(
	label: keyof typeof EXPECTED_RENT_ROLL,
	leaseId: string,
): Readonly<Record<string, RentRollValue>> {
	return (
		EXPECTED_RENT_ROLL[label].properties
			.flatMap((property) => property.rows)
			.find((row) => row.fields["lease_id"] === leaseId)?.fields ?? {}
	);
}

/** Whether `actual` is the number `expected` moved by `delta`. */
function rentRollMovedBy(
	actual: unknown,
	expected: RentRollValue | undefined,
	delta: number,
): boolean {
	return (
		typeof actual === "number" &&
		typeof expected === "number" &&
		Math.round((actual - expected - delta) * 100) === 0
	);
}

/** The sum of rent_amount over an expectation's tracked lease rows. */
function rentRollTrackedRent(rows: readonly RentRollRowExpectation[]): number {
	return rows
		.filter((row) => row.fields["tracked"] === true)
		.reduce((sum, row) => sum + Number(row.fields["rent_amount"]), 0);
}

/** The late dates the fixture must print, from the day it ran. */
function expectedRentRollLateOn(today: string): Record<string, string | null> {
	return {
		l1: shiftYmd(monthStartYmd(today, -1), SEED_L1.grace),
		l5: monthStartYmd(today, 0),
		lb: monthStartYmd(today, 0),
	};
}

/**
 * The monthly rent roll (ROLL-01, ROLL-04; D-01..D-04, D-23, D-28) must list
 * every live unit (a Vacant row when nothing runs on it, a row per lease when
 * two do), take every figure from the ledger (receipts by charge_id, voided
 * pairs out, credits subtracting, opening lines in Earlier balance, never a
 * lease's rent_amount), print null and never 0 for a lease the ledger does not
 * track, count days late only over lines due by the month's end, keep each
 * owner to its own rows and refuse a caller with no user.
 *
 * Production has no staging: this replay is where get_rent_roll's money is
 * executed before the owner-gated apply. The plan's named defects come before
 * the expectation loop because each has a cause a mismatch line would not
 * say.
 */
export function assertRentRoll(raw: string): AssertionResult {
	const rollText = raw.trim();
	if (rollText === "") {
		return {
			ok: false,
			message:
				"empty rent roll output: the fixture did not run. psql ran scripts/migration-replay-rent-roll.sql without producing its one JSON line, so this is a broken fixture or query (an owner not seeded, or a seed insert refused), NOT a decision about the roll.",
		};
	}
	const rollParsed = parseJsonObject(rollText);
	if (rollParsed === null) {
		return {
			ok: false,
			message: `the rent roll fixture did not print a JSON object, read ${JSON.stringify(rollText)}. The fixture's final select or the psql flags (-t -A -q) changed, so nothing here can compare an outcome.`,
		};
	}
	const today = rollParsed["today"];
	const ownerDay = typeof today === "string" ? shiftYmd(today, 1) : null;
	if (typeof today !== "string" || ownerDay === null) {
		return {
			ok: false,
			message: `the rent roll fixture printed no calendar day as today (read ${JSON.stringify(today)}), and every month and days-late figure here is relative to it. The fixture's \`today\` row changed.`,
		};
	}
	const rolls = {
		a_current: asJsonObject(rollParsed["a_current"]),
		a_previous: asJsonObject(rollParsed["a_previous"]),
		b_current: asJsonObject(rollParsed["b_current"]),
	};
	const ownerARolls = [
		["a_current", rolls.a_current],
		["a_previous", rolls.a_previous],
	] as const;

	// THE DEFECT THIS CHECK EXISTS FOR (D-23): get_rent_roll is SECURITY
	// DEFINER and bypasses RLS; with no caller, auth.uid() is null and every
	// owner filter compares with null. It must refuse, not answer.
	if (rollParsed["anon_error"] !== "42501") {
		return {
			ok: false,
			message: `a caller with no user got ${JSON.stringify(rollParsed["anon_error"])} from get_rent_roll, not 42501: the function must raise 42501 when (select auth.uid()) is null, before reading a row (D-23, _rent_roll.sql).`,
		};
	}

	// THE DEFECT THIS CHECK EXISTS FOR (D-23): a DEFINER read that loses one
	// owner filter shows another owner's property, unit or lease.
	for (const [label, roll] of [
		...ownerARolls,
		["b_current", rolls.b_current],
	] as const) {
		const foreign =
			label === "b_current" ? RENT_ROLL_OWNER_A_IDS : RENT_ROLL_OWNER_B_IDS;
		const leaked = rentRollNamedIds(roll).filter((id) => foreign.has(id));
		if (leaked.length > 0) {
			return {
				ok: false,
				message: `cross-owner row: ${label} shows ${leaked.join(", ")}, which the other owner owns. Every read in get_rent_roll (properties, units, leases, tenants, charges, receipts) must be filtered by the caller's (select auth.uid()) (D-23, _rent_roll.sql).`,
			};
		}
	}

	// THE DEFECT THIS CHECK EXISTS FOR (D-01): the roll lists live units and
	// running leases; a soft-deleted unit or property, a soft-deleted lease or
	// a draft is not a tenancy.
	for (const [label, roll] of ownerARolls) {
		const excluded = rentRollNamedIds(roll).filter((id) =>
			RENT_ROLL_EXCLUDED_IDS.has(id),
		);
		if (excluded.length > 0) {
			return {
				ok: false,
				message: `a soft-deleted unit, property or lease, or a draft lease, is in the roll: ${label} shows ${excluded.join(", ")}. get_rent_roll must skip units and properties with status 'inactive' and leases in draft, pending_signature or inactive (D-01, _rent_roll.sql).`,
			};
		}
	}

	// THE DEFECT THIS CHECK EXISTS FOR (ROLL-04, D-04): an untracked lease
	// (no ledger_start_date, or one after the month's end) has no ledger
	// figures, and a 0 there tells the owner nothing is owed.
	for (const [label, roll] of Object.entries(rolls)) {
		const untrackedFigures: [string, unknown][] = [
			...rentRollRows(roll)
				.filter((row) => row["tracked"] === false)
				.flatMap((row) =>
					[...RENT_ROLL_MONEY, "has_month_charge", "days_late"].map(
						(key): [string, unknown] => [
							`${label} lease ${String(row["lease_id"])}.${key}`,
							row[key],
						],
					),
				),
			...rentRollProperties(roll)
				.filter((property) => {
					const subtotal = asJsonObject(property["subtotal"]);
					return subtotal?.["tracked_leases"] === 0;
				})
				.flatMap((property) =>
					RENT_ROLL_MONEY.map((key): [string, unknown] => [
						`${label} ${String(property["property_name"])} subtotal.${key}`,
						asJsonObject(property["subtotal"])?.[key],
					]),
				),
		].filter(([, value]) => value !== null);
		const zero = untrackedFigures.find(([, value]) => value === 0);
		if (zero !== undefined) {
			return {
				ok: false,
				message: `untracked lease shown as $0: ${zero[0]} reads 0. A lease the ledger does not track for the month (ledger_start_date null or after its end) must print null for every figure, and a subtotal or total over no tracked lease must be null, never 0 (ROLL-04, D-04, _rent_roll.sql).`,
			};
		}
		const shown = untrackedFigures[0];
		if (shown !== undefined) {
			return {
				ok: false,
				message: `untracked lease shows a ledger figure: ${shown[0]} reads ${JSON.stringify(shown[1])}. An untracked lease's ledger rows are never read; every figure must be null (ROLL-04, D-04, _rent_roll.sql).`,
			};
		}
	}

	// THE DEFECT THIS CHECK EXISTS FOR (D-01): a roll built from leases
	// rather than units drops the unit nothing runs on.
	for (const [label, roll] of ownerARolls) {
		const vacant = rentRollRows(roll).some(
			(row) =>
				row["unit_id"] === RENT_ROLL_IDS.u102 && row["kind"] === "vacant",
		);
		if (roll !== null && !vacant) {
			return {
				ok: false,
				message: `vacant unit dropped: ${label} has no Vacant row for unit 102, whose only lease is a draft. Every live unit with no running lease must appear as a Vacant row (D-01, _rent_roll.sql).`,
			};
		}
	}

	// THE DEFECT THIS CHECK EXISTS FOR (D-01): one row per unit hides the
	// lease that ended this month or the one that began.
	const unit103 = rentRollRows(rolls.a_current).filter(
		(row) => row["unit_id"] === RENT_ROLL_IDS.u103,
	);
	if (unit103.length === 1) {
		return {
			ok: false,
			message: `move-out and move-in merged: a_current shows one row for unit 103, where L2 ended on the 10th and L3 began on the 15th. Each lease overlapping the month is its own row, ordered by start date (D-01, _rent_roll.sql).`,
		};
	}

	const l1Current = rentRollRowFor(rolls.a_current, RENT_ROLL_IDS.l1);
	const l1CurrentExpected = expectedRentRollRow("a_current", RENT_ROLL_IDS.l1);

	// THE DEFECT THIS CHECK EXISTS FOR (D-02): a voided line (a reversal, or
	// one a reversal names) is not a charge; counting either half of the pair
	// moves Charged by its amount.
	if (
		rentRollMovedBy(
			l1Current?.["charged"],
			l1CurrentExpected["charged"],
			SEED_L1.voidedCharge,
		) ||
		rentRollMovedBy(
			l1Current?.["charged"],
			l1CurrentExpected["charged"],
			-SEED_L1.voidedCharge,
		)
	) {
		return {
			ok: false,
			message: `voided manual charge counted in Charged: L1's Charged is ${String(l1Current?.["charged"])}, ${String(SEED_L1.voidedCharge)} off ${String(l1CurrentExpected["charged"])}. A line with reverses_id, or one another line reverses, must be left out of every figure (D-02, _rent_roll.sql).`,
		};
	}

	// THE DEFECT THIS CHECK EXISTS FOR (D-02): an opening line is the balance
	// carried in, owed before the ledger began; bucketed by its date it lands
	// in the month it is dated in.
	const l1Previous = rentRollRowFor(rolls.a_previous, RENT_ROLL_IDS.l1);
	const l1PreviousExpected = expectedRentRollRow(
		"a_previous",
		RENT_ROLL_IDS.l1,
	);
	if (
		rentRollMovedBy(
			l1Previous?.["month_balance"],
			l1PreviousExpected["month_balance"],
			SEED_L1.opening,
		) ||
		rentRollMovedBy(
			l1Previous?.["charged"],
			l1PreviousExpected["charged"],
			SEED_L1.opening,
		) ||
		rentRollMovedBy(
			l1Previous?.["earlier_balance"],
			l1PreviousExpected["earlier_balance"],
			-SEED_L1.opening,
		)
	) {
		return {
			ok: false,
			message: `opening balance counted in Month balance instead of Earlier balance: in a_previous, the month L1's ${String(SEED_L1.opening)} opening line is dated in, L1 reads Charged ${String(l1Previous?.["charged"])}, Month balance ${String(l1Previous?.["month_balance"])} and Earlier balance ${String(l1Previous?.["earlier_balance"])}. An opening line counts in Earlier balance in every month from its date on, never in Charged (D-02, _rent_roll.sql).`,
		};
	}

	// THE DEFECT THIS CHECK EXISTS FOR (Pitfall 6): a receipt pays the charge
	// it names. Matched by its lease_id, the 300 recorded with L1's lease_id
	// against L2's rent moves from L2 to L1.
	const l2Current = rentRollRowFor(rolls.a_current, RENT_ROLL_IDS.l2);
	if (
		rentRollMovedBy(
			l1Current?.["received"],
			l1CurrentExpected["received"],
			SEED_L2.receiptOnL1,
		) ||
		rentRollMovedBy(
			l2Current?.["received"],
			expectedRentRollRow("a_current", RENT_ROLL_IDS.l2)["received"],
			-SEED_L2.receiptOnL1,
		)
	) {
		return {
			ok: false,
			message: `receipt attributed by lease_id: L1 received ${String(l1Current?.["received"])} and L2 ${String(l2Current?.["received"])}, where the ${String(SEED_L2.receiptOnL1)} receipt naming L1's lease pays L2's charge. Received must join rent_receipts by charge_id, never lease_id (Pitfall 6, _rent_roll.sql).`,
		};
	}

	// THE DEFECT THIS CHECK EXISTS FOR (D-28): a past month's days late count
	// only lines due by that month's end. L5 paid last month in full; only
	// this month's rent, due after it, is late.
	const l5Previous = rentRollRowFor(rolls.a_previous, RENT_ROLL_IDS.l5);
	if (l5Previous !== null && l5Previous["days_late"] !== null) {
		return {
			ok: false,
			message: `a past month's days late counts a charge due after the month's end: a_previous shows L5 ${JSON.stringify(l5Previous["days_late"])} days late, though everything due by that month's end is paid and only this month's rent is late. Days late must consider only lines whose due date is on or before the month's end (D-28, _rent_roll.sql).`,
		};
	}

	// THE DEFECT THIS CHECK EXISTS FOR (D-05): one late rule for the ledger.
	// get_lease_ledger_summary (the ledger tab) passes a line's raw due_date
	// to rent_charge_is_late, so a line with no due date is never late there;
	// a roll that reads such a line's period start as its due date shows the
	// lease late while its ledger tab shows nothing late.
	const l2Summary = asJsonObject(rollParsed["l2_summary"]);
	if (l2Current !== null && l2Current["days_late"] !== null) {
		return {
			ok: false,
			message: `undated charge counted late: a_current shows L2 ${JSON.stringify(l2Current["days_late"])} days late, though its only unpaid line (a ${String(SEED_L2.undatedCharge)} manual charge) has no due date, and get_lease_ledger_summary never counts a line without a due date late (it reports ${JSON.stringify(l2Summary?.["late_amount"] ?? null)} late for L2, none of it that line). get_rent_roll must pass the line's raw due_date to rent_charge_is_late and to its late date, and use the coalesced date only to place the line in a month (D-05, _rent_late_followups.sql).`,
		};
	}

	// THE DEFECT THIS CHECK EXISTS FOR (D-02): rent_amount is the lease's
	// contract figure, printed for reference; summed, it reports scheduled
	// rent as money owed.
	for (const label of ["a_current", "a_previous", "b_current"] as const) {
		const roll = rolls[label];
		const expected = EXPECTED_RENT_ROLL[label];
		const inRow = rentRollRows(roll).find((row) => {
			if (row["tracked"] !== true || typeof row["lease_id"] !== "string") {
				return false;
			}
			const fields = expectedRentRollRow(label, row["lease_id"]);
			const rent = fields["rent_amount"];
			return (
				typeof rent === "number" &&
				RENT_ROLL_MONEY.some((key) =>
					rentRollMovedBy(row[key], fields[key], rent),
				)
			);
		});
		const totals = asJsonObject(roll?.["totals"]);
		const trackedRent = rentRollTrackedRent(
			expected.properties.flatMap((property) => property.rows),
		);
		const inTotal = RENT_ROLL_MONEY.find((key) =>
			rentRollMovedBy(totals?.[key], expected.totals[key], trackedRent),
		);
		if (inRow !== undefined || inTotal !== undefined) {
			return {
				ok: false,
				message: `a lease rent_amount inside a total: ${
					inRow !== undefined
						? `${label} lease ${String(inRow["lease_id"])} is off by its rent_amount`
						: `${label} totals.${String(inTotal)} is off by the tracked leases' rent_amount`
				}. Every figure comes from rent_charges and rent_receipts; rent_amount is a per-row reference and never enters a sum (D-02, _rent_roll.sql).`,
			};
		}
	}

	const rollMismatches: string[] = [];
	collectMismatches(
		"l2_summary",
		l2Summary,
		EXPECTED_RENT_ROLL_L2_SUMMARY,
		rollMismatches,
	);
	const lateOn = asJsonObject(rollParsed["late_on"]);
	collectMismatches(
		"late_on",
		lateOn,
		expectedRentRollLateOn(today),
		rollMismatches,
	);
	for (const label of ["a_current", "a_previous", "b_current"] as const) {
		const roll = rolls[label];
		const expected = EXPECTED_RENT_ROLL[label];
		collectMismatches(
			label,
			roll,
			{
				month: monthStartYmd(today, expected.monthOffset),
				today: ownerDay,
				earliest_month:
					expected.earliestMonthOffset === null
						? null
						: monthStartYmd(today, expected.earliestMonthOffset),
			},
			rollMismatches,
		);
		if (roll === null) continue;
		collectMismatches(
			`${label}.totals`,
			asJsonObject(roll["totals"]),
			expected.totals,
			rollMismatches,
		);
		const properties = rentRollProperties(roll);
		if (properties.length !== expected.properties.length) {
			rollMismatches.push(
				`${label}.properties: expected ${String(expected.properties.length)}, got ${String(properties.length)}`,
			);
		}
		expected.properties.forEach((property, index) => {
			const at = `${label}.properties[${String(index)}]`;
			const actual = properties[index] ?? null;
			collectMismatches(at, actual, property.fields, rollMismatches);
			if (actual === null) return;
			collectMismatches(
				`${at}.subtotal`,
				asJsonObject(actual["subtotal"]),
				property.subtotal,
				rollMismatches,
			);
			const rows = rentRollRows({ properties: [actual] });
			if (rows.length !== property.rows.length) {
				rollMismatches.push(
					`${at}.rows: expected ${String(property.rows.length)}, got ${String(rows.length)}`,
				);
			}
			property.rows.forEach((row, rowIndex) => {
				const lateDate =
					row.lateOn === null
						? null
						: expectedRentRollLateOn(today)[row.lateOn];
				collectMismatches(
					`${at}.rows[${String(rowIndex)}]`,
					rows[rowIndex] ?? null,
					{
						...row.fields,
						days_late:
							lateDate === null || lateDate === undefined
								? null
								: daysBetween(lateDate, ownerDay),
					},
					rollMismatches,
				);
			});
		});
	}

	if (rollMismatches.length > 0) {
		return {
			ok: false,
			message: `get_rent_roll does not return the roll phase 66.5 requires (_rent_ledger_late_rule, _rent_roll, _rent_late_followups, _rent_late_overflow_guard). EXPECTED_RENT_ROLL in scripts/migration-replay-assertions.ts gives every row, subtotal and total, and EXPECTED_RENT_ROLL_L2_SUMMARY the ledger summary, which leaves the undated line out as the roll must; fix the migration (or, if the fixture changed, both files together), not this check.\n${rollMismatches.join("\n")}`,
		};
	}
	return {
		ok: true,
		message: `get_rent_roll returns owner A's roll for ${monthStartYmd(today, 0)} and ${monthStartYmd(today, -1)} as the ledger has it: a Vacant row for the unit with only a draft lease, two rows for a mid-month move-out and move-in, a voided charge and its reversal out of Charged, credits subtracting, the opening line in Earlier balance, receipts counted by charge_id, days late from the oldest late line due by the month's end (owner's day ${ownerDay}) and never from a line with no due date, as the ledger summary has it, untracked leases null and counted (subtotal null when none is tracked), no soft-deleted unit, property or lease and no draft; owner B sees only its own roll and a caller with no user gets 42501`,
	};
}

/**
 * The leases `scripts/migration-replay-rent-late-alerts.sql` seeds whose rent
 * alerts: owner, id (the action URL names it), tenant, property and the unit
 * label unit_display_label gives the unit number.
 */
const RENT_LATE_LEASES = {
	L1: {
		owner: "a",
		id: "f4000000-0000-4000-8000-000000000001",
		tenant: "Ada Lane",
		property: "Elm Court",
		unitLabel: "Unit 4B",
	},
	L2: {
		owner: "a",
		id: "f4000000-0000-4000-8000-000000000002",
		tenant: "Bo Reyes",
		property: "Elm Court",
		unitLabel: "Main House",
	},
	LB: {
		owner: "b",
		id: "f4000000-0000-4000-8000-0000000000b1",
		tenant: "Cy Moss",
		property: "Oak Row",
		unitLabel: "Unit PH-A",
	},
} as const;

type RentLateLease = keyof typeof RENT_LATE_LEASES;

/** An alerting charge: its lease, amount and due date as days from today. */
interface RentLateCharge {
	readonly lease: RentLateLease;
	readonly amount: number;
	readonly dueOffset: number;
}

/** A charge the queue must never alert, and the defect its alert would be. */
interface RentLateExcluded {
	readonly ref: string;
	readonly defect: string;
	readonly rule: string;
}

/**
 * What `scripts/migration-replay-rent-late-alerts.sql` must print, on a chain
 * that carries _rent_ledger_late_rule, _rent_late_alerts,
 * _rent_late_followups and _rent_late_overflow_guard.
 *
 * counts: the first global queue run alerts R1, R7 and R8; the second finds
 * them all alerted (ROLL-02); the run scoped to L2 alerts R10 and not L1's
 * R11, which the next global run alerts.
 *
 * alerts: every rent_late_alerts row at the end, by charge. late_on_offset is
 * late_on minus today (due date plus grace). R7 (paid after its alert), R9
 * (created four days ago) and R12 (late_on four days ago) expired in the first
 * claim; R1 and R8 were claimed by it and R10 by the single-charge claim; R11
 * waits. The queue notified each row it inserted; R9 and R12 were inserted
 * directly, never notified.
 *
 * charges: what each notified alert's notification text reads, built from the
 * fixture's today: the charge's full amount, and "has not been paid in full",
 * which holds for R1 too, 400 of whose 1000 was paid before the queue ran. claimAll: the first claim's rows, owner B's with its
 * canceled status (D-25: the drain decides the email, the alert is never
 * dropped). labels: unit_display_label for each fixed input, the test checks
 * every one against formatUnitName. ownerAVisible and the three errors are
 * owner A's view: only its own six rows, and 42501 for an insert, the queue
 * and the claim.
 *
 * overflow: one block the fixture undoes at its end (_rent_late_overflow_guard).
 * Beside RX, owner B's rent line due 5874897-12-31 (the last day a date can
 * hold) on LB at grace 1, the global queue runs (queue_error "none") and
 * alerts R14 alone, owner A's line late in its window; the global claim runs,
 * expires the alert row put directly on RX (RX is not late) and claims R11
 * and R14. A grace of 30 on L2 is accepted and 31 refused with 23514
 * (leases_grace_period_days_check). A rent line on L2 due -infinity is
 * refused with 23514 (rent_charges_due_date_finite), and L2's
 * ledger_start_date is accepted at 9999-12-31 and refused at 294277-01-01
 * with 23514 (leases_ledger_start_date_check). Accepted, either can make
 * get_rent_roll raise 22008 for its owner: the -infinity line in every month
 * that tracks its lease, the far start date while it is the owner's earliest.
 *
 * batch: after everything above is printed, 10000 more late rent charges on
 * L1, every id below R13's, each with an alert row already, and then R13, late
 * and in its window: one global run must alert R13 alone. 10000 is the
 * queue's batch cap, so a queue that leaves the alerted charges to ON
 * CONFLICT spends its whole batch on them and returns 0.
 */
export const EXPECTED_RENT_LATE_ALERTS = {
	counts: { count1: 3, count2: 0, scoped: 1, global_after: 1 },
	alerts: {
		R1: {
			lease: "L1",
			owner: "a",
			late_on_offset: -2,
			delivery_status: "claimed",
			attempt_count: 1,
			notified_at_set: true,
		},
		R7: {
			lease: "L2",
			owner: "a",
			late_on_offset: -1,
			delivery_status: "expired",
			attempt_count: 0,
			notified_at_set: true,
		},
		R8: {
			lease: "LB",
			owner: "b",
			late_on_offset: -1,
			delivery_status: "claimed",
			attempt_count: 1,
			notified_at_set: true,
		},
		R9: {
			lease: "L2",
			owner: "a",
			late_on_offset: -2,
			delivery_status: "expired",
			attempt_count: 0,
			notified_at_set: false,
		},
		R10: {
			lease: "L2",
			owner: "a",
			late_on_offset: -3,
			delivery_status: "claimed",
			attempt_count: 1,
			notified_at_set: true,
		},
		R11: {
			lease: "L1",
			owner: "a",
			late_on_offset: -3,
			delivery_status: "pending",
			attempt_count: 0,
			notified_at_set: true,
		},
		R12: {
			lease: "L1",
			owner: "a",
			late_on_offset: -4,
			delivery_status: "expired",
			attempt_count: 0,
			notified_at_set: false,
		},
	},
	charges: {
		R1: { lease: "L1", amount: 1000, dueOffset: -4 },
		R7: { lease: "L2", amount: 900, dueOffset: -1 },
		R8: { lease: "LB", amount: 800, dueOffset: -1 },
		R10: { lease: "L2", amount: 900, dueOffset: -3 },
		R11: { lease: "L1", amount: 1000, dueOffset: -5 },
	},
	claimAll: [
		{
			ref: "R1",
			owner: "a",
			attempt_count: 1,
			late_on_offset: -2,
			subscription_status: "active",
			tenant_name: "Ada Lane",
			property_name: "Elm Court",
			unit_label: "Unit 4B",
			amount: 1000,
			due_offset: -4,
			grace_days: 2,
		},
		{
			ref: "R8",
			owner: "b",
			attempt_count: 1,
			late_on_offset: -1,
			subscription_status: "canceled",
			tenant_name: "Cy Moss",
			property_name: "Oak Row",
			unit_label: "Unit PH-A",
			amount: 800,
			due_offset: -1,
			grace_days: 0,
		},
	],
	claimScoped: ["R10"],
	expired: ["R12", "R7", "R9"],
	scopedAlerted: ["R10"],
	labels: [
		{ input: "4B", label: "Unit 4B" },
		{ input: "Main House", label: "Main House" },
		{ input: "   ", label: "Unnamed unit" },
		{ input: "PH-A", label: "Unit PH-A" },
		{ input: "b2", label: "Unit b2" },
		{ input: "Loft", label: "Loft" },
		{ input: "#12", label: "Unit #12" },
		{ input: " 4B", label: "Unit 4B" },
		{ input: null, label: "Unnamed unit" },
	],
	ownerAVisible: { total: 6, foreign: 0 },
	overflow: {
		queue_error: "none",
		queue_count: 1,
		alerted: ["R14"],
		claim_error: "none",
		claimed: ["R11", "R14"],
		rx_alert: "expired",
		grace_30_error: "none",
		grace_31_error: "23514",
		due_infinite_error: "23514",
		ledger_start_9999_error: "none",
		ledger_start_294277_error: "23514",
	},
	batch: { count: 1, r13_alerted: true },
	errors: {
		owner_a_insert_error: "42501",
		owner_a_queue_error: "42501",
		owner_a_claim_error: "42501",
	},
} as const satisfies {
	counts: Readonly<Record<string, number>>;
	alerts: Readonly<
		Record<string, Readonly<Record<string, string | number | boolean>>>
	>;
	charges: Readonly<Record<string, RentLateCharge>>;
	claimAll: ReadonlyArray<Readonly<Record<string, string | number>>>;
	claimScoped: readonly string[];
	expired: readonly string[];
	scopedAlerted: readonly string[];
	labels: ReadonlyArray<{
		readonly input: string | null;
		readonly label: string;
	}>;
	ownerAVisible: Readonly<Record<string, number>>;
	overflow: Readonly<Record<string, string | number | readonly string[]>>;
	batch: Readonly<Record<string, number | boolean>>;
	errors: Readonly<Record<string, string>>;
};

/**
 * The fixture's charges the queue must never alert (D-12, D-01, the 3-day
 * window, the grace period), each with the defect an alert for it would be.
 */
const RENT_LATE_EXCLUDED: readonly RentLateExcluded[] = [
	{
		ref: "R3",
		defect: "late fee alerted",
		rule: "only `rent` lines alert; late_fee and manual_charge lines never do (D-12)",
	},
	{
		ref: "R4",
		defect: "reversed charge alerted",
		rule: "a charge a reversal names is voided and never late",
	},
	{
		ref: "R5",
		defect: "paid charge alerted",
		rule: "a charge whose receipts cover its amount is not late (rent_charge_is_late)",
	},
	{
		ref: "R6",
		defect: "alert before the grace period ended",
		rule: "a charge is late only after due_date plus the grace period, so R6 (due two days ago, grace 2) is late from tomorrow",
	},
	{
		ref: "R2",
		defect: "alert outside the 3-day window",
		rule: "the queue alerts only charges whose late date is 1 to 3 days before today, so a backlog never alerts at once",
	},
	{
		ref: "RD",
		defect: "draft lease alerted",
		rule: "charges on a draft, pending_signature or inactive lease never alert",
	},
];

const RENT_LATE_MONTHS = [
	"Jan",
	"Feb",
	"Mar",
	"Apr",
	"May",
	"Jun",
	"Jul",
	"Aug",
	"Sep",
	"Oct",
	"Nov",
	"Dec",
] as const;

/** 'YYYY-MM-DD' as to_char(date, 'Mon FMDD, YYYY') prints it ("Dec 1, 2026"). */
function rentLateDueText(ymd: string): string {
	const [year, month, day] = ymd.split("-").map(Number);
	return `${RENT_LATE_MONTHS[(month ?? 1) - 1] ?? "?"} ${String(day)}, ${String(year)}`;
}

/** Dollars as to_char(amount, 'FM$999,999,990.00') prints them. */
function rentLateDollars(amount: number): string {
	return `$${amount.toLocaleString("en-US", {
		minimumFractionDigits: 2,
		maximumFractionDigits: 2,
	})}`;
}

/** The notification the queue must create for alert `ref`, on `today`. */
function expectedRentLateNotification(
	ref: keyof typeof EXPECTED_RENT_LATE_ALERTS.charges,
	today: string,
): Record<string, string> {
	const charge: RentLateCharge = EXPECTED_RENT_LATE_ALERTS.charges[ref];
	const lease = RENT_LATE_LEASES[charge.lease];
	const due = shiftYmd(today, charge.dueOffset) ?? today;
	return {
		owner: lease.owner,
		type: "rent_late",
		title: "Rent is late",
		message: `Rent of ${rentLateDollars(charge.amount)} due ${rentLateDueText(due)} for ${lease.tenant} at ${lease.property}, ${lease.unitLabel} has not been paid in full.`,
		entity_type: "lease",
		lease: charge.lease,
		action_url: `/leases/${lease.id}?tab=ledger`,
	};
}

/** A JSON array's elements, or [] for anything else. */
function jsonArrayOf(value: unknown): unknown[] {
	return Array.isArray(value) ? value : [];
}

/** The `ref` of each element of a printed claim (objects or bare refs). */
function rentLateRefs(value: unknown): string[] {
	return jsonArrayOf(value).map((entry) => {
		const object = asJsonObject(entry);
		return String(object === null ? entry : object["ref"]);
	});
}

/** Whether two JSON values print the same, key order ignored for objects. */
function sameJson(left: unknown, right: unknown): boolean {
	const canonical = (value: unknown): unknown => {
		if (Array.isArray(value)) return value.map(canonical);
		const object = asJsonObject(value);
		if (object === null) return value;
		return Object.fromEntries(
			Object.keys(object)
				.sort()
				.map((key) => [key, canonical(object[key])]),
		);
	};
	return JSON.stringify(canonical(left)) === JSON.stringify(canonical(right));
}

/**
 * The opening of the message for a write that a CHECK must refuse with
 * 23514, when the fixture printed something else for it: "none" means the
 * write went through; another SQLSTATE means something other than the CHECK
 * refused it, so the CHECK did not decide it; any other value (a missing
 * key, null, a number) is no SQLSTATE at all.
 */
function checkRefusalOpening(
	subject: string,
	printed: unknown,
	constraint: string,
): string {
	if (printed === "none") return `${subject} was accepted`;
	if (typeof printed === "string") {
		return `${subject} was refused with ${JSON.stringify(printed)}, not 23514, so ${constraint} did not decide it`;
	}
	return `no SQLSTATE was printed for ${subject}`;
}

/**
 * The late-rent alert migrations must alert each late rent charge exactly
 * once, in-app in the same transaction, and only rent lines late 1 to 3 days
 * on a live lease, a lapsed owner's included; the email claim must expire
 * what was paid, what is stale and what is out of the window before it
 * claims, take one charge when asked for one, and stay out of an owner's
 * reach.
 *
 * Production has no staging: this replay is where the queue and the claim
 * run against a ledger before the owner-gated apply. The plan's named
 * defects come before the expectation comparison because each has a cause a
 * mismatch line would not say.
 */
export function assertRentLateAlerts(raw: string): AssertionResult {
	const alertsText = raw.trim();
	if (alertsText === "") {
		return {
			ok: false,
			message:
				"empty late-rent alerts output: the fixture did not run. psql ran scripts/migration-replay-rent-late-alerts.sql without producing its one JSON line, so this is a broken fixture or query (an owner not seeded, or a seed insert refused), NOT a decision about the alerts.",
		};
	}
	const alertsParsed = parseJsonObject(alertsText);
	if (alertsParsed === null) {
		return {
			ok: false,
			message: `the late-rent alerts fixture did not print a JSON object, read ${JSON.stringify(alertsText)}. The fixture's final select or the psql flags (-t -A -q) changed, so nothing here can compare an outcome.`,
		};
	}
	const today = alertsParsed["today"];
	if (typeof today !== "string" || shiftYmd(today, 0) === null) {
		return {
			ok: false,
			message: `the late-rent alerts fixture printed no calendar day as today (read ${JSON.stringify(today)}), and every due date and notification text here is relative to it. The fixture's \`today\` row changed.`,
		};
	}
	const counts = asJsonObject(alertsParsed["counts"]);
	const alerts = asJsonObject(alertsParsed["alerts"]);
	const notifications = jsonArrayOf(alertsParsed["notifications"]);
	const claimAll = rentLateRefs(alertsParsed["claim_all"]);
	const expired = rentLateRefs(alertsParsed["expired"]);

	// THE DEFECT THIS CHECK EXISTS FOR (ROLL-02, D-11): a queue that does not
	// skip an alerted charge alerts it again on every run.
	if (isPositiveCount(counts?.["count2"])) {
		return {
			ok: false,
			message: `queue alerted twice: the second queue_rent_late_alerts() run returned ${String(counts?.["count2"])}, with nothing new to alert. A charge alerts once: rent_late_alerts.charge_id is the primary key and the insert must be ON CONFLICT (charge_id) DO NOTHING, notifying only the rows it inserted (ROLL-02, _rent_late_alerts.sql).`,
		};
	}

	// THE DEFECT THIS CHECK EXISTS FOR (D-12, D-01): each of these charges is
	// one selection rule, and an alert for it means the rule is gone. Before the
	// duplicate check, so an excluded charge's alert is named for its rule.
	for (const { ref, defect, rule } of RENT_LATE_EXCLUDED) {
		if (alerts !== null && Object.hasOwn(alerts, ref)) {
			return {
				ok: false,
				message: `${defect}: ${ref} has a rent_late_alerts row. ${rule} (_rent_late_alerts.sql queue_rent_late_alerts).`,
			};
		}
	}

	// THE DEFECT THIS CHECK EXISTS FOR (ROLL-02, D-24): a notification made
	// outside the insert's RETURNING loop (or by a second writer) shows the
	// owner one late charge twice.
	const notified = Object.keys(EXPECTED_RENT_LATE_ALERTS.charges).filter(
		(ref): ref is keyof typeof EXPECTED_RENT_LATE_ALERTS.charges =>
			Object.hasOwn(EXPECTED_RENT_LATE_ALERTS.charges, ref),
	);
	const expectedNotifications = notified.map((ref) => ({
		ref,
		notification: expectedRentLateNotification(ref, today),
	}));
	for (const { ref, notification } of expectedNotifications) {
		const copies = notifications.filter((actual) =>
			sameJson(actual, notification),
		).length;
		if (copies > 1) {
			return {
				ok: false,
				message: `in-app alert duplicated: ${ref}'s rent_late notification appears ${String(copies)} times. queue_rent_late_alerts must call create_notification once per row its insert returned, in the same loop (ROLL-02, D-24, _rent_late_alerts.sql).`,
			};
		}
	}

	// THE DEFECT THIS CHECK EXISTS FOR (D-25): the in-app alert is never gated
	// on the plan; only the email drain reads the status.
	if (
		alerts !== null &&
		(!Object.hasOwn(alerts, "R8") ||
			!notifications.some((actual) => asJsonObject(actual)?.["lease"] === "LB"))
	) {
		return {
			ok: false,
			message: `lapsed owner's in-app alert dropped: owner B (subscription_status canceled) has late rent R8 but ${Object.hasOwn(alerts, "R8") ? "no rent_late notification" : "no rent_late_alerts row"}. The queue must not filter on the plan; the drain decides the email (D-25, _rent_late_alerts.sql).`,
		};
	}

	// THE DEFECT THIS CHECK EXISTS FOR (D-24): R7 was paid after its alert;
	// mailing it tells the owner a paid charge is late.
	if (
		claimAll.includes("R7") ||
		(Array.isArray(alertsParsed["expired"]) && !expired.includes("R7"))
	) {
		return {
			ok: false,
			message: `since-paid alert emailed: R7 was paid in full after its alert was queued, and the claim ${claimAll.includes("R7") ? "returned it" : "did not expire it"}. claim_rent_late_alerts must expire a row whose charge rent_charge_is_late no longer calls late before it claims (D-24, _rent_late_alerts.sql).`,
		};
	}

	// THE DEFECT THIS CHECK EXISTS FOR (Pitfall 8): rows that waited while the
	// email flag was off must not all mail the day it is turned on.
	if (claimAll.includes("R9")) {
		return {
			ok: false,
			message: `stale backlog emailed: R9's alert row was created four days ago and the claim returned it. claim_rent_late_alerts must expire a row created more than 3 days ago, so turning rent_late_delivery_enabled on mails no backlog (Pitfall 8, _rent_late_alerts.sql).`,
		};
	}
	if (claimAll.includes("R12")) {
		return {
			ok: false,
			message: `out-of-window alert emailed: R12's late_on is four days before today and the claim returned it. claim_rent_late_alerts must expire a row whose late_on is more than 3 days before today (Pitfall 8, _rent_late_alerts.sql).`,
		};
	}

	// THE DEFECT THIS CHECK EXISTS FOR (D-24, plan 26): the single
	// verification send claims one charge, never the queue.
	const claimScoped = rentLateRefs(alertsParsed["claim_scoped"]);
	if (claimScoped.some((ref) => ref !== "R10")) {
		return {
			ok: false,
			message: `the single-charge claim took another alert: claim_rent_late_alerts(100, R10) returned ${JSON.stringify(claimScoped)}. p_charge_id must restrict both the expire and the claim step to that charge (D-24, _rent_late_alerts.sql).`,
		};
	}

	// THE DEFECT THIS CHECK EXISTS FOR (D-13): the alert opens the lease on
	// its ledger tab, where the late charge is.
	const noTab = notifications
		.map((actual) => asJsonObject(actual)?.["action_url"])
		.find((url) => typeof url !== "string" || !url.endsWith("?tab=ledger"));
	if (notifications.length > 0 && noTab !== undefined) {
		return {
			ok: false,
			message: `action URL without ?tab=ledger: a rent_late notification links to ${JSON.stringify(noTab)}. The action URL must be /leases/<id>?tab=ledger (D-13, _rent_late_alerts.sql).`,
		};
	}

	// THE DEFECT THIS CHECK EXISTS FOR (UI-27): "unpaid rent" holds "paid
	// rent", a phrase the copy guard rejects everywhere.
	const unpaidRent = notifications
		.map((actual) => asJsonObject(actual)?.["message"])
		.find(
			(message) =>
				typeof message === "string" &&
				message.toLowerCase().includes("unpaid rent"),
		);
	if (unpaidRent !== undefined) {
		return {
			ok: false,
			message: `a notification says "unpaid rent": ${JSON.stringify(unpaidRent)}. The copy says "Rent of $X due <date> for <tenant> at <place> has not been paid in full", never "unpaid rent", which holds the banned "paid rent" (UI-27, _rent_late_followups.sql).`,
		};
	}

	// THE DEFECT THIS CHECK EXISTS FOR (UI-SPEC S9): the alert shows the
	// charge's full amount and fires for a part-paid charge too (R1), so "is
	// unpaid" tells the owner nothing was paid. The email the drain sends says
	// the rent "has not been paid in full"; the in-app text says the same.
	const calledUnpaid = notifications
		.map((actual) => asJsonObject(actual)?.["message"])
		.find(
			(message) =>
				typeof message === "string" && message.includes(" is unpaid"),
		);
	if (calledUnpaid !== undefined) {
		return {
			ok: false,
			message: `a late-rent notification calls the charge unpaid: ${JSON.stringify(calledUnpaid)}. It shows the charge's full amount and alerts a part-paid charge as well, so it must read "Rent of $X due <date> for <tenant> at <place> has not been paid in full." (the send-rent-late-alerts email's longer sentence ends the same way) (UI-SPEC S9, _rent_late_followups.sql).`,
		};
	}

	// THE DEFECT THIS CHECK EXISTS FOR (D-11, D-12): the queue caps its insert
	// at 10000 rows ordered by charge id. An alerted charge stays a candidate
	// for 3 days; left to ON CONFLICT, the alerted charges fill the batch and
	// a newly late charge can leave its window with no alert.
	const batch = asJsonObject(alertsParsed["batch"]);
	if (batch !== null && batch["r13_alerted"] !== true) {
		return {
			ok: false,
			message: `alerted charges filled the queue's batch: with 10000 charges already alerted, every id below R13's, queue_rent_late_alerts() returned ${JSON.stringify(batch["count"])} and left R13, late and in its window, without an alert. The insert's select must leave out a charge that already has a rent_late_alerts row (NOT EXISTS) before its order by c.id limit 10000, keeping ON CONFLICT (charge_id) DO NOTHING for a concurrent run (D-11, D-12, _rent_late_followups.sql).`,
		};
	}

	// THE DEFECT THIS CHECK EXISTS FOR (ROLL-02, D-12): the queue reads every
	// owner's ledger in one call, so a date one owner set that overflows
	// (22008) would stop every owner's alerts.
	const overflow = asJsonObject(alertsParsed["overflow"]);
	if (overflow !== null && overflow["queue_error"] !== "none") {
		return {
			ok: false,
			message: `an owner's row stopped the global queue: beside owner B's rent line due 5874897-12-31 on a lease with grace 1, queue_rent_late_alerts() gave ${JSON.stringify(overflow["queue_error"])}, not "none", so no owner would get that day's alerts. Neither the late rule nor the queue's window may add the grace to an owner's due date: rent_charge_is_late tests p_due_date < p_today - grace, and the window is c.due_date between current_date - 3 - grace and current_date - 1 - grace (_rent_late_overflow_guard.sql).`,
		};
	}

	// THE DEFECT THIS CHECK EXISTS FOR (D-24): the drain's claim reads every
	// owner's alerts in one call, and the drain answers 500 when it fails.
	if (overflow !== null && overflow["claim_error"] !== "none") {
		return {
			ok: false,
			message: `an owner's row stopped the global claim: with an alert row on owner B's rent line due 5874897-12-31 (grace 1), claim_rent_late_alerts(100) gave ${JSON.stringify(overflow["claim_error"])}, not "none", so the drain would answer 500 for every owner until that row left the claim's 3-day window. Its expiry check calls rent_charge_is_late, which must test p_due_date < p_today - grace, never add the grace to the due date (_rent_late_overflow_guard.sql).`,
		};
	}

	// THE DEFECT THIS CHECK EXISTS FOR (D-05): the grace is a lease term an
	// owner writes through the API; only a CHECK bounds it for every writer.
	if (overflow !== null && overflow["grace_31_error"] !== "23514") {
		return {
			ok: false,
			message: `${checkRefusalOpening("a grace period past 30 days", overflow["grace_31_error"], "leases_grace_period_days_check")}: setting L2's grace_period_days to 31 gave ${JSON.stringify(overflow["grace_31_error"])}, not 23514. leases_grace_period_days_check must bound it to 0..30, the app's zod bound, so no row can push the late rule's date math out of range (_rent_late_overflow_guard.sql).`,
		};
	}

	// THE DEFECT THIS CHECK EXISTS FOR (ROLL-01, D-05): an owner posts a ledger
	// line through the API with any due date. An owed rent line due -infinity
	// is late by the rule, its late date stays -infinity, and get_rent_roll's
	// days late cannot subtract it.
	if (overflow !== null && overflow["due_infinite_error"] !== "23514") {
		return {
			ok: false,
			message: `${checkRefusalOpening("a rent line due -infinity", overflow["due_infinite_error"], "rent_charges_due_date_finite")}: inserting one on L2 gave ${JSON.stringify(overflow["due_infinite_error"])}, not 23514. rent_charges_due_date_finite must refuse an infinite due date: the late rule calls such a line late while it is owed, its late date stays -infinity, and get_rent_roll's days late (the owner's day minus that date) raises 22008, so the owner's rent roll fails for every month that tracks the lease (_rent_late_overflow_guard.sql).`,
		};
	}

	// THE DEFECT THIS CHECK EXISTS FOR (ROLL-01): an owner sets a lease's
	// ledger start through start_lease_ledger or a lease insert, and
	// get_rent_roll truncates the earliest one to its month as a timestamptz.
	if (overflow !== null && overflow["ledger_start_294277_error"] !== "23514") {
		return {
			ok: false,
			message: `${checkRefusalOpening("a ledger start date past a four-digit year", overflow["ledger_start_294277_error"], "leases_ledger_start_date_check")}: setting L2's ledger_start_date to 294277-01-01 gave ${JSON.stringify(overflow["ledger_start_294277_error"])}, not 23514. leases_ledger_start_date_check must hold it to 0001-01-01..9999-12-31: get_rent_roll's earliest month truncates the owner's earliest ledger_start_date as a timestamptz, whose range ends before 294277, and raises 22008, so while that date is the owner's earliest their rent roll fails for every month (_rent_late_overflow_guard.sql).`,
		};
	}

	// THE DEFECT THIS CHECK EXISTS FOR (D-13): the email and the in-app text
	// name the unit as the app does, formatUnitName
	// (src/lib/formatters/unit-label.ts).
	const labels = jsonArrayOf(alertsParsed["labels"]);
	const wrongLabel = EXPECTED_RENT_LATE_ALERTS.labels.find(
		(expected, index) => !sameJson(labels[index], expected),
	);
	if (labels.length > 0 && wrongLabel !== undefined) {
		return {
			ok: false,
			message: `unit label differs from formatUnitName: for ${JSON.stringify(wrongLabel.input)} unit_display_label printed ${JSON.stringify(asJsonObject(labels[EXPECTED_RENT_LATE_ALERTS.labels.indexOf(wrongLabel)])?.["label"] ?? null)}, the app prints ${JSON.stringify(wrongLabel.label)}. public.unit_display_label must stay the SQL twin of formatUnitName (_rent_late_alerts.sql).`,
		};
	}

	// THE DEFECT THIS CHECK EXISTS FOR (T-66.5-26): the queue is SECURITY
	// DEFINER and global; an owner that can run it alerts every account.
	if (alertsParsed["owner_a_queue_error"] !== "42501") {
		return {
			ok: false,
			message: `an owner can run the queue: queue_rent_late_alerts() as owner A gave ${JSON.stringify(alertsParsed["owner_a_queue_error"])}, not 42501. EXECUTE must be revoked from public, anon and authenticated and granted to service_role only (_rent_late_alerts.sql).`,
		};
	}

	// THE DEFECT THIS CHECK EXISTS FOR (T-66.5-25): owners read their own
	// alerts only; the table holds every owner's.
	const visible = asJsonObject(alertsParsed["owner_a_visible"]);
	if (isPositiveCount(visible?.["foreign"])) {
		return {
			ok: false,
			message: `an owner reads another owner's alert: owner A sees ${String(visible?.["foreign"])} rent_late_alerts row(s) it does not own. The one SELECT policy must be owner_user_id = (select auth.uid()) (_rent_late_alerts.sql).`,
		};
	}

	const alertMismatches: string[] = [];
	collectMismatches(
		"counts",
		counts,
		EXPECTED_RENT_LATE_ALERTS.counts,
		alertMismatches,
	);
	for (const [ref, expected] of Object.entries(
		EXPECTED_RENT_LATE_ALERTS.alerts,
	)) {
		collectMismatches(
			`alerts.${ref}`,
			asJsonObject(alerts?.[ref]),
			expected,
			alertMismatches,
		);
	}
	const extraAlerts = Object.keys(alerts ?? {}).filter(
		(ref) => !Object.hasOwn(EXPECTED_RENT_LATE_ALERTS.alerts, ref),
	);
	if (extraAlerts.length > 0) {
		alertMismatches.push(`alerts: unexpected rows ${extraAlerts.join(", ")}`);
	}
	for (const { ref, notification } of expectedNotifications) {
		if (!notifications.some((actual) => sameJson(actual, notification))) {
			alertMismatches.push(
				`notifications: none for ${ref}, expected ${JSON.stringify(notification)}`,
			);
		}
	}
	if (notifications.length !== expectedNotifications.length) {
		alertMismatches.push(
			`notifications: expected ${String(expectedNotifications.length)}, got ${String(notifications.length)}: ${JSON.stringify(notifications)}`,
		);
	}
	const printedClaim = jsonArrayOf(alertsParsed["claim_all"]);
	if (printedClaim.length !== EXPECTED_RENT_LATE_ALERTS.claimAll.length) {
		alertMismatches.push(
			`claim_all: expected ${String(EXPECTED_RENT_LATE_ALERTS.claimAll.length)} rows, got ${String(printedClaim.length)}`,
		);
	}
	EXPECTED_RENT_LATE_ALERTS.claimAll.forEach((expected, index) => {
		collectMismatches(
			`claim_all[${String(index)}]`,
			asJsonObject(printedClaim[index]),
			expected,
			alertMismatches,
		);
	});
	for (const [key, expected] of [
		["claim_scoped", EXPECTED_RENT_LATE_ALERTS.claimScoped],
		["expired", EXPECTED_RENT_LATE_ALERTS.expired],
		["scoped_alerted", EXPECTED_RENT_LATE_ALERTS.scopedAlerted],
		["labels", EXPECTED_RENT_LATE_ALERTS.labels],
		["overflow", EXPECTED_RENT_LATE_ALERTS.overflow],
	] as const) {
		if (!sameJson(alertsParsed[key], expected)) {
			alertMismatches.push(
				`${key}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(alertsParsed[key])}`,
			);
		}
	}
	collectMismatches(
		"owner_a_visible",
		visible,
		EXPECTED_RENT_LATE_ALERTS.ownerAVisible,
		alertMismatches,
	);
	collectMismatches(
		"batch",
		batch,
		EXPECTED_RENT_LATE_ALERTS.batch,
		alertMismatches,
	);
	collectMismatches(
		"errors",
		alertsParsed,
		EXPECTED_RENT_LATE_ALERTS.errors,
		alertMismatches,
	);

	if (alertMismatches.length > 0) {
		return {
			ok: false,
			message: `the late-rent alert queue and claim do not behave as phase 66.5 requires (_rent_ledger_late_rule, _rent_late_alerts, _rent_late_followups, _rent_late_overflow_guard). EXPECTED_RENT_LATE_ALERTS in scripts/migration-replay-assertions.ts gives every count, alert row, notification, claim and refusal; fix the migration (or, if the fixture changed, both files together), not this check.\n${alertMismatches.join("\n")}`,
		};
	}
	return {
		ok: true,
		message: `queue_rent_late_alerts alerts each late rent charge once (3, then 0 on the second run), with one rent_late notification per alert saying the rent has not been paid in full and linking to the lease's ledger tab, owner B's lapsed plan included, and 10000 charges already alerted never fill its batch; a late fee, a reversed, a paid, a not-yet-late, an out-of-window charge and a draft lease's never alert; claim_rent_late_alerts expires the since-paid, the stale and the out-of-window rows and claims the rest, and with one charge claims only it; the single-lease queue alerts only that lease; unit_display_label prints formatUnitName's label for every fixed input; an owner reads only its own alerts and cannot insert one, run the queue or claim; beside another owner's rent line due on the last day a date can hold, the global queue and claim still run, and a grace of 31 days, a rent line due -infinity and a ledger start past a four-digit year are refused (today ${today})`,
	};
}

/**
 * The ledger amounts `scripts/migration-replay-collection-rate.sql` seeds, in
 * dollars, as its header lists them. The expected rolls and rates are derived
 * from these, never copied, so a fixture amount changes in one place.
 */
export const COLLECTION_RATE_SEED = {
	la1: {
		lastMonthRent: 1000,
		latePayment: 1000,
		monthRent: 1000,
		monthReceipt: 1100,
	},
	la2: {
		opening: 500,
		openingReceipt: 500,
		monthRent: 800,
		prepayment: 800,
	},
	la3: { monthRent: 600, manualCharge: 50, manualReceipt: 50, credit: -100 },
	lb1: { monthRent: 700, monthReceipt: 700, credit: -200 },
} as const;

type CollectionRateCall =
	| "a_current"
	| "a_previous"
	| "a_default"
	| "b_current"
	| "b_previous";

type CollectionRollCall =
	| "roll_a_current"
	| "roll_a_previous"
	| "roll_b_current"
	| "roll_b_previous";

/**
 * One get_collection_rate row, in dollars and percent. A type, not an
 * interface, so collectMismatches takes it as a record of figures.
 */
type CollectionRateFigures = {
	readonly scheduled: number;
	readonly collected: number;
	readonly rate: number;
	readonly tracked_leases: number;
	readonly untracked_leases: number;
};

/** The five get_rent_roll totals the fixture prints; null with no tracked lease. */
type CollectionRollTotals = {
	readonly charged: number | null;
	readonly received: number | null;
	readonly collected: number | null;
	readonly tracked_leases: number;
	readonly untracked_leases: number;
};

const {
	la1: RATE_LA1,
	la2: RATE_LA2,
	la3: RATE_LA3,
	lb1: RATE_LB1,
} = COLLECTION_RATE_SEED;

/** A month line's payments counted toward its amount: never more, never < 0. */
function paidTowardLine(paid: number, amount: number): number {
	return Math.max(0, Math.min(paid, amount));
}

/**
 * What `get_rent_roll(...) -> 'totals'` must print for each month, from the
 * seed: Charged is the month's non-voided, non-opening lines (credits
 * subtracting), Received their payments by charge_id whatever their date,
 * and Collected each line's payments capped at its amount.
 *
 * roll_a_current (M0): LA1's rent and LA2's rent and LA3's rent and its
 *   credit; LA3's manual charge and its reversal are voided, and LA1's
 *   late payment and LA2's opening line belong to earlier lines. Received
 *   = LA1's 1100 + LA2's prepayment dated MP; Collected caps LA1's 1100 at
 *   its 1000. LA4 is untracked.
 * roll_a_previous (MP): LA1's MP rent, paid by the receipt dated M0; LA2's
 *   opening line is no month line.
 * roll_b_current (M0): LB1's rent and its credit (Charged 500), paid 700;
 *   Collected counts 700 toward the 700 rent line (the credit adds nothing).
 * roll_b_previous (MP): LB1 is tracked only from M0, so nothing is tracked:
 *   null figures (D-04), one untracked lease.
 */
const EXPECTED_COLLECTION_ROLLS: Readonly<
	Record<CollectionRollCall, CollectionRollTotals>
> = {
	roll_a_current: {
		charged:
			RATE_LA1.monthRent +
			RATE_LA2.monthRent +
			RATE_LA3.monthRent +
			RATE_LA3.credit,
		received: RATE_LA1.monthReceipt + RATE_LA2.prepayment,
		collected:
			paidTowardLine(RATE_LA1.monthReceipt, RATE_LA1.monthRent) +
			paidTowardLine(RATE_LA2.prepayment, RATE_LA2.monthRent),
		tracked_leases: 3,
		untracked_leases: 1,
	},
	roll_a_previous: {
		charged: RATE_LA1.lastMonthRent,
		received: RATE_LA1.latePayment,
		collected: paidTowardLine(RATE_LA1.latePayment, RATE_LA1.lastMonthRent),
		tracked_leases: 3,
		untracked_leases: 1,
	},
	roll_b_current: {
		charged: RATE_LB1.monthRent + RATE_LB1.credit,
		received: RATE_LB1.monthReceipt,
		collected: paidTowardLine(RATE_LB1.monthReceipt, RATE_LB1.monthRent),
		tracked_leases: 1,
		untracked_leases: 0,
	},
	roll_b_previous: {
		charged: null,
		received: null,
		collected: null,
		tracked_leases: 0,
		untracked_leases: 1,
	},
};

/**
 * The row get_collection_rate must derive from a roll's totals: scheduled is
 * Charged floored at 0, collected the roll's Collected capped at scheduled,
 * the rate round(collected / scheduled * 100, 1) (Postgres rounds half away
 * from zero, as Math.round does for these non-negative figures) or 0, and
 * the roll's counts.
 */
function rateOfRoll(totals: CollectionRollTotals): CollectionRateFigures {
	const scheduled = Math.max(totals.charged ?? 0, 0);
	const collected = Math.min(totals.collected ?? 0, scheduled);
	return {
		scheduled,
		collected,
		rate: scheduled > 0 ? Math.round((collected * 1000) / scheduled) / 10 : 0,
		tracked_leases: totals.tracked_leases,
		untracked_leases: totals.untracked_leases,
	};
}

/** Each rate call, beside the roll it must read (a_default is this month's). */
const COLLECTION_RATE_CALLS: ReadonlyArray<
	readonly [CollectionRateCall, CollectionRollCall]
> = [
	["a_current", "roll_a_current"],
	["a_previous", "roll_a_previous"],
	["a_default", "roll_a_current"],
	["b_current", "roll_b_current"],
	["b_previous", "roll_b_previous"],
];

/**
 * What each get_collection_rate call must return: the rate of its month's
 * roll. a_current 2300 / 1800 / 78.3 with 3 of 4 leases tracked; a_previous
 * 1000 / 1000 / 100.0; a_default (no p_month) this month's; b_current
 * 500 / 500 / 100.0, though the roll's Collected is 700; b_previous
 * 0 / 0 / 0 with no lease tracked.
 */
export const EXPECTED_COLLECTION_RATE: Readonly<
	Record<CollectionRateCall, CollectionRateFigures>
> = {
	a_current: rateOfRoll(EXPECTED_COLLECTION_ROLLS.roll_a_current),
	a_previous: rateOfRoll(EXPECTED_COLLECTION_ROLLS.roll_a_previous),
	a_default: rateOfRoll(EXPECTED_COLLECTION_ROLLS.roll_a_current),
	b_current: rateOfRoll(EXPECTED_COLLECTION_ROLLS.roll_b_current),
	b_previous: rateOfRoll(EXPECTED_COLLECTION_ROLLS.roll_b_previous),
};

/**
 * The receipts the fixture dates in each of owner A's months, whatever they
 * pay: the numerator of the body before _collection_rate_month_lines (the
 * late payment, the overpayment, the opening line's payment and the
 * negation in M0; the prepayment and the voided charge's receipt in MP).
 */
const RECEIVED_IN_MONTH: Readonly<Partial<Record<CollectionRateCall, number>>> =
	{
		a_current:
			RATE_LA1.latePayment +
			RATE_LA1.monthReceipt +
			RATE_LA2.openingReceipt -
			RATE_LA3.manualReceipt,
		a_previous: RATE_LA2.prepayment + RATE_LA3.manualReceipt,
	};

/** A printed roll's totals, or null when they are not an object. */
function printedRollTotals(value: unknown): CollectionRollTotals | null {
	const totals = asJsonObject(value);
	if (totals === null) return null;
	const money = (key: string): number | null => {
		const value = totals[key];
		return typeof value === "number" ? value : null;
	};
	// NaN equals nothing, so a missing count never matches an expected one.
	const count = (key: string): number => money(key) ?? Number.NaN;
	return {
		charged: money("charged"),
		received: money("received"),
		collected: money("collected"),
		tracked_leases: count("tracked_leases"),
		untracked_leases: count("untracked_leases"),
	};
}

/**
 * The Dashboard's collection rate (fix list P0-2) must share the Rent Roll's
 * definition: get_collection_rate reads get_rent_roll's totals, so its due is
 * the month's lines (credits subtracting, voided and opening lines out), its
 * collected what was paid toward them capped line by line, its rate from 0 to
 * 100, and its counts the roll's; another owner and a caller with no user
 * get 42501.
 *
 * Production has no staging: this replay is where the rate runs against a
 * ledger before the owner-gated apply. The named defects come before the
 * comparison because each has a cause a mismatch line would not say, and
 * all of them are reported together.
 */
export function assertCollectionRate(raw: string): AssertionResult {
	const rateText = raw.trim();
	if (rateText === "") {
		return {
			ok: false,
			message:
				"empty collection-rate output: the fixture did not run. psql ran scripts/migration-replay-collection-rate.sql without producing its one JSON line, so this is a broken fixture or query (an owner not seeded, or a seed insert refused), NOT a decision about the rate.",
		};
	}
	const rateParsed = parseJsonObject(rateText);
	if (rateParsed === null) {
		return {
			ok: false,
			message: `the collection-rate fixture did not print a JSON object, read ${JSON.stringify(rateText)}. The fixture's final select or the psql flags (-t -A -q) changed, so nothing here can compare an outcome.`,
		};
	}

	const calls = COLLECTION_RATE_CALLS;
	const defects: string[] = [];

	// THE DEFECT THIS CHECK EXISTS FOR (P0-2): a rate above 100, or more
	// collected than was due (the Dashboard read 100.4% "Excellent").
	for (const [call] of calls) {
		const row = asJsonObject(rateParsed[call]);
		const rate = row?.["rate"];
		const scheduled = row?.["scheduled"];
		const collected = row?.["collected"];
		if (typeof rate === "number" && (rate > 100 || rate < 0)) {
			defects.push(`${call} reads a rate of ${rate}, outside 0 to 100`);
		}
		if (
			typeof collected === "number" &&
			typeof scheduled === "number" &&
			collected > scheduled
		) {
			defects.push(
				`${call} reads ${collected} collected of ${scheduled} due: collected must be capped at scheduled`,
			);
		}
	}

	// THE DEFECT THIS CHECK EXISTS FOR (P0-2): the numerator counted every
	// receipt dated in the month, whatever it paid.
	for (const [call, received] of Object.entries(RECEIVED_IN_MONTH)) {
		if (asJsonObject(rateParsed[call])?.["collected"] === received) {
			defects.push(
				`${call}'s collected is ${received}, the receipts dated in the month whatever they paid (late payments, an opening line, a voided line's receipt and its negation), not the payments of the month's lines`,
			);
		}
	}

	// THE DEFECT THIS CHECK EXISTS FOR (P0-2): an overpaid line counted in
	// full, the roll's Received in place of its capped Collected.
	for (const [call, roll] of calls) {
		const row = asJsonObject(rateParsed[call]);
		const totals = printedRollTotals(rateParsed[roll]);
		if (
			totals !== null &&
			totals.received !== null &&
			totals.received !== totals.collected &&
			row?.["collected"] === Math.max(totals.received, 0)
		) {
			defects.push(
				`${call}'s collected is the roll's Received (${totals.received}), not its Collected (${String(totals.collected)}): a line paid more than its amount must count only its amount`,
			);
		}
	}

	// The coverage the tile reads must be the roll's own lease counts. (A
	// call that printed nothing is left to its mismatch line.)
	for (const [call, roll] of calls) {
		const row = asJsonObject(rateParsed[call]);
		const totals = asJsonObject(rateParsed[roll]);
		for (const key of ["tracked_leases", "untracked_leases"]) {
			if (row !== null && totals !== null && row[key] !== totals[key]) {
				defects.push(
					`${call}.${key} is ${JSON.stringify(row[key])} where the roll counts ${JSON.stringify(totals[key])}: the tile's coverage must be the roll's lease counts`,
				);
			}
		}
	}

	// THE DEFECT THIS CHECK EXISTS FOR (D-23): another owner's rate, or a
	// caller with no user, must be refused, not answered.
	for (const key of ["a_for_b_error", "anon_error"]) {
		if (rateParsed[key] !== "42501") {
			defects.push(
				`${key} is ${JSON.stringify(rateParsed[key])}, not 42501: get_collection_rate must refuse when p_user_id is distinct from (select auth.uid()), null included`,
			);
		}
	}

	if (defects.length > 0) {
		return {
			ok: false,
			message: `get_collection_rate does not read the month's lines as _collection_rate_month_lines requires (fix list P0-2): one definition with get_rent_roll, due = the roll's Charged floored at 0, collected = the roll's capped Collected capped at that, the rate from 0 to 100, the roll's lease counts, and 42501 for another owner or no user.\n${defects.join("\n")}`,
		};
	}

	const rateMismatches: string[] = [];
	// The rate of the roll printed in the same run, whatever the seed.
	for (const [call, roll] of calls) {
		const totals = printedRollTotals(rateParsed[roll]);
		if (totals === null) continue;
		collectMismatches(
			`${call} (from ${roll})`,
			asJsonObject(rateParsed[call]),
			rateOfRoll(totals),
			rateMismatches,
		);
	}
	for (const [roll, expected] of Object.entries(EXPECTED_COLLECTION_ROLLS)) {
		collectMismatches(
			roll,
			asJsonObject(rateParsed[roll]),
			expected,
			rateMismatches,
		);
	}
	for (const [call, expected] of Object.entries(EXPECTED_COLLECTION_RATE)) {
		collectMismatches(
			call,
			asJsonObject(rateParsed[call]),
			expected,
			rateMismatches,
		);
	}

	if (rateMismatches.length > 0) {
		return {
			ok: false,
			message: `get_collection_rate or get_rent_roll's totals do not return what the seed implies (_collection_rate_month_lines). EXPECTED_COLLECTION_RATE in scripts/migration-replay-assertions.ts gives every call, derived from COLLECTION_RATE_SEED through the roll's totals; fix the migration (or, if the fixture changed, both files together), not this check.\n${rateMismatches.join("\n")}`,
		};
	}
	return {
		ok: true,
		message:
			"get_collection_rate reads get_rent_roll's totals: due is the month's lines on tracked leases (a credit subtracting, a voided line and an opening line out), collected what was paid toward them by charge_id capped line by line and at what was due (a late payment, an opening line's payment and a receipt's negation in no month's rate, a prepayment in its line's), the rate from 0 to 100, the roll's lease counts, and another owner or a caller with no user get 42501",
	};
}

/**
 * A day of the revenue-trends seed, and of the occupancy-trends seed, which
 * dates its leases the same way: [months from M0, day of that month].
 */
type RevenueTrendsSeedDay = readonly [number, number | "last"];

interface RevenueTrendsLease {
	readonly unit: string;
	readonly status: string;
	readonly start: RevenueTrendsSeedDay;
	readonly end: RevenueTrendsSeedDay | null;
	readonly rent: number;
}

/**
 * Owner A's leases and receipts in `scripts/migration-replay-revenue-trends.sql`,
 * as its header lists them. R4 is soft-deleted after its lease exists, so
 * the counted units are the other five. LH starts on the last day of T's
 * month: this month counts it only when T is that day.
 */
const REVENUE_TRENDS_SEED: {
	readonly leases: Readonly<Record<string, RevenueTrendsLease>>;
	readonly countedUnits: ReadonlySet<string>;
	readonly receipts: ReadonlyArray<{
		readonly on: RevenueTrendsSeedDay;
		readonly amount: number;
	}>;
} = {
	leases: {
		la: { unit: "R1", status: "active", start: [0, 1], end: null, rent: 1000 },
		lb: { unit: "R2", status: "active", start: [1, 1], end: null, rent: 700 },
		lg: { unit: "R2", status: "draft", start: [-2, 1], end: null, rent: 999 },
		lc: {
			unit: "R3",
			status: "ended",
			start: [-6, 1],
			end: [-3, 15],
			rent: 800,
		},
		ld: { unit: "R3", status: "active", start: [-3, 16], end: null, rent: 850 },
		le: {
			unit: "R5",
			status: "terminated",
			start: [-8, 1],
			end: [-2, 10],
			rent: 600,
		},
		lf: { unit: "R4", status: "active", start: [-11, 1], end: null, rent: 7 },
		lh: {
			unit: "R6",
			status: "active",
			start: [0, "last"],
			end: null,
			rent: 333,
		},
	},
	countedUnits: new Set(["R1", "R2", "R3", "R5", "R6"]),
	receipts: [
		{ on: [-4, 1], amount: 500 },
		{ on: [-4, "last"], amount: 300 },
		{ on: [-1, "last"], amount: 850 },
		{ on: [0, 1], amount: 1000 },
	],
};

/** A seed day as 'YYYY-MM-DD', from the day the fixture ran. */
function revenueTrendsDay(
	today: string,
	[months, day]: RevenueTrendsSeedDay,
): string {
	const [year, month] = ymdParts(today) ?? [0, 1, 1];
	return day === "last"
		? utcYmd(year, month + months, 0)
		: utcYmd(year, month - 1 + months, day);
}

/** One row of get_revenue_trends_optimized. */
interface RevenueTrendsRow {
	readonly month: string;
	readonly revenue: number;
	readonly collections: number;
	readonly outstanding: number;
}

/**
 * What get_revenue_trends_optimized(owner A, 12, T) must return, newest
 * first: the twelve calendar months to T's, each labelled 'YYYY-MM'.
 * revenue is the rent of the leases running on the month's last day (on T
 * for T's month), on a counted unit, in a status of a lease that ran
 * (dashboard_lease_position's rule, as get_dashboard_data_v2's 6-month
 * series applies it); collections the receipts dated in the month;
 * outstanding the difference.
 */
export function expectedRevenueTrends(today: string): RevenueTrendsRow[] {
	return Array.from({ length: 12 }, (_, monthsAgo) => {
		const month = monthStartYmd(today, -monthsAgo).slice(0, 7);
		const lastDay = shiftYmd(monthStartYmd(today, 1 - monthsAgo), -1) ?? "";
		const asOf = lastDay < today ? lastDay : today;
		const revenue = Object.values(REVENUE_TRENDS_SEED.leases)
			.filter(
				(lease) =>
					REVENUE_TRENDS_SEED.countedUnits.has(lease.unit) &&
					RUNNING_STATUSES.has(lease.status) &&
					revenueTrendsDay(today, lease.start) <= asOf &&
					(lease.end === null || revenueTrendsDay(today, lease.end) >= asOf),
			)
			.reduce((total, lease) => total + lease.rent, 0);
		const collections = REVENUE_TRENDS_SEED.receipts
			.filter(
				(receipt) => revenueTrendsDay(today, receipt.on).slice(0, 7) === month,
			)
			.reduce((total, receipt) => total + receipt.amount, 0);
		return { month, revenue, collections, outstanding: revenue - collections };
	});
}

/**
 * get_revenue_trends_optimized (fix list P0-3) must count each lease from the
 * calendar month it starts in: its months are the twelve calendar months to
 * the owner's day, and a month's revenue is the Dashboard's rule (the
 * helper's scheduled rent on the month's last day, today for this month),
 * equal to get_dashboard_data_v2's 6-month series month by month; receipts
 * land on their calendar month; another owner is refused.
 *
 * The fixture's leases start and end on fixed days of months relative to
 * T's, so each row is modelled from the day it ran.
 */
export function assertRevenueTrends(raw: string): AssertionResult {
	const trendsText = raw.trim();
	if (trendsText === "") {
		return {
			ok: false,
			message:
				"empty revenue-trends output: the fixture did not run. psql ran scripts/migration-replay-revenue-trends.sql without producing its one JSON line, so this is a broken fixture or query (owner A not seeded, or a seed insert refused), NOT a decision about the months.",
		};
	}
	const trendsParsed = parseJsonObject(trendsText);
	if (trendsParsed === null) {
		return {
			ok: false,
			message: `the revenue-trends fixture did not print a JSON object, read ${JSON.stringify(trendsText)}. The fixture's final select or the psql flags (-t -A -q) changed, so nothing here can compare an outcome.`,
		};
	}
	const today = trendsParsed["today"];
	if (typeof today !== "string" || shiftYmd(today, 0) === null) {
		return {
			ok: false,
			message: `the revenue-trends fixture printed no calendar day as today (read ${JSON.stringify(today)}), and every month here is relative to it. The fixture's \`today\` row changed.`,
		};
	}
	const trendRows = trendsParsed["trends_a"];
	if (!Array.isArray(trendRows) || trendRows.length !== 12) {
		return {
			ok: false,
			message: `get_revenue_trends_optimized(owner A, 12) printed ${Array.isArray(trendRows) ? `${String(trendRows.length)} rows` : JSON.stringify(trendRows)}, not 12 months: the months CTE must yield p_months calendar months, one row each.`,
		};
	}
	const expected = expectedRevenueTrends(today);

	// THE DEFECT THIS CHECK EXISTS FOR (P0-3): a month that starts on T's day
	// of the month counts, in the row before T's, a lease that starts on the
	// 1st of T's month.
	const monthBefore = asJsonObject(trendRows[1])?.["revenue"];
	const earlyLease = REVENUE_TRENDS_SEED.leases["la"];
	if (
		typeof monthBefore === "number" &&
		earlyLease !== undefined &&
		monthBefore - (expected[1]?.revenue ?? 0) >= earlyLease.rent
	) {
		return {
			ok: false,
			message: `a lease counted in the month before it starts: get_revenue_trends_optimized's row for ${expected[1]?.month ?? ""} reads ${String(monthBefore)}, which takes in LA's ${String(earlyLease.rent)} though LA starts on ${monthStartYmd(today, 0)}. Each row must be a calendar month (date_trunc('month', v_today) - n months) counting the leases running on its last day (P0-3, _revenue_trends_calendar_months.sql).`,
		};
	}

	// THE DEFECT THIS CHECK EXISTS FOR: the guard, kept verbatim.
	if (trendsParsed["guard_refuses_another_owner"] !== true) {
		return {
			ok: false,
			message: `owner A was not refused owner B's months (guard_refuses_another_owner is ${JSON.stringify(trendsParsed["guard_refuses_another_owner"])}): get_revenue_trends_optimized must keep its 'Access denied' guard on p_user_id (_revenue_trends_calendar_months.sql).`,
		};
	}

	const trendMismatches: string[] = [];
	expected.forEach((row, index) => {
		collectMismatches(
			`trends_a[${String(index)}]`,
			asJsonObject(trendRows[index]),
			{ ...row },
			trendMismatches,
		);
	});

	// One rule with the Dashboard: its 6-month series, oldest first, against
	// the newest six rows, newest first, aligned by month.
	const dashboard = trendsParsed["dashboard_6mo_a"];
	const sixMonths = expected
		.slice(0, 6)
		.map((row) => row.month)
		.reverse();
	if (!Array.isArray(dashboard) || dashboard.length !== 6) {
		trendMismatches.push(
			`dashboard_6mo_a: expected the Dashboard's six months, got ${JSON.stringify(dashboard)}`,
		);
	} else {
		const printedMonths = dashboard.map(
			(point) => asJsonObject(point)?.["month"],
		);
		if (JSON.stringify(printedMonths) !== JSON.stringify(sixMonths)) {
			trendMismatches.push(
				`dashboard_6mo_a: expected the months ${JSON.stringify(sixMonths)}, got ${JSON.stringify(printedMonths)}`,
			);
		}
		for (const point of dashboard) {
			const object = asJsonObject(point);
			const trend = trendRows
				.map((row) => asJsonObject(row))
				.find((row) => row !== null && row["month"] === object?.["month"]);
			if (trend?.["revenue"] !== object?.["value"]) {
				trendMismatches.push(
					`dashboard_6mo_a ${JSON.stringify(object?.["month"])}: the Dashboard reads ${JSON.stringify(object?.["value"])}, the trends ${JSON.stringify(trend?.["revenue"])}; both must apply dashboard_lease_position on the month's last day`,
				);
			}
		}
	}

	if (trendMismatches.length > 0) {
		return {
			ok: false,
			message: `get_revenue_trends_optimized does not return the calendar months fix list P0-3 requires (_revenue_trends_calendar_months). expectedRevenueTrends in scripts/migration-replay-assertions.ts gives every row from the day the fixture ran; fix the migration (or, if the fixture changed, both files together), not this check.\n${trendMismatches.join("\n")}`,
		};
	}
	return {
		ok: true,
		message: `get_revenue_trends_optimized returns the twelve calendar months to ${monthStartYmd(today, 0).slice(0, 7)}, newest first, each with the rent of the leases running on its last day (on ${today} for this month): a lease from the month it starts in and not the month before, a renewal counted once, a terminated lease in the months it ran, no soft-deleted unit's lease and no draft; receipts on their calendar month; the newest six equal to get_dashboard_data_v2's 6-month series; and owner B's months refused to owner A`,
	};
}

interface OccupancyTrendsLease {
	readonly unit: string;
	readonly status: string;
	readonly start: RevenueTrendsSeedDay;
	readonly end: RevenueTrendsSeedDay | null;
}

/**
 * Owner A's leases and stored occupancy in
 * `scripts/migration-replay-occupancy-trends.sql`, as its header lists them.
 * Q4 is soft-deleted after its lease exists, so the counted units are the
 * other five; the stored occupancy is Q1 and Q2, 2 of the 5, where the
 * leases running today would give 4.
 */
const OCCUPANCY_TRENDS_SEED: {
	readonly leases: Readonly<Record<string, OccupancyTrendsLease>>;
	readonly countedUnits: ReadonlySet<string>;
	readonly storedOccupied: ReadonlySet<string>;
} = {
	leases: {
		oa: { unit: "Q1", status: "active", start: [0, 1], end: null },
		ob: { unit: "Q2", status: "ended", start: [-6, 1], end: [-3, 15] },
		oc: { unit: "Q2", status: "active", start: [-3, 16], end: null },
		od: { unit: "Q3", status: "ended", start: [-8, 1], end: [-5, 10] },
		oi: { unit: "Q3", status: "active", start: [-2, "last"], end: null },
		oe: { unit: "Q5", status: "terminated", start: [-9, 1], end: [-2, 10] },
		oj: { unit: "Q6", status: "expired", start: [-11, 1], end: [-7, "last"] },
		oh: { unit: "Q6", status: "active", start: [-1, 20], end: null },
		og: { unit: "Q6", status: "draft", start: [-4, 1], end: null },
		of: { unit: "Q4", status: "active", start: [-11, 1], end: null },
	},
	countedUnits: new Set(["Q1", "Q2", "Q3", "Q5", "Q6"]),
	storedOccupied: new Set(["Q1", "Q2"]),
};

/** One row of get_occupancy_trends_optimized. */
interface OccupancyTrendsRow {
	readonly month: string;
	readonly occupancy_rate: number;
	readonly total_units: number;
	readonly occupied_units: number;
}

/** The last day of the calendar month `monthsAgo` months before `today`'s. */
function occupancyMonthEnd(today: string, monthsAgo: number): string {
	return shiftYmd(monthStartYmd(today, 1 - monthsAgo), -1) ?? "";
}

/**
 * The counted units of the occupancy-trends seed with a lease running on
 * `day` ('YYYY-MM-DD'), in a status of a lease that ran: the rule
 * dashboard_lease_position applies to one day, the fixture run on `today`.
 */
function occupancyTrendsOccupied(today: string, day: string): number {
	return new Set(
		Object.values(OCCUPANCY_TRENDS_SEED.leases)
			.filter(
				(lease) =>
					OCCUPANCY_TRENDS_SEED.countedUnits.has(lease.unit) &&
					RUNNING_STATUSES.has(lease.status) &&
					revenueTrendsDay(today, lease.start) <= day &&
					(lease.end === null || revenueTrendsDay(today, lease.end) >= day),
			)
			.map((lease) => lease.unit),
	).size;
}

/** `occupied` of the seed's counted units, in percent to two decimals. */
function occupancyTrendsRate(occupied: number): number {
	return (
		Math.round((occupied / OCCUPANCY_TRENDS_SEED.countedUnits.size) * 10_000) /
		100
	);
}

/**
 * The seed's occupancy on `day` by dashboard_lease_position's rule, as the
 * Dashboard's daily series prints it: the fixture run on `today`.
 */
export function expectedOccupancyOn(today: string, day: string): number {
	return occupancyTrendsRate(occupancyTrendsOccupied(today, day));
}

/**
 * What get_occupancy_trends_optimized(owner A, 12, T) must return, newest
 * first: the twelve calendar months to T's, each labelled 'YYYY-MM' by its
 * first day. This month is the stored occupancy; each past month the
 * counted units with a lease running on the month's last day, in a status of
 * a lease that ran (dashboard_lease_position's rule on that day), over the
 * counted units, in percent to two decimals.
 */
export function expectedOccupancyTrends(today: string): OccupancyTrendsRow[] {
	return Array.from({ length: 12 }, (_, monthsAgo) => {
		const occupied =
			monthsAgo === 0
				? OCCUPANCY_TRENDS_SEED.storedOccupied.size
				: occupancyTrendsOccupied(today, occupancyMonthEnd(today, monthsAgo));
		return {
			month: monthStartYmd(today, -monthsAgo).slice(0, 7),
			occupancy_rate: occupancyTrendsRate(occupied),
			total_units: OCCUPANCY_TRENDS_SEED.countedUnits.size,
			occupied_units: occupied,
		};
	});
}

/**
 * get_occupancy_trends_optimized (the sibling of fix list P0-3) must count
 * each unit from the calendar month its lease starts in: its months are the
 * twelve calendar months to the owner's day, this month the stored
 * occupancy and each past month the Dashboard's rule on its last day (the
 * helper there, month by month; this month the Dashboard tile's stored
 * figure; and the Dashboard's daily occupancy on every month's last day it
 * shows); another owner is refused.
 *
 * The fixture's leases start and end on fixed days of months relative to
 * T's, so each row is modelled from the day it ran.
 */
export function assertOccupancyTrends(raw: string): AssertionResult {
	const occupancyText = raw.trim();
	if (occupancyText === "") {
		return {
			ok: false,
			message:
				"empty occupancy-trends output: the fixture did not run. psql ran scripts/migration-replay-occupancy-trends.sql without producing its one JSON line, so this is a broken fixture or query (owner A not seeded, or a seed insert refused), NOT a decision about the months.",
		};
	}
	const occupancyParsed = parseJsonObject(occupancyText);
	if (occupancyParsed === null) {
		return {
			ok: false,
			message: `the occupancy-trends fixture did not print a JSON object, read ${JSON.stringify(occupancyText)}. The fixture's final select or the psql flags (-t -A -q) changed, so nothing here can compare an outcome.`,
		};
	}
	const occupancyToday = occupancyParsed["today"];
	if (
		typeof occupancyToday !== "string" ||
		shiftYmd(occupancyToday, 0) === null
	) {
		return {
			ok: false,
			message: `the occupancy-trends fixture printed no calendar day as today (read ${JSON.stringify(occupancyToday)}), and every month here is relative to it. The fixture's \`today\` row changed.`,
		};
	}
	const today = occupancyToday;
	const occupancyRows = occupancyParsed["trends_a"];
	if (!Array.isArray(occupancyRows) || occupancyRows.length !== 12) {
		return {
			ok: false,
			message: `get_occupancy_trends_optimized(owner A, 12) printed ${Array.isArray(occupancyRows) ? `${String(occupancyRows.length)} rows` : JSON.stringify(occupancyRows)}, not 12 months: the months CTE must yield p_months calendar months, one row each.`,
		};
	}
	const expected = expectedOccupancyTrends(today);

	// THE DEFECT THIS CHECK EXISTS FOR: a month that starts on T's day of the
	// month counts, in the row before T's, Q1, let (OA) only from the 1st of
	// T's month. A body that counted the soft-deleted unit's lease would raise
	// the oldest month too; the rolling windows leave it as it is.
	const unitsMonthBefore = asJsonObject(occupancyRows[1])?.["occupied_units"];
	const unitsOldest = asJsonObject(occupancyRows[11])?.["occupied_units"];
	if (
		typeof unitsMonthBefore === "number" &&
		unitsMonthBefore > (expected[1]?.occupied_units ?? 0) &&
		unitsOldest === expected[11]?.occupied_units
	) {
		return {
			ok: false,
			message: `a unit counted in the month before its lease starts: get_occupancy_trends_optimized's row for ${expected[1]?.month ?? ""} counts ${String(unitsMonthBefore)} occupied units where ${String(expected[1]?.occupied_units ?? "")} counted units have a lease running on its last day, so it takes in Q1, let only from ${monthStartYmd(today, 0)}. Each row must be a calendar month (date_trunc('month', v_today) - n months) counting the leases running on its last day (_occupancy_trends_calendar_months.sql).`,
		};
	}

	// THE DEFECT THIS CHECK EXISTS FOR: the guard, kept verbatim.
	if (occupancyParsed["guard_refuses_another_owner"] !== true) {
		return {
			ok: false,
			message: `owner A was not refused owner B's occupancy months (guard_refuses_another_owner is ${JSON.stringify(occupancyParsed["guard_refuses_another_owner"])}): get_occupancy_trends_optimized must keep its 'Access denied' guard on p_owner_id (_occupancy_trends_calendar_months.sql).`,
		};
	}

	const occupancyMismatches: string[] = [];
	expected.forEach((row, index) => {
		collectMismatches(
			`trends_a[${String(index)}]`,
			asJsonObject(occupancyRows[index]),
			{ ...row },
			occupancyMismatches,
		);
	});

	// One rule with the Dashboard, three ways. The helper on each past
	// month's last day, month by month, as printed (both functions' output,
	// not the model): the trends' past months are that rule on that day.
	const positions = occupancyParsed["position_months_a"];
	if (!Array.isArray(positions) || positions.length !== 11) {
		occupancyMismatches.push(
			`position_months_a: expected dashboard_lease_position on the last day of each of the 11 months before ${expected[0]?.month ?? ""}, got ${JSON.stringify(positions)}`,
		);
	} else {
		positions.forEach((point, at) => {
			const monthsAgo = at + 1;
			const position = asJsonObject(point);
			const helperRate = position?.["occupancy_rate"];
			const trendRate = asJsonObject(occupancyRows[monthsAgo])?.[
				"occupancy_rate"
			];
			if (
				position?.["months_ago"] !== monthsAgo ||
				helperRate === undefined ||
				helperRate !== trendRate
			) {
				occupancyMismatches.push(
					`occupancy ${monthsAgo === 1 ? "1 month" : `${String(monthsAgo)} months`} ago: dashboard_lease_position on ${occupancyMonthEnd(today, monthsAgo)} reads ${JSON.stringify(helperRate)} (months_ago ${JSON.stringify(position?.["months_ago"])}) and the trends ${JSON.stringify(trendRate)}; a past month is the helper's rule on its last day, so the two must agree`,
				);
			}
		});
	}

	// This month is the stored occupancy: the Dashboard tile's figure.
	const tile = occupancyParsed["dashboard_tile_a"];
	const thisMonth = asJsonObject(occupancyRows[0])?.["occupancy_rate"];
	if (tile !== thisMonth) {
		occupancyMismatches.push(
			`dashboard_tile_a: the Dashboard's occupancy tile reads ${JSON.stringify(tile)} and the trends' this month ${JSON.stringify(thisMonth)}; this month is the stored occupancy, the tile's figure`,
		);
	}

	// The Dashboard's daily occupancy, on every month's last day it shows.
	const days = occupancyParsed["dashboard_occupancy_a"];
	let monthEndsShown = 0;
	if (!Array.isArray(days) || days.length !== 30) {
		occupancyMismatches.push(
			`dashboard_occupancy_a: expected the Dashboard's 30 days, got ${JSON.stringify(days)}`,
		);
	} else {
		for (const point of days) {
			const object = asJsonObject(point);
			const date = object?.["date"];
			if (typeof date !== "string" || shiftYmd(date, 0) === null) {
				occupancyMismatches.push(
					`dashboard_occupancy_a: a day that is no calendar day, ${JSON.stringify(point)}`,
				);
				continue;
			}
			const isMonthEnd = (shiftYmd(date, 1) ?? "").endsWith("-01");
			if (!isMonthEnd || date >= monthStartYmd(today, 0)) continue;
			monthEndsShown += 1;
			const trend = occupancyRows
				.map((row) => asJsonObject(row))
				.find((row) => row !== null && row["month"] === date.slice(0, 7));
			if (trend?.["occupancy_rate"] !== object?.["value"]) {
				occupancyMismatches.push(
					`dashboard_occupancy_a ${date}: the Dashboard reads ${JSON.stringify(object?.["value"])}, the trends' ${date.slice(0, 7)} ${JSON.stringify(trend?.["occupancy_rate"])}; both are the helper's rule on that day`,
				);
			}
		}
	}

	if (occupancyMismatches.length > 0) {
		return {
			ok: false,
			message: `get_occupancy_trends_optimized does not return the calendar months _occupancy_trends_calendar_months requires. expectedOccupancyTrends in scripts/migration-replay-assertions.ts gives every row from the day the fixture ran; fix the migration (or, if the fixture changed, both files together), not this check.\n${occupancyMismatches.join("\n")}`,
		};
	}
	return {
		ok: true,
		message: `get_occupancy_trends_optimized returns the twelve calendar months to ${expected[0]?.month ?? ""}, newest first: this month the stored occupancy, the Dashboard tile's figure, and each past month the counted units with a lease running on its last day, equal to dashboard_lease_position there month by month and to the Dashboard's daily occupancy on the ${String(monthEndsShown)} month-end ${monthEndsShown === 1 ? "day" : "days"} it shows: a unit from the month its lease starts in and not the month before, a lease that ended before a month's last day out of that month, a terminated lease in the months it ran, no soft-deleted unit's lease and no draft; and owner B's months refused to owner A`,
	};
}
