import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { createTestClient, getTestCredentials } from "../setup/supabase-client";

/**
 * Phase 66.5 D-20 / D-26: `tenant_notices` is owner-read-only
 * (`20261215015340_tenant_notices.sql`).
 *
 * Only the send-tenant-notice Edge Function writes it, with the service role.
 * The table keeps the default ACL (authenticated holds insert, update and
 * delete), so RLS is the whole barrier: one SELECT policy on the owner's own
 * rows and no write policy. An owner's insert is refused by the policy, and
 * an update or delete matches no row. Owner B reads none of owner A's rows.
 * The kind and period_month CHECKs hold for the service role too.
 *
 * Teardown deletes the fixture lease, which cascades its notice rows, then the
 * tenant, unit and property.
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

const RENT_AMOUNT = 1000;

/** Day `day` of the month `offsetMonths` from the current UTC month. */
function dayOfMonth(offsetMonths: number, day: number): string {
	const now = new Date();
	return new Date(
		Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + offsetMonths, day),
	)
		.toISOString()
		.slice(0, 10);
}

describe("Tenant notices RLS - owner-read-only, CHECKs hold (D-20)", () => {
	let service: SupabaseClient;
	let clientA: SupabaseClient;
	let clientB: SupabaseClient;
	let ownerAId: string;

	let propertyId: string | null = null;
	let unitId: string | null = null;
	let tenantId = "";
	let leaseId = "";
	let noticeId = "";

	const periodMonth = dayOfMonth(0, 1);

	beforeAll(async () => {
		service = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
			auth: { persistSession: false, autoRefreshToken: false },
		});
		const { ownerA, ownerB } = getTestCredentials();
		clientA = await createTestClient(ownerA.email, ownerA.password);
		clientB = await createTestClient(ownerB.email, ownerB.password);

		const {
			data: { user: userA },
		} = await clientA.auth.getUser();
		ownerAId = userA!.id;

		const { data: property, error: propertyErr } = await service
			.from("properties")
			.insert({
				name: "Tenant Notices Test Property",
				address_line1: "4 Notice St",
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

		const { data: unit, error: unitErr } = await service
			.from("units")
			.insert({
				property_id: propertyId,
				unit_number: "NOTICE-1",
				bedrooms: 1,
				bathrooms: 1,
				rent_amount: RENT_AMOUNT,
				owner_user_id: ownerAId,
			})
			.select("id")
			.single();
		expect(unitErr).toBeNull();
		unitId = unit!.id as string;

		const { data: tenant, error: tenantErr } = await service
			.from("tenants")
			.insert({
				email: `tenant-notices-rls-${Date.now()}@example.com`,
				first_name: "Notice",
				last_name: "Tenant",
				owner_user_id: ownerAId,
			})
			.select("id")
			.single();
		expect(tenantErr).toBeNull();
		tenantId = tenant!.id as string;

		const { data: lease, error: leaseErr } = await service
			.from("leases")
			.insert({
				owner_user_id: ownerAId,
				unit_id: unitId,
				primary_tenant_id: tenantId,
				start_date: dayOfMonth(-1, 1),
				end_date: dayOfMonth(12, 1),
				rent_amount: RENT_AMOUNT,
				security_deposit: RENT_AMOUNT,
				lease_status: "active",
			})
			.select("id")
			.single();
		expect(leaseErr).toBeNull();
		leaseId = lease!.id as string;

		const { data: notice, error: noticeErr } = await service
			.from("tenant_notices")
			.insert({
				owner_user_id: ownerAId,
				lease_id: leaseId,
				tenant_id: tenantId,
				kind: "late_rent",
				period_month: periodMonth,
			})
			.select("id")
			.single();
		expect(noticeErr).toBeNull();
		noticeId = notice!.id as string;
	});

	afterAll(async () => {
		if (leaseId) {
			const { error } = await service.from("leases").delete().eq("id", leaseId);
			expect(error).toBeNull();
		}
		if (tenantId) {
			const { error } = await service
				.from("tenants")
				.delete()
				.eq("id", tenantId);
			expect(error).toBeNull();
		}
		if (unitId) {
			const { error } = await service.from("units").delete().eq("id", unitId);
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

	it("owner A reads their own notice row", async () => {
		const { data, error } = await clientA
			.from("tenant_notices")
			.select("id, owner_user_id, kind, period_month, email_status")
			.eq("id", noticeId);
		expect(error).toBeNull();
		expect(data ?? []).toHaveLength(1);
		expect(data![0]!.owner_user_id).toBe(ownerAId);
		expect(data![0]!.kind).toBe("late_rent");
		expect(data![0]!.period_month).toBe(periodMonth);
		expect(data![0]!.email_status).toBe("pending");
	});

	it("owner A cannot insert a notice row (no INSERT policy)", async () => {
		const { data, error } = await clientA
			.from("tenant_notices")
			.insert({
				owner_user_id: ownerAId,
				lease_id: leaseId,
				tenant_id: tenantId,
				kind: "late_rent",
				period_month: periodMonth,
			})
			.select("id");
		expect(error).not.toBeNull();
		expect(error?.code).toBe("42501");
		expect(error?.message).toContain("row-level security policy");
		expect(data).toBeNull();
	});

	it("owner A's update and delete match no row (no UPDATE or DELETE policy)", async () => {
		const { data: updated, error: updateErr } = await clientA
			.from("tenant_notices")
			.update({ email_status: "sent" })
			.eq("id", noticeId)
			.select("id");
		expect(updateErr).toBeNull();
		expect(updated).toEqual([]);

		const { data: deleted, error: deleteErr } = await clientA
			.from("tenant_notices")
			.delete()
			.eq("id", noticeId)
			.select("id");
		expect(deleteErr).toBeNull();
		expect(deleted).toEqual([]);

		// The row is still there and unchanged, read through the service role.
		const { data: row, error: rowErr } = await service
			.from("tenant_notices")
			.select("email_status")
			.eq("id", noticeId)
			.single();
		expect(rowErr).toBeNull();
		expect(row?.email_status).toBe("pending");
	});

	it("owner B sees none of owner A's notice rows", async () => {
		const { data, error } = await clientB
			.from("tenant_notices")
			.select("id")
			.eq("lease_id", leaseId);
		expect(error).toBeNull();
		expect(data ?? []).toHaveLength(0);
	});

	it("the kind CHECK refuses anything but late_rent, even for the service role", async () => {
		const { data, error } = await service
			.from("tenant_notices")
			.insert({
				owner_user_id: ownerAId,
				lease_id: leaseId,
				tenant_id: tenantId,
				kind: "pay_or_quit",
				period_month: periodMonth,
			})
			.select("id");
		expect(error?.code).toBe("23514");
		expect(data).toBeNull();
	});

	it("the period_month CHECK refuses a day other than the 1st", async () => {
		const { data, error } = await service
			.from("tenant_notices")
			.insert({
				owner_user_id: ownerAId,
				lease_id: leaseId,
				tenant_id: tenantId,
				kind: "late_rent",
				period_month: dayOfMonth(0, 15),
			})
			.select("id");
		expect(error?.code).toBe("23514");
		expect(data).toBeNull();
	});
});
