import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { createTestClient, getTestCredentials } from "../setup/supabase-client";
import { REVOKED_CODES } from "./_helpers/revoked-codes";

/**
 * Phase 66.5 ROLL-01 / ROLL-04 (D-01, D-04, D-23): `get_rent_roll` against
 * production (`20261215015226_rent_roll.sql`).
 *
 *   - It is SECURITY DEFINER, so RLS does not scope it: every read inside is
 *     filtered by `(select auth.uid())`. Owner A's roll carries A's seeded
 *     leases; owner B's roll carries none of A's leases, units or property.
 *   - An untracked lease (ledger_start_date null) returns tracked = false and
 *     JSON null for every ledger figure, never 0 (ROLL-04). The tracked row
 *     beside it carries real numbers, so the null assertions are not vacuous.
 *   - anon cannot execute it (EXECUTE granted to authenticated only).
 *
 * Seeding is service role (setup only, bypasses RLS); every assertion runs as
 * a synthetic owner or as anon, never as the service role. Teardown
 * hard-deletes the fixture leases: the ledger's append-only guard lets a
 * parent cascade remove their charges and receipts (20260725131659), then the
 * tenant, units and property go.
 */

const SUPABASE_URL = process.env["NEXT_PUBLIC_SUPABASE_URL"];
const PUBLISHABLE_KEY = process.env["NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY"];
const SERVICE_ROLE_KEY =
	process.env["SUPABASE_SERVICE_ROLE_KEY"] ??
	process.env["SUPABASE_SECRET_KEY"];

// No skip: CI's rls-security job has every one of these, and a skip fails it.
if (!SUPABASE_URL || !PUBLISHABLE_KEY || !SERVICE_ROLE_KEY) {
	throw new Error(
		"Missing required env vars: NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, SUPABASE_SECRET_KEY",
	);
}

/** Integer dollars, as production stores leases.rent_amount. */
const RENT_AMOUNT = 1200;
/** Dollars (numeric(10,2)), never cents. */
const CHARGE_AMOUNT = 900;
const RECEIPT_AMOUNT = 400;

/** The UTC day `offsetDays` from today as YYYY-MM-DD (the SQL's current_date). */
function utcDay(offsetDays = 0): string {
	const now = new Date();
	return new Date(
		Date.UTC(
			now.getUTCFullYear(),
			now.getUTCMonth(),
			now.getUTCDate() + offsetDays,
		),
	)
		.toISOString()
		.slice(0, 10);
}

/** Day 1 of the month `offsetMonths` from the current UTC month. */
function firstOfMonth(offsetMonths = 0): string {
	const now = new Date();
	return new Date(
		Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + offsetMonths, 1),
	)
		.toISOString()
		.slice(0, 10);
}

interface RollRow {
	kind: unknown;
	unit_id: unknown;
	lease_id: unknown;
	tracked: unknown;
	charged: unknown;
	received: unknown;
	month_balance: unknown;
	earlier_balance: unknown;
	total_owed: unknown;
	days_late: unknown;
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Every row of every property in a get_rent_roll result. */
function rollRows(roll: unknown): RollRow[] {
	if (!isRecord(roll) || !Array.isArray(roll["properties"])) return [];
	const rows: RollRow[] = [];
	for (const property of roll["properties"]) {
		if (!isRecord(property) || !Array.isArray(property["rows"])) continue;
		for (const row of property["rows"]) {
			if (!isRecord(row)) continue;
			rows.push({
				kind: row["kind"],
				unit_id: row["unit_id"],
				lease_id: row["lease_id"],
				tracked: row["tracked"],
				charged: row["charged"],
				received: row["received"],
				month_balance: row["month_balance"],
				earlier_balance: row["earlier_balance"],
				total_owed: row["total_owed"],
				days_late: row["days_late"],
			});
		}
	}
	return rows;
}

function propertyIds(roll: unknown): unknown[] {
	if (!isRecord(roll) || !Array.isArray(roll["properties"])) return [];
	return roll["properties"].map((p) => (isRecord(p) ? p["property_id"] : null));
}

describe("Rent roll RLS - owner isolation and null-not-zero (ROLL-01, ROLL-04)", () => {
	let service: SupabaseClient;
	let anon: SupabaseClient;
	let clientA: SupabaseClient;
	let clientB: SupabaseClient;
	let ownerAId: string;

	let propertyId: string | null = null;
	let tenantId: string | null = null;
	const unitIds: string[] = [];
	let trackedLeaseId: string | null = null;
	let untrackedLeaseId: string | null = null;

	const month = firstOfMonth(0);
	const today = utcDay(0);

	async function createUnit(unitNumber: string): Promise<string> {
		const { data, error } = await service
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
		expect(error).toBeNull();
		unitIds.push(data!.id as string);
		return data!.id as string;
	}

	async function createLease(
		unitId: string,
		ledgerStartDate: string | null,
	): Promise<string> {
		const { data, error } = await service
			.from("leases")
			.insert({
				owner_user_id: ownerAId,
				unit_id: unitId,
				primary_tenant_id: tenantId,
				start_date: firstOfMonth(-1),
				end_date: firstOfMonth(12),
				rent_amount: RENT_AMOUNT,
				security_deposit: RENT_AMOUNT,
				lease_status: "active",
				ledger_start_date: ledgerStartDate,
			})
			.select("id")
			.single();
		expect(error).toBeNull();
		return data!.id as string;
	}

	beforeAll(async () => {
		service = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
			auth: { persistSession: false, autoRefreshToken: false },
		});
		anon = createClient(SUPABASE_URL, PUBLISHABLE_KEY, {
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
				name: "Rent Roll RLS Test Property",
				address_line1: "1 Roll St",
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
				email: `rent-roll-rls-${Date.now()}@example.com`,
				first_name: "Roll",
				last_name: "Tenant",
				owner_user_id: ownerAId,
			})
			.select("id")
			.single();
		expect(tenantErr).toBeNull();
		tenantId = tenant!.id as string;

		const trackedUnit = await createUnit("ROLL-RLS-1");
		const untrackedUnit = await createUnit("ROLL-RLS-2");

		// Tracked from day 1 of this month, so no earlier month is chargeable and
		// the nightly generator's unique (lease, period) arbiter cannot add a
		// second rent line beside the seeded one.
		trackedLeaseId = await createLease(trackedUnit, month);
		untrackedLeaseId = await createLease(untrackedUnit, null);

		const { data: charge, error: chargeErr } = await service
			.from("rent_charges")
			.insert({
				lease_id: trackedLeaseId,
				owner_user_id: ownerAId,
				type: "rent",
				amount: CHARGE_AMOUNT,
				period_start: month,
				due_date: month,
				description: "Rent roll RLS fixture charge",
			})
			.select("id")
			.single();
		expect(chargeErr).toBeNull();

		const { error: receiptErr } = await service.from("rent_receipts").insert({
			charge_id: charge!.id,
			lease_id: trackedLeaseId,
			owner_user_id: ownerAId,
			amount: RECEIPT_AMOUNT,
			method: "check",
			received_date: month,
			description: "Rent roll RLS fixture receipt",
		});
		expect(receiptErr).toBeNull();
	});

