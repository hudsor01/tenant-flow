import {
	buildTwoOwners,
	must,
	type OwnerFixture,
	type TwoOwners,
} from "./_helpers/two-owners";

/**
 * Phase 75: the one-spreadsheet import takes the ids of records the account
 * already has. An id of another landlord's is refused, and nothing of the
 * import stays. Each refusal is paired with the same call on the caller's own
 * records, so a wrong argument cannot pass for isolation.
 */

const SUITE = "Isolation test spreadsheet import";

describe("Spreadsheet import: one landlord cannot add to another's", () => {
	let owners: TwoOwners;
	let a: OwnerFixture;
	let b: OwnerFixture;

	beforeAll(async () => {
		owners = await buildTwoOwners(SUITE);
		({ a, b } = owners);
	});
	afterAll(async () => {
		await owners?.clear();
	});

	const NEW_UNIT = {
		property: 0,
		unit_number: "2",
		bedrooms: 1,
		bathrooms: 1,
		square_feet: null,
		rent_amount: 500,
	};
	const NEW_TENANT = { first_name: "Imported", last_name: SUITE };
	const addUnitTo = (propertyId: string) => ({
		p_properties: [{ id: propertyId }],
		p_units: [NEW_UNIT],
		p_tenants: [NEW_TENANT],
		p_leases: [],
	});
	const addLeaseTo = (owner: OwnerFixture) => ({
		p_properties: [{ id: owner.propertyId }],
		p_units: [{ id: owner.unitId, property: 0 }],
		p_tenants: [NEW_TENANT],
		p_leases: [
			{
				unit: 0,
				tenant: 0,
				start_date: "2021-01-01",
				end_date: "2021-12-31",
				rent_amount: 500,
				security_deposit: 0,
				payment_day: 1,
			},
		],
	});

	/** Every unit and lease on A's property, and every tenant of this suite. */
	const snapshot = async () => [
		must(
			"units",
			await owners.service
				.from("units")
				.select("id")
				.in("property_id", [a.propertyId, b.propertyId])
				.order("id"),
		),
		must(
			"leases",
			await owners.service
				.from("leases")
				.select("id")
				.in("unit_id", [a.unitId, b.unitId])
				.order("id"),
		),
		must(
			"tenants",
			await owners.service
				.from("tenants")
				.select("id")
				.eq("last_name", SUITE)
				.order("id"),
		),
	];

	it("signed out, the import doesn't run", async () => {
		const { error } = await owners.signedOut.rpc(
			"import_portfolio",
			addUnitTo(a.propertyId),
		);
		expect(error?.code).toBe("42501");
		expect(error?.message).toContain("permission denied for function");
	});

	it("B cannot add a unit to A's property, or a lease to A's unit", async () => {
		const before = await snapshot();

		const unit = await b.client.rpc(
			"import_portfolio",
			addUnitTo(a.propertyId),
		);
		expect(unit.error?.code).toBe("42501");
		expect(unit.error?.message).toContain("row-level security");

		const lease = await b.client.rpc("import_portfolio", addLeaseTo(a));
		expect(lease.error?.message).toContain("is not yours or does not exist");

		// All or nothing: the tenant each call named wasn't added either.
		expect(await snapshot()).toEqual(before);
	});

	it("the same two imports work on B's own records", async () => {
		const unit = await b.client.rpc(
			"import_portfolio",
			addUnitTo(b.propertyId),
		);
		expect(unit.error).toBeNull();
		expect(unit.data).toMatchObject({ properties: 0, units: 1, tenants: 1 });

		const lease = await b.client.rpc("import_portfolio", addLeaseTo(b));
		expect(lease.error).toBeNull();
		expect(lease.data).toMatchObject({ units: 0, leases: 1 });
	});
});
