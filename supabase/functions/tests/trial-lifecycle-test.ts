// In-process tests for trial-lifecycle's reminder to confirm, and the welcome that waits for it.
// Hand-rolled fakes: no network, no listener, no deploy. One function per file:
// validateEnv() caches its first call for the whole process.
//
// Run:
//   deno test --allow-all --no-check --node-modules-dir=none --no-lock \
//     --import-map=supabase/functions/deno.json \
//     supabase/functions/tests/trial-lifecycle-test.ts

import { assertEquals } from "jsr:@std/assert@1";
import { fakeSupabaseClient } from "./fake-supabase-client.ts";

Deno.env.set("DENO_TEST_NO_SERVE", "1");
Deno.env.set("SUPABASE_URL", "http://localhost");
Deno.env.set("SUPABASE_SERVICE_ROLE_KEY", "service-role-key");
Deno.env.set("NEXT_PUBLIC_APP_URL", "https://app.tenantflow.app");
Deno.env.set("RESEND_API_KEY", "test-key");
Deno.env.set("TRIAL_LIFECYCLE_INVOKE_SECRET", "trial-secret");

const trial = await import("../trial-lifecycle/index.ts");

const ID = "11111111-1111-4111-8111-111111111111";
const HOUR = 3_600_000;
const NOW = Date.UTC(2026, 11, 31, 18);

interface Case {
	hoursIn: number;
	confirmedHoursAgo?: number;
	bounced?: boolean;
	resendFails?: boolean;
	confirmError?: boolean;
	status?: string;
	sent?: { kind: string; hoursAgo: number }[];
}

/** One owner through one run; what was claimed, released, resent and emailed. */
async function run(c: Case) {
	const claims: string[] = [];
	const released: number[] = [];
	const resent: unknown[] = [];
	const emailed: string[] = [];
	const at = (h: number) => new Date(NOW - h * HOUR).toISOString();
	const owner = {
		id: ID,
		email: "sam@realdomain.com",
		first_name: null,
		subscription_status: c.status ?? "trialing",
		subscription_id: null,
		trial_ends_at: at(c.hoursIn - 14 * 24),
		created_at: at(c.hoursIn),
	};
	const rows: Record<string, unknown> = {
		users: [owner],
		trial_lifecycle_emails: (c.sent ?? []).map((s) => ({
			owner_user_id: ID,
			kind: s.kind,
			created_at: at(s.hoursAgo),
		})),
	};
	const from = (table: string) => {
		let key = "";
		let op = "read";
		const b: Record<string, unknown> = {};
		for (const m of ["select", "is", "in", "gte", "neq", "order", "limit", "update"]) b[m] = () => b;
		b.eq = (_col: string, value: string) => {
			key = value;
			if (op === "delete") released.push(1);
			return b;
		};
		b.insert = (row: { kind: string }) => {
			claims.push(row.kind);
			op = "insert";
			return b;
		};
		b.delete = () => {
			op = "delete";
			return b;
		};
		b.maybeSingle = async () => {
			if (op === "insert") return { data: { id: "claim" }, error: null };
			if (key === "trial_lifecycle.enabled") return { data: { value: "true" }, error: null };
			if (key === "trial_lifecycle.launch_at") return { data: { value: at(900) }, error: null };
			return { data: null, error: null };
		};
		b.then = (done: (v: unknown) => unknown) => Promise.resolve({ data: rows[table] ?? [], error: null }).then(done);
		return b;
	};
	const client = fakeSupabaseClient({
		from,
		rpc: async (name: string) =>
			name === "owner_email_confirmations"
				? c.confirmError
					? { data: null, error: { message: "down" } }
					: {
							data: [{
								owner_user_id: ID,
								confirmed_at: c.confirmedHoursAgo === undefined ? null : at(c.confirmedHoursAgo),
								bounced: c.bounced ?? false,
							}],
							error: null,
						}
				: { data: false, error: null },
		auth: {
			resend: async (args: unknown) => {
				resent.push(args);
				return { error: c.resendFails ? { message: "rate limited" } : null };
			},
		},
	});
	const res = await trial.handleRequest(
		new Request("http://localhost", { method: "POST", headers: { Authorization: "Bearer trial-secret" } }),
		{
			createClient: () => client,
			now: () => NOW,
			send: async (p) => {
				emailed.push(p.subject);
				return { success: true, id: "re_1" };
			},
		},
	);
	return { status: res.status, claims, released: released.length, resent, emailed };
}

Deno.test("an unconfirmed owner gets no welcome, then one fresh confirmation link", async () => {
	assertEquals(await run({ hoursIn: 1 }), { status: 200, claims: [], released: 0, resent: [], emailed: [] });
	assertEquals(await run({ hoursIn: 21 }), {
		status: 200,
		claims: ["confirm_email"],
		released: 0,
		resent: [{ type: "signup", email: "sam@realdomain.com" }],
		emailed: [],
	});
	const again = await run({ hoursIn: 30, sent: [{ kind: "confirm_email", hoursAgo: 9 }] });
	assertEquals([again.claims, again.resent], [[], []]);
});

Deno.test("no reminder goes to an address that bounced, and a failed one is retried", async () => {
	assertEquals((await run({ hoursIn: 21, bounced: true })).claims, []);
	const failed = await run({ hoursIn: 21, resendFails: true });
	assertEquals([failed.claims, failed.released], [["confirm_email"], 1]);
});

Deno.test("the welcome follows the confirmation, straight after a reminder too", async () => {
	const welcome = "Welcome to TenantFlow: start with your first property";
	assertEquals((await run({ hoursIn: 1, confirmedHoursAgo: 0.5 })).emailed, [welcome]);
	assertEquals(
		(await run({ hoursIn: 22, confirmedHoursAgo: 0.5, sent: [{ kind: "confirm_email", hoursAgo: 1 }] })).emailed,
		[welcome],
	);
});

Deno.test("nothing is sent when who has confirmed cannot be read", async () => {
	const r = await run({ hoursIn: 21, confirmError: true });
	assertEquals([r.status, r.claims, r.emailed], [500, [], []]);
});

Deno.test("a trial that ended on Free is told so; one that ended without is asked for a plan", async () => {
	const ended = { hoursIn: 14 * 24 + 12, confirmedHoursAgo: 300 };
	assertEquals((await run({ ...ended, status: "free" })).emailed, ["Your TenantFlow account is now on the Free plan"]);
	assertEquals((await run({ ...ended, status: "expired" })).emailed, ["Your TenantFlow trial has ended"]);
	// Not until the nightly job has decided which.
	assertEquals((await run(ended)).claims, []);
});
