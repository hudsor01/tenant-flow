/**
 * Dual-client (ownerA / ownerB) RLS tests for `expenses` under the
 * owner-column model (Phase 66.4, D-07).
 *
 * THE MODEL. Since migration `_expenses_any_property_cost` (66.4 M1) an
 * expense belongs to an owner and a property directly: `owner_user_id` and
 * `property_id` are NOT NULL, `unit_id` and `maintenance_request_id` are
 * optional. The four policies `expenses_{select,insert,update,delete}_owner`
 * key on `owner_user_id = (select auth.uid())`; the RESTRICTIVE
 * `expenses_insert_requires_active_plan` still gates inserts. The BEFORE
 * trigger `trg_expenses_derive_and_check` (D-04) fills owner/property/unit
 * from a linked maintenance request and refuses links that do not agree:
 *   - a property not owned by the row's owner  -> 42501
 *     "Cannot record an expense on a property owned by a different account"
 *   - owner/property/unit disagreeing with the linked request -> 42501
 *     "The expense must match its maintenance request"
 *   - a unit that is not on the row's property -> 23514
 *     "The unit is not on this property"
 * Postgres runs BEFORE row triggers before RLS WITH CHECK, so a refusal the
 * trigger owns surfaces with the trigger's message, and a row the trigger
 * accepts but derives for another owner surfaces as the RLS violation.
 *
 * Every case asserts the DENIAL side, not merely "no error":
 *  - A records a property expense with no request (category insurance) and
 *    reads it back with owner_user_id = A.
 *  - A's maintenance insert with only the pre-66.4 columns (request, amount,
 *    date) still succeeds; the trigger derives property_id / unit_id /
 *    owner_user_id from the request and the category defaults to repairs.
 *  - A cannot insert on B's property (42501, trigger), with B's request (42501,
 *    RLS: the trigger derives owner B, WITH CHECK refuses A), or with a unit of
 *    another of A's properties (23514, trigger).
 *  - B cannot SELECT A's rows (0 rows), UPDATE them (0 rows, value survives),
 *    DELETE them (0 rows, row survives), or INSERT against A's property or A's
 *    request (42501).
 *  - A cannot move its own expense to owner B (42501); the row is unchanged.
 *
 * RUNS AGAINST PRODUCTION with the synthetic owners only. It needs migration
 * M1 applied (66.4 plan 13); before that the new columns do not exist and
 * the property-expense cases fail. Every row created here is deleted in
 * afterAll.
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import { createTestClient, getTestCredentials } from "../setup/supabase-client";

const FIXTURE_AMOUNT = 123.45;
const FIXTURE_EXPENSE_DATE = "2026-01-15";

const MSG_OTHER_OWNER_PROPERTY =
	"Cannot record an expense on a property owned by a different account";
const MSG_REQUEST_MISMATCH = "The expense must match its maintenance request";
const MSG_UNIT_NOT_ON_PROPERTY = "The unit is not on this property";

interface OwnerChain {
	property: { id: string } | null;
	secondProperty: { id: string } | null;
	unit: { id: string } | null;
	secondUnit: { id: string } | null;
	tenant: { id: string } | null;
	request: { id: string } | null;
}

function emptyChain(): OwnerChain {
	return {
		property: null,
		secondProperty: null,
		unit: null,
		secondUnit: null,
		tenant: null,
		request: null,
	};
}

async function insertProperty(
	client: SupabaseClient,
	ownerId: string,
	name: string,
): Promise<{ id: string } | null> {
	const { data, error } = await client
		.from("properties")
		.insert({
			name,
			address_line1: "1 Expenses St",
			city: "Testville",
			state: "TX",
			postal_code: "00000",
			country: "US",
			property_type: "single_family",
			owner_user_id: ownerId,
		})
		.select("id")
		.single();
	if (error) console.warn(`property insert failed (${name}):`, error.message);
	return data ? { id: data.id as string } : null;
}

async function insertUnit(
	client: SupabaseClient,
	ownerId: string,
	propertyId: string,
	unitNumber: string,
): Promise<{ id: string } | null> {
	const { data, error } = await client
		.from("units")
		.insert({
			property_id: propertyId,
			unit_number: unitNumber,
			bedrooms: 1,
			bathrooms: 1,
			rent_amount: 1000,
			status: "available",
			owner_user_id: ownerId,
		})
		.select("id")
		.single();
	if (error) console.warn(`unit insert failed (${unitNumber}):`, error.message);
	return data ? { id: data.id as string } : null;
}

/**
 * property -> unit -> tenant -> maintenance request, plus a second property
 * with its own unit (the foreign-unit case needs a unit of ANOTHER of the
 * same owner's properties). Built through the authenticated client, never
 * service role, so the fixture itself passes the owner's RLS.
 */
