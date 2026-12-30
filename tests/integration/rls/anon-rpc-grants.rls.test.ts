/**
 * Integration tests pinning the EXECUTE-grant state of every SECURITY DEFINER
 * RPC in `public` that the Supabase Security Advisor flagged as
 * "Public Can Execute SECURITY DEFINER Function".
 *
 * Lockdown migrations:
 *   - 20260529224926_revoke_anon_security_definer_rpcs.sql
 *     (IDOR fixes: revoke anon + authenticated on `confirm_lease_subscription`
 *      and `get_user_plan_limits`)
 *   - 20260529225039_revoke_anon_security_definer_rpcs_v2.sql
 *     (defense-in-depth: revoke FROM PUBLIC on 19 functions that gate on
 *      auth.uid() internally; re-grant to authenticated + service_role)
 *   - 20260602044104_revoke_anon_security_definer_pass3.sql
 *     (pass 3: revoke FROM PUBLIC on `is_admin` and `log_lease_signature_activity`
 *      -- the two functions pass 2 deliberately skipped. Every policy calling
 *      is_admin() is {authenticated}-scoped, so anon never evaluates it;
 *      authenticated keeps EXECUTE so RLS is unaffected.
 *      `log_lease_signature_activity` was later dropped by
 *      20261201004013_lease_lifecycle_activity.sql.)
 *   - 20260818031338_rate_limit_counters.sql
 *     (Phase 66.1 / RATE-02: revoke FROM PUBLIC, anon and authenticated on
 *      `check_rate_limit` and `cleanup_rate_limit_counters`, granting only
 *      service_role. PostgreSQL auto-grants EXECUTE to PUBLIC at creation and
 *      anon inherits PUBLIC, so the revoke -- not the function body -- is the
 *      whole control. An anon caller who can reach the limiter can burn any
 *      victim's bucket to zero and deny service to real applicants on the
 *      product's only public unauthenticated write surface.)
 *   - 20261204174655_expense_recurrences.sql (Phase 66.4 M2)
 *     (revoke all FROM PUBLIC, anon and authenticated on
 *      `create_expense_recurrence`, re-granting authenticated only -- an owner
 *      RPC whose owner is auth.uid(); and on `generate_recurring_expenses`,
 *      granting service_role only -- the daily cron's generator, which writes
 *      for every owner and must never be reachable from a session.)
 *   - the Phase 66.4 `_expense_recurrence_bounds` migration (M9)
 *     (revoke all FROM PUBLIC, anon and authenticated on
 *      `get_expense_recurrence_bounds`, re-granting authenticated only -- an
 *      owner RPC that reads the caller's rule only; its two helpers carry no
 *      client grant and are not exposed as RPCs worth probing: their callers
 *      are SECURITY DEFINER.)
 *   - the Phase 66.4 `_storage_cleanup_queue` migration (M11)
 *     (revoke all FROM PUBLIC, anon and authenticated on
 *      `claim_storage_object_deletions` and `settle_storage_object_deletions`,
 *      granting service_role only -- the storage-cleanup Edge Function's
 *      claim and settle, which read and delete the queue of every owner's
 *      file paths; and on `invoke_storage_cleanup`, the cron's caller, with no
 *      grant at all. Its three trigger functions carry no client grant and
 *      PostgREST cannot call a trigger function.)
 *   - Phase 66.5: 20261215015149_rent_ledger_late_rule.sql,
 *     20261215015226_rent_roll.sql and 20261215015320_rent_late_alerts.sql
 *     (revoke all FROM PUBLIC, anon and authenticated on six functions:
 *      `get_rent_roll(date,date)`, re-granted to authenticated only -- the
 *      owner's roll, every read filtered by auth.uid();
 *      `queue_rent_late_alerts(uuid)` and `claim_rent_late_alerts(integer,uuid)`,
 *      granted to service_role only -- the alert queue and the email drain's
 *      claim, which act on every owner's ledger; and
 *      `rent_charge_is_late(text,boolean,date,integer,numeric,numeric,date)`,
 *      `unit_display_label(text)` and `invoke_send_rent_late_alerts()`, with no
 *      grant at all -- helpers and the cron's caller, reached only from
 *      SECURITY DEFINER bodies and pg_cron.)
 *
 * Four contracts pinned here:
 *
 *   1. ANON cannot reach any of the 36 revoked functions (incl. is_admin after
 *      pass 3, the three Phase 66.4 recurrence functions, the three
 *      storage-cleanup functions and the six Phase 66.5 functions). PostgREST surfaces a revoked EXECUTE as 42501 in current
 *      versions; older variants returned 42883 / PGRST202. Accept any of the
 *      three so the test pins "function is unreachable from anon", not a code.
 *
 *   2. AUTHENTICATED cannot reach the two IDOR functions
 *      (`confirm_lease_subscription`, `get_user_plan_limits`), the two rate-limit
 *      functions, `generate_recurring_expenses`, the three storage-cleanup
 *      functions, or five of the six Phase 66.5 functions (all but
 *      `get_rent_roll`). Same code set.
 *
 *   3. `is_admin()` remains executable by AUTHENTICATED (the RLS policy
 *      contract -- 6 {authenticated}-scoped policies call it) and returns false
 *      for a non-admin owner. anon can no longer call it (contract 1): pass 2's
 *      assumption that "RLS needs anon to call is_admin" did not hold for this
 *      schema -- no anon/public policy references it.
 *
 *   4. The two Phase 66.1 rate-limit functions are unreachable from BOTH anon
 *      and authenticated, AND THEY ACTUALLY EXIST. The second half is not
 *      decoration: `REVOKED_CODES` accepts `PGRST202`, which is exactly what
 *      PostgREST returns for a function that is ABSENT. Without a positive
 *      control the revoke assertions pass unchanged against a database where
 *      the migration was never applied, where the function name was typo'd, or
 *      where the argument names drifted -- green, proving nothing. This file
 *      documents that tautology below for `log_lease_signature_activity`, a
 *      trigger function since dropped; the service-role control in the last
 *      describe is what stops it being reintroduced here. The two Phase 66.4
 *      recurrence functions carry the same contract: each has a service-role
 *      existence control below, and `create_expense_recurrence` also has an
 *      authenticated control that reaches its body without writing anything.
 *      `get_expense_recurrence_bounds` has an authenticated control that
 *      reaches its body (a null answer for an id that is no rule of the
 *      caller), which an absent function (PGRST202) or a missing grant
 *      (42501) cannot pass. The six Phase 66.5 functions carry the same
 *      contract: anon's refusal of each is pinned to exactly 42501 naming the
 *      function (PostgREST resolved it, then EXECUTE refused it), and
 *      `get_rent_roll` has an authenticated control that reaches its body.
 *
 * The classification spreadsheet lives at
 * `.planning/anon-exec-audit/CYCLE-1.md` and is the source of truth for
 * which functions are in each bucket.
 */

