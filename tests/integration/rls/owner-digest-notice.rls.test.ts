/**
 * NOTIF-04: emailing a monthly summary notifies its owner in the app, once.
 * The row is for February 2020, a month the real job never claims.
 */
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestClient, getTestCredentials } from "../setup/supabase-client";

const MONTH = "2020-02-01";

const url = process.env["NEXT_PUBLIC_SUPABASE_URL"];
const key =
	process.env["SUPABASE_SERVICE_ROLE_KEY"] ??
	process.env["SUPABASE_SECRET_KEY"];
// No skip: rls-security has both, and a skip fails it.
if (!url || !key) {
	throw new Error(
		"Missing required env vars: NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SECRET_KEY",
	);
}

describe("monthly summary notification", () => {
	const service = createClient(url, key, {
		auth: { persistSession: false, autoRefreshToken: false },
	});
	let clientA: SupabaseClient;
	let clientB: SupabaseClient;
	let ownerAId: string;
	let digestId: string;

	async function removeRow() {
		const { error } = await service
			.from("owner_digests")
			.delete()
			.eq("owner_user_id", ownerAId)
			.eq("month", MONTH);
		expect(error).toBeNull();
	}

	async function setStatus(status: string) {
		const { error } = await service
			.from("owner_digests")
			.update({ status })
			.eq("id", digestId);
		expect(error).toBeNull();
	}

	async function noticesFor(client: SupabaseClient) {
		const { data, error } = await client
			.from("notifications")
			.select("title, message, notification_type, action_url, is_read")
			.eq("entity_id", digestId);
		expect(error).toBeNull();
		return data;
	}

	beforeAll(async () => {
		const { ownerA, ownerB } = getTestCredentials();
		clientA = await createTestClient(ownerA.email, ownerA.password);
		clientB = await createTestClient(ownerB.email, ownerB.password);
		const { data } = await clientA.auth.getUser();
		ownerAId = data.user!.id;
		await removeRow();
		const { data: row, error } = await service
			.from("owner_digests")
			.insert({ owner_user_id: ownerAId, month: MONTH })
			.select("id")
			.single();
		expect(error).toBeNull();
		digestId = row!.id;
	});

	afterAll(async () => {
		if (digestId) {
			await service.from("notifications").delete().eq("entity_id", digestId);
		}
		if (ownerAId) await removeRow();
	});

	it("says nothing for a summary that was not sent", async () => {
		await setStatus("skipped");
		expect(await noticesFor(clientA)).toEqual([]);
	});

	it("notifies the owner once when it is sent, and nobody else", async () => {
		await setStatus("sent");
		await setStatus("sent");
		expect(await noticesFor(clientA)).toEqual([
			{
				title: "February summary emailed",
				message:
					"It covers rent, occupancy, leases ending soon and open maintenance.",
				notification_type: "monthly_summary",
				action_url: "/reports",
				is_read: false,
			},
		]);
		expect(await noticesFor(clientB)).toEqual([]);
	});

	it("lets the owner mark it read and unread again, and not another owner", async () => {
		const mark = (client: SupabaseClient, isRead: boolean) =>
			client
				.from("notifications")
				.update({
					is_read: isRead,
					read_at: isRead ? new Date().toISOString() : null,
				})
				.eq("entity_id", digestId)
				.select("is_read, read_at");

		expect((await mark(clientA, true)).data).toMatchObject([{ is_read: true }]);
		expect((await mark(clientB, false)).data).toEqual([]);
		expect((await mark(clientA, false)).data).toEqual([
			{ is_read: false, read_at: null },
		]);
	});
});
