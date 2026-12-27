import { buildTwoOwners, must, type TwoOwners } from "./_helpers/two-owners";

/**
 * Property key dates between two landlords (phase 69): each reads, adds to,
 * edits, finishes and deletes only their own, and only the database moves a
 * date on. The rows go with the fixture properties.
 */

describe("property key dates - two owners", () => {
	let t: TwoOwners;
	let dateA = "";

	const entry = (ownerId: string, propertyId: string, extra: object = {}) => ({
		owner_user_id: ownerId,
		property_id: propertyId,
		kind: "insurance",
		due_date: "2031-01-31",
		repeat_months: 1,
		...extra,
	});
	const stored = async () =>
		must(
			"stored date",
			await t.service
				.from("property_key_dates")
				.select("due_date, notes, completed_on")
				.eq("id", dateA)
				.single(),
		);

	beforeAll(async () => {
		t = await buildTwoOwners("Property Key Dates");
		dateA = String(
			must(
				"owner A adds a date",
				await t.a.client
					.from("property_key_dates")
					.insert(entry(t.a.ownerId, t.a.propertyId))
					.select("id")
					.single(),
			).id,
		);
	});

	afterAll(async () => {
		await t?.service
			.from("notifications")
			.delete()
			.eq("entity_id", t.a.propertyId);
		await t?.service
			.from("property_key_dates")
			.delete()
			.in("property_id", [t.a.propertyId, t.b.propertyId]);
		await t?.clear();
	});

	it("shows an owner only their own", async () => {
		const own = await t.a.client
			.from("property_key_dates")
			.select("id")
			.eq("id", dateA);
		const other = await t.b.client
			.from("property_key_dates")
			.select("id")
			.eq("id", dateA);
		expect(own.data).toHaveLength(1);
		expect(other.error).toBeNull();
		expect(other.data).toEqual([]);
	});

	it("refuses a date on another owner's property, or in their name", async () => {
		for (const row of [
			entry(t.b.ownerId, t.a.propertyId),
			entry(t.a.ownerId, t.b.propertyId),
		]) {
			const { error } = await t.b.client.from("property_key_dates").insert(row);
			expect(error?.code).toBe("42501");
		}
	});

	it("leaves another owner's date unedited, unfinished and undeleted", async () => {
		const before = await stored();
		await t.b.client
			.from("property_key_dates")
			.update({ notes: "changed" })
			.eq("id", dateA);
		const done = await t.b.client.rpc("complete_property_key_date", {
			p_id: dateA,
			p_due_date: "2031-01-31",
			p_today: "2031-01-31",
		});
		expect(done.error?.code).toBe("P0002");
		await t.b.client.from("property_key_dates").delete().eq("id", dateA);
		expect(await stored()).toEqual(before);
	});

	it("moves a repeating date on once per date shown", async () => {
		const finish = (dueDate: string) =>
			t.a.client.rpc("complete_property_key_date", {
				p_id: dateA,
				p_due_date: dueDate,
				p_today: "2031-01-31",
			});
		expect((await finish("2031-01-31")).data).toBe("2031-02-28");
		expect((await finish("2031-01-31")).error?.code).toBe("P0002");
		expect((await finish("2031-02-28")).data).toBe("2031-03-31");
	});

	it("keeps completed_on for the database to set", async () => {
		const { error } = await t.a.client
			.from("property_key_dates")
			.update({ completed_on: "2031-01-01" })
			.eq("id", dateA);
		expect(error?.code).toBe("42501");
	});

	it("reminds once per due date, and only the server may queue or read it", async () => {
		const due = new Date(Date.now() + 6 * 86_400_000)
			.toISOString()
			.slice(0, 10);
		const id = String(
			must(
				"owner A adds a date six days ahead",
				await t.a.client
					.from("property_key_dates")
					.insert(
						entry(t.a.ownerId, t.a.propertyId, {
							due_date: due,
							repeat_months: null,
						}),
					)
					.select("id")
					.single(),
			).id,
		);
		const queue = () =>
			t.service.rpc("queue_key_date_reminders", { p_key_date_id: id });
		expect((await queue()).data).toBe(1);
		expect((await queue()).data).toBe(0);

		const inApp = await t.a.client
			.from("notifications")
			.select("notification_type, action_url")
			.eq("entity_id", t.a.propertyId);
		expect(inApp.data).toEqual([
			{
				notification_type: "key_date_due",
				action_url: `/properties/${t.a.propertyId}`,
			},
		]);

		for (const refused of [
			await t.a.client.from("property_key_date_reminders").select("id"),
			await t.a.client.rpc("queue_key_date_reminders", { p_key_date_id: id }),
			await t.a.client.rpc("claim_key_date_reminders", { p_key_date_id: id }),
		]) {
			expect(refused.error?.code).toBe("42501");
		}
	});
});
