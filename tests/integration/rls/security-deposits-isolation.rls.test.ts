import {
	buildTwoOwners,
	must,
	type OwnerFixture,
	type TwoOwners,
} from "./_helpers/two-owners";

/**
 * Phase 66.6: one landlord's security deposits are out of reach of another.
 *
 * Owner A holds a deposit, has kept part of it and has saved a move-out day.
 * Owner B, signed in with the public key, tries to read and change all of it,
 * and to tie a deduction of B's own to A's charge, expense and inspection
 * room. Each refusal is paired with the same call working for its owner.
 */

const SUITE = "Isolation test deposits";
const TABLES = ["deposit_entries", "deposit_settlements"];
const DAY = "2020-03-01";
const TOTALS_DAY = "2020-12-31";

describe("Security deposits: one landlord cannot reach another's", () => {
	let owners: TwoOwners;
	let a: OwnerFixture;
	let b: OwnerFixture;
	let entryA = "";
	let expenseA = "";
	let roomA = "";
	let totalsBefore: { a: unknown; b: unknown };

	const totals = async (owner: OwnerFixture) =>
		must(
			"totals",
			await owner.client.rpc("get_deposit_totals", { p_as_of: TOTALS_DAY }),
		);

	const receive = (caller: OwnerFixture, leaseId: string) =>
		caller.client.rpc("record_deposit_received", {
			p_lease_id: leaseId,
			p_amount: 500,
			p_received_date: DAY,
		});
	const keep = (
		caller: OwnerFixture,
		leaseId: string,
		args: Record<string, unknown> = {},
	) =>
		caller.client.rpc("record_deposit_deduction", {
			p_lease_id: leaseId,
			p_amount: 10,
			p_deducted_on: DAY,
			p_reason: "cleaning",
			p_description: "Example cleaning",
			...args,
		});
	const giveBack = (caller: OwnerFixture, leaseId: string) =>
		caller.client.rpc("record_deposit_returned", {
			p_lease_id: leaseId,
			p_amount: 10,
			p_returned_on: DAY,
			p_moved_out_on: DAY,
		});
	const moveOut = (caller: OwnerFixture, leaseId: string) =>
		caller.client.rpc("set_deposit_moved_out", {
			p_lease_id: leaseId,
			p_moved_out_on: DAY,
		});
	const reverse = (caller: OwnerFixture, entryId: string) =>
		caller.client.rpc("reverse_deposit_entry", {
			p_entry_id: entryId,
			p_today: DAY,
		});

	const snapshotOfA = async () =>
		Promise.all(
			TABLES.map(async (table) =>
				must(
					`snapshot ${table}`,
					await owners.service
						.from(table)
						.select("*")
						.eq("lease_id", a.leaseId)
						.order("created_at"),
				),
			),
		);

	const insertAsService = async (
		table: string,
		row: Record<string, unknown>,
	): Promise<string> =>
		String(
			must(
				table,
				await owners.service.from(table).insert(row).select("id").single(),
			).id,
		);

	beforeAll(async () => {
		owners = await buildTwoOwners(SUITE);
		({ a, b } = owners);
		totalsBefore = { a: await totals(a), b: await totals(b) };

		expenseA = await insertAsService("expenses", {
			owner_user_id: a.ownerId,
			property_id: a.propertyId,
			category: "repairs",
			amount: 25,
			expense_date: DAY,
		});
		const inspection = await insertAsService("inspections", {
			owner_user_id: a.ownerId,
			lease_id: a.leaseId,
			property_id: a.propertyId,
			unit_id: a.unitId,
			inspection_type: "move_out",
			status: "pending",
		});
		roomA = await insertAsService("inspection_rooms", {
			inspection_id: inspection,
			room_name: "Kitchen",
			room_type: "kitchen",
			condition_rating: "good",
		});

		entryA = String(must("A receives", await receive(a, a.leaseId)));
		must("A keeps", await keep(a, a.leaseId));
		expect((await moveOut(a, a.leaseId)).error).toBeNull();
	});

	afterAll(async () => {
		await owners?.clear();
	});

	it.each(TABLES)(
		"%s: A reads A's rows, B reads none of them",
		async (table) => {
			const mine = await a.client
				.from(table)
				.select("owner_user_id")
				.eq("lease_id", a.leaseId);
			expect(mine.error).toBeNull();
			expect(mine.data?.length).toBeGreaterThan(0);

			const theirs = await b.client
				.from(table)
				.select("owner_user_id")
				.eq("lease_id", a.leaseId);
			expect(theirs.error).toBeNull();
			expect(theirs.data).toEqual([]);

			const everything = await b.client.from(table).select("owner_user_id");
			expect(everything.error).toBeNull();
			for (const r of everything.data ?? []) {
				expect(r.owner_user_id).toBe(b.ownerId);
			}
		},
	);

	it.each(TABLES)("%s: signed out, there is nothing to read", async (table) => {
		const { data, error } = await owners.signedOut.from(table).select("*");
		expect(error?.code).toBe("42501");
		expect(data).toBeNull();
	});

	it.each(TABLES)("%s: no one writes it directly", async (table) => {
		for (const { client } of [a, b]) {
			const added = await client
				.from(table)
				.insert({ lease_id: a.leaseId, owner_user_id: a.ownerId });
			expect(added.error?.code).toBe("42501");
			const changed = await client
				.from(table)
				.update({ owner_user_id: b.ownerId })
				.eq("lease_id", a.leaseId);
			expect(changed.error?.code).toBe("42501");
			const removed = await client
				.from(table)
				.delete()
				.eq("lease_id", a.leaseId);
			expect(removed.error?.code).toBe("42501");
		}
	});

	it("A's deposit moves A's totals and not B's", async () => {
		expect(await totals(a)).not.toEqual(totalsBefore.a);
		expect(await totals(b)).toEqual(totalsBefore.b);
	});

	it("B cannot record, return, date or reverse anything on A's lease", async () => {
		const before = await snapshotOfA();
		const refused = [
			await receive(b, a.leaseId),
			await keep(b, a.leaseId),
			await giveBack(b, a.leaseId),
			await moveOut(b, a.leaseId),
			await reverse(b, entryA),
		];
		for (const { error } of refused) {
			expect(error).toMatchObject({ code: "42501", message: "Access denied" });
		}
		expect(await snapshotOfA()).toEqual(before);
	});

	it("signed out, none of the functions run", async () => {
		const signedOut = { ...a, client: owners.signedOut };
		const refused = [
			await receive(signedOut, a.leaseId),
			await keep(signedOut, a.leaseId),
			await giveBack(signedOut, a.leaseId),
			await moveOut(signedOut, a.leaseId),
			await reverse(signedOut, entryA),
			await owners.signedOut.rpc("get_deposit_totals", { p_as_of: TOTALS_DAY }),
		];
		for (const { error } of refused) {
			expect(error?.code).toBe("42501");
			expect(error?.message).toContain("permission denied for function");
		}
	});

	it("B can use B's own lease, but not A's charge, expense or room on it", async () => {
		must("B receives", await receive(b, b.leaseId));

		const withCharge = { p_reason: "unpaid_rent", p_charge_id: a.openChargeId };
		const withExpense = { p_reason: "damage", p_expense_id: expenseA };
		const withRoom = { p_reason: "damage", p_inspection_room_id: roomA };
		expect((await keep(b, b.leaseId, withCharge)).error?.message).toBe(
			"Choose the unpaid charge this deduction pays.",
		);
		expect((await keep(b, b.leaseId, withExpense)).error?.message).toBe(
			"Choose an expense on this lease's property.",
		);
		expect((await keep(b, b.leaseId, withRoom)).error?.message).toBe(
			"Choose a room from this lease's move-out inspection.",
		);

		// The controls: each of those three works for A, and B's own calls work.
		const allowed = [
			await keep(a, a.leaseId, withCharge),
			await keep(a, a.leaseId, withExpense),
			await keep(a, a.leaseId, withRoom),
			await keep(b, b.leaseId),
			await giveBack(b, b.leaseId),
			await moveOut(b, b.leaseId),
		];
		expect(allowed.map(({ error }) => error)).toEqual(allowed.map(() => null));
	});
});