import { randomUUID } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { formatLocalYmd } from "#lib/formatters/date";
import { createTestClient, getTestCredentials } from "../setup/supabase-client";
import { REVOKED_CODES } from "./_helpers/revoked-codes";

const SUPABASE_URL = process.env["NEXT_PUBLIC_SUPABASE_URL"];
const SUPABASE_PUBLISHABLE_KEY =
	process.env["NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY"];

if (!SUPABASE_URL || !SUPABASE_PUBLISHABLE_KEY) {
	throw new Error(
		"Missing required env vars: NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
	);
}

/**
 * Service-role env for the RATE-02 positive control only. Same resolution
 * ladder as esign-metering.rls.test.ts.
 *
 * WHEN THIS CONTROL SKIPS, THE RATE-02 REVOKE ASSERTIONS DEGRADE. They stop
 * distinguishing "EXECUTE was revoked" from "the function does not exist",
 * because PostgREST answers both with PGRST202 and REVOKED_CODES accepts it.
 * A green run on a machine without a service-role key therefore does NOT prove
 * the grants; it proves only that anon cannot reach those names for some
 * reason. Do not read it as more than that.
 */
const SERVICE_ROLE_KEY =
	process.env["SUPABASE_SERVICE_ROLE_KEY"] ??
	process.env["SUPABASE_SECRET_KEY"];

const rateLimitControlSkipReason = !SERVICE_ROLE_KEY
	? "SUPABASE_SERVICE_ROLE_KEY / SUPABASE_SECRET_KEY not set"
	: null;

/** Namespaced so the control's counter rows are identifiable and disposable. */
const RATE_LIMIT_CONTROL_PREFIX = "test:anon-rpc-grants:";

/**
 * Arguments for a `create_expense_recurrence` probe: every parameter of
 * `create_expense_recurrence(uuid,uuid,text,text,numeric,text,text,date,date,
 * date)` by name, so PostgREST resolves the real overload rather than
 * answering PGRST202. The zero property id is never an owner's property.
 */
