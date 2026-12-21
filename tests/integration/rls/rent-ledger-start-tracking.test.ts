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
 * Pre-campaign fix list P1-2 and P1-10
 * (`20261221182921_ledger_first_charge_and_tracking_month.sql`; these cases
 * need that migration applied):
 *   - A month's rent is due on its payment-day date only. A lease that starts
 *     after that date gets no charge for its start month, so no charge is
 *     dated before the lease start; `p_first_month_rent` adds a prorated one,
 *     due the day the lease starts.
 *   - `get_lease_ledger` dates a charge by its due date.
 *   - `p_balance_includes_month_rent` records the tracking month's rent as
 *     that month's charge and takes it out of the opening line; it is refused
 *     when the balance is below the rent.
 *   - A second start is refused while the opening line stands.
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
	due_date: string | null;
}

/** SQLSTATE of start_lease_ledger's own refusals. */
const REFUSED = "22023";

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

		/** A lease on a unit of its own; by default it began three months back. */
		async function createLease(
			paymentDay: number,
			startDate: string = dayOfMonth(-3, 1),
		): Promise<string> {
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
					start_date: startDate,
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
			// P1-2: a rent row is dated the day it is due, not the 1st.
			expect(entries.slice(1).map((entry) => entry.entry_date)).toEqual([
				dayOfMonth(-1, 15),
				dayOfMonth(0, 15),
			]);
			for (const entry of entries.slice(1)) {
				expect(entry.entry_date).toBe(entry.due_date);
			}
		});

		it("charges nothing for a start month that fell due before the lease began (P1-2)", async () => {
			// Starts the 18th of last month with rent due the 1st, tracked from
			// the day it starts.
			const leaseStart = dayOfMonth(-1, 18);
			const leaseId = await createLease(1, leaseStart);
			await startTracking(leaseId, leaseStart, 0);

			const rent = (await chargesFor(leaseId)).filter(
				(row) => row.type === "rent",
			);
			expect(rent.map((row) => row.due_date)).toEqual([dayOfMonth(0, 1)]);
			for (const row of await chargesFor(leaseId)) {
				expect(row.due_date >= leaseStart).toBe(true);
			}
			expect(await balanceOf(leaseId)).toBe(RENT_AMOUNT);
		});

		it("adds a prorated first month, due the day the lease starts (P1-2)", async () => {
			const leaseStart = dayOfMonth(-1, 18);
			const leaseId = await createLease(1, leaseStart);
			const { error } = await clientA.rpc("start_lease_ledger", {
				p_lease_id: leaseId,
				p_start_date: leaseStart,
				p_opening_balance: 0,
				p_first_month_rent: 700,
			});
			expect(error).toBeNull();

			const rent = (await chargesFor(leaseId)).filter(
				(row) => row.type === "rent",
			);
			expect(
				rent.map((row) => [row.period_start, row.due_date, Number(row.amount)]),
			).toEqual([
				[dayOfMonth(-1, 1), leaseStart, 700],
				[dayOfMonth(0, 1), dayOfMonth(0, 1), RENT_AMOUNT],
			]);

			const { data } = await clientA.rpc("get_lease_ledger", {
				p_lease_id: leaseId,
			});
			for (const entry of data as LedgerEntry[]) {
				expect(entry.entry_date >= leaseStart).toBe(true);
			}
		});

		it("refuses a prorated first month on a lease its first month is charged in full (P1-2)", async () => {
			const leaseStart = dayOfMonth(-1, 1);
			const leaseId = await createLease(1, leaseStart);
			const { error } = await clientA.rpc("start_lease_ledger", {
				p_lease_id: leaseId,
				p_start_date: leaseStart,
				p_opening_balance: 0,
				p_first_month_rent: 700,
			});
			expect(error?.code).toBe(REFUSED);
			expect(await chargesFor(leaseId)).toEqual([]);
		});

		it("records the tracking month's rent as that month's charge (P1-10)", async () => {
			// Rent due the 1st; tracking starts the 5th of last month with $2,000
			// owed, $1,500 of it last month's rent.
			const leaseId = await createLease(1);
			const { error } = await clientA.rpc("start_lease_ledger", {
				p_lease_id: leaseId,
				p_start_date: dayOfMonth(-1, 5),
				p_opening_balance: 2000,
				p_balance_includes_month_rent: true,
			});
			expect(error).toBeNull();

			const charges = await chargesFor(leaseId);
			expect(
				charges
					.filter((row) => row.type === "rent")
					.map((row) => [row.due_date, Number(row.amount)]),
			).toEqual([
				[dayOfMonth(-1, 1), RENT_AMOUNT],
				[dayOfMonth(0, 1), RENT_AMOUNT],
			]);
			expect(
				charges
					.filter((row) => row.type === "opening")
					.map((row) => Number(row.amount)),
			).toEqual([2000 - RENT_AMOUNT]);
			// What was entered, plus this month's rent.
			expect(await balanceOf(leaseId)).toBe(2000 + RENT_AMOUNT);

			// The nightly run adds no second charge for the tracking month.
			const { error: cronErr } = await service.rpc("generate_rent_charges");
			expect(cronErr).toBeNull();
			expect((await chargesFor(leaseId)).map((row) => row.id)).toEqual(
				charges.map((row) => row.id),
			);
		});

		it("refuses the tracking month's rent from a balance below the rent, and writes nothing (P1-10)", async () => {
			const leaseId = await createLease(1);
			const { error } = await clientA.rpc("start_lease_ledger", {
				p_lease_id: leaseId,
				p_start_date: dayOfMonth(-1, 5),
				p_opening_balance: RENT_AMOUNT - 1,
				p_balance_includes_month_rent: true,
			});
			expect(error?.code).toBe(REFUSED);
			expect(await chargesFor(leaseId)).toEqual([]);

			const { data: lease } = await service
				.from("leases")
				.select("ledger_start_date")
				.eq("id", leaseId)
				.single();
			expect(lease?.ledger_start_date).toBeNull();
		});

		it("refuses a second start while the opening line stands", async () => {
			const leaseId = await createLease(1);
			await startTracking(leaseId, dayOfMonth(-1, 2), RENT_AMOUNT);
			const before = await chargesFor(leaseId);

			const { error } = await clientA.rpc("start_lease_ledger", {
				p_lease_id: leaseId,
				p_start_date: dayOfMonth(-1, 2),
				p_opening_balance: RENT_AMOUNT,
			});
			expect(error?.code).toBe(REFUSED);
			expect((await chargesFor(leaseId)).map((row) => row.id)).toEqual(
				before.map((row) => row.id),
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
