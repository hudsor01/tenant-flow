/**
 * GDPR account deletion: request/cancel on synthetic owner A, the
 * service_role-only lock on anonymize_deleted_user, and (Phase 66.4, C-2) the
 * cascade stopping a departing owner's recurring expenses.
 *
 * WHY THE RECURRENCE CASE USES A DISPOSABLE OWNER. This file never anonymizes
 * owner A: anonymization rewrites the email and status and deletes the
 * preferences, irreversibly, which would break every other suite that signs
 * in as A. The closest existing fixture is R12 in
 * rental-applications-retention.test.ts: a disposable owner minted through
 * Auth (so it can hold a property), anonymized with the service role, then
 * destroyed. The recurrence case follows it, creating its rule through
 * create_expense_recurrence as that owner before the cascade runs.
 *
 * RUNS AGAINST PRODUCTION. The recurrence case needs migration
 * `_expense_recurrences` (66.4 M2) applied and a service-role key; everything
 * it creates is deleted in afterAll, on the failure path too.
 */

import { randomUUID } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { formatLocalYmd } from "#lib/formatters/date";
import { createTestClient, getTestCredentials } from "../setup/supabase-client";

const SUPABASE_URL = process.env["NEXT_PUBLIC_SUPABASE_URL"];
const SUPABASE_PUBLISHABLE_KEY =
	process.env["NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY"];
const SERVICE_ROLE_KEY =
	process.env["SUPABASE_SERVICE_ROLE_KEY"] ??
	process.env["SUPABASE_SECRET_KEY"];

const cascadeSkipReason = !SUPABASE_URL
	? "NEXT_PUBLIC_SUPABASE_URL not set"
	: !SUPABASE_PUBLISHABLE_KEY
		? "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY not set"
		: !SERVICE_ROLE_KEY
			? "SUPABASE_SERVICE_ROLE_KEY / SUPABASE_SECRET_KEY not set"
			: null;

