import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { REVOKED_CODES } from "./_helpers/revoked-codes";

/**
 * QA 2026-11-29 F38/F39 — starting to track a lease
 * (`20261130025651_ledger_charges_from_tracking_date.sql`):
 *   - Rent is charged from the tracking date forward. A month whose rent fell
 *     due before the start date is never charged: what was owed then is the
 *     opening balance. (The generator used to charge from the start MONTH, so
 *     a ledger started after the payment day carried that month's rent on top
 *     of an opening balance that already included it.)
 *   - `start_lease_ledger` charges the rent already due in the same call; the
 *     owner does not wait for the nightly run, and the nightly run then adds
 *     no second charge for any month.
 *   - `get_lease_ledger` lists the opening line first, even when a charge's
 *     period starts before the tracking date, so each row's running balance
 *     builds on the opening balance.
 *   - The per-lease generator is internal: an owner cannot call it.
 *
 * Every fixture sits on its own unit (leases carry an overlap exclusion
 * constraint) and every assertion is lease-scoped: the generator is global and
 * the ledger is append-only, so fixture leases may survive teardown.
 */

const SUPABASE_URL = process.env["NEXT_PUBLIC_SUPABASE_URL"];
const SERVICE_ROLE_KEY =
	process.env["SUPABASE_SERVICE_ROLE_KEY"] ??
	process.env["SUPABASE_SECRET_KEY"];
const ANON_KEY = process.env["NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY"];
const OWNER_A_EMAIL = process.env["E2E_OWNER_EMAIL"];
const OWNER_A_PASSWORD = process.env["E2E_OWNER_PASSWORD"];

const skipReason = !SUPABASE_URL
	? "NEXT_PUBLIC_SUPABASE_URL not set"
	: !SERVICE_ROLE_KEY
		? "SUPABASE_SERVICE_ROLE_KEY / SUPABASE_SECRET_KEY not set"
		: !ANON_KEY
			? "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY not set"
			: !OWNER_A_EMAIL || !OWNER_A_PASSWORD
				? "E2E owner credentials not set"
				: null;

/** Integer DOLLARS, exactly as prod stores leases.rent_amount. */
const RENT_AMOUNT = 1500;

/** Day `day` of the month `offset` months from the current UTC month. */
function dayOfMonth(offset: number, day: number): string {
	const now = new Date();
	return new Date(
		Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + offset, day),
	)
		.toISOString()
		.slice(0, 10);
}

interface ChargeRow {
	id: string;
	type: string;
	amount: number;
	period_start: string;
	due_date: string;
}

interface LedgerEntry {
	kind: string;
	type: string | null;
	entry_date: string;
}

