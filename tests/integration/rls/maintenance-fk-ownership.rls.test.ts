/**
 * A maintenance request's unit and tenant belong to its owner, when it is
 * created (the INSERT policy) and when it is edited (the BEFORE UPDATE trigger
 * reject_cross_owner_maintenance_fk). Migration
 * *_maintenance_request_owner_checks; the lease twin is
 * sec04-lease-fk-ownership.rls.test.ts.
 *
 * Synthetic accounts only (e2e-owner-a / e2e-owner-b).
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import { createTestClient, getTestCredentials } from "../setup/supabase-client";

interface Fixture {
	client: SupabaseClient;
	ownerId: string;
	propertyId: string;
	unitId: string;
	tenantId: string;
}

async function insertRow(
	client: SupabaseClient,
	table: string,
	row: Record<string, unknown>,
): Promise<string> {
	const { data, error } = await client
		.from(table)
		.insert(row)
		.select("id")
		.single();
	if (error) throw new Error(`${table} fixture: ${error.message}`);
	return String(data.id);
}

describe("maintenance request unit and tenant ownership", () => {
	const cleanups: Array<() => PromiseLike<unknown>> = [];
	let a: Fixture;
	let b: Fixture;
	let requestId: string;

	async function seed(
		label: string,
		credentials: { email: string; password: string },
	): Promise<Fixture> {
		const client = await createTestClient(
			credentials.email,
			credentials.password,
		);
		const {
			data: { user },
		} = await client.auth.getUser();
		if (!user) throw new Error(`owner ${label} is not signed in`);
		const track = (table: string, id: string) =>
			cleanups.unshift(() => client.from(table).delete().eq("id", id));

		const propertyId = await insertRow(client, "properties", {
			name: `Maintenance FK Property ${label}`,
			address_line1: "50 FK St",
			city: "Testville",
			state: "CA",
			postal_code: "94105",
			country: "US",
			property_type: "APARTMENT",
			owner_user_id: user.id,
		});
		track("properties", propertyId);
		const unitId = await insertRow(client, "units", {
			property_id: propertyId,
			unit_number: `MFK-${label}`,
			rent_amount: 1500,
			owner_user_id: user.id,
		});
		track("units", unitId);
		const tenantId = await insertRow(client, "tenants", {
			email: `maintenance-fk-${label.toLowerCase()}-${Date.now()}@example.com`,
			first_name: "Maintenance",
			last_name: `Tenant${label}`,
			owner_user_id: user.id,
		});
		track("tenants", tenantId);
		return { client, ownerId: user.id, propertyId, unitId, tenantId };
	}

	const request = (unitId: string, tenantId: string) => ({
		owner_user_id: a.ownerId,
		unit_id: unitId,
		tenant_id: tenantId,
		title: "Maintenance FK test",
		description: "Maintenance FK test",
	});

	beforeAll(async () => {
		const { ownerA, ownerB } = getTestCredentials();
		a = await seed("A", ownerA);
		b = await seed("B", ownerB);
		// The positive control for the INSERT policy: own unit, own tenant.
		requestId = await insertRow(
			a.client,
			"maintenance_requests",
			request(a.unitId, a.tenantId),
		);
		cleanups.unshift(() =>
			a.client.from("maintenance_requests").delete().eq("id", requestId),
		);
	});

	afterAll(async () => {
		for (const cleanup of cleanups) await cleanup();
	});

	it("refuses to move a request to another owner's unit", async () => {
		const { error } = await a.client
			.from("maintenance_requests")
			.update({ unit_id: b.unitId })
			.eq("id", requestId);
		expect(error).toMatchObject({
			code: "42501",
			message: expect.stringContaining("unit owned by a different account"),
		});
	});

	it("refuses to move a request to another owner's tenant", async () => {
		const { error } = await a.client
			.from("maintenance_requests")
			.update({ tenant_id: b.tenantId })
			.eq("id", requestId);
		expect(error).toMatchObject({
			code: "42501",
			message: expect.stringContaining("tenant owned by a different account"),
		});
	});

	it("still lets the owner edit the request", async () => {
		const { data, error } = await a.client
			.from("maintenance_requests")
			.update({ description: "edited", unit_id: a.unitId })
			.eq("id", requestId)
			.select("description");
		expect(error).toBeNull();
		expect(data).toEqual([{ description: "edited" }]);
	});

	it("refuses to create a request for another owner's unit or tenant", async () => {
		const otherUnit = await a.client
			.from("maintenance_requests")
			.insert(request(b.unitId, a.tenantId));
		expect(otherUnit.error).toMatchObject({ code: "42501" });
		const otherTenant = await a.client
			.from("maintenance_requests")
			.insert(request(a.unitId, b.tenantId));
		expect(otherTenant.error).toMatchObject({ code: "42501" });
	});
});
