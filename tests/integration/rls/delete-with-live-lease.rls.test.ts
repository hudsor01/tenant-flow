import { buildTwoOwners, must, type TwoOwners } from "./_helpers/two-owners";

/**
 * A signed-in owner cannot delete a property or unit while its lease is
 * active or out for signature; once the lease has ended they can
 * (`refuse_delete_with_live_lease`, 2026-12-30).
 */
describe("deleting a property or unit with a live lease", () => {
	let t: TwoOwners;

	beforeAll(async () => {
		t = await buildTwoOwners("Live Lease Delete");
	});
	afterAll(async () => {
		await t?.clear();
	});

	// Added, not updated to: a lease turning active leaves a notification.
	const addLease = async (status: string) => {
		const { primary_tenant_id } = must(
			"the fixture lease",
			await t.service
				.from("leases")
				.select("primary_tenant_id")
				.eq("id", t.a.leaseId)
				.single(),
		);
		const lease = must(
			`a ${status} lease`,
			await t.service
				.from("leases")
				.insert({
					owner_user_id: t.a.ownerId,
					unit_id: t.a.unitId,
					primary_tenant_id,
					start_date: "2021-01-01",
					end_date: "2021-12-31",
					rent_amount: 500,
					security_deposit: 500,
					lease_status: status,
				})
				.select("id")
				.single(),
		);
		return lease.id;
	};
	const remove = (table: "properties" | "units") =>
		t.a.client
			.from(table)
			.update({ status: "inactive" })
			.eq("id", table === "units" ? t.a.unitId : t.a.propertyId);

	it.each(["pending_signature", "active"])(
		"is refused while the lease is %s",
		async (status) => {
			const leaseId = await addLease(status);
			for (const table of ["units", "properties"] as const) {
				const { error } = await remove(table);
				expect(error?.hint, table).toBe("live_lease");
			}
			const { error } = await t.service
				.from("leases")
				.delete()
				.eq("id", leaseId);
			expect(error).toBeNull();
		},
	);

	it("is allowed when every lease has ended", async () => {
		for (const table of ["units", "properties"] as const) {
			expect((await remove(table)).error, table).toBeNull();
		}
	});

	it("refuses to bring a deleted property or unit back", async () => {
		const property = await t.a.client
			.from("properties")
			.update({ status: "active" })
			.eq("id", t.a.propertyId);
		const unit = await t.a.client
			.from("units")
			.update({ status: "available" })
			.eq("id", t.a.unitId);
		expect(property.error?.hint).toBe("deleted_record");
		expect(unit.error?.hint).toBe("deleted_record");
	});

	it("refuses a unit moved into or added to a deleted property", async () => {
		const live = must(
			"a live property",
			await t.service
				.from("properties")
				.insert({
					name: "Live Lease Delete 2",
					address_line1: "2 Example St",
					city: "Testville",
					state: "CA",
					postal_code: "94105",
					country: "US",
					property_type: "APARTMENT",
					owner_user_id: t.a.ownerId,
				})
				.select("id")
				.single(),
		);
		try {
			const newUnit = (property_id: string) => ({
				property_id,
				unit_number: "2",
				bedrooms: 1,
				bathrooms: 1,
				rent_amount: 500,
				owner_user_id: t.a.ownerId,
			});
			const added = await t.a.client
				.from("units")
				.insert(newUnit(t.a.propertyId));
			expect(added.error?.hint).toBe("deleted_record");

			const unit = must(
				"a live unit",
				await t.service
					.from("units")
					.insert(newUnit(live.id))
					.select("id")
					.single(),
			);
			const moved = await t.a.client
				.from("units")
				.update({ property_id: t.a.propertyId })
				.eq("id", unit.id);
			expect(moved.error?.hint).toBe("deleted_record");
		} finally {
			// Its unit goes with it.
			const { error } = await t.service
				.from("properties")
				.delete()
				.eq("id", live.id);
			expect(error).toBeNull();
		}
	});

	it("refuses a lease going live on a deleted unit, even from the server", async () => {
		const { error } = await t.service
			.from("leases")
			.update({ lease_status: "pending_signature" })
			.eq("id", t.a.leaseId);
		expect(error?.hint).toBe("deleted_record");
	});
});