function recurrenceProbeArgs(
	startDate = "2027-01-01",
): Record<string, unknown> {
	return {
		p_property_id: "00000000-0000-0000-0000-000000000000",
		p_unit_id: null,
		p_category: "utilities",
		p_vendor_name: null,
		p_amount: 50,
		p_description: null,
		p_frequency: "monthly",
		p_start_date: startDate,
		p_end_date: null,
		p_today: formatLocalYmd(new Date()),
	};
}

/**
 * `returns table (...)` arrives over PostgREST as an ARRAY of row objects, so
 * `data.allowed` is always undefined. Read the first row explicitly.
 */
function firstRowAllowed(data: unknown): unknown {
	return Array.isArray(data) ? data[0]?.allowed : undefined;
}

/**
 * Arguments for every Phase 66.5 function, by name, so PostgREST resolves the
 * real signature rather than answering PGRST202. If a grant regressed, the
 * queue and the claim stay safe (the zero ids are no lease and no charge, so
 * they match nothing) and the two helpers only compute. The invoker takes no
 * id: it is inert only while `rent_late.drain_url` is empty, so a regressed
 * grant on it would fire the live drain once that URL is set.
 */
const ROLL_FUNCTIONS: Array<{
	name: string;
	args?: Record<string, unknown>;
}> = [
	{
		name: "get_rent_roll",
		args: { p_month: "2026-01-01", p_today: "2026-01-15" },
	},
	{
		name: "rent_charge_is_late",
		args: {
			p_type: "rent",
			p_is_voided: false,
			p_due_date: "2026-01-01",
			p_grace: 0,
			p_amount: 100,
			p_paid: null,
			p_today: "2026-01-15",
		},
	},
	{ name: "unit_display_label", args: { p_unit_number: "1A" } },
	{
		name: "queue_rent_late_alerts",
		args: { p_lease_id: "00000000-0000-0000-0000-000000000000" },
	},
	{
		name: "claim_rent_late_alerts",
		args: {
			p_limit: 1,
			p_charge_id: "00000000-0000-0000-0000-000000000000",
		},
	},
	{ name: "invoke_send_rent_late_alerts" },
];

/**
 * The Phase 66.5 functions authenticated must not reach: all but the roll and
 * the late rule it calls, which runs as its caller.
 */
const ROLL_FUNCTIONS_REVOKED_FROM_AUTHENTICATED = ROLL_FUNCTIONS.filter(
	(fn) => fn.name !== "get_rent_roll" && fn.name !== "rent_charge_is_late",
);

/**
 * Functions revoked from anon (36 total: 2 IDOR + 19 defense-in-depth + is_admin
 * via pass 3 + 2 rate-limit + 3 recurring-expense + 3 storage-cleanup + 6
 * Phase 66.5).
 */
