import { buildTwoOwners, must, type TwoOwners } from "./_helpers/two-owners";

/**
 * The tenant communication log between two landlords (phase 67): each reads,
 * adds to and deletes from only their own; a sent email and an entry's words
 * never change; and the history view follows the same rules. The rows go with
 * the fixture tenants.
 */

describe("tenant communications - two owners", () => {
	let t: TwoOwners;
	let tenantA = "";
	let tenantB = "";
	let logged = "";
	let sent = "";

	const tenantOf = async (leaseId: string) =>
		String(
			must(
				"lease tenant",
				await t.service
					.from("leases")
					.select("primary_tenant_id")
					.eq("id", leaseId)
					.single(),
			).primary_tenant_id,
		);

	const entry = (ownerId: string, tenantId: string, extra: object = {}) => ({
		owner_user_id: ownerId,
		tenant_id: tenantId,
		channel: "call",
		body: "Two-owner test call",
		...extra,
	});

	beforeAll(async () => {
		t = await buildTwoOwners("Tenant Communications");
		tenantA = await tenantOf(t.a.leaseId);
		tenantB = await tenantOf(t.b.leaseId);
		logged = String(
			must(
				"owner A logs a call",
				await t.a.client
					.from("tenant_communications")
					.insert(entry(t.a.ownerId, tenantA))
					.select("id")
					.single(),
			).id,
		);
		sent = String(
			must(
				"a sent email",
				await t.service
					.from("tenant_communications")
					.insert(
						entry(t.a.ownerId, tenantA, {
							channel: "email",
							subject: "Test",
							sent_to: "two-owner-test@example.com",
							email_status: "sent",
						}),
					)
					.select("id")
					.single(),
			).id,
		);
	});

	afterAll(async () => {
		await t?.service
			.from("tenant_communications")
			.delete()
			.in("tenant_id", [tenantA, tenantB].filter(Boolean));
		await t?.clear();
	});

	const stillThere = async (id: string) =>
		must(
			"row",
			await t.service
				.from("tenant_communications")
				.select("id, body")
				.eq("id", id),
		);

	it.each(["tenant_communications", "tenant_communication_history"])(
		"%s shows an owner only their own",
		async (table) => {
			const own = await t.a.client
				.from(table)
				.select("id")
				.eq("tenant_id", tenantA);
			expect(own.error).toBeNull();
			expect(own.data).toHaveLength(2);
			const other = await t.b.client
				.from(table)
				.select("id")
				.eq("tenant_id", tenantA);
			expect(other.error).toBeNull();
			expect(other.data).toEqual([]);
			const nobody = await t.signedOut.from(table).select("id");
			expect(nobody.error?.code).toBe("42501");
		},
	);

	it("refuses an entry on another owner's tenant, or in another owner's name", async () => {
		const { client, ownerId } = t.b;
		for (const row of [entry(ownerId, tenantA), entry(t.a.ownerId, tenantA)]) {
			const { error } = await client.from("tenant_communications").insert(row);
			expect(error?.code).toBe("42501");
		}
	});

	it("refuses an owner's claim that an email was sent, or a changed added date", async () => {
		for (const extra of [
			{ email_status: "sent" },
			{ created_at: "2020-01-01T00:00:00Z" },
		]) {
			const { error } = await t.a.client
				.from("tenant_communications")
				.insert(entry(t.a.ownerId, tenantA, extra));
			expect(error?.code).toBe("42501");
		}
	});

	it("never lets an owner change an entry or delete a sent email", async () => {
		const edit = await t.a.client
			.from("tenant_communications")
			.update({ body: "changed" })
			.eq("id", logged);
		expect(edit.error?.code).toBe("42501");
		const removal = await t.a.client
			.from("tenant_communications")
			.delete()
			.eq("id", sent);
		expect(removal.error).toBeNull();
		expect(await stillThere(sent)).toHaveLength(1);
	});

	it("lets only the owner delete a logged entry", async () => {
		await t.b.client.from("tenant_communications").delete().eq("id", logged);
		expect(await stillThere(logged)).toHaveLength(1);
		await t.a.client.from("tenant_communications").delete().eq("id", logged);
		expect(await stillThere(logged)).toEqual([]);
	});
});