async function buildChain(
	client: SupabaseClient,
	ownerId: string,
	label: string,
	stamp: number,
): Promise<OwnerChain> {
	const chain = emptyChain();
	chain.property = await insertProperty(
		client,
		ownerId,
		`Expenses RLS ${label} Property`,
	);
	chain.secondProperty = await insertProperty(
		client,
		ownerId,
		`Expenses RLS ${label} Second Property`,
	);
	if (chain.property)
		chain.unit = await insertUnit(
			client,
			ownerId,
			chain.property.id,
			`EXP-${label}-${stamp}`,
		);
	if (chain.secondProperty)
		chain.secondUnit = await insertUnit(
			client,
			ownerId,
			chain.secondProperty.id,
			`EXP-${label}2-${stamp}`,
		);

	const { data: t, error: tErr } = await client
		.from("tenants")
		.insert({
			email: `expenses-rls-${label.toLowerCase()}-${stamp}@example.com`,
			first_name: "Expenses",
			last_name: `Test${label}`,
			status: "active",
			owner_user_id: ownerId,
		})
		.select("id")
		.single();
	if (tErr) console.warn(`tenant insert failed (${label}):`, tErr.message);
	chain.tenant = t ? { id: t.id as string } : null;

	if (chain.unit && chain.tenant) {
		const { data: mr, error: mrErr } = await client
			.from("maintenance_requests")
			.insert({
				owner_user_id: ownerId,
				unit_id: chain.unit.id,
				tenant_id: chain.tenant.id,
				title: `Expenses RLS ${label} request`,
				description: `Expenses RLS Test Maintenance Request ${label}`,
			})
			.select("id")
			.single();
		if (mrErr)
			console.warn(
				`maintenance_request insert failed (${label}):`,
				mrErr.message,
			);
		chain.request = mr ? { id: mr.id as string } : null;
	}
	return chain;
}

async function destroyChain(client: SupabaseClient, chain: OwnerChain) {
	// Child before parent. Deleting the request also cascades its expenses.
	if (chain.request)
		await client
			.from("maintenance_requests")
			.delete()
			.eq("id", chain.request.id);
	if (chain.unit) await client.from("units").delete().eq("id", chain.unit.id);
	if (chain.secondUnit)
		await client.from("units").delete().eq("id", chain.secondUnit.id);
	if (chain.property)
		await client.from("properties").delete().eq("id", chain.property.id);
	if (chain.secondProperty)
		await client.from("properties").delete().eq("id", chain.secondProperty.id);
	if (chain.tenant)
		await client.from("tenants").delete().eq("id", chain.tenant.id);
}