const REVOKED_FROM_ANON: Array<{
	name: string;
	args?: Record<string, unknown>;
}> = [
	{ name: "cancel_account_deletion" },
	{
		name: "confirm_lease_subscription",
		args: {
			p_lease_id: "00000000-0000-0000-0000-000000000000",
			p_subscription_id: "sub_test",
		},
	},
	{
		name: "get_billing_insights",
		args: {
			owner_id_param: "00000000-0000-0000-0000-000000000000",
			start_date_param: "2026-01-01",
			end_date_param: "2026-01-31",
		},
	},
	{
		name: "get_dashboard_data_v2",
		args: { p_user_id: "00000000-0000-0000-0000-000000000000" },
	},
	{
		name: "get_dashboard_stats",
		args: { p_user_id: "00000000-0000-0000-0000-000000000000" },
	},
	{
		name: "get_dashboard_time_series",
		args: {
			p_user_id: "00000000-0000-0000-0000-000000000000",
			p_metric_name: "occupancy",
			p_days: 7,
		},
	},
	{ name: "get_deliverability_stats", args: { p_days: 7 } },
	{
		name: "get_financial_overview",
		args: { p_user_id: "00000000-0000-0000-0000-000000000000" },
	},
	{
		name: "get_funnel_stats",
		args: { p_from: "2026-01-01", p_to: "2026-01-31" },
	},
	{ name: "get_gate_conversion_stats", args: { p_days: 7 } },
	{
		name: "get_lease_stats",
		args: { p_user_id: "00000000-0000-0000-0000-000000000000" },
	},
	{
		name: "get_maintenance_stats",
		args: { p_user_id: "00000000-0000-0000-0000-000000000000" },
	},
	{
		name: "get_metric_trend",
		args: {
			p_user_id: "00000000-0000-0000-0000-000000000000",
			p_metric_name: "occupancy",
			p_period: "month",
		},
	},
	{
		name: "get_occupancy_trends_optimized",
		args: {
			p_owner_id: "00000000-0000-0000-0000-000000000000",
			p_months: 6,
		},
	},
	{
		name: "get_property_performance_cached",
		args: { p_user_id: "00000000-0000-0000-0000-000000000000" },
	},
	{
		name: "get_revenue_trends_optimized",
		args: {
			p_user_id: "00000000-0000-0000-0000-000000000000",
			p_months: 6,
		},
	},
	{
		name: "get_subscription_status",
		args: { p_customer_id: "cus_test" },
	},
	{ name: "get_user_invoices", args: { p_limit: 10 } },
	{
		name: "get_user_plan_limits",
		args: { p_user_id: "00000000-0000-0000-0000-000000000000" },
	},
	{
		name: "get_user_profile",
		args: { p_user_id: "00000000-0000-0000-0000-000000000000" },
	},
	{ name: "request_account_deletion" },
	// Pass 3: is_admin() takes no args and was revoked FROM PUBLIC. anon now
	// hits a revoked-EXECUTE code instead of getting `false` back.
	{ name: "is_admin" },
	// Phase 66.1 / RATE-02. Argument names must match the migration's parameter
	// names exactly (p_bucket_key, p_max_requests, p_window_ms) -- a drift here
	// turns the assertion into "PostgREST could not resolve the overload",
	// which passes for the wrong reason. The service-role control at the bottom
	// of this file is what pins the names.
	{
		name: "check_rate_limit",
		args: {
			p_bucket_key: "test:anon-grant-probe",
			p_max_requests: 1,
			p_window_ms: 60000,
		},
	},
	{ name: "cleanup_rate_limit_counters" },
	// Phase 66.4 M2. Argument names must match the migration's parameter names
	// exactly; the existence controls at the bottom of this file pin them.
	{
		name: "create_expense_recurrence",
		args: recurrenceProbeArgs(),
	},
	{ name: "generate_recurring_expenses" },
	// Phase 66.4 M9. The authenticated control below pins the argument name.
	{
		name: "get_expense_recurrence_bounds",
		args: { p_recurrence_id: "00000000-0000-0000-0000-000000000000" },
	},
	// Phase 66.4 M11. Argument names must match the migration's parameter
	// names exactly; the existence control at the bottom of this file pins
	// claim's, and settle's resolve only with all three.
	{ name: "claim_storage_object_deletions", args: { p_limit: 1 } },
	{
		name: "settle_storage_object_deletions",
		args: { p_done: [], p_failed: [], p_error: null },
	},
	{ name: "invoke_storage_cleanup" },
	// Phase 66.5. The exact-42501 control below pins the argument names.
	...ROLL_FUNCTIONS,
];

// Pass 3 also revoked `log_lease_signature_activity` FROM PUBLIC, but it was
// never pinned in this list: it `RETURNS trigger`, so PostgREST never exposed it
// as an RPC -- an anon `.rpc()` probe returned PGRST202 regardless of the grant (a
// tautology, not a real assertion). The function no longer exists: it had no
// trigger and no caller, and 20261201004013_lease_lifecycle_activity.sql
// dropped it.

/**
 * Functions also revoked from authenticated (the two IDOR fixes, the two
 * Phase 66.1 rate-limit functions, the Phase 66.4 recurring-expense
 * generator, the Phase 66.4 storage-cleanup claim, settle and invoker, and
 * four of the six Phase 66.5 functions).
 *
 * The rate-limit pair is revoked from `authenticated` as well as `anon`
 * because an owner session reaching a limiter it can call at will is the same
 * griefing surface as anon reaching it -- it just costs the attacker a signup.
 */
const REVOKED_FROM_AUTHENTICATED: Array<{
	name: string;
	args?: Record<string, unknown>;
}> = [
	{
		name: "confirm_lease_subscription",
		args: {
			p_lease_id: "00000000-0000-0000-0000-000000000000",
			p_subscription_id: "sub_test",
		},
	},
	{
		name: "get_user_plan_limits",
		args: { p_user_id: "00000000-0000-0000-0000-000000000000" },
	},
	{
		name: "check_rate_limit",
		args: {
			p_bucket_key: "test:anon-grant-probe",
			p_max_requests: 1,
			p_window_ms: 60000,
		},
	},
	{ name: "cleanup_rate_limit_counters" },
	{ name: "generate_recurring_expenses" },
	// Phase 66.4 M11. Argument names must match the migration's parameter
	// names exactly; the existence control at the bottom of this file pins
	// claim's, and settle's resolve only with all three.
	{ name: "claim_storage_object_deletions", args: { p_limit: 1 } },
	{
		name: "settle_storage_object_deletions",
		args: { p_done: [], p_failed: [], p_error: null },
	},
	{ name: "invoke_storage_cleanup" },
	// Phase 66.5: the queue, the claim, both helpers and the drain invoker.
	...ROLL_FUNCTIONS_REVOKED_FROM_AUTHENTICATED,
];

