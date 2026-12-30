import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { createTestClient, getTestCredentials } from "../setup/supabase-client";

const SUPABASE_URL = process.env["NEXT_PUBLIC_SUPABASE_URL"];
const SERVICE_ROLE_KEY =
	process.env["SUPABASE_SERVICE_ROLE_KEY"] ??
	process.env["SUPABASE_SECRET_KEY"];

if (!SUPABASE_URL || !SERVICE_ROLE_KEY) {
	throw new Error(
		"Missing required env vars: NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SECRET_KEY",
	);
}
const service = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
	auth: { persistSession: false, autoRefreshToken: false },
});

describe("Error monitoring RPCs — access control", () => {
	let clientA: SupabaseClient;

	beforeAll(async () => {
		const { ownerA } = getTestCredentials();
		clientA = await createTestClient(ownerA.email, ownerA.password);
	});

	it("rejects get_error_summary for non-admin user", async () => {
		const { error } = await clientA.rpc("get_error_summary", {
			hours_back: 24,
		});

		expect(error).not.toBeNull();
		expect(error!.message).toMatch(/access denied|admin only/i);
	});

	it("rejects get_common_errors for non-admin user", async () => {
		const { error } = await clientA.rpc("get_common_errors", {
			hours_back: 24,
			limit_count: 10,
		});

		expect(error).not.toBeNull();
		expect(error!.message).toMatch(/access denied|admin only/i);
	});

	it("rejects get_error_prone_users for non-admin user", async () => {
		const { error } = await clientA.rpc("get_error_prone_users", {
			hours_back: 24,
			min_errors: 1,
		});

		expect(error).not.toBeNull();
		expect(error!.message).toMatch(/access denied|admin only/i);
	});

	// Issue #1158: the scheduled jobs' report codes are written by the system
	// alone (no user); an owner's call with one is refused before any row.
	it("refuses the scheduled jobs' own error codes", async () => {
		for (const code of [
			"CRON_FAILURE",
			"STORAGE_CLEANUP_STALLED",
			"RECURRING_EXPENSE_FAILURE",
		]) {
			const { data, error } = await clientA.rpc("log_user_error", {
				p_error_type: "application",
				p_error_code: code,
				p_error_message: "reserved code probe",
			});
			expect(data, code).toBeNull();
			expect(error?.code, code).toBe("22023");
		}
	});

	it("rate-limits log_user_error after 10 calls in 1 minute", async () => {
		let rateLimitHit = false;
		const written: string[] = [];

		// Attempt 20 rapid-fire error logs
		for (let i = 0; i < 20; i++) {
			const { data, error } = await clientA.rpc("log_user_error", {
				p_error_type: "application",
				p_error_message: `Rate limit test error ${i}`,
				p_context: { test: "rate-limit" },
			});

			if (typeof data === "string") written.push(data);
			if (error && /rate limit/i.test(error.message)) {
				rateLimitHit = true;
				break;
			}
		}

		// Owners cannot delete logged errors, so the service role removes this
		// run's rows; until 2026-12-30 each run left ten in the error log.
		const { count, error: cleanupError } = await service
			.from("user_errors")
			.delete({ count: "exact" })
			.in("id", written);
		expect(cleanupError).toBeNull();
		expect(count).toBe(written.length);

		expect(rateLimitHit).toBe(true);
	});
});