describe("Expenses RLS — owner-keyed isolation (66.4 D-07)", () => {
	let clientA: SupabaseClient;
	let clientB: SupabaseClient;
	let ownerAId: string;
	let ownerBId: string;
	let chainA: OwnerChain = emptyChain();
	let chainB: OwnerChain = emptyChain();

	// Expenses created under each owner, deleted in afterAll. Every insert that
	// unexpectedly succeeds is recorded too, so a regression cannot leak rows.
	const expenseIdsA: string[] = [];
	const expenseIdsB: string[] = [];

	// The two rows the cross-owner cases target.
	let propertyExpenseA: { id: string } | null = null;
	let maintenanceExpenseA: { id: string } | null = null;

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

		const stamp = Date.now();
		chainA = await buildChain(clientA, ownerAId, "A", stamp);
		chainB = await buildChain(clientB, ownerBId, "B", stamp);

		// Fail loudly when a fixture is missing. A silent null would turn every
		// later case into a zero-assertion pass.
		for (const [label, chain] of [
			["A", chainA],
			["B", chainB],
		] as const) {
			for (const key of [
				"property",
				"secondProperty",
				"unit",
				"secondUnit",
				"tenant",
				"request",
			] as const) {
				expect(
					chain[key],
					`owner ${label} fixture "${key}" failed to create`,
				).not.toBeNull();
			}
		}
	});

	afterAll(async () => {
		for (const id of expenseIdsA)
			await clientA.from("expenses").delete().eq("id", id);
		for (const id of expenseIdsB)
			await clientB.from("expenses").delete().eq("id", id);
		await destroyChain(clientA, chainA);
		await destroyChain(clientB, chainB);
	});

	// -------------------------------------------------------------------------
	// Owner A's own writes
	// -------------------------------------------------------------------------

	it("owner A records a property expense with no maintenance request", async () => {
		const { data, error } = await clientA
			.from("expenses")
			.insert({
				owner_user_id: ownerAId,
				property_id: chainA.property!.id,
				category: "insurance",
				vendor_name: "Expenses RLS insurer",
				amount: FIXTURE_AMOUNT,
				expense_date: FIXTURE_EXPENSE_DATE,
			})
			.select(
				"id, owner_user_id, property_id, unit_id, maintenance_request_id, category, amount",
			)
			.single();
		if (data) expenseIdsA.push(data.id as string);

		expect(error).toBeNull();
		expect(data).not.toBeNull();
		propertyExpenseA = { id: data!.id as string };
		expect(data!.owner_user_id).toBe(ownerAId);
		expect(data!.property_id).toBe(chainA.property!.id);
		expect(data!.unit_id).toBeNull();
		expect(data!.maintenance_request_id).toBeNull();
		expect(data!.category).toBe("insurance");
		expect(Number(data!.amount)).toBe(FIXTURE_AMOUNT);

		// Read back through SELECT, not only the INSERT's RETURNING.
		const { data: readBack, error: readErr } = await clientA
			.from("expenses")
			.select("id, owner_user_id")
			.eq("id", propertyExpenseA.id);
		expect(readErr).toBeNull();
		expect(readBack).toHaveLength(1);
		expect(readBack![0]!.owner_user_id).toBe(ownerAId);
	});

	it("owner A's maintenance insert with only the pre-66.4 columns still works (D-04)", async () => {
		// The shape the deployed client sent before 66.4: no owner, property,
		// unit or category. The trigger derives the first three from the request
		// and defaults the category to repairs.
		const { data, error } = await clientA
			.from("expenses")
			.insert({
				maintenance_request_id: chainA.request!.id,
				amount: FIXTURE_AMOUNT,
				expense_date: FIXTURE_EXPENSE_DATE,
			})
			.select("id, owner_user_id, property_id, unit_id, category")
			.single();
		if (data) expenseIdsA.push(data.id as string);

		expect(error).toBeNull();
		expect(data).not.toBeNull();
		maintenanceExpenseA = { id: data!.id as string };
		expect(data!.owner_user_id).toBe(ownerAId);
		expect(data!.property_id).toBe(chainA.property!.id);
		expect(data!.unit_id).toBe(chainA.unit!.id);
		expect(data!.category).toBe("repairs");
	});

	it("owner A cannot record an expense on owner B's property (42501, trigger)", async () => {
		const { data, error } = await clientA
			.from("expenses")
			.insert({
				owner_user_id: ownerAId,
				property_id: chainB.property!.id,
				category: "utilities",
				amount: 999,
				expense_date: FIXTURE_EXPENSE_DATE,
			})
			.select("id")
			.single();
		if (data) expenseIdsA.push(data.id as string);

		expect(data).toBeNull();
		expect(error).not.toBeNull();
		expect(error!.code).toBe("42501");
		expect(error!.message).toContain(MSG_OTHER_OWNER_PROPERTY);
	});

	it("owner A cannot record an expense against owner B's maintenance request (42501, RLS)", async () => {
		// Old-client shape: the trigger derives owner B and B's property from
		// the request, then WITH CHECK (owner_user_id = auth.uid()) refuses A.
		const { data, error } = await clientA
			.from("expenses")
			.insert({
				maintenance_request_id: chainB.request!.id,
				amount: 999,
				expense_date: FIXTURE_EXPENSE_DATE,
			})
			.select("id")
			.single();
		if (data) expenseIdsA.push(data.id as string);

		expect(data).toBeNull();
		expect(error).not.toBeNull();
		expect(error!.code).toBe("42501");
		expect(error!.message).toMatch(/row-level security/i);
	});

	it("owner A naming itself on owner B's request is refused by the trigger (42501)", async () => {
		// Same link with an explicit owner: the supplied owner disagrees with
		// the request's, so the trigger refuses before RLS runs.
		const { data, error } = await clientA
			.from("expenses")
			.insert({
				owner_user_id: ownerAId,
				maintenance_request_id: chainB.request!.id,
				amount: 999,
				expense_date: FIXTURE_EXPENSE_DATE,
			})
			.select("id")
			.single();
		if (data) expenseIdsA.push(data.id as string);

		expect(data).toBeNull();
		expect(error).not.toBeNull();
		expect(error!.code).toBe("42501");
		expect(error!.message).toContain(MSG_REQUEST_MISMATCH);
	});

	it("owner A cannot attach a unit of another of its own properties (23514)", async () => {
		const { data, error } = await clientA
			.from("expenses")
			.insert({
				owner_user_id: ownerAId,
				property_id: chainA.property!.id,
				unit_id: chainA.secondUnit!.id,
				category: "supplies",
				amount: 999,
				expense_date: FIXTURE_EXPENSE_DATE,
			})
			.select("id")
			.single();
		if (data) expenseIdsA.push(data.id as string);

		expect(data).toBeNull();
		expect(error).not.toBeNull();
		expect(error!.code).toBe("23514");
		expect(error!.message).toContain(MSG_UNIT_NOT_ON_PROPERTY);
	});

	it("owner A cannot move its own expense to owner B (42501), the row is unchanged", async () => {
		expect(propertyExpenseA).not.toBeNull();
		const { data, error } = await clientA
			.from("expenses")
			.update({ owner_user_id: ownerBId })
			.eq("id", propertyExpenseA!.id)
			.select("id");

		// A's property is not owned by B, so the trigger refuses before the RLS
		// WITH CHECK would.
		expect(data).toBeNull();
		expect(error).not.toBeNull();
		expect(error!.code).toBe("42501");
		expect(error!.message).toContain(MSG_OTHER_OWNER_PROPERTY);

		const { data: still } = await clientA
			.from("expenses")
			.select("owner_user_id")
			.eq("id", propertyExpenseA!.id)
			.single();
		expect(still?.owner_user_id).toBe(ownerAId);
	});

	// -------------------------------------------------------------------------
	// Owner B against owner A's rows
	// -------------------------------------------------------------------------

	it("owner B cannot SELECT owner A's expenses (0 rows)", async () => {
		expect(propertyExpenseA).not.toBeNull();
		expect(maintenanceExpenseA).not.toBeNull();
		const { data, error } = await clientB
			.from("expenses")
			.select("id")
			.in("id", [propertyExpenseA!.id, maintenanceExpenseA!.id]);
		expect(error).toBeNull();
		expect(data).toEqual([]);

		// Positive control: A sees both.
		const { data: seenByA } = await clientA
			.from("expenses")
			.select("id")
			.in("id", [propertyExpenseA!.id, maintenanceExpenseA!.id]);
		expect(seenByA ?? []).toHaveLength(2);
	});

	it("owner B's property filter on A's property returns nothing", async () => {
		const { data, error } = await clientB
			.from("expenses")
			.select("id")
			.eq("property_id", chainA.property!.id)
			.limit(1000);
		expect(error).toBeNull();
		expect(data).toEqual([]);
	});

	it("owner B cannot UPDATE owner A's expense (0 rows), the amount survives", async () => {
		expect(propertyExpenseA).not.toBeNull();
		const { data, error } = await clientB
			.from("expenses")
			.update({ amount: 999 })
			.eq("id", propertyExpenseA!.id)
			.select("id");
		expect(error).toBeNull();
		expect(data).toEqual([]);

		const { data: still } = await clientA
			.from("expenses")
			.select("amount")
			.eq("id", propertyExpenseA!.id)
			.single();
		expect(Number(still?.amount)).toBe(FIXTURE_AMOUNT);
	});

	it("owner B cannot DELETE owner A's expense (0 rows), the row survives", async () => {
		expect(maintenanceExpenseA).not.toBeNull();
		const { data, error } = await clientB
			.from("expenses")
			.delete()
			.eq("id", maintenanceExpenseA!.id)
			.select("id");
		expect(error).toBeNull();
		expect(data).toEqual([]);

		const { data: still } = await clientA
			.from("expenses")
			.select("id")
			.eq("id", maintenanceExpenseA!.id);
		expect(still ?? []).toHaveLength(1);
	});

	it("owner B cannot INSERT an expense on owner A's property (42501, trigger)", async () => {
		const { data, error } = await clientB
			.from("expenses")
			.insert({
				owner_user_id: ownerBId,
				property_id: chainA.property!.id,
				category: "utilities",
				amount: 999,
				expense_date: FIXTURE_EXPENSE_DATE,
			})
			.select("id")
			.single();
		if (data) expenseIdsB.push(data.id as string);

		expect(data).toBeNull();
		expect(error).not.toBeNull();
		expect(error!.code).toBe("42501");
		expect(error!.message).toContain(MSG_OTHER_OWNER_PROPERTY);
	});

	it("owner B cannot INSERT an expense against owner A's maintenance request (42501, RLS)", async () => {
		const { data, error } = await clientB
			.from("expenses")
			.insert({
				maintenance_request_id: chainA.request!.id,
				amount: 999,
				expense_date: FIXTURE_EXPENSE_DATE,
			})
			.select("id")
			.single();
		if (data) expenseIdsB.push(data.id as string);

		expect(data).toBeNull();
		expect(error).not.toBeNull();
		expect(error!.code).toBe("42501");
		expect(error!.message).toMatch(/row-level security/i);
	});
});