	afterAll(async () => {
		// Deleting a lease cascades its charges and receipts (the append-only
		// guard permits a parent cascade); then the parents go.
		for (const id of [trackedLeaseId, untrackedLeaseId]) {
			if (id) {
				const { error } = await service.from("leases").delete().eq("id", id);
				expect(error).toBeNull();
			}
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

	it("owner A's roll carries both seeded leases, with ledger figures on the tracked one", async () => {
		const { data, error } = await clientA.rpc("get_rent_roll", {
			p_month: month,
			p_today: today,
		});
		expect(error).toBeNull();

		const rows = rollRows(data);
		const tracked = rows.find((r) => r.lease_id === trackedLeaseId);
		const untracked = rows.find((r) => r.lease_id === untrackedLeaseId);
		expect(tracked).toBeDefined();
		expect(untracked).toBeDefined();
		expect(propertyIds(data)).toContain(propertyId);

		// Positive control for the null assertions below: a tracked row carries
		// real numbers, so a null there would be a defect, not the JSON shape.
		expect(tracked?.kind).toBe("lease");
		expect(tracked?.tracked).toBe(true);
		expect(tracked?.charged).toBe(CHARGE_AMOUNT);
		expect(tracked?.received).toBe(RECEIPT_AMOUNT);
		expect(tracked?.month_balance).toBe(CHARGE_AMOUNT - RECEIPT_AMOUNT);
		expect(tracked?.total_owed).toBe(CHARGE_AMOUNT - RECEIPT_AMOUNT);
	});

	it("the untracked lease returns null figures, never 0 (ROLL-04)", async () => {
		const { data, error } = await clientA.rpc("get_rent_roll", {
			p_month: month,
			p_today: today,
		});
		expect(error).toBeNull();

		const untracked = rollRows(data).find(
			(r) => r.lease_id === untrackedLeaseId,
		);
		expect(untracked).toBeDefined();
		expect(untracked?.kind).toBe("lease");
		expect(untracked?.tracked).toBe(false);
		expect(untracked?.charged).toBeNull();
		expect(untracked?.received).toBeNull();
		expect(untracked?.month_balance).toBeNull();
		expect(untracked?.earlier_balance).toBeNull();
		expect(untracked?.total_owed).toBeNull();
		expect(untracked?.days_late).toBeNull();
	});

	it("owner B's roll contains none of owner A's leases, units or property", async () => {
		const { data, error } = await clientB.rpc("get_rent_roll", {
			p_month: month,
			p_today: today,
		});
		expect(error).toBeNull();

		// The whole value, not one field: no path in B's roll may name A's ids.
		const serialized = JSON.stringify(data);
		for (const id of [
			trackedLeaseId,
			untrackedLeaseId,
			propertyId,
			...unitIds,
		]) {
			expect(id).toBeTruthy();
			expect(serialized).not.toContain(id);
		}
	});

	it("anon cannot execute get_rent_roll", async () => {
		const { data, error } = await anon.rpc("get_rent_roll", {
			p_month: month,
			p_today: today,
		});
		expect(error).not.toBeNull();
		expect(REVOKED_CODES).toContain(error?.code);
		expect(data).toBeNull();
	});
});
