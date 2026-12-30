// In-process tests for signup-email-status: did the confirmation email come back?
// Hand-rolled fakes: no network, no listener, no deploy. One function per file:
// validateEnv() caches its first call for the whole process.
//
// Run:
//   deno test --allow-all --no-check --node-modules-dir=none --no-lock \
//     --import-map=supabase/functions/deno.json \
//     supabase/functions/tests/signup-email-status-test.ts

import { assertEquals } from "jsr:@std/assert@1";
import { fakeSupabaseClient } from "./fake-supabase-client.ts";

Deno.env.set("DENO_TEST_NO_SERVE", "1");
Deno.env.set("SUPABASE_URL", "http://localhost");
Deno.env.set("SUPABASE_SERVICE_ROLE_KEY", "service-role-key");
Deno.env.set("NEXT_PUBLIC_APP_URL", "https://app.tenantflow.app");

const status = await import("../signup-email-status/index.ts");

const ID = "11111111-1111-4111-8111-111111111111";

function ask(body: string, bounced: unknown, error: { message: string } | null = null) {
	const asked: unknown[] = [];
	const client = fakeSupabaseClient({
		from: () => {
			throw new Error("reads no table");
		},
		rpc: async (name: string, args: unknown) => {
			asked.push([name, args]);
			return { data: bounced, error };
		},
	});
	const res = status.handleRequest(
		new Request("http://localhost", { method: "POST", body }),
		{ createClient: () => client, limit: async () => null },
	);
	return { res, asked };
}

Deno.test("signup-email-status answers with one boolean about the account id", async () => {
	for (const bounced of [true, false]) {
		const { res, asked } = ask(JSON.stringify({ user_id: ID }), bounced);
		const r = await res;
		assertEquals([r.status, await r.json()], [200, { bounced }]);
		assertEquals(asked, [["signup_email_bounced", { p_user_id: ID }]]);
	}
});

Deno.test("signup-email-status refuses anything but an id, before any read", async () => {
	for (const body of ["", "null", "{}", '{"user_id":"a@b.com"}', `{"user_id":"${ID}x"}`, "x".repeat(300)]) {
		const { res, asked } = ask(body, true);
		assertEquals([(await res).status, asked], [400, []]);
	}
});

Deno.test("signup-email-status is limited first, and hides a database error", async () => {
	const limited = await status.handleRequest(
		new Request("http://localhost", { method: "POST", body: "{}" }),
		{ limit: async () => new Response(null, { status: 429 }) },
	);
	assertEquals(limited.status, 429);
	const failed = await ask(JSON.stringify({ user_id: ID }), null, { message: "secret detail" }).res;
	assertEquals([failed.status, await failed.json()], [500, { error: "An error occurred" }]);
});