describe("GDPR Anonymization — account deletion cascade", () => {
	let clientA: SupabaseClient;
	let ownerAId: string;

	beforeAll(async () => {
		const { ownerA } = getTestCredentials();
		clientA = await createTestClient(ownerA.email, ownerA.password);

		const {
			data: { user },
		} = await clientA.auth.getUser();
		ownerAId = user!.id;
	});

	afterAll(async () => {
		// Safety restore: ensure deletion_requested_at is null for ownerA
		// Use cancel_account_deletion RPC (SECURITY DEFINER, works regardless of RLS)
		await clientA.rpc("cancel_account_deletion");
	});

	// DB-04: GDPR anonymization cascade

	it("request_account_deletion sets deletion_requested_at on caller", async () => {
		// Request deletion
		const { error: reqError } = await clientA.rpc("request_account_deletion");
		expect(reqError).toBeNull();

		// Verify deletion_requested_at was set
		const { data, error: queryError } = await clientA
			.from("users")
			.select("deletion_requested_at")
			.eq("id", ownerAId)
			.single();

		expect(queryError).toBeNull();
		expect(data).not.toBeNull();
		expect(data!.deletion_requested_at).not.toBeNull();

		// Restore state immediately
		await clientA.rpc("cancel_account_deletion");
	});

	it("cancel_account_deletion clears deletion_requested_at", async () => {
		// First request deletion so there is something to cancel
		const { error: reqError } = await clientA.rpc("request_account_deletion");
		expect(reqError).toBeNull();

		// Verify it was set
		const { data: setBefore } = await clientA
			.from("users")
			.select("deletion_requested_at")
			.eq("id", ownerAId)
			.single();
		expect(setBefore!.deletion_requested_at).not.toBeNull();

		// Cancel deletion
		const { error: cancelError } = await clientA.rpc("cancel_account_deletion");
		expect(cancelError).toBeNull();

		// Verify deletion_requested_at is now null
		const { data: cleared } = await clientA
			.from("users")
			.select("deletion_requested_at")
			.eq("id", ownerAId)
			.single();
		expect(cleared).not.toBeNull();
		expect(cleared!.deletion_requested_at).toBeNull();
	});

	it("anonymize_deleted_user is service_role-only (rejects authenticated callers)", async () => {
		// Authenticated owners must NEVER be able to trigger anonymization directly —
		// the cron job runs as service_role. Any path from authenticated → anonymize
		// is a GDPR/privacy escalation.
		const fakeUserId = "00000000-0000-0000-0000-000000000000";
		const { error } = await clientA.rpc("anonymize_deleted_user", {
			p_user_id: fakeUserId,
		});

		expect(error).not.toBeNull();
		expect(error!.message).toContain("permission denied");

		const { error: colError } = await clientA
			.from("users")
			.select("deletion_requested_at")
			.eq("id", ownerAId)
			.single();
		expect(colError).toBeNull();
	});

	// 66.4 C-2: anonymize_deleted_user sets the departing owner's rules to
	// active = false, so the daily generator stops writing for them.
	describe.skipIf(cascadeSkipReason)(
		"anonymize_deleted_user stops the departing owner's recurring expenses",
		() => {
			let service: SupabaseClient;
			let disposableUserId: string | undefined;

			beforeAll(() => {
				service = createClient(SUPABASE_URL!, SERVICE_ROLE_KEY!, {
					auth: { persistSession: false, autoRefreshToken: false },
				});
			});

			afterAll(async () => {
				if (!disposableUserId) return;
				const id = disposableUserId;
				await service.from("expenses").delete().eq("owner_user_id", id);
				await service
					.from("expense_recurrences")
					.delete()
					.eq("owner_user_id", id);
				await service.from("properties").delete().eq("owner_user_id", id);
				// Seeded by the user-insert trigger; they hold an FK to the user row.
				await service
					.from("document_categories")
					.delete()
					.eq("owner_user_id", id);
				await service.from("users").delete().eq("id", id);
				await service.auth.admin.deleteUser(id);
				disposableUserId = undefined;

				const { count } = await service
					.from("users")
					.select("id", { count: "exact", head: true })
					.eq("id", id);
				expect(count ?? 0).toBe(0);
			}, 60_000);

			it("a rule created through create_expense_recurrence ends inactive", async () => {
				// A password with one character of each class the Auth policy
				// requires; the UUID keeps the entropy (see R12).
				const email = `gdpr-anonymize-${Date.now()}@example.com`;
				const password = `Aa1!${randomUUID()}`;
				const created = await service.auth.admin.createUser({
					email,
					password,
					email_confirm: true,
				});
				expect(created.error).toBeNull();
				expect(created.data.user).toBeTruthy();
				disposableUserId = created.data.user!.id;
				const userId = disposableUserId;

				// The new owner is on its signup trial, so it may write.
				const { data: userRow } = await service
					.from("users")
					.select("subscription_status")
					.eq("id", userId)
					.single();
				expect(["trialing", "active"]).toContain(userRow?.subscription_status);

				const { data: property, error: propertyError } = await service
					.from("properties")
					.insert({
						owner_user_id: userId,
						name: "GDPR anonymize recurrence property",
						address_line1: "3 Test St",
						city: "Testville",
						state: "TX",
						postal_code: "75001",
						property_type: "single_family",
					})
					.select("id")
					.single();
				expect(propertyError).toBeNull();
				expect(property?.id).toBeTruthy();

				// The rule goes through the owner RPC, the only insert path (C-8).
				// A first date next month adds no catch-up rows.
				const owner = createClient(SUPABASE_URL!, SUPABASE_PUBLISHABLE_KEY!, {
					auth: { persistSession: false, autoRefreshToken: false },
				});
				const { error: signInError } = await owner.auth.signInWithPassword({
					email,
					password,
				});
				expect(signInError).toBeNull();

				// Phase 69.1: a new account saves the versions it accepted once,
				// and another owner sees none of them.
				const versions = { p_terms: "2026-12-28", p_privacy: "2026-12-28" };
				const first = await owner.rpc("claim_legal_acceptance", versions);
				expect(first).toMatchObject({ data: true, error: null });
				const again = await owner.rpc("claim_legal_acceptance", versions);
				expect(again).toMatchObject({ data: false, error: null });
				const mine = await owner
					.from("legal_acceptances")
					.select("method, terms_version")
					.limit(10);
				expect(mine.data).toEqual([
					{ method: "email", terms_version: "2026-12-28" },
				]);
				const theirs = await clientA
					.from("legal_acceptances")
					.select("id")
					.eq("owner_user_id", userId)
					.limit(10);
				expect(theirs).toMatchObject({ data: [], error: null });
				const forged = await owner
					.from("legal_acceptances")
					.delete()
					.eq("owner_user_id", userId);
				expect(forged.error?.code).toBe("42501");
				const now = new Date();
				const { data: ruleId, error: ruleError } = await owner.rpc(
					"create_expense_recurrence",
					{
						p_property_id: property!.id,
						p_unit_id: null,
						p_category: "utilities",
						p_vendor_name: "GDPR anonymize utility",
						p_amount: 75,
						p_description: null,
						p_frequency: "monthly",
						p_start_date: formatLocalYmd(
							new Date(now.getFullYear(), now.getMonth() + 1, 1),
						),
						p_end_date: null,
						p_today: formatLocalYmd(now),
					},
				);
				expect(ruleError).toBeNull();
				expect(typeof ruleId).toBe("string");

				// Positive control: the rule is active BEFORE the cascade, so the
				// false afterwards is the cascade's doing.
				const { data: before } = await service
					.from("expense_recurrences")
					.select("active")
					.eq("id", ruleId)
					.single();
				expect(before?.active).toBe(true);

				const { error } = await service.rpc("anonymize_deleted_user", {
					p_user_id: userId,
				});
				expect(error).toBeNull();

				const { data: rules } = await service
					.from("expense_recurrences")
					.select("id, active")
					.eq("owner_user_id", userId)
					.limit(10);
				expect(rules ?? []).toHaveLength(1);
				expect(rules![0]!.active).toBe(false);

				// And the cascade's existing work still happened.
				const { data: redacted } = await service
					.from("users")
					.select("email, status")
					.eq("id", userId)
					.single();
				expect(redacted?.email).toBe(`[deleted-${userId}]`);
				expect(redacted?.status).toBe("inactive");

				// Phase 69.1: the sign-in is gone, and its session with it.
				const { data: gone } = await service.auth.admin.getUserById(userId);
				expect(gone.user).toBeNull();
				const { data: session } = await owner.auth.getUser();
				expect(session.user).toBeNull();
			}, 60_000);
		},
	);
});
