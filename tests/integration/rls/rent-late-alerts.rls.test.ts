import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { createTestClient, getTestCredentials } from "../setup/supabase-client";
import { REVOKED_CODES } from "./_helpers/revoked-codes";

/**
 * Phase 66.5 ROLL-02 (D-11, D-12, D-24): late-rent alerts fire exactly once
 * per charge (`20261215015320_rent_late_alerts.sql`).
 *
 * PITFALL 7 -- NEVER CALL `queue_rent_late_alerts` WITHOUT `p_lease_id`. The
 * no-argument form is the nightly job: it scans EVERY owner's ledger and
 * writes a rent_late notification for each late charge it finds, which real
 * owners would see and which no teardown here could find or undo. Every call
 * in this file names a fixture lease. `claim_rent_late_alerts` is never run by
 * the service role either: it moves delivery state the live email drain would
 * then act on. Owner A's session calls it once, to prove it is refused.
 *
 *   - Exactly once: the first per-lease run inserts one alert and one
 *     rent_late notification (action /leases/<id>?tab=ledger); the second run
 *     inserts nothing, because charge_id is the alert table's primary key.
 *   - Negative controls: a late_fee line due the same day, and a rent line
 *     late outside the 1-to-3-day window, alert nothing.
 *   - Owners read their own alert rows and write none; owner B sees none.
 *   - authenticated can execute neither the queue nor the claim.
 *
 * The late date is due_date + grace; grace is 0 here, and the queue's window
 * is late_on between current_date - 3 and current_date - 1 on the UTC day, so
 * the dates below come from the UTC clock, as the SQL's current_date does.
 * The synthetic owners' emails are in notifications.suppressed_emails, so a
 * drain run before teardown would suppress, never mail, these alerts.
 *
 * Teardown: deleting the fixture leases cascades their charges, and the
 * charges cascade their alert rows; the rent_late notifications (polymorphic,
 * no foreign key) are deleted by entity id first.
 */

const SUPABASE_URL = process.env["NEXT_PUBLIC_SUPABASE_URL"];
const SERVICE_ROLE_KEY =
	process.env["SUPABASE_SERVICE_ROLE_KEY"] ??
	process.env["SUPABASE_SECRET_KEY"];

// No skip: CI's rls-security job has every one of these, and a skip fails it.
if (!SUPABASE_URL || !SERVICE_ROLE_KEY) {
	throw new Error(
		"Missing required env vars: NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SECRET_KEY",
	);
}

const RENT_AMOUNT = 100;

/** The UTC day `offsetDays` from today as YYYY-MM-DD (the SQL's current_date). */
function utcDay(offsetDays = 0): string {
	const now = new Date();
	return new Date(
		Date.UTC(
			now.getUTCFullYear(),
			now.getUTCMonth(),
			now.getUTCDate() + offsetDays,
		),
	)
		.toISOString()
		.slice(0, 10);
}

/** Day 1 of the month `offsetMonths` from the current UTC month. */
function firstOfMonth(offsetMonths = 0): string {
	const now = new Date();
	return new Date(
		Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + offsetMonths, 1),
	)
		.toISOString()
		.slice(0, 10);
}

