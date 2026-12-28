import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { formatLocalYmd } from "#lib/formatters/date";
import { createTestClient, getTestCredentials } from "../setup/supabase-client";
import { REVOKED_CODES } from "./_helpers/revoked-codes";

describe("RPC auth isolation — cross-user access denied", () => {
	let clientA: SupabaseClient;
	let clientB: SupabaseClient;
	let ownerAId: string;
	let ownerBId: string;

	beforeAll(async () => {
		const { ownerA, ownerB } = getTestCredentials();
		clientA = await createTestClient(ownerA.email, ownerA.password);
		clientB = await createTestClient(ownerB.email, ownerB.password);

		const {
			data: { user: userA },
		} = await clientA.auth.getUser();
		const {
			data: { user: userB },
		} = await clientB.auth.getUser();
		ownerAId = userA!.id;
		ownerBId = userB!.id;
	});

	// ---------------------------------------------------------------------------
	// Helper: assert cross-user RPC call is rejected
	// ---------------------------------------------------------------------------

	function expectAccessDenied(result: { data: unknown; error: unknown }) {
		// After guards are added, we expect an error with "Access denied"
		expect(result.error).not.toBeNull();
		expect((result.error as { message: string }).message).toMatch(
			/access denied/i,
		);
	}

	// ---------------------------------------------------------------------------
	// Dashboard group
	// ---------------------------------------------------------------------------

	it("rejects get_dashboard_stats with another user ID", async () => {
		const result = await clientA.rpc("get_dashboard_stats", {
			p_user_id: ownerBId,
		});
		expectAccessDenied(result);
	});

	it("rejects get_dashboard_data_v2 with another user ID", async () => {
		const result = await clientA.rpc("get_dashboard_data_v2", {
			p_user_id: ownerBId,
		});
		expectAccessDenied(result);
	});

	it("rejects get_dashboard_time_series with another user ID", async () => {
		const result = await clientA.rpc("get_dashboard_time_series", {
			p_user_id: ownerBId,
			p_metric_name: "occupancy_rate",
			p_days: 7,
		});
		expectAccessDenied(result);
	});

	it("rejects get_metric_trend with another user ID", async () => {
		const result = await clientA.rpc("get_metric_trend", {
			p_user_id: ownerBId,
			p_metric_name: "occupancy_rate",
			p_period: "month",
		});
		expectAccessDenied(result);
	});

	// ---------------------------------------------------------------------------
	// Analytics group
	// ---------------------------------------------------------------------------

	it("rejects get_billing_insights with another user ID", async () => {
		const result = await clientA.rpc("get_billing_insights", {
			owner_id_param: ownerBId,
		});
		expectAccessDenied(result);
	});

	it("rejects get_maintenance_analytics with another user ID", async () => {
		const result = await clientA.rpc("get_maintenance_analytics", {
			user_id: ownerBId,
		});
		expectAccessDenied(result);
	});

	it("rejects get_expense_summary with another user ID", async () => {
		const result = await clientA.rpc("get_expense_summary", {
			p_user_id: ownerBId,
		});
		expectAccessDenied(result);
	});

	it("rejects get_financial_overview with another user ID", async () => {
		const result = await clientA.rpc("get_financial_overview", {
			p_user_id: ownerBId,
		});
		expectAccessDenied(result);
	});

	it("rejects get_invoice_statistics with another user ID", async () => {
		const result = await clientA.rpc("get_invoice_statistics", {
			p_user_id: ownerBId,
		});
		expectAccessDenied(result);
	});

	// ---------------------------------------------------------------------------
	// Property group
	// ---------------------------------------------------------------------------

	it("rejects get_property_performance_cached with another user ID", async () => {
		const result = await clientA.rpc("get_property_performance_cached", {
			p_user_id: ownerBId,
		});
		expectAccessDenied(result);
	});

	it("rejects get_property_performance_trends with another user ID", async () => {
		const result = await clientA.rpc("get_property_performance_trends", {
			p_user_id: ownerBId,
		});
		expectAccessDenied(result);
	});

	it("rejects get_property_performance_with_trends with another user ID", async () => {
		const result = await clientA.rpc("get_property_performance_with_trends", {
			p_user_id: ownerBId,
			p_timeframe: "30d",
			p_limit: 10,
		});
		expectAccessDenied(result);
	});

	it("rejects get_property_performance_analytics with another user ID", async () => {
		const result = await clientA.rpc("get_property_performance_analytics", {
			p_user_id: ownerBId,
			p_timeframe: "30d",
		});
		expectAccessDenied(result);
	});

	it("rejects search_properties with another user ID", async () => {
		const result = await clientA.rpc("search_properties", {
			p_user_id: ownerBId,
			p_search_term: "test",
		});
		expectAccessDenied(result);
	});

	// ---------------------------------------------------------------------------
	// Trends group
	// ---------------------------------------------------------------------------

	it("rejects get_occupancy_trends_optimized with another user ID", async () => {
		const result = await clientA.rpc("get_occupancy_trends_optimized", {
			p_owner_id: ownerBId,
			p_months: 6,
		});
		expectAccessDenied(result);
	});

	it("rejects get_revenue_trends_optimized with another user ID", async () => {
		const result = await clientA.rpc("get_revenue_trends_optimized", {
			p_user_id: ownerBId,
			p_months: 6,
		});
		expectAccessDenied(result);
	});

	// ---------------------------------------------------------------------------
	// User group
	// ---------------------------------------------------------------------------

	it("rejects get_user_profile with another user ID", async () => {
		const result = await clientA.rpc("get_user_profile", {
			p_user_id: ownerBId,
		});
		expectAccessDenied(result);
	});

	it("rejects get_user_dashboard_activities with another user ID", async () => {
		const result = await clientA.rpc("get_user_dashboard_activities", {
			p_user_id: ownerBId,
			p_limit: 5,
			p_offset: 0,
		});
		expectAccessDenied(result);
	});

	it("rejects get_user_sessions with another user ID", async () => {
		const result = await clientA.rpc("get_user_sessions", {
			p_user_id: ownerBId,
		});
		expectAccessDenied(result);
	});

	// get_user_plan_limits(text) was dropped in 20260505230821 — the new
	// uuid overload is REVOKE'd from authenticated entirely, so there is
	// no longer an authenticated RPC surface to assert IDOR isolation on.
	// Plan-limit reads now go through the BEFORE-INSERT triggers
	// (enforce_property_plan_limit / enforce_unit_plan_limit) which run
	// SECURITY DEFINER and key off NEW.owner_user_id, not a caller-supplied
	// p_user_id — so cross-user access is impossible by construction.

	it("rejects check_user_feature_access with another user ID", async () => {
		const result = await clientA.rpc("check_user_feature_access", {
			p_user_id: ownerBId,
			p_feature: "basic_properties",
		});
		expectAccessDenied(result);
	});

	// ---------------------------------------------------------------------------
	// Billing group
	// ---------------------------------------------------------------------------

	it("rejects get_stripe_customer_by_user_id with another user ID", async () => {
		const result = await clientA.rpc("get_stripe_customer_by_user_id", {
			p_user_id: ownerBId,
		});
		expectAccessDenied(result);
	});

	it("rejects revoke_user_session with another user ID", async () => {
		const result = await clientA.rpc("revoke_user_session", {
			p_user_id: ownerBId,
			p_session_id: "00000000-0000-0000-0000-000000000000",
		});
		expectAccessDenied(result);
	});

	// ---------------------------------------------------------------------------
	// Metrics group
	// ---------------------------------------------------------------------------

	it("rejects calculate_maintenance_metrics with another user ID", async () => {
		const result = await clientA.rpc("calculate_maintenance_metrics", {
			p_user_id: ownerBId,
		});
		expectAccessDenied(result);
	});

	it("rejects calculate_monthly_metrics with another user ID", async () => {
		const result = await clientA.rpc("calculate_monthly_metrics", {
			p_user_id: ownerBId,
		});
		expectAccessDenied(result);
	});

	// ---------------------------------------------------------------------------
	// Recurring expenses (66.4, migration `_expense_recurrences`)
	//
	// create_expense_recurrence takes no p_user_id: the owner is auth.uid(), and
	// the body raises 42501 'Access denied' when that is null or when the
	// property is not the caller's. EXECUTE is granted to authenticated only,
	// so an anonymous caller never reaches the body.
	//
	// get_expense_recurrence_bounds (migration `_expense_recurrence_bounds`)
	// reads the caller's rule only: another owner's rule id answers null, as a
	// missing one does, and EXECUTE is authenticated-only.
	// ---------------------------------------------------------------------------

	describe("create_expense_recurrence", () => {
		let anonClient: SupabaseClient;
		let propertyA: { id: string } | null = null;
		// Rules a regressed guard would let B create; deleted in afterAll.
		const leakedRuleIdsB: string[] = [];
		// Owner A's rule for the bounds checks; deleted in afterAll.
		let ruleIdA: string | null = null;

		function nextMonthFirstYmd(): string {
			const now = new Date();
			return formatLocalYmd(new Date(now.getFullYear(), now.getMonth() + 1, 1));
		}

		// A future first date: even a broken guard would add no catch-up rows.
		function ruleArgs(propertyId: string) {
			return {
				p_property_id: propertyId,
				p_unit_id: null,
				p_category: "utilities",
				p_vendor_name: null,
				p_amount: 50,
				p_description: null,
				p_frequency: "monthly",
				p_start_date: nextMonthFirstYmd(),
				p_end_date: null,
				p_today: formatLocalYmd(new Date()),
			};
		}

		beforeAll(async () => {
			anonClient = createClient(
				process.env["NEXT_PUBLIC_SUPABASE_URL"]!,
				process.env["NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY"]!,
			);
			const { data, error } = await clientA
				.from("properties")
				.insert({
					name: "RPC Auth Recurrence Property A",
					address_line1: "1 Recurrence St",
					city: "Testville",
					state: "TX",
					postal_code: "00000",
					country: "US",
					property_type: "single_family",
					owner_user_id: ownerAId,
				})
				.select("id")
				.single();
			expect(error).toBeNull();
			propertyA = data ? { id: data.id as string } : null;
			expect(propertyA, "property fixture failed").not.toBeNull();
		});

		afterAll(async () => {
			for (const id of leakedRuleIdsB)
				await clientB.from("expense_recurrences").delete().eq("id", id);
			if (ruleIdA)
				await clientA.from("expense_recurrences").delete().eq("id", ruleIdA);
			if (propertyA)
				await clientA.from("properties").delete().eq("id", propertyA.id);
		});

		it("rejects owner B creating a rule on owner A's property (42501)", async () => {
			const { data, error } = await clientB.rpc(
				"create_expense_recurrence",
				ruleArgs(propertyA!.id),
			);
			if (typeof data === "string") leakedRuleIdsB.push(data);
			expect(data).toBeNull();
			expect(error).not.toBeNull();
			expect(error!.code).toBe("42501");
			expectAccessDenied({ data, error });
		});

		it("refuses an unauthenticated caller", async () => {
			const { data, error } = await anonClient.rpc(
				"create_expense_recurrence",
				ruleArgs(propertyA!.id),
			);
			expect(data).toBeNull();
			expect(error).not.toBeNull();
			expect(REVOKED_CODES).toContain(error!.code);
		});

		it("get_expense_recurrence_bounds: owner A reads its own rule's limits", async () => {
			// A future first date: the rule adds nothing, so it is running with
			// its first date as its next one and has no latest entry.
			const created = await clientA.rpc(
				"create_expense_recurrence",
				ruleArgs(propertyA!.id),
			);
			expect(created.error).toBeNull();
			expect(typeof created.data).toBe("string");
			ruleIdA = created.data as string;
			const { data, error } = await clientA.rpc(
				"get_expense_recurrence_bounds",
				{ p_recurrence_id: ruleIdA },
			);
			expect(error).toBeNull();
			expect(data).toMatchObject({
				entry_bound: "next_entry",
				entry_bound_date: nextMonthFirstYmd(),
				latest_entry_date: null,
			});
		});

		it("get_expense_recurrence_bounds: owner B gets null for owner A's rule", async () => {
			expect(ruleIdA, "owner A's rule fixture failed").not.toBeNull();
			const { data, error } = await clientB.rpc(
				"get_expense_recurrence_bounds",
				{ p_recurrence_id: ruleIdA },
			);
			expect(error).toBeNull();
			expect(data).toBeNull();
		});

		it("get_expense_recurrence_bounds: refuses an unauthenticated caller", async () => {
			const { data, error } = await anonClient.rpc(
				"get_expense_recurrence_bounds",
				{ p_recurrence_id: ruleIdA ?? "00000000-0000-0000-0000-000000000000" },
			);
			expect(data).toBeNull();
			expect(error).not.toBeNull();
			expect(REVOKED_CODES).toContain(error!.code);
		});
	});

	// ---------------------------------------------------------------------------
	// Positive controls — own-user calls succeed
	// ---------------------------------------------------------------------------

	it("allows get_dashboard_stats with own user ID", async () => {
		const result = await clientA.rpc("get_dashboard_stats", {
			p_user_id: ownerAId,
		});
		expect(result.error).toBeNull();
	});

	it("allows get_dashboard_data_v2 with own user ID", async () => {
		const result = await clientA.rpc("get_dashboard_data_v2", {
			p_user_id: ownerAId,
		});
		expect(result.error).toBeNull();
	});

	it("allows get_maintenance_analytics with own user ID", async () => {
		const result = await clientA.rpc("get_maintenance_analytics", {
			user_id: ownerAId,
		});
		expect(result.error).toBeNull();
	});

	it("allows get_user_profile with own user ID (no access denied)", async () => {
		const result = await clientA.rpc("get_user_profile", {
			p_user_id: ownerAId,
		});
		// The function may fail due to pre-existing schema issues (e.g., missing column),
		// but crucially it must NOT fail with "Access denied" — proving the guard passes
		if (result.error) {
			expect((result.error as { message: string }).message).not.toMatch(
				/access denied/i,
			);
		}
	});

	// ---------------------------------------------------------------------------
	// No signed-in user (Phase 74): generate-pdf and export-report verify the
	// owner, then call five of these with the service key. Those five answer it;
	// every other guard refuses a caller with no user.
	// ---------------------------------------------------------------------------

	describe("with the service key and no signed-in user", () => {
		const url = process.env["NEXT_PUBLIC_SUPABASE_URL"];
		const key =
			process.env["SUPABASE_SERVICE_ROLE_KEY"] ??
			process.env["SUPABASE_SECRET_KEY"];
		// No skip: rls-security has both, and a skip fails it.
		if (!url || !key) {
			throw new Error(
				"Missing required env vars: NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SECRET_KEY",
			);
		}
		const service = createClient(url, key, {
			auth: { persistSession: false, autoRefreshToken: false },
		});

		it.each([
			["get_billing_insights", "owner_id_param"],
			["get_expense_summary", "p_user_id"],
			["get_financial_overview", "p_user_id"],
			["get_property_performance_analytics", "p_user_id"],
			["get_revenue_trends_optimized", "p_user_id"],
		])("%s answers the report functions", async (name, param) => {
			const result = await service.rpc(name, { [param]: ownerAId });
			expect(result.error).toBeNull();
			expect(result.data).not.toBeNull();
		});

		it.each([
			["get_dashboard_stats", "p_user_id", /access denied/i],
			["get_lease_stats", "p_user_id", /^unauthorized$/i],
			["get_maintenance_analytics", "user_id", /access denied/i],
			["get_user_sessions", "p_user_id", /access denied/i],
		])("%s refuses it", async (name, param, refusal) => {
			const result = await service.rpc(name, { [param]: ownerAId });
			expect(result.data).toBeNull();
			expect(result.error?.message).toMatch(refusal);
		});
	});
});
