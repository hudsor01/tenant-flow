// In-process tests for send-owner-digest against a fake client. No network.
//
// Run: DENO_TEST_NO_SERVE=1 deno test --allow-all --no-check \
//   --import-map=supabase/functions/deno.json \
//   supabase/functions/tests/send-owner-digest-test.ts

import { assertEquals, assertStringIncludes } from "jsr:@std/assert@1";
import { fakeSupabaseClient } from "./fake-supabase-client.ts";

Deno.env.set("DENO_TEST_NO_SERVE", "1");
Deno.env.set("SUPABASE_URL", "https://example.supabase.co");
Deno.env.set("SUPABASE_SECRET_KEY", "test-db-key");
Deno.env.set("NEXT_PUBLIC_APP_URL", "https://tenantflow.app");
Deno.env.set("RESEND_API_KEY", "test-key");
Deno.env.set("OWNER_DIGEST_INVOKE_SECRET", "right");
const { handleRequest } = await import("../send-owner-digest/index.ts");

const OWNER = "11111111-2222-4333-8444-555555555555";
const claim = (id: string, email = `${id}@owner.com`) => ({
	id,
	owner_user_id: OWNER,
	email,
	first_name: "Sam <b>",
	month: "2026-12-01",
});
const DIGEST = {
	today: "2027-01-01",
	units: 2,
	occupied: 1,
	tracked_leases: 1,
	untracked_leases: 0,
	rent_due: 900,
	rent_received: 900,
	still_owed: 0,
	leases_ending: 1,
	open_maintenance: 0,
	urgent_maintenance: 0,
	next_leases: [{ property: "Oak <i>", unit: "1", end_date: "2027-01-31" }],
};

interface Setup {
	auth?: string;
	body?: string;
	enabled?: string;
	claims?: ReturnType<typeof claim>[];
	digest?: unknown;
	settings?: Record<string, boolean> | null;
	settingsError?: { message: string };
	result?: { success: boolean; retryable?: boolean };
	clock?: () => number;
}

async function call(setup: Setup = {}) {
	const sends: Record<string, unknown>[] = [];
	const stamps: Record<string, unknown>[] = [];
	const claimArgs: Record<string, unknown>[] = [];
	const queue = [...(setup.claims ?? [claim("a")])];
	const client = fakeSupabaseClient({
		from: (table: string) => {
			const filters: Record<string, unknown> = {};
			let payload: Record<string, unknown> | null = null;
			const b: Record<string, unknown> = {
				select: () => b,
				eq: (column: string, value: unknown) => {
					filters[column] = value;
					return b;
				},
				update: (value: Record<string, unknown>) => {
					payload = value;
					return b;
				},
				maybeSingle: async () => {
					if (table === "app_config") {
						return { data: { value: setup.enabled ?? "true" }, error: null };
					}
					if (table === "notification_settings") {
						return {
							data: setup.settings ?? null,
							error: setup.settingsError ?? null,
						};
					}
					return { data: null, error: null };
				},
				then: (resolve: (value: unknown) => void) => {
					if (payload) {
						stamps.push({
							id: filters["id"],
							only: filters["status"],
							status: payload["status"],
							message: payload["resend_message_id"],
						});
					}
					resolve({ data: null, error: null });
				},
			};
			return b;
		},
		rpc: async (name: string, args: Record<string, unknown>) => {
			if (name === "claim_owner_digests") {
				claimArgs.push(args);
				return { data: queue.splice(0, Number(args["p_limit"])), error: null };
			}
			if (name === "owner_digest") {
				return { data: "digest" in setup ? setup.digest : DIGEST, error: null };
			}
			return { data: false, error: null };
		},
	});
	const res = await handleRequest(
		new Request("https://x.test", {
			method: "POST",
			headers: { Authorization: setup.auth ?? "Bearer right" },
			...(setup.body === undefined ? {} : { body: setup.body }),
		}),
		{
			createClient: () => client,
			wait: async () => {},
			...(setup.clock ? { now: setup.clock } : {}),
			send: async (params: Record<string, unknown>) => {
				sends.push(params);
				return setup.result ?? { success: true, id: "resend-1" };
			},
			// deno-lint-ignore no-explicit-any
		} as any,
	);
	return { status: res.status, body: await res.json(), sends, stamps, claimArgs };
}

