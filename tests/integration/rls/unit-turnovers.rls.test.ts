import { buildTwoOwners, must, type TwoOwners } from "./_helpers/two-owners";

/**
 * Unit turnovers between two landlords (phase 72): each starts, finishes and
 * sees only their own, and a repair can name only a room of the owner's own
 * inspections. The rows go with the fixture leases.
 */

describe("unit turnovers - two owners", () => {
	let t: TwoOwners;

	const row = async () =>
		(
			await t.service
				.from("unit_turnovers")
				.select("ready_at")
				.eq("lease_id", t.a.leaseId)
		).data;

	beforeAll(async () => {
		t = await buildTwoOwners("Unit Turnovers");
	});
	afterAll(async () => {
		await t?.clear();
	});

	it("starts and finishes the owner's own, and shows it to them only", async () => {
		const start = await t.a.client.rpc("start_unit_turnover", {
			p_lease_id: t.a.leaseId,
		});
		expect(start.error).toBeNull();
		expect(await row()).toEqual([{ ready_at: null }]);

		const refused = await t.b.client.rpc("finish_unit_turnover", {
			p_lease_id: t.a.leaseId,
		});
		expect(refused.error?.code).toBe("42501");
		expect(await row()).toEqual([{ ready_at: null }]);

		const seen = (client: TwoOwners["a"]["client"]) =>
			client
				.from("unit_turnovers")
				.select("lease_id")
				.eq("lease_id", t.a.leaseId);
		expect((await seen(t.a.client)).data).toHaveLength(1);
		expect((await seen(t.b.client)).data).toEqual([]);

		const finish = await t.a.client.rpc("finish_unit_turnover", {
			p_lease_id: t.a.leaseId,
		});
		expect(finish.error).toBeNull();
		expect((await row())?.[0]?.ready_at).not.toBeNull();
	});

	it("refuses another owner's lease, a direct write and a signed-out call", async () => {
		const other = await t.b.client.rpc("start_unit_turnover", {
			p_lease_id: t.a.leaseId,
		});
		expect(other.error?.code).toBe("42501");
		const direct = await t.a.client
			.from("unit_turnovers")
			.update({ ready_at: null })
			.eq("lease_id", t.a.leaseId);
		expect(direct.error?.code).toBe("42501");
		const signedOut = await t.signedOut.rpc("start_unit_turnover", {
			p_lease_id: t.a.leaseId,
		});
		expect(signedOut.error).not.toBeNull();
	});

	it("links one repair to a room, and only for the room's owner", async () => {
		const inspection = must(
			"owner A's inspection",
			await t.service
				.from("inspections")
				.insert({
					lease_id: t.a.leaseId,
					property_id: t.a.propertyId,
					unit_id: t.a.unitId,
					owner_user_id: t.a.ownerId,
					inspection_type: "move_out",
				})
				.select("id")
				.single(),
		);
		const room = must(
			"owner A's room",
			await t.service
				.from("inspection_rooms")
				.insert({ inspection_id: inspection.id, room_name: "Kitchen" })
				.select("id")
				.single(),
		);
		const addRepair = async (owner: TwoOwners["a"]) => {
			const lease = must(
				"the owner's lease",
				await t.service
					.from("leases")
					.select("primary_tenant_id")
					.eq("id", owner.leaseId)
					.single(),
			);
			return owner.client.from("maintenance_requests").insert({
				owner_user_id: owner.ownerId,
				unit_id: owner.unitId,
				tenant_id: lease.primary_tenant_id,
				title: "Example",
				description: "Example",
				inspection_room_id: room.id,
			});
		};
		const other = await addRepair(t.b);
		expect(other.error?.code).toBe("42501");
		expect(other.error?.message).toContain("one of your inspections");

		expect((await addRepair(t.a)).error).toBeNull();
		expect((await addRepair(t.a)).error?.code).toBe("23505");
		// The checklist reads a room's repair as a list of at most one.
		const read = await t.a.client
			.from("inspection_rooms")
			.select("maintenance_requests(status)")
			.eq("id", room.id)
			.single();
		expect(read.data?.maintenance_requests).toEqual([{ status: "open" }]);
	});
});
