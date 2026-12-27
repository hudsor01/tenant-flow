// In-process tests for supabase/functions/send-tenant-email/index.ts: a fake
// SupabaseClient that applies the filters it is given, and a stubbed fetch for
// Resend and the limiter. No network, no deploy, no email.
//
// Run (on a machine whose repo root has a bun node_modules):
//   deno test --allow-all --no-check --node-modules-dir=none --no-lock \
//     --import-map=supabase/functions/deno.json \
//     supabase/functions/tests/send-tenant-email-test.ts

import { assert, assertEquals, assertStringIncludes } from "jsr:@std/assert@1";
import { fakeSupabaseClient } from "./fake-supabase-client.ts";

Deno.env.set("DENO_TEST_NO_SERVE", "1");
Deno.env.set("SUPABASE_URL", "http://localhost");
Deno.env.set("SUPABASE_SERVICE_ROLE_KEY", "service-role-key");
Deno.env.set("NEXT_PUBLIC_APP_URL", "https://app.tenantflow.app");
Deno.env.set("RESEND_API_KEY", "test-key");

const { handleRequest } = await import("../send-tenant-email/index.ts");

const OWNER = "0a0a0a0a-0a0a-4a0a-8a0a-0a0a0a0a0a0a";
const OTHER = "0b0b0b0b-0b0b-4b0b-8b0b-0b0b0b0b0b0b";
const TENANT = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const MESSAGE = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";

type Row = Record<string, unknown>;

interface World {
	signedIn?: boolean;
	tenant?: Row;
	owner?: Row;
	suppressed?: boolean;
	bounced?: boolean;
	lookupFails?: boolean;
	/** Rows already in the log. */
	log?: Row[];
	resendStatus?: number;
	limiterDenies?: boolean;
}

async function run(world: World, body: Row = {}) {
	const tables: Record<string, Row[]> = {
		tenants: [
			{
				id: TENANT,
				owner_user_id: OWNER,
				status: "active",
				email: "Ada@example.com",
				...world.tenant,
			},
		],
		users: [
			{
				id: OWNER,
				full_name: "Olivia Owner",
				email: "olivia@example.com",
				subscription_status: "active",
				subscription_plan: "growth",
				...world.owner,
			},
		],
		email_suppressions: world.bounced ? [{ email: "ada@example.com" }] : [],
		tenant_communications: [...(world.log ?? [])],
		gate_events: [],
	};
	const from = (table: string) => {
		const rows = tables[table] ?? [];
		const filters: Array<(row: Row) => boolean> = [];
		let change: Row | null = null;
		const found = () => rows.filter((row) => filters.every((f) => f(row)));
		const finish = () => {
			if (change) for (const row of found()) Object.assign(row, change);
			return { data: found(), error: null };
		};
		const one = async () => {
			if (table === "email_suppressions" && world.lookupFails) {
				return { data: null, error: { code: "500", message: "ada@example.com" } };
			}
			return { data: found()[0] ?? null, error: null };
		};
		const b: Record<string, unknown> = {
			select: () => b,
			eq: (c: string, v: unknown) => (filters.push((r) => r[c] === v), b),
			neq: (c: string, v: unknown) => (filters.push((r) => r[c] !== v), b),
			update: (values: Row) => ((change = values), b),
			insert: async (row: Row) => {
				if (rows.some((existing) => existing.id && existing.id === row.id)) {
					return { data: null, error: { code: "23505", message: "dup" } };
				}
				rows.push({ ...row });
				return { data: null, error: null };
			},
			maybeSingle: one,
			single: one,
			then: (resolve: (v: unknown) => void) => resolve(finish()),
		};
		return b;
	};
	const client = fakeSupabaseClient({
		auth: {
			getUser: async () =>
				world.signedIn === false
					? { data: { user: null }, error: { message: "bad" } }
					: { data: { user: { id: OWNER } }, error: null },
		},
		from,
		rpc: async () => ({ data: world.suppressed === true, error: null }),
	});

	const emails: Array<{ body: Row; key: string | null }> = [];
	const limiter: Row[] = [];
	const logged: string[] = [];
	const previous = globalThis.fetch;
	const consoles = { error: console.error, log: console.log, warn: console.warn };
	for (const level of ["error", "log", "warn"] as const) {
		console[level] = (...args: unknown[]) => {
			logged.push(args.map((a) => (a instanceof Error ? a.message : JSON.stringify(a))).join(" "));
		};
	}
	globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
		const url = input instanceof Request ? input.url : String(input);
		const sent: Row = JSON.parse(typeof init?.body === "string" ? init.body : "{}");
		if (url.includes("check_rate_limit")) {
			limiter.push(sent);
			return Response.json({
				allowed: !world.limiterDenies,
				limit_value: 50,
				remaining: 1,
				reset_at_ms: Date.now() + 1000,
			});
		}
		// The row must exist before anything leaves.
		assertEquals(tables.tenant_communications.at(-1)?.email_status, "pending");
		emails.push({ body: sent, key: new Headers(init?.headers).get("Idempotency-Key") });
		return Response.json({ id: "resend-1" }, { status: world.resendStatus ?? 200 });
	}) as typeof fetch;
	try {
		const res = await handleRequest(
			new Request("https://app.tenantflow.app/functions/v1/send-tenant-email", {
				method: "POST",
				headers: { "Content-Type": "application/json", Authorization: "Bearer jwt" },
				body: JSON.stringify({
					messageId: MESSAGE,
					tenantId: TENANT,
					subject: "Water shut off",
					message: "Hi Ada,\n\nThe water is off Friday.\nSorry!",
					...body,
				}),
			}),
			{ createClient: () => client },
		);
		const json: Row = await res.json();
		return { status: res.status, json, emails, limiter, logged, log: tables.tenant_communications };
	} finally {
		globalThis.fetch = previous;
		Object.assign(console, consoles);
	}
}