Deno.test("a wrong or missing secret claims nothing", async () => {
	for (const auth of ["Bearer wrong", "Bearer ", "right"]) {
		const r = await call({ auth });
		assertEquals([r.status, r.claimArgs.length], [401, 0]);
	}
});

Deno.test("switched off, it claims and sends nothing", async () => {
	const r = await call({ enabled: "false" });
	assertEquals([r.body.skipped, r.claimArgs.length, r.sends.length], ["disabled", 0, 0]);
});

Deno.test("one named owner can be sent while it is off, and only that owner", async () => {
	const r = await call({ enabled: "false", body: JSON.stringify({ owner_id: OWNER }) });
	assertEquals(r.claimArgs, [{ p_limit: 25, p_owner_id: OWNER }]);
	assertEquals(r.body.sent, 1);
});

Deno.test("a mistyped request is refused, never a run for everyone", async () => {
	for (const body of ['{"owner":"x"}', '{"owner_id":"x"}', "[]", "nope"]) {
		const r = await call({ body });
		assertEquals([r.status, r.claimArgs.length], [400, 0], body);
	}
});

Deno.test("sends the summary once, escaped, and records it", async () => {
	const r = await call();
	assertEquals(r.sends.length, 1);
	const sent = r.sends[0] ?? {};
	assertEquals(sent["to"], ["a@owner.com"]);
	assertEquals(sent["idempotencyKey"], "owner-digest-a");
	assertEquals(sent["subject"], "Your rentals in December 2026");
	const html = String(sent["html"]);
	assertStringIncludes(html, "Hi Sam &lt;b&gt;");
	assertStringIncludes(html, "Oak &lt;i&gt;, unit 1");
	assertStringIncludes(html, "https://tenantflow.app/settings?tab=notifications");
	assertStringIncludes(html, "Lewisville, TX");
	assertEquals(r.stamps, [
		{ id: "a", only: "claimed", status: "sent", message: "resend-1" },
	]);
});

Deno.test("an owner who turned it off, or email off, gets none", async () => {
	for (const settings of [{ email: true, monthly_summary: false }, { email: false }]) {
		const r = await call({ settings });
		assertEquals([r.sends.length, r.stamps[0]?.["status"]], [0, "skipped"]);
	}
});

Deno.test("a check that fails sends nothing and leaves the row for later", async () => {
	const r = await call({ settingsError: { message: "down" } });
	assertEquals([r.sends.length, r.stamps.length, r.body.later], [0, 0, 1]);
});

Deno.test("a refused send ends; one that may work later stays claimed", async () => {
	const refused = await call({ result: { success: false, retryable: false } });
	assertEquals(refused.stamps[0]?.["status"], "failed");
	const later = await call({ result: { success: false, retryable: true } });
	assertEquals([later.stamps.length, later.body.later], [0, 1]);
});

Deno.test("figures it cannot read stop that owner only", async () => {
	const r = await call({ digest: { units: 2 }, claims: [claim("a"), claim("b")] });
	assertEquals([r.status, r.sends.length, r.body.later], [200, 0, 2]);
});

Deno.test("goes on past a full batch, and stops when time is up", async () => {
	const many = Array.from({ length: 30 }, (_, i) => claim(`o${i}`));
	assertEquals((await call({ claims: many })).body.sent, 30);
	let time = 0;
	const r = await call({ claims: many, clock: () => (time += 10_000) });
	assertEquals([r.sends.length < 10, r.claimArgs.length], [true, 1]);
});

Deno.test("test addresses are never emailed", async () => {
	const r = await call({ claims: [claim("a", "e2e@tenantflow.app")] });
	assertEquals([r.sends.length, r.stamps[0]?.["status"]], [0, "skipped"]);
});