describe.skipIf(skipReason)(
	"Rent ledger - starting to track charges rent from the tracking date (F38/F39)",
	() => {
		let service: SupabaseClient;
		let clientA: SupabaseClient;
		let ownerAId: string;

		let propertyId: string | null = null;
		let tenantId: string | null = null;
		const unitIds: string[] = [];
		const leaseIds: string[] = [];

		/** A lease that began three months back, on a unit of its own. */
		async function createLease(paymentDay: number): Promise<string> {
			const { data: unit, error: unitErr } = await service
				.from("units")
				.insert({
					property_id: propertyId,
					unit_number: `LEDGER-START-${unitIds.length + 1}`,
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
					start_date: dayOfMonth(-3, 1),
					end_date: dayOfMonth(12, 1),
					rent_amount: RENT_AMOUNT,
					security_deposit: RENT_AMOUNT,
					payment_day: paymentDay,
					lease_status: "active",
				})
				.select("id")
				.single();
			expect(error).toBeNull();
			leaseIds.push(data!.id as string);
			return data!.id as string;
		}

		async function startTracking(
			leaseId: string,
			startDate: string,
			openingBalance: number,
		): Promise<void> {
			const { error } = await clientA.rpc("start_lease_ledger", {
				p_lease_id: leaseId,
				p_start_date: startDate,
				p_opening_balance: openingBalance,
			});
			expect(error).toBeNull();
		}

		async function chargesFor(leaseId: string): Promise<ChargeRow[]> {
			const { data, error } = await service
				.from("rent_charges")
				.select("id, type, amount, period_start, due_date")
				.eq("lease_id", leaseId)
				.order("period_start", { ascending: true });
			expect(error).toBeNull();
			return (data ?? []) as ChargeRow[];
		}

		async function balanceOf(leaseId: string): Promise<number> {
			const { data, error } = await clientA.rpc("get_lease_ledger_summary", {
				p_lease_id: leaseId,
			});
			expect(error).toBeNull();
			const row = Array.isArray(data) ? data[0] : data;
			return Number(row?.balance);
		}

		beforeAll(async () => {
			service = createClient(SUPABASE_URL!, SERVICE_ROLE_KEY!, {
				auth: { persistSession: false, autoRefreshToken: false },
			});
			clientA = createClient(SUPABASE_URL!, ANON_KEY!, {
				auth: { persistSession: false, autoRefreshToken: false },
			});

			await clientA.auth.signInWithPassword({
				email: OWNER_A_EMAIL!,
				password: OWNER_A_PASSWORD!,
			});
			const {
				data: { user },
			} = await clientA.auth.getUser();
			ownerAId = user!.id;

			const { data: property, error: propertyErr } = await service
				.from("properties")
				.insert({
					name: "Ledger Start Tracking Test Property",
					address_line1: "4 Ledger St",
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
					email: `ledger-start-tenant-${Date.now()}@example.com`,
					first_name: "Ledger",
					last_name: "Start",
					owner_user_id: ownerAId,
				})
				.select("id")
				.single();
			expect(tenantErr).toBeNull();
			tenantId = tenant!.id as string;
		});

		afterAll(async () => {
			// Best-effort: rent charges are append-only, which also blocks the
			// cascade from leases. Assertions are lease-scoped.
			for (const id of leaseIds)
				await service.from("leases").delete().eq("id", id);
			if (tenantId) await service.from("tenants").delete().eq("id", tenantId);
			for (const id of unitIds)
				await service.from("units").delete().eq("id", id);
			if (propertyId)
				await service.from("properties").delete().eq("id", propertyId);
		});

		it("does not charge rent that fell due before the tracking date", async () => {
			// Rent due the 1st; tracking starts on the 2nd of last month with last
			// month's rent still owed, entered as the opening balance.
			const leaseId = await createLease(1);
			await startTracking(leaseId, dayOfMonth(-1, 2), RENT_AMOUNT);

			const rent = (await chargesFor(leaseId)).filter(
				(row) => row.type === "rent",
			);
			// Only this month's rent: last month's is in the opening balance.
			expect(rent.map((row) => row.due_date)).toEqual([dayOfMonth(0, 1)]);
			// Owed: last month (opening) + this month. Not three months' rent.
			expect(await balanceOf(leaseId)).toBe(RENT_AMOUNT * 2);
		});

		it("charges rent due on the tracking date itself, without waiting for the nightly run", async () => {
			const leaseId = await createLease(1);
			await startTracking(leaseId, dayOfMonth(-1, 1), 0);

			const rent = (await chargesFor(leaseId)).filter(
				(row) => row.type === "rent",
			);
			expect(rent.map((row) => row.due_date)).toEqual([
				dayOfMonth(-1, 1),
				dayOfMonth(0, 1),
			]);
			for (const row of rent) expect(Number(row.amount)).toBe(RENT_AMOUNT);
		});

		it("adds no second charge when the nightly run follows", async () => {
			const leaseId = await createLease(1);
			await startTracking(leaseId, dayOfMonth(-1, 1), 0);
			const before = await chargesFor(leaseId);

			const { error } = await service.rpc("generate_rent_charges");
			expect(error).toBeNull();

			const after = await chargesFor(leaseId);
			expect(after.map((row) => row.id)).toEqual(before.map((row) => row.id));
			expect(await balanceOf(leaseId)).toBe(RENT_AMOUNT * 2);
		});

		it("lists the opening line first, before a charge whose period starts earlier", async () => {
			// Rent due the 15th; tracking starts on the 10th of last month, so last
			// month's charge (period starting the 1st) predates the opening line.
			const leaseId = await createLease(15);
			await startTracking(leaseId, dayOfMonth(-1, 10), 0);

			const rent = (await chargesFor(leaseId)).filter(
				(row) => row.type === "rent",
			);
			expect(rent.map((row) => row.period_start)).toContain(dayOfMonth(-1, 1));
			expect(rent.map((row) => row.due_date)).toContain(dayOfMonth(-1, 15));

			const { data, error } = await clientA.rpc("get_lease_ledger", {
				p_lease_id: leaseId,
			});
			expect(error).toBeNull();
			const entries = data as LedgerEntry[];
			expect(entries[0]).toMatchObject({ kind: "charge", type: "opening" });
			expect(entries.slice(1).every((entry) => entry.type === "rent")).toBe(
				true,
			);
		});

		it("does not let an owner call the per-lease generator", async () => {
			const { data, error } = await clientA.rpc("generate_lease_rent_charges", {
				p_lease_id: leaseIds[0],
			});
			expect(error).not.toBeNull();
			expect(REVOKED_CODES).toContain(error?.code);
			expect(data).toBeNull();
		});
	},
);
