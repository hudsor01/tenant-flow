import type { SupabaseClient } from "@supabase/supabase-js";
import { createTestClient, getTestCredentials } from "../setup/supabase-client";

describe("Notification Settings RLS — cross-owner isolation", () => {
	let clientA: SupabaseClient;
	let clientB: SupabaseClient;
	let ownerAId: string;
	let ownerBId: string;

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
	});

	// ---------------------------------------------------------------------------
	// SELECT isolation — notification_settings scoped by user_id = auth.uid()
	// ---------------------------------------------------------------------------

	it("owner A can only read their own notification_settings", async () => {
		const { data, error } = await clientA
			.from("notification_settings")
			.select("id, user_id");

		expect(error).toBeNull();
		expect(data).not.toBeNull();

		if (!data || data.length === 0) return;

		data.forEach((row) => {
			expect(row.user_id).toBe(ownerAId);
		});
	});

	it("owner B can only read their own notification_settings", async () => {
		const { data, error } = await clientB
			.from("notification_settings")
			.select("id, user_id");

		expect(error).toBeNull();
		expect(data).not.toBeNull();

		if (!data || data.length === 0) return;

		data.forEach((row) => {
			expect(row.user_id).toBe(ownerBId);
		});
	});

	it("owner A results contain no rows from owner B", async () => {
		const { data: dataA } = await clientA
			.from("notification_settings")
			.select("id");
		const { data: dataB } = await clientB
			.from("notification_settings")
			.select("id");

		const ownerAIds = new Set((dataA ?? []).map((r) => r.id as string));
		const ownerBIds = new Set((dataB ?? []).map((r) => r.id as string));

		ownerBIds.forEach((id) => {
			expect(ownerAIds.has(id)).toBe(false);
		});
	});

	// ---------------------------------------------------------------------------
	// UPDATE isolation — owner B cannot modify owner A's settings
	// ---------------------------------------------------------------------------

	it("owner B cannot update owner A notification_settings", async () => {
		const { data: settingsA } = await clientA
			.from("notification_settings")
			.select("id")
			.limit(1);

		// Skip if owner A has no notification_settings
		if (!settingsA || settingsA.length === 0) return;

		const targetId = settingsA[0]!.id as string;

		// Owner B tries to update owner A's settings — RLS blocks
		const { data, error } = await clientB
			.from("notification_settings")
			.update({ email: false })
			.eq("id", targetId)
			.select("id");

		// RLS USING clause prevents owner B from seeing/updating the row
		expect(error).toBeNull();
		expect(data).toEqual([]);
	});
});

// -----------------------------------------------------------------------------
// Phase 66.5 D-14: notification_settings.rent_late is the email opt-out for
// late-rent alerts (20261215015320_rent_late_alerts.sql). The table grant and
// the own-row policies cover the new column, so an owner writes it on their
// own row and nobody else can. The synthetic owners may have no settings row;
// the suite then creates owner A's and deletes it after, and otherwise puts
// the original value back.
// -----------------------------------------------------------------------------

describe("Notification Settings RLS - rent_late opt-out (Phase 66.5)", () => {
	let clientA: SupabaseClient;
	let clientB: SupabaseClient;
	let ownerAId: string;
	/** Owner A's rent_late before the suite, or null when A had no row. */
	let originalRentLate: boolean | null = null;
	let rowId = "";

	beforeAll(async () => {
		const { ownerA, ownerB } = getTestCredentials();
		clientA = await createTestClient(ownerA.email, ownerA.password);
		clientB = await createTestClient(ownerB.email, ownerB.password);

		const {
			data: { user: userA },
		} = await clientA.auth.getUser();
		ownerAId = userA!.id;

		const { data, error } = await clientA
			.from("notification_settings")
			.select("id, rent_late")
			.eq("user_id", ownerAId)
			.maybeSingle();
		expect(error).toBeNull();
		originalRentLate = data ? (data.rent_late as boolean) : null;
	});

	afterAll(async () => {
		if (originalRentLate === null) {
			const { error } = await clientA
				.from("notification_settings")
				.delete()
				.eq("user_id", ownerAId);
			expect(error).toBeNull();
		} else {
			const { error } = await clientA
				.from("notification_settings")
				.update({ rent_late: originalRentLate })
				.eq("user_id", ownerAId);
			expect(error).toBeNull();
		}
	});

	it("owner A writes rent_late on their own row and reads it back", async () => {
		const { data: written, error: writeErr } = await clientA
			.from("notification_settings")
			.upsert(
				{ user_id: ownerAId, rent_late: false },
				{ onConflict: "user_id" },
			)
			.select("id, user_id, rent_late")
			.single();
		expect(writeErr).toBeNull();
		expect(written?.user_id).toBe(ownerAId);
		expect(written?.rent_late).toBe(false);
		rowId = written!.id as string;

		const { data: updated, error: updateErr } = await clientA
			.from("notification_settings")
			.update({ rent_late: true })
			.eq("id", rowId)
			.select("rent_late");
		expect(updateErr).toBeNull();
		expect(updated).toEqual([{ rent_late: true }]);

		const { data: readBack, error: readErr } = await clientA
			.from("notification_settings")
			.select("rent_late")
			.eq("id", rowId)
			.single();
		expect(readErr).toBeNull();
		expect(readBack?.rent_late).toBe(true);
	});

	it("owner B cannot change owner A's rent_late", async () => {
		expect(rowId).toBeTruthy();

		const { data, error } = await clientB
			.from("notification_settings")
			.update({ rent_late: false })
			.eq("id", rowId)
			.select("id");
		// The USING clause hides A's row from B: the update matches no row.
		expect(error).toBeNull();
		expect(data).toEqual([]);

		const { data: row, error: rowErr } = await clientA
			.from("notification_settings")
			.select("rent_late")
			.eq("id", rowId)
			.single();
		expect(rowErr).toBeNull();
		expect(row?.rent_late).toBe(true);
	});

	it("owner B cannot create a settings row for owner A", async () => {
		const { data, error } = await clientB
			.from("notification_settings")
			.insert({ user_id: ownerAId, rent_late: false })
			.select("id");
		expect(error).not.toBeNull();
		expect(error?.code).toBe("42501");
		expect(data).toBeNull();
	});
});
