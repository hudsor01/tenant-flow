import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { createTestClient, getTestCredentials } from "../setup/supabase-client";

/**
 * Phase 66.5 D-29: a receipt's lease must be its charge's lease.
 *
 * The `rent_receipts_insert` WITH CHECK used to read `c.lease_id = c.lease_id`:
 * the unqualified `lease_id` bound to rent_charges, so the comparison was
 * always true and owner A could book a receipt on lease L1 against a charge
 * of lease L2. The first insert below SUCCEEDED before
 * 20261215015149_rent_ledger_late_rule.sql (placeholder 20261214120000), which
 * qualifies it as `c.lease_id = rent_receipts.lease_id`.
 *
 * The matching insert is the positive control: it proves the refusal is the
 * lease comparison, not a missing grant, a lapsed plan or a bad fixture.
 *
 * Teardown hard-deletes both fixture leases; the parent cascade removes the
 * charge and the receipt (20260725131659).
 */

const SUPABASE_URL = process.env["NEXT_PUBLIC_SUPABASE_URL"];
const SERVICE_ROLE_KEY =
	process.env["SUPABASE_SERVICE_ROLE_KEY"] ??
	process.env["SUPABASE_SECRET_KEY"];

// No skip: CI's rls-security job has every one of these, and a skip fails it.
if (!SUPABASE_URL || !SERVICE_ROLE_KEY) {
	throw new Error(
		"Missing required env vars: NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SECRET_KEY",
	);
}

const RENT_AMOUNT = 1100;
const CHARGE_AMOUNT = 1100;

/** Day 1 of the month `offsetMonths` from the current UTC month. */
function firstOfMonth(offsetMonths = 0): string {
	const now = new Date();
	return new Date(
		Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + offsetMonths, 1),
	)
		.toISOString()
		.slice(0, 10);
}

describe("Rent receipts RLS - a receipt's lease must match its charge's lease (D-29)", () => {
	let service: SupabaseClient;
	let clientA: SupabaseClient;
	let ownerAId: string;

	let propertyId: string | null = null;
	let tenantId: string | null = null;
	const unitIds: string[] = [];
	const leaseIds: string[] = [];
	let leaseOneId = "";
	let leaseTwoId = "";
	let chargeOnLeaseTwoId = "";

	const month = firstOfMonth(0);

	async function createTrackedLease(unitNumber: string): Promise<string> {
		const { data: unit, error: unitErr } = await service
			.from("units")
			.insert({
				property_id: propertyId,
				unit_number: unitNumber,
				bedrooms: 1,
				bathrooms: 1,
				rent_amount: RENT_AMOUNT,
				owner_user_id: ownerAId,
			})
			.select("id")
			.single();
		expect(unitErr).toBeNull();
		unitIds.push(unit!.id as string);

		const { data, error } = await service
			.from("leases")
			.insert({
				owner_user_id: ownerAId,
				unit_id: unit!.id,
				primary_tenant_id: tenantId,
				start_date: firstOfMonth(-1),
				end_date: firstOfMonth(12),
				rent_amount: RENT_AMOUNT,
				security_deposit: RENT_AMOUNT,
				lease_status: "active",
				ledger_start_date: month,
			})
			.select("id")
			.single();
		expect(error).toBeNull();
		leaseIds.push(data!.id as string);
		return data!.id as string;
	}

	beforeAll(async () => {
		service = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
			auth: { persistSession: false, autoRefreshToken: false },
		});
		const { ownerA } = getTestCredentials();
		clientA = await createTestClient(ownerA.email, ownerA.password);

		const {
			data: { user: userA },
		} = await clientA.auth.getUser();
		ownerAId = userA!.id;

		const { data: property, error: propertyErr } = await service
			.from("properties")
			.insert({
				name: "Rent Receipt Match Test Property",
				address_line1: "2 Receipt St",
				city: "Testville",
				state: "CA",
				postal_code: "94105",
				country: "US",
				property_type: "APARTMENT",
				owner_user_id: ownerAId,
			})
			.select("id")
			.single();
		expect(propertyErr).toBeNull();
		propertyId = property!.id as string;

		const { data: tenant, error: tenantErr } = await service
			.from("tenants")
			.insert({
				email: `receipt-match-rls-${Date.now()}@example.com`,
				first_name: "Receipt",
				last_name: "Match",
				owner_user_id: ownerAId,
			})
			.select("id")
			.single();
		expect(tenantErr).toBeNull();
		tenantId = tenant!.id as string;

		leaseOneId = await createTrackedLease("RECEIPT-MATCH-1");
		leaseTwoId = await createTrackedLease("RECEIPT-MATCH-2");

		const { data: charge, error: chargeErr } = await service
			.from("rent_charges")
			.insert({
				lease_id: leaseTwoId,
				owner_user_id: ownerAId,
				type: "rent",
				amount: CHARGE_AMOUNT,
				period_start: month,
				due_date: month,
				description: "Receipt match fixture charge",
			})
			.select("id")
			.single();
		expect(chargeErr).toBeNull();
		chargeOnLeaseTwoId = charge!.id as string;
	});

	afterAll(async () => {
		for (const id of leaseIds) {
			const { error } = await service.from("leases").delete().eq("id", id);
			expect(error).toBeNull();
		}
		if (tenantId) {
			const { error } = await service
				.from("tenants")
				.delete()
				.eq("id", tenantId);
			expect(error).toBeNull();
		}
		for (const id of unitIds) {
			const { error } = await service.from("units").delete().eq("id", id);
			expect(error).toBeNull();
		}
		if (propertyId) {
			const { error } = await service
				.from("properties")
				.delete()
				.eq("id", propertyId);
			expect(error).toBeNull();
		}
	});

	it("owner A cannot book a receipt on lease L1 against a charge of lease L2", async () => {
		const { data, error } = await clientA
			.from("rent_receipts")
			.insert({
				charge_id: chargeOnLeaseTwoId,
				lease_id: leaseOneId,
				owner_user_id: ownerAId,
				amount: 50,
				method: "check",
				received_date: month,
				description: "Mismatched lease receipt",
			})
			.select("id");

		expect(error).not.toBeNull();
		expect(error?.code).toBe("42501");
		expect(error?.message).toContain("row-level security policy");
		expect(data).toBeNull();

		// Nothing landed, read through the service role (no RLS in the way).
		const { data: landed, error: landedErr } = await service
			.from("rent_receipts")
			.select("id")
			.eq("lease_id", leaseOneId);
		expect(landedErr).toBeNull();
		expect(landed ?? []).toHaveLength(0);
	});

	it("positive control: the receipt on the charge's own lease is accepted", async () => {
		const { data, error } = await clientA
			.from("rent_receipts")
			.insert({
				charge_id: chargeOnLeaseTwoId,
				lease_id: leaseTwoId,
				owner_user_id: ownerAId,
				amount: 50,
				method: "check",
				received_date: month,
				description: "Matching lease receipt",
			})
			.select("id, lease_id, charge_id")
			.single();

		expect(error).toBeNull();
		expect(data?.lease_id).toBe(leaseTwoId);
		expect(data?.charge_id).toBe(chargeOnLeaseTwoId);
	});
});