describe("Rent late alerts - exactly once per charge, owner-read-only (ROLL-02)", () => {
	let service: SupabaseClient;
	let clientA: SupabaseClient;
	let clientB: SupabaseClient;
	let ownerAId: string;

	let propertyId: string | null = null;
	let tenantId: string | null = null;
	const unitIds: string[] = [];
	const leaseIds: string[] = [];
	/** Has one rent charge late by 2 days: inside the window. */
	let lateLeaseId = "";
	/** Has one rent charge late by 10 days: outside the window. */
	let staleLeaseId = "";
	let lateChargeId = "";
	let lateFeeChargeId = "";
	let staleChargeId = "";

	async function createLease(unitNumber: string): Promise<string> {
		const { data: unit, error: unitErr } = await service
			.from("units")
			.insert({
				property_id: propertyId,
				unit_number: unitNumber,
				bedrooms: 1,
				bathrooms: 1,
				rent_amount: RENT_AMOUNT,
				owner_user_id: ownerAId,
			})
			.select("id")
			.single();
		expect(unitErr).toBeNull();
		unitIds.push(unit!.id as string);

		const { data, error } = await service
			.from("leases")
			.insert({
				owner_user_id: ownerAId,
				unit_id: unit!.id,
				primary_tenant_id: tenantId,
				start_date: firstOfMonth(-2),
				end_date: firstOfMonth(12),
				rent_amount: RENT_AMOUNT,
				security_deposit: RENT_AMOUNT,
				lease_status: "active",
				grace_period_days: 0,
				// Tracked from the earlier fixture due date, so every seeded line
				// falls inside the ledger.
				ledger_start_date: utcDay(-10),
			})
			.select("id")
			.single();
		expect(error).toBeNull();
		leaseIds.push(data!.id as string);
		return data!.id as string;
	}

	async function insertCharge(
		leaseId: string,
		type: "rent" | "late_fee",
		dueDate: string,
	): Promise<string> {
		const { data, error } = await service
			.from("rent_charges")
			.insert({
				lease_id: leaseId,
				owner_user_id: ownerAId,
				type,
				amount: RENT_AMOUNT,
				// A rent line's period is its month (the generator's unique arbiter
				// then refuses a second rent line for it); a fee is ad hoc.
				period_start: type === "rent" ? `${dueDate.slice(0, 7)}-01` : null,
				due_date: dueDate,
				description: `Late alert RLS fixture ${type}`,
			})
			.select("id")
			.single();
		expect(error).toBeNull();
		return data!.id as string;
	}

	async function queue(leaseId: string): Promise<number | null> {
		const { data, error } = await service.rpc("queue_rent_late_alerts", {
			p_lease_id: leaseId,
		});
		expect(error).toBeNull();
		return typeof data === "number" ? data : null;
	}

	beforeAll(async () => {
		service = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
			auth: { persistSession: false, autoRefreshToken: false },
		});
		const { ownerA, ownerB } = getTestCredentials();
		clientA = await createTestClient(ownerA.email, ownerA.password);
		clientB = await createTestClient(ownerB.email, ownerB.password);

		const {
			data: { user: userA },
		} = await clientA.auth.getUser();
		ownerAId = userA!.id;

		const { data: property, error: propertyErr } = await service
			.from("properties")
			.insert({
				name: "Rent Late Alerts Test Property",
				address_line1: "3 Alert St",
				city: "Testville",
				state: "CA",
				postal_code: "94105",
				country: "US",
				property_type: "APARTMENT",
				owner_user_id: ownerAId,
			})
			.select("id")
			.single();
		expect(propertyErr).toBeNull();
		propertyId = property!.id as string;

		const { data: tenant, error: tenantErr } = await service
			.from("tenants")
			.insert({
				email: `rent-late-alerts-rls-${Date.now()}@example.com`,
				first_name: "Late",
				last_name: "Alert",
				owner_user_id: ownerAId,
			})
			.select("id")
			.single();
		expect(tenantErr).toBeNull();
		tenantId = tenant!.id as string;

		lateLeaseId = await createLease("LATE-ALERT-1");
		staleLeaseId = await createLease("LATE-ALERT-2");
		lateChargeId = await insertCharge(lateLeaseId, "rent", utcDay(-2));
		staleChargeId = await insertCharge(staleLeaseId, "rent", utcDay(-10));
	});

	afterAll(async () => {
		if (leaseIds.length > 0) {
			const { error } = await service
				.from("notifications")
				.delete()
				.eq("notification_type", "rent_late")
				.in("entity_id", leaseIds);
			expect(error).toBeNull();
		}
		for (const id of leaseIds) {
			const { error } = await service.from("leases").delete().eq("id", id);
			expect(error).toBeNull();
		}
		if (tenantId) {
			const { error } = await service
				.from("tenants")
				.delete()
				.eq("id", tenantId);
			expect(error).toBeNull();
		}
		for (const id of unitIds) {
			const { error } = await service.from("units").delete().eq("id", id);
			expect(error).toBeNull();
		}
		if (propertyId) {
			const { error } = await service
				.from("properties")
				.delete()
				.eq("id", propertyId);
			expect(error).toBeNull();
		}
	});

	// -------------------------------------------------------------------------
	// Exactly once, through the per-lease seam
	// -------------------------------------------------------------------------

	it("the first run alerts the late charge; the second alerts nothing", async () => {
		expect(await queue(lateLeaseId)).toBe(1);
		expect(await queue(lateLeaseId)).toBe(0);
	});

	it("one alert row exists for the charge: notified, email pending", async () => {
		const { data, error } = await service
			.from("rent_late_alerts")
			.select(
				"charge_id, lease_id, owner_user_id, late_on, delivery_status, notified_at",
			)
			.eq("lease_id", lateLeaseId);
		expect(error).toBeNull();
		expect(data ?? []).toHaveLength(1);
		const alert = data![0]!;
		expect(alert.charge_id).toBe(lateChargeId);
		expect(alert.owner_user_id).toBe(ownerAId);
		expect(alert.late_on).toBe(utcDay(-2));
		expect(alert.delivery_status).toBe("pending");
		expect(alert.notified_at).not.toBeNull();
	});

	it("one rent_late notification exists for owner A, linking to the lease's ledger", async () => {
		const { data, error } = await service
			.from("notifications")
			.select(
				"user_id, notification_type, entity_type, entity_id, action_url, title",
			)
			.eq("notification_type", "rent_late")
			.eq("entity_id", lateLeaseId);
		expect(error).toBeNull();
		expect(data ?? []).toHaveLength(1);
		const notification = data![0]!;
		expect(notification.user_id).toBe(ownerAId);
		expect(notification.entity_type).toBe("lease");
		expect(notification.action_url).toBe(`/leases/${lateLeaseId}?tab=ledger`);
		expect(notification.title).toBe("Rent is late");
	});

	it("negative control: a late_fee line due the same day alerts nothing", async () => {
		lateFeeChargeId = await insertCharge(lateLeaseId, "late_fee", utcDay(-2));
		expect(await queue(lateLeaseId)).toBe(0);

		const { data, error } = await service
			.from("rent_late_alerts")
			.select("charge_id")
			.eq("charge_id", lateFeeChargeId);
		expect(error).toBeNull();
		expect(data ?? []).toHaveLength(0);
	});

	it("negative control: a rent line late outside the 1-to-3-day window alerts nothing", async () => {
		expect(await queue(staleLeaseId)).toBe(0);

		const { data, error } = await service
			.from("rent_late_alerts")
			.select("charge_id")
			.eq("lease_id", staleLeaseId);
		expect(error).toBeNull();
		expect(data ?? []).toHaveLength(0);
		expect(staleChargeId).toBeTruthy();

		const { data: notifications, error: notificationsErr } = await service
			.from("notifications")
			.select("id")
			.eq("notification_type", "rent_late")
			.eq("entity_id", staleLeaseId);
		expect(notificationsErr).toBeNull();
		expect(notifications ?? []).toHaveLength(0);
	});

	// -------------------------------------------------------------------------
	// Owner read-only on rent_late_alerts
	// -------------------------------------------------------------------------

	it("owner A reads their own alert row", async () => {
		const { data, error } = await clientA
			.from("rent_late_alerts")
			.select("charge_id, owner_user_id")
			.eq("charge_id", lateChargeId);
		expect(error).toBeNull();
		expect(data ?? []).toHaveLength(1);
		expect(data![0]!.owner_user_id).toBe(ownerAId);
	});

	it("owner A cannot insert an alert row", async () => {
		const { data, error } = await clientA
			.from("rent_late_alerts")
			.insert({
				charge_id: lateFeeChargeId,
				lease_id: lateLeaseId,
				owner_user_id: ownerAId,
				late_on: utcDay(-2),
			})
			.select("charge_id");
		// The INSERT grant is revoked and there is no INSERT policy.
		expect(error).not.toBeNull();
		expect(error?.code).toBe("42501");
		expect(data).toBeNull();
	});

	it("owner A cannot change or delete their alert row", async () => {
		const { data: updated, error: updateErr } = await clientA
			.from("rent_late_alerts")
			.update({ delivery_status: "sent" })
			.eq("charge_id", lateChargeId)
			.select("charge_id");
		// UPDATE and DELETE grants are revoked: refused for permission.
		expect(updateErr?.code).toBe("42501");
		expect(updated).toBeNull();

		const { data: deleted, error: deleteErr } = await clientA
			.from("rent_late_alerts")
			.delete()
			.eq("charge_id", lateChargeId)
			.select("charge_id");
		expect(deleteErr?.code).toBe("42501");
		expect(deleted).toBeNull();

		// The row is unchanged, read through the service role.
		const { data: row, error: rowErr } = await service
			.from("rent_late_alerts")
			.select("delivery_status")
			.eq("charge_id", lateChargeId)
			.single();
		expect(rowErr).toBeNull();
		expect(row?.delivery_status).toBe("pending");
	});

	it("owner B sees neither owner A's alert row nor the rent_late notification", async () => {
		const { data: alerts, error: alertsErr } = await clientB
			.from("rent_late_alerts")
			.select("charge_id")
			.eq("lease_id", lateLeaseId);
		expect(alertsErr).toBeNull();
		expect(alerts ?? []).toHaveLength(0);

		const { data: notifications, error: notificationsErr } = await clientB
			.from("notifications")
			.select("id")
			.eq("entity_id", lateLeaseId);
		expect(notificationsErr).toBeNull();
		expect(notifications ?? []).toHaveLength(0);

		// Positive control for the read above: owner A sees the notification.
		const { data: own, error: ownErr } = await clientA
			.from("notifications")
			.select("id")
			.eq("notification_type", "rent_late")
			.eq("entity_id", lateLeaseId);
		expect(ownErr).toBeNull();
		expect(own ?? []).toHaveLength(1);
	});

	// -------------------------------------------------------------------------
	// The queue and the claim are service_role only
	// -------------------------------------------------------------------------

	it("authenticated cannot execute queue_rent_late_alerts", async () => {
		const { data, error } = await clientA.rpc("queue_rent_late_alerts", {
			p_lease_id: lateLeaseId,
		});
		expect(error).not.toBeNull();
		expect(REVOKED_CODES).toContain(error?.code);
		expect(data).toBeNull();
	});

	it("authenticated cannot execute claim_rent_late_alerts", async () => {
		const { data, error } = await clientA.rpc("claim_rent_late_alerts", {
			p_limit: 1,
			p_charge_id: lateChargeId,
		});
		expect(error).not.toBeNull();
		expect(REVOKED_CODES).toContain(error?.code);
		expect(data).toBeNull();

		// Refused before the body: the alert is still pending, never claimed.
		const { data: row, error: rowErr } = await service
			.from("rent_late_alerts")
			.select("delivery_status, attempt_count")
			.eq("charge_id", lateChargeId)
			.single();
		expect(rowErr).toBeNull();
		expect(row?.delivery_status).toBe("pending");
		expect(row?.attempt_count).toBe(0);
	});
});
