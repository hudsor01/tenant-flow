/**
 * Integration tests for `get_unit_stats(p_user_id uuid)` (PERF-02).
 *
 * Its first statement refuses a `p_user_id` that is not the caller, with the
 * bare message 'Unauthorized' (the dashboard RPCs in `rpc-auth.test.ts` say
 * "Access denied"). It also runs as its caller, so row level security applies
 * underneath. This file is the regression proof for the guard: ownerB asking
 * for ownerA's counts gets an error and null data; a self-call succeeds.
 *
 * `getTestCredentials()` throws when the four E2E_OWNER_* env vars are unset;
 * CI provides them via repo secrets, local runs require `.env.local`.
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import { createTestClient, getTestCredentials } from "../setup/supabase-client";

// The RPCs return jsonb (typed `Json` in the generated client). Narrow to the
// known aggregate shapes here rather than reaching for `as unknown as` — the
// mappers in src do the Zod-validated version; this test only needs the raw
// numeric fields the RPC emits.
interface UnitStatsRaw {
	total: number;
	occupied: number;
	available: number;
	maintenance: number;
	totalActualRent: number;
}

const FIXTURE_RENT = 1337;

describe("get_unit_stats — owner-isolation RLS", () => {
	let clientA: SupabaseClient;
	let clientB: SupabaseClient;
	let ownerAId: string;
	let ownerBId: string;

	// Fixtures created in beforeAll, cleaned in afterAll.
	let propertyA: { id: string } | null = null;
	let unitA: { id: string } | null = null;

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

		// Fresh owner-A fixtures so the self-call returns non-zero counts that
		// this test owns. afterAll removes them. One property → one available
		// unit (known rent).
		const { data: pA } = await clientA
			.from("properties")
			.insert({
				name: "Stats RPC Test Property A",
				address_line1: "1 Stats St",
				city: "Testville",
				state: "CA",
				postal_code: "94105",
				country: "US",
				property_type: "APARTMENT",
				owner_user_id: ownerAId,
			})
			.select("id")
			.single();
		propertyA = pA ? { id: pA.id } : null;

		if (propertyA) {
			const { data: uA } = await clientA
				.from("units")
				.insert({
					property_id: propertyA.id,
					unit_number: "STATS-A-101",
					bedrooms: 1,
					bathrooms: 1,
					rent_amount: FIXTURE_RENT,
					status: "available",
					owner_user_id: ownerAId,
				})
				.select("id")
				.single();
			unitA = uA ? { id: uA.id } : null;
		}
	});

	afterAll(async () => {
		// FK-safe order: unit (child of property) before property.
		if (unitA) await clientA.from("units").delete().eq("id", unitA.id);
		if (propertyA)
			await clientA.from("properties").delete().eq("id", propertyA.id);
	});

	// -------------------------------------------------------------------------
	// ISOLATION — ownerB passing ownerA's user_id is rejected with Unauthorized
	// -------------------------------------------------------------------------

	it("rejects ownerB calling get_unit_stats(ownerA_id) with Unauthorized", async () => {
		// The function runs as its caller since _narrow_function_rights, so RLS
		// hides ownerA's units too; the guard is what turns that into a refusal
		// instead of zeros.
		// If a future refactor drops the guard, this fails with non-null data
		// (ownerA's counts leaking to ownerB — the P0 this test pins).
		const { data, error } = await clientB.rpc("get_unit_stats", {
			p_user_id: ownerAId,
		});
		expect(data).toBeNull();
		expect(error).not.toBeNull();
		expect(error?.message).toMatch(/unauthorized/i);
	});

	// -------------------------------------------------------------------------
	// SELF-CALL SUCCESS — each owner reads only their own counts
	// -------------------------------------------------------------------------

	it("allows ownerA self-call to get_unit_stats and reflects the fixtures", async () => {
		if (!unitA) {
			console.warn("Skipping: ownerA unit fixture not created");
			return;
		}

		const { data, error } = await clientA.rpc("get_unit_stats", {
			p_user_id: ownerAId,
		});
		expect(error).toBeNull();
		expect(data).not.toBeNull();

		const stats = data as UnitStatsRaw;
		// Don't hard-pin exact totals — the synthetic account may carry prior
		// fixtures. Assert the aggregates are numbers and >= the values this
		// test just created (one available unit at FIXTURE_RENT).
		expect(typeof stats.total).toBe("number");
		expect(typeof stats.occupied).toBe("number");
		expect(typeof stats.available).toBe("number");
		expect(typeof stats.maintenance).toBe("number");
		expect(typeof stats.totalActualRent).toBe("number");
		expect(stats.total).toBeGreaterThanOrEqual(1);
		expect(stats.available).toBeGreaterThanOrEqual(1);
		expect(stats.totalActualRent).toBeGreaterThanOrEqual(FIXTURE_RENT);
	});

	// -------------------------------------------------------------------------
	// ISOLATION (positive) — ownerB's own self-call succeeds, proving the guard
	// rejects only the mismatch, not every call.
	// -------------------------------------------------------------------------

	it("allows ownerB self-call to get_unit_stats(ownerB_id) — guard rejects only the mismatch", async () => {
		const { data, error } = await clientB.rpc("get_unit_stats", {
			p_user_id: ownerBId,
		});
		expect(error).toBeNull();
		expect(data).not.toBeNull();
	});
});