/**
 * v3.0 Security Hardening Phase 1 (migration 20260602202339): functions revoked
 * from `authenticated` (and PUBLIC), service_role retained. Unlike the pass-1/2/3
 * functions these carried a DIRECT `authenticated` EXECUTE grant (not
 * PUBLIC-inherited), so the migration uses REVOKE FROM authenticated -- a bare
 * REVOKE FROM PUBLIC would have been a no-op. Advisor
 * authenticated_security_definer count: 46 -> 44.
 *   - get_lead_paint_compliance_report(): no caller anywhere.
 *   - assert_can_create_lease(uuid, uuid): orphaned; bulk_import_create_lease
 *     validates the lease invariant inline, independent of this function.
 */
const TIGHTENED_FROM_AUTHENTICATED: Array<{
	name: string;
	args?: Record<string, unknown>;
}> = [
	{ name: "get_lead_paint_compliance_report" },
	{
		name: "assert_can_create_lease",
		args: {
			p_unit_id: "00000000-0000-0000-0000-000000000000",
			p_primary_tenant_id: "00000000-0000-0000-0000-000000000000",
		},
	},
];

const NOBODY = "00000000-0000-0000-0000-000000000000";

/**
 * No page, Edge Function or job calls these (_narrow_function_rights,
 * 2026-12-30). Every argument name is the function's own.
 */
const UNUSED_BY_THE_APP: Array<{
	name: string;
	args: Record<string, unknown>;
}> = [
	{ name: "audit_for_all_policies", args: { p_role: "service_role" } },
	{ name: "calculate_maintenance_metrics", args: { p_user_id: NOBODY } },
	{ name: "calculate_monthly_metrics", args: { p_user_id: NOBODY } },
	{
		name: "check_user_feature_access",
		args: { p_user_id: NOBODY, p_feature: "basic_properties" },
	},
	{ name: "get_common_errors", args: { hours_back: 1, limit_count: 1 } },
	{
		name: "get_dashboard_time_series",
		args: { p_user_id: NOBODY, p_metric_name: "occupancy_rate", p_days: 7 },
	},
	{ name: "get_error_prone_users", args: { hours_back: 1, min_errors: 1 } },
	{ name: "get_error_summary", args: { hours_back: 1 } },
	{ name: "get_invoice_statistics", args: { p_user_id: NOBODY } },
	{ name: "get_lease_stats", args: { p_user_id: NOBODY } },
	{ name: "get_marketing_funnel", args: { p_days: 1 } },
	{
		name: "get_metric_trend",
		args: { p_user_id: NOBODY, p_metric_name: "occupancy_rate" },
	},
	{ name: "get_property_performance_cached", args: { p_user_id: NOBODY } },
	{ name: "get_property_performance_trends", args: { p_user_id: NOBODY } },
	{
		name: "get_property_performance_with_trends",
		args: { p_user_id: NOBODY, p_limit: 1 },
	},
	{ name: "get_stripe_customer_by_user_id", args: { p_user_id: NOBODY } },
	{ name: "get_subscription_status", args: { p_customer_id: "cus_test" } },
	{ name: "get_tenant_stats", args: { p_user_id: NOBODY } },
	{ name: "get_user_dashboard_activities", args: { p_user_id: NOBODY } },
	{ name: "get_user_profile", args: { p_user_id: NOBODY } },
	{
		name: "log_user_error",
		args: { p_error_type: "application", p_error_message: "grant probe" },
	},
	{
		name: "match_blog_rag_chunks",
		args: { query_embedding: "[1]", match_count: 1 },
	},
	{
		name: "search_properties",
		args: { p_user_id: NOBODY, p_search_term: "x" },
	},
];