Deno.test("sends once, replies to the owner, and records it", async () => {
	const r = await run({});
	assertEquals(r.status, 200);
	assertEquals(r.emails.length, 1);
	const { body, key } = r.emails[0];
	assertEquals(body.to, ["Ada@example.com"]);
	assertEquals(body.reply_to, "olivia@example.com");
	assertEquals(body.subject, "Water shut off");
	assertEquals(key, `tenant-email-${MESSAGE}`);
	assertStringIncludes(String(body.html), "The water is off Friday.<br>Sorry!");
	assertEquals(body.from, '"Olivia Owner via TenantFlow" <noreply@tenantflow.app>');
	const html = String(body.html);
	const from = html.indexOf("Message from Olivia Owner (olivia@example.com)");
	assert(from > 0 && from < html.indexOf("The water is off"));
	assert(!html.includes("<img") && !html.includes("mailto:support@"));
	assertEquals(r.log, [
		{
			id: MESSAGE,
			owner_user_id: OWNER,
			tenant_id: TENANT,
			channel: "email",
			subject: "Water shut off",
			body: "Hi Ada,\n\nThe water is off Friday.\nSorry!",
			sent_to: "Ada@example.com",
			email_status: "sent",
			resend_message_id: "resend-1",
		},
	]);
	assertEquals(r.limiter[0].p_max_requests, 50);
});

Deno.test("escapes the message and keeps the subject on one line", async () => {
	const r = await run({}, {
		subject: "Hi\r\nBcc: x@example.com",
		message: "<script>alert(1)</script>",
	});
	assertEquals(r.status, 200);
	assertEquals(r.emails[0].body.subject, "Hi Bcc: x@example.com");
	assert(!String(r.emails[0].body.html).includes("<script>"));
	assertStringIncludes(String(r.emails[0].body.html), "&lt;script&gt;");
});

const REFUSED: Array<[string, World, Row, number, string | undefined]> = [
	["signed out", { signedIn: false }, {}, 401, undefined],
	["no subject", {}, { subject: "  " }, 400, "invalid_request"],
	["no message", {}, { message: "" }, 400, "invalid_request"],
	["message too long", {}, { message: "x".repeat(5001) }, 400, "invalid_request"],
	["subject too long", {}, { subject: "x".repeat(151) }, 400, "invalid_request"],
	["bad ids", {}, { messageId: "1" }, 400, "invalid_request"],
	["another owner's tenant", { tenant: { owner_user_id: OTHER } }, {}, 404, "not_found"],
	["a deleted tenant", { tenant: { status: "inactive" } }, {}, 404, "not_found"],
	["Starter", { owner: { subscription_plan: "starter" } }, {}, 402, undefined],
	["Growth, past due", { owner: { subscription_status: "past_due" } }, {}, 402, undefined],
	["no address", { tenant: { email: null } }, {}, 422, "no_tenant_email"],
	["two addresses", { tenant: { email: "a@x.com,b@x.com" } }, {}, 422, "no_tenant_email"],
	["unsubscribed", { suppressed: true }, {}, 422, "email_suppressed"],
	["bounced", { bounced: true }, {}, 422, "email_suppressed"],
	["a failed lookup", { lookupFails: true }, {}, 500, undefined],
	["the daily limit", { limiterDenies: true }, {}, 429, undefined],
];
for (const [name, world, body, status, code] of REFUSED) {
	Deno.test(`refuses ${name}: nothing sent, nothing logged`, async () => {
		const r = await run(world, body);
		assertEquals(r.status, status);
		assertEquals(r.json.code, code);
		assertEquals(r.emails.length, 0);
		assertEquals(r.log.length, 0);
		if (status !== 429) assertEquals(r.limiter.length, 0);
		assert(!r.logged.join().toLowerCase().includes("ada@example.com"));
	});
}

Deno.test("a repeated request is refused, not sent twice", async () => {
	const r = await run({ log: [{ id: MESSAGE, email_status: "sent" }] });
	assertEquals([r.status, r.json.code], [409, "already_sent"]);
	assertEquals(r.emails.length, 0);
	assertEquals(r.log.length, 1);
});

Deno.test("a failed send is logged as failed", async () => {
	const r = await run({ resendStatus: 422 });
	assertEquals([r.status, r.json.code], [502, "email_failed"]);
	assertEquals(r.log[0].email_status, "failed");
	assert(!r.logged.join().includes("The water is off"));
});

for (const full_name of [
	"TenantFlow Support",
	"Tenant\u200bFlow",
	"T e n a n t F l 0 w",
	"Ｔｅｎａｎｔｆｌｏｗ",
	"Billing Department",
	"",
]) {
	Deno.test(`a name posing as TenantFlow is not shown: ${JSON.stringify(full_name)}`, async () => {
		const r = await run({ owner: { full_name } });
		assertEquals(r.status, 200);
		assertEquals(r.emails[0].body.from, '"Your landlord via TenantFlow" <noreply@tenantflow.app>');
		assertStringIncludes(String(r.emails[0].body.html), "Message from Your landlord (olivia@example.com)");
	});
}

Deno.test("a name cannot add an address to the sender", async () => {
	const r = await run({ owner: { full_name: 'Eve" <eve@evil.com>, "X' } });
	assertEquals(r.emails[0].body.from, '"Eve eveevil.com X via TenantFlow" <noreply@tenantflow.app>');
});

Deno.test("a trial may send 10 a day", async () => {
	const r = await run({ owner: { subscription_status: "trialing" } });
	assertEquals(r.limiter[0].p_max_requests, 10);
});
