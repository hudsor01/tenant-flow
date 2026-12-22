// In-process tests for send-maintenance-email: a fake SupabaseClient and a
// stubbed Resend fetch, so no network and no deploy.
//
// Run:
//   deno test --allow-all --no-check --node-modules-dir=none --no-lock \
//     --import-map=supabase/functions/deno.json \
//     supabase/functions/tests/send-maintenance-email-test.ts

import { assert, assertEquals, assertStringIncludes } from "jsr:@std/assert@1";
import { fakeSupabaseClient } from "./fake-supabase-client.ts";

Deno.env.set("DENO_TEST_NO_SERVE", "1");
Deno.env.set("SUPABASE_URL", "http://localhost");
Deno.env.set("SUPABASE_SERVICE_ROLE_KEY", "service-role-key");
Deno.env.set("NEXT_PUBLIC_APP_URL", "https://app.example.com/");
Deno.env.set("RESEND_API_KEY", "test-key");
Deno.env.set("REMINDERS_INVOKE_SECRET", "test-secret");

const { handleRequest } = await import("../send-maintenance-email/index.ts");

const ID = "11111111-1111-4111-8111-111111111111";
const CHANGE = {
	request_id: ID,
	event: "created",
	status: "open",
	changed_at: "2026-12-22T20:00:00.000Z",
};
const REQUEST = {
	id: ID,
	title: "Sink <script>x</script>",
	description: "<img src=x>",
	priority: "high",
	owner_user_id: "owner-1",
	units: {
		unit_number: "B",
		owner_user_id: "owner-1",
		properties: { name: "Elm & Oak", owner_user_id: "owner-1" },
	},
};

interface Scenario {
	request?: typeof REQUEST | null;
	requestError?: { message: string };
	settings?: Record<string, boolean> | null;
	settingsError?: { message: string };
	suppressed?: boolean;
	bounced?: boolean;
}

async function run(
	scenario: Scenario = {},
	body: unknown = CHANGE,
	auth = "Bearer test-secret",
) {
	const sends: Array<{ body: Record<string, unknown>; key: string | null }> = [];
	let clients = 0;
	const rows: Record<string, { data: unknown; error: unknown }> = {
		maintenance_requests: {
			data: scenario.request === undefined ? REQUEST : scenario.request,
			error: scenario.requestError ?? null,
		},
		users: { data: { id: "owner-1", email: "owner@example.com" }, error: null },
		email_suppressions: {
			data: scenario.bounced ? { email: "owner@example.com" } : null,
			error: null,
		},
		notification_settings: {
			data: scenario.settings ?? null,
			error: scenario.settingsError ?? null,
		},
	};
	const query = (table: string) => {
		const chain = {
			select: () => chain,
			eq: () => chain,
			maybeSingle: () => Promise.resolve(rows[table]),
		};
		return chain;
	};
	const client = fakeSupabaseClient({
		from: query,
		rpc: () =>
			Promise.resolve({ data: scenario.suppressed ?? false, error: null }),
	});
	const realFetch = globalThis.fetch;
	globalThis.fetch = (_url, init) => {
		sends.push({
			body: JSON.parse(String(init?.body)),
			key: new Headers(init?.headers).get("Idempotency-Key"),
		});
		return Promise.resolve(Response.json({ id: "email-1" }));
	};
	try {
		const res = await handleRequest(
			new Request("http://localhost/send-maintenance-email", {
				method: "POST",
				headers: { Authorization: auth },
				body: JSON.stringify(body),
			}),
			{
				createClient: () => {
					clients += 1;
					return client;
				},
			},
		);
		return { status: res.status, json: await res.json(), sends, clients };
	} finally {
		globalThis.fetch = realFetch;
	}
}

Deno.test("sends one escaped, branded email per change", async () => {
	const { status, json, sends } = await run();
	assertEquals([status, json], [200, { ok: true, sent: true }]);
	assertEquals(sends.length, 1);
	const { body, key } = sends[0];
	assertEquals(body.to, ["owner@example.com"]);
	assertEquals(key, `maintenance-${ID}-open-${Date.parse(CHANGE.changed_at)}`);
	const html = String(body.html);
	assertStringIncludes(html, "tenantflow-mark.png?v=2");
	assertStringIncludes(html, `https://app.example.com/maintenance/${ID}`);
	assertStringIncludes(html, "Elm &amp; Oak, Unit B");
	assert(!html.includes("<script>"));
	assert(!html.includes("<img src=x>"));
});

Deno.test("never names another owner's unit or property", async () => {
	const { units } = REQUEST;
	const foreignUnit = { ...units, owner_user_id: "owner-2" };
	const foreignProperty = {
		...units,
		properties: { ...units.properties, owner_user_id: "owner-2" },
	};
	for (const [place, units] of [
		["was added.", foreignUnit],
		["was added at Unit B.", foreignProperty],
	] as const) {
		const { sends } = await run({ request: { ...REQUEST, units } });
		const html = String(sends[0].body.html);
		assertStringIncludes(html, place);
		assert(!html.includes("Elm"));
	}
});

Deno.test("sends nothing for each opt-out and suppression", async () => {
	const on = { email: true, maintenance: true };
	for (const scenario of [
		{ settings: { ...on, email: false } },
		{ settings: { ...on, maintenance: false } },
		{ settingsError: { message: "down" } },
		{ suppressed: true },
		{ bounced: true },
		{ request: null },
	]) {
		const { json, sends } = await run(scenario);
		assertEquals(json, { ok: true, sent: false });
		assertEquals(sends.length, 0, JSON.stringify(scenario));
	}
	assertEquals((await run({ settings: on })).sends.length, 1);
});

Deno.test("refuses a wrong Bearer and a bad body before any client", async () => {
	const wrong = await run({}, CHANGE, "Bearer nope");
	assertEquals([wrong.status, wrong.clients, wrong.sends.length], [401, 0, 0]);
	const bad = await run({}, { ...CHANGE, status: "archived" });
	assertEquals([bad.status, bad.clients, bad.sends.length], [400, 0, 0]);
});

Deno.test("a failed read is a 500 with no email and no detail", async () => {
	const { status, json, sends } = await run({ requestError: { message: "secret detail" } });
	assertEquals([status, sends.length], [500, 0]);
	assert(!JSON.stringify(json).includes("secret detail"));
});