describe("anon-EXEC SECURITY DEFINER lockdown", () => {
	let anonClient: SupabaseClient;
	let authnClient: SupabaseClient;
	let ownerBId: string;
	let ownerBClient: SupabaseClient;

	beforeAll(async () => {
		anonClient = createClient(SUPABASE_URL!, SUPABASE_PUBLISHABLE_KEY!);
		const { ownerA, ownerB } = getTestCredentials();
		authnClient = await createTestClient(ownerA.email, ownerA.password);
		ownerBClient = await createTestClient(ownerB.email, ownerB.password);
		const { data } = await ownerBClient.auth.getUser();
		ownerBId = data.user!.id;
	});

	describe("anon cannot reach revoked SECURITY DEFINER functions", () => {
		for (const fn of REVOKED_FROM_ANON) {
			it(`${fn.name}: anon REVOKE'd`, async () => {
				const { error } = fn.args
					? await anonClient.rpc(fn.name, fn.args)
					: await anonClient.rpc(fn.name);
				expect(error).not.toBeNull();
				expect(REVOKED_CODES).toContain(error?.code);
			});
		}
	});

	describe("authenticated cannot reach the IDOR, rate-limit and service-role-only functions", () => {
		for (const fn of REVOKED_FROM_AUTHENTICATED) {
			it(`${fn.name}: authenticated REVOKE'd`, async () => {
				const { error } = fn.args
					? await authnClient.rpc(fn.name, fn.args)
					: await authnClient.rpc(fn.name);
				expect(error).not.toBeNull();
				expect(REVOKED_CODES).toContain(error?.code);
			});
		}
	});

	describe("66.4: create_expense_recurrence is reachable by authenticated", () => {
		it("an owner reaches the body: a first date over 12 months back is refused (22023)", async () => {
			// The 12-month cap raises before anything is inserted, so this proves
			// the function exists, the argument names resolve and authenticated
			// holds EXECUTE, without writing a row. A missing function answers
			// PGRST202; a missing grant answers 42501.
			const { data, error } = await authnClient.rpc(
				"create_expense_recurrence",
				recurrenceProbeArgs("2020-01-01"),
			);
			expect(data).toBeNull();
			expect(error).not.toBeNull();
			expect(error?.code).toBe("22023");
			expect(error?.message).toContain(
				"The first date can be at most 12 months ago.",
			);
			// M10: PostgREST passes the refusal's HINT through, which is what the
			// form reads (expense-refusals.ts), not the message.
			expect(error?.hint).toBe("expense_recurrence_first_date_cap");
		});
	});

	describe("66.4: get_expense_recurrence_bounds is reachable by authenticated", () => {
		it("an owner reaches the body: an id that is no rule of the caller answers null", async () => {
			// No row is read or written. A missing function answers PGRST202, a
			// drifted argument name PGRST202 and a missing grant 42501; only the
			// body answers null with no error.
			const { data, error } = await authnClient.rpc(
				"get_expense_recurrence_bounds",
				{ p_recurrence_id: "00000000-0000-0000-0000-000000000000" },
			);
			expect(error).toBeNull();
			expect(data).toBeNull();
		});
	});

	describe("66.5: the new functions exist, and anon's refusal is the grant (42501)", () => {
		// REVOKED_CODES accepts PGRST202, which is also PostgREST's answer for an
		// absent function or drifted argument names. Exactly 42501 naming the
		// function means PostgREST resolved the signature and EXECUTE refused it.
		for (const fn of ROLL_FUNCTIONS) {
			it(`${fn.name}: resolves, and anon is refused for permission`, async () => {
				const { data, error } = fn.args
					? await anonClient.rpc(fn.name, fn.args)
					: await anonClient.rpc(fn.name);
				expect(data).toBeNull();
				expect(error?.code).toBe("42501");
				expect(error?.message).toContain(
					`permission denied for function ${fn.name}`,
				);
			});
		}
	});

	describe("66.5: get_rent_roll is reachable by authenticated", () => {
		it("an owner reaches the body: a null month is refused (22023)", async () => {
			// The body raises before it reads a row, so this proves the function,
			// its argument names and authenticated's EXECUTE without reading the
			// roll. A missing function answers PGRST202; a missing grant 42501.
			const { data, error } = await authnClient.rpc("get_rent_roll", {
				p_month: null,
				p_today: formatLocalYmd(new Date()),
			});
			expect(data).toBeNull();
			expect(error?.code).toBe("22023");
			expect(error?.message).toBe("p_month is required");
		});
	});

	describe("is_admin() pass-3: authenticated retains EXECUTE (RLS policy contract)", () => {
		it("authenticated can still call is_admin and gets false (non-admin owner)", async () => {
			// The 6 policies that call is_admin() are all {authenticated}-scoped,
			// so authenticated MUST keep EXECUTE for RLS to evaluate. ownerA is not
			// an admin, so it returns false (not an error).
			const { data, error } = await authnClient.rpc("is_admin");
			expect(error).toBeNull();
			expect(data).toBe(false);
		});
	});

	describe("v3.0 phase 1: authenticated cannot reach tightened SECURITY DEFINER functions", () => {
		for (const fn of TIGHTENED_FROM_AUTHENTICATED) {
			it(`${fn.name}: authenticated REVOKE'd`, async () => {
				const { error } = fn.args
					? await authnClient.rpc(fn.name, fn.args)
					: await authnClient.rpc(fn.name);
				expect(error).not.toBeNull();
				expect(REVOKED_CODES).toContain(error?.code);
			});
		}
	});

	it("owner_plan_admits answers for the caller only", async () => {
		// It runs as the caller, so another owner's users row is not there to
		// read. Owner B's own answer is the control: true, not false, is what a
		// leak would return.
		const { data: ownerB, error: ownerBError } =
			await ownerBClient.rpc("owner_can_write");
		expect(ownerBError).toBeNull();
		expect(ownerB).toBe(true);

		const { data, error } = await authnClient.rpc("owner_plan_admits", {
			p_user_id: ownerBId,
		});
		expect(error).toBeNull();
		expect(data).toBe(false);
	});

	describe("v3.0 phase 1: KEEP RLS helper remains reachable by authenticated", () => {
		it("get_current_owner_user_id: authenticated reachable, returns ownerA's uuid", async () => {
			// RLS owner-isolation helper (`select auth.uid()`); authenticated MUST
			// keep EXECUTE. For a signed-in owner it returns that owner's uuid -- a
			// non-null uuid string, never a revoked-EXECUTE error and never null
			// (auth.uid() is non-null for an authenticated session). Asserting the
			// shape distinguishes "reachable + correct" from a silent regression to
			// null/garbage. The is_admin() KEEP helper is pinned by the pass-3 test
			// above.
			const { data, error } = await authnClient.rpc(
				"get_current_owner_user_id",
			);
			expect(error).toBeNull();
			expect(typeof data).toBe("string");
			expect(data).toMatch(
				/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
			);
		});
	});

	describe("functions no page calls are closed to signed-in users (_narrow_function_rights)", () => {
		for (const fn of UNUSED_BY_THE_APP) {
			it(`${fn.name}: refused by the grant`, async () => {
				const { data, error } = await authnClient.rpc(fn.name, fn.args);
				expect(data).toBeNull();
				// 42501 alone: PGRST202 would mean the name or an argument is wrong,
				// and the refusal would prove nothing.
				expect(error?.code).toBe("42501");
				expect(error?.message).toMatch(/permission denied for function/i);
			});
		}
	});

	describe("the helpers opened to signed-in users show the caller's rows only", () => {
		it.each(["rent_ledger_leases", "rent_ledger_receipts"])(
			"%s: nothing for another owner",
			async (name) => {
				const { data, error } = await authnClient.rpc(name, {
					p_owner_id: ownerBId,
				});
				expect(error).toBeNull();
				expect(data).toEqual([]);
			},
		);

		it("dashboard_lease_position: zeros for another owner", async () => {
			const { data, error } = await authnClient.rpc(
				"dashboard_lease_position",
				{ p_owner_id: ownerBId, p_on: formatLocalYmd(new Date()) },
			);
			expect(error).toBeNull();
			expect(data).toEqual([
				{ occupancy_rate: 0, scheduled_rent: 0, tenant_count: 0 },
			]);
		});
	});

	// -----------------------------------------------------------------------
	// RATE-02 POSITIVE CONTROL. This is what gives the two rate-limit revoke
	// pins above their meaning.
	//
	// PGRST202 is in REVOKED_CODES and is ALSO what PostgREST returns for a
	// function that does not exist. So "anon got PGRST202" is satisfied by a
	// database where 20260818031338_rate_limit_counters.sql was never applied,
	// by a misspelled function name, and by drifted argument names -- all
	// green, all proving nothing. The assertions below fail in every one of
	// those states.
	//
	// Skips when the service-role key is absent; see the note on
	// rateLimitControlSkipReason for exactly what the pins degrade to then.
	// -----------------------------------------------------------------------
	describe.skipIf(rateLimitControlSkipReason)(
		"RATE-02 positive control: the rate-limit functions exist and resolve",
		() => {
			let serviceClient: SupabaseClient;
			const controlBucketKey = `${RATE_LIMIT_CONTROL_PREFIX}${randomUUID()}`;

			beforeAll(() => {
				serviceClient = createClient(SUPABASE_URL!, SERVICE_ROLE_KEY!, {
					auth: { persistSession: false, autoRefreshToken: false },
				});
			});

			afterAll(async () => {
				const { error } = await serviceClient
					.from("rate_limit_counters")
					.delete()
					.like("bucket_key", `${RATE_LIMIT_CONTROL_PREFIX}%`);
				expect(error).toBeNull();
			});

			it("check_rate_limit: service_role reaches it and the first request is admitted", async () => {
				const { data, error } = await serviceClient.rpc("check_rate_limit", {
					p_bucket_key: controlBucketKey,
					p_max_requests: 1,
					p_window_ms: 60000,
				});
				expect(error).toBeNull();
				expect(Array.isArray(data)).toBe(true);
				expect(firstRowAllowed(data)).toBe(true);
			});

			it("cleanup_rate_limit_counters: service_role reaches it and it returns a row count", async () => {
				const { data, error } = await serviceClient.rpc(
					"cleanup_rate_limit_counters",
				);
				expect(error).toBeNull();
				expect(typeof data).toBe("number");
			});
		},
	);

	// -----------------------------------------------------------------------
	// 66.4 POSITIVE CONTROL for the two recurring-expense revokes above, for
	// the same reason as RATE-02: PGRST202 (absent function) is in
	// REVOKED_CODES, so without these the revoke pins pass on a database
	// where `_expense_recurrences` was never applied.
	// -----------------------------------------------------------------------
	describe.skipIf(rateLimitControlSkipReason)(
		"66.4 positive control: the recurring-expense functions exist and resolve",
		() => {
			let serviceClient: SupabaseClient;

			beforeAll(() => {
				serviceClient = createClient(SUPABASE_URL!, SERVICE_ROLE_KEY!, {
					auth: { persistSession: false, autoRefreshToken: false },
				});
			});

			it("create_expense_recurrence: service_role resolves it (42501, never PGRST202)", async () => {
				// In production the function carries no service_role grant, so the
				// call is refused for permission (42501). Were service_role granted,
				// the body would refuse it instead: auth.uid() is null, so 42501
				// 'Access denied'. Either way it is 42501 and nothing is written; an
				// absent function or a drifted argument name answers PGRST202.
				const { data, error } = await serviceClient.rpc(
					"create_expense_recurrence",
					recurrenceProbeArgs(),
				);
				expect(data).toBeNull();
				expect(error).not.toBeNull();
				expect(error?.code).toBe("42501");
				expect(error?.message).toMatch(
					/permission denied for function create_expense_recurrence|^Access denied$/,
				);
			});

			it("generate_recurring_expenses: service_role reaches it and it returns a row count", async () => {
				// This RUNS the generator, as the 05:15 UTC cron does: it inserts
				// only occurrences already due, and the (recurrence_id,
				// expense_date) unique index makes a second run add nothing. It is
				// the cron's own work, never a row the cron would not write.
				const { data, error } = await serviceClient.rpc(
					"generate_recurring_expenses",
				);
				expect(error).toBeNull();
				expect(typeof data).toBe("number");
			});
		},
	);

	// -----------------------------------------------------------------------
	// 66.4 M11 POSITIVE CONTROL for the three storage-cleanup revokes above,
	// for the same reason as RATE-02: PGRST202 (absent function, or drifted
	// argument names) is in REVOKED_CODES. None of these calls writes: claim
	// refuses p_limit 0 before it reads the queue, settle with no ids changes
	// nothing, and the invoker carries no grant at all.
	// -----------------------------------------------------------------------
	describe.skipIf(rateLimitControlSkipReason)(
		"66.4 positive control: the storage-cleanup functions exist and resolve",
		() => {
			let serviceClient: SupabaseClient;

			beforeAll(() => {
				serviceClient = createClient(SUPABASE_URL!, SERVICE_ROLE_KEY!, {
					auth: { persistSession: false, autoRefreshToken: false },
				});
			});

			it("claim_storage_object_deletions: service_role reaches the body (22023 on p_limit 0)", async () => {
				const { data, error } = await serviceClient.rpc(
					"claim_storage_object_deletions",
					{ p_limit: 0 },
				);
				expect(data).toBeNull();
				expect(error?.code).toBe("22023");
			});

			it("settle_storage_object_deletions: service_role reaches it with nothing to settle", async () => {
				const { error } = await serviceClient.rpc(
					"settle_storage_object_deletions",
					{ p_done: [], p_failed: [], p_error: null },
				);
				expect(error).toBeNull();
			});

			it("invoke_storage_cleanup: resolves, and not even service_role may call it (42501)", async () => {
				const { error } = await serviceClient.rpc("invoke_storage_cleanup");
				expect(error?.code).toBe("42501");
			});
		},
	);
});
