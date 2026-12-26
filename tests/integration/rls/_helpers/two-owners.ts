import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import {
	createTestClient,
	getTestCredentials,
} from "../../setup/supabase-client";

/**
 * Two landlords, each with a property, unit, tenant, lease and two unpaid
 * charges, for tests of what one can reach of the other's.
 *
 * Everything is dated 2020 and hangs off a property named after the suite.
 * `clear` removes it, and runs before the fixtures are built as well as after,
 * so a run that was cancelled leaves nothing for the next one to trip on.
 */

const SUPABASE_URL = process.env["NEXT_PUBLIC_SUPABASE_URL"];
const PUBLISHABLE_KEY = process.env["NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY"];
const SERVICE_ROLE_KEY =
	process.env["SUPABASE_SERVICE_ROLE_KEY"] ??
	process.env["SUPABASE_SECRET_KEY"];

export interface OwnerFixture {
	client: SupabaseClient;
	ownerId: string;
	propertyId: string;
	unitId: string;
	leaseId: string;
	/** $500, due 2020-03-01. */
	paidChargeId: string;
	/** $40, due 2020-03-01. */
	openChargeId: string;
}

export interface TwoOwners {
	service: SupabaseClient;
	signedOut: SupabaseClient;
	a: OwnerFixture;
	b: OwnerFixture;
	clear: () => Promise<void>;
}

/** The value of a call that must work, so a bad fixture is never a pass. */
export function must<T>(
	what: string,
	result: { data: T; error: { message: string } | null },
): NonNullable<T> {
	if (result.error) throw new Error(`${what}: ${result.error.message}`);
	if (result.data === null || result.data === undefined) {
		throw new Error(`${what}: no row returned`);
	}
	return result.data;
}

async function insertId(
	db: SupabaseClient,
	table: string,
	row: Record<string, unknown>,
): Promise<string> {
	const data = must(
		`insert ${table}`,
		await db.from(table).insert(row).select("id").single(),
	);
	return String(data.id);
}

async function clearOwner(
	service: SupabaseClient,
	ownerId: string,
	suite: string,
): Promise<void> {
	const run = async (
		what: string,
		query: PromiseLike<{ error: { message: string } | null }>,
	) => {
		const { error } = await query;
		if (error) throw new Error(`clear ${what}: ${error.message}`);
	};
	// An account takes its files, rows and matches with it.
	await run(
		"bank_accounts",
		service
			.from("bank_accounts")
			.delete()
			.eq("owner_user_id", ownerId)
			.eq("name", suite),
	);
	const properties = must(
		"find properties",
		await service
			.from("properties")
			.select("id, units(id)")
			.eq("owner_user_id", ownerId)
			.eq("name", suite),
	);
	const propertyIds = properties.map((property) => String(property.id));
	const unitIds = properties.flatMap((property) =>
		property.units.map((unit) => String(unit.id)),
	);
	// A lease takes its charges, payments, deposit entries and inspections.
	await run("leases", service.from("leases").delete().in("unit_id", unitIds));
	await run(
		"expenses",
		service.from("expenses").delete().in("property_id", propertyIds),
	);
	await run("units", service.from("units").delete().in("id", unitIds));
	await run(
		"properties",
		service.from("properties").delete().in("id", propertyIds),
	);
	await run(
		"tenants",
		service
			.from("tenants")
			.delete()
			.eq("owner_user_id", ownerId)
			.eq("last_name", suite),
	);
}

async function buildOwner(
	service: SupabaseClient,
	client: SupabaseClient,
	ownerId: string,
	suite: string,
): Promise<OwnerFixture> {
	const propertyId = await insertId(service, "properties", {
		name: suite,
		address_line1: "1 Example St",
		city: "Testville",
		state: "CA",
		postal_code: "94105",
		country: "US",
		property_type: "APARTMENT",
		owner_user_id: ownerId,
	});
	const unitId = await insertId(service, "units", {
		property_id: propertyId,
		unit_number: "1",
		bedrooms: 1,
		bathrooms: 1,
		rent_amount: 500,
		owner_user_id: ownerId,
	});
	const tenantId = await insertId(service, "tenants", {
		email: `two-owners-${crypto.randomUUID()}@example.com`,
		first_name: "Example",
		last_name: suite,
		owner_user_id: ownerId,
	});
	const leaseId = await insertId(service, "leases", {
		owner_user_id: ownerId,
		unit_id: unitId,
		primary_tenant_id: tenantId,
		start_date: "2020-01-01",
		end_date: "2020-12-31",
		rent_amount: 500,
		security_deposit: 500,
		lease_status: "expired",
	});
	const charge = (amount: number) =>
		insertId(service, "rent_charges", {
			lease_id: leaseId,
			owner_user_id: ownerId,
			type: "manual_charge",
			amount,
			period_start: "2020-03-01",
			due_date: "2020-03-01",
			description: "Example charge",
		});
	return {
		client,
		ownerId,
		propertyId,
		unitId,
		leaseId,
		paidChargeId: await charge(500),
		openChargeId: await charge(40),
	};
}

export async function buildTwoOwners(suite: string): Promise<TwoOwners> {
	// No skip: CI's rls-security job has every one of these, and a skip fails it.
	if (!SUPABASE_URL || !PUBLISHABLE_KEY || !SERVICE_ROLE_KEY) {
		throw new Error(
			"Missing required env vars: NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, SUPABASE_SECRET_KEY",
		);
	}
	const auth = { persistSession: false, autoRefreshToken: false };
	const service = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, { auth });
	const signedOut = createClient(SUPABASE_URL, PUBLISHABLE_KEY, { auth });

	const { ownerA, ownerB } = getTestCredentials();
	const clientA = await createTestClient(ownerA.email, ownerA.password);
	const clientB = await createTestClient(ownerB.email, ownerB.password);
	const idA = (await clientA.auth.getUser()).data.user?.id;
	const idB = (await clientB.auth.getUser()).data.user?.id;
	if (!idA || !idB || idA === idB) {
		throw new Error("The two test accounts must be two different users");
	}

	const clear = async () => {
		await clearOwner(service, idA, suite);
		await clearOwner(service, idB, suite);
	};
	await clear();
	return {
		service,
		signedOut,
		a: await buildOwner(service, clientA, idA, suite),
		b: await buildOwner(service, clientB, idB, suite),
		clear,
	};
}
