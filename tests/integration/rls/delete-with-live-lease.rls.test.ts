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
});
