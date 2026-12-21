// In-process tests for owner feedback (supabase/functions/send-feedback/index.ts),
// against a hand-rolled fake SupabaseClient and a stubbed fetch for Resend and
// the limiter's check_rate_limit RPC: no network, no `functions serve`, no
// deploy, no email.
//
// Branches:
//   - a GET -> 405
//   - missing or rejected Bearer -> 401, nothing written, no limiter count
//   - a malformed body, an over-long answer, a rating outside 1-5, nothing
//     answered -> 400 invalid_request, nothing written, no limiter count
//   - the limiter: 5 per owner per hour, the 6th 429; a limiter error 429
//   - success -> one row for the TOKEN's user (a body that names another
//     account is ignored), trimmed answers, one email to the support inbox
//     with Reply-To, the idempotency key, the plan, status and sign-up date
//   - every owner value escaped in the email
//   - Resend failure, a failed account read -> still 200 { success: true }
//   - a failed insert -> the generic 500, no email, and no answer in any log
//
// Run (on a machine whose repo root has a bun node_modules):
//   deno test --allow-all --no-check --node-modules-dir=none --no-lock \
//     --import-map=supabase/functions/deno.json \
//     supabase/functions/tests/send-feedback-test.ts

import { assert, assertEquals, assertStringIncludes } from "jsr:@std/assert@1";
import type { SupabaseClient } from "@supabase/supabase-js";
import { fakeSupabaseClient } from "./fake-supabase-client.ts";

// validateEnv() caches its first call, so every required var is set before the
// import; DENO_TEST_NO_SERVE keeps the module from binding a listener.
Deno.env.set("DENO_TEST_NO_SERVE", "1");
Deno.env.set("SUPABASE_URL", "http://localhost");
Deno.env.set("SUPABASE_SERVICE_ROLE_KEY", "service-role-key");
Deno.env.set("NEXT_PUBLIC_APP_URL", "https://app.tenantflow.app");
Deno.env.set("RESEND_API_KEY", "test-key");

const { handleRequest } = await import("../send-feedback/index.ts");

const OWNER_ID = "0a0a0a0a-0a0a-4a0a-8a0a-0a0a0a0a0a0a";
const OTHER_OWNER_ID = "0b0b0b0b-0b0b-4b0b-8b0b-0b0b0b0b0b0b";
const FEEDBACK_ID = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";

type Row = Record<string, unknown>;

interface Scenario {
	authUserId: string | null;
	users: Row[];
	usersError: { message: string; code?: string } | null;
	insertError: { message: string; code?: string; details?: string } | null;
}

function ownerRow(overrides: Row = {}): Row {
	return {
		id: OWNER_ID,
		email: "olivia.owner@example.com",
		full_name: "Olivia Owner",
		subscription_plan: "growth",
		subscription_status: "trialing",
		created_at: "2026-12-14T15:04:05.000Z",
		...overrides,
	};
}

function baseScenario(overrides: Partial<Scenario> = {}): Scenario {
	return {
		authUserId: OWNER_ID,
		users: [ownerRow()],
		usersError: null,
		insertError: null,
		...overrides,
	};
}

interface Calls {
	reads: Array<{ table: string; filters: Array<[string, unknown]> }>;
	inserts: Array<{ table: string; payload: Row }>;
}

function makeClient(scenario: Scenario): { client: SupabaseClient; calls: Calls } {
	const calls: Calls = { reads: [], inserts: [] };
	const builder = (table: string) => {
		let mode: "read" | "insert" = "read";
		let payload: Row = {};
		const filters: Array<[string, unknown]> = [];
		const b: Record<string, unknown> = {
			select: () => b,
			eq: (column: string, value: unknown) => {
				filters.push([column, value]);
				return b;
			},
			insert: (p: Row) => {
				mode = "insert";
				payload = p;
				return b;
			},
			maybeSingle: async () => {
				calls.reads.push({ table, filters: [...filters] });
				if (table === "users" && scenario.usersError) {
					return { data: null, error: scenario.usersError };
				}
				const rows = table === "users" ? scenario.users : [];
				const row = rows.find((r) => filters.every(([c, v]) => r[c] === v));
				return { data: row ?? null, error: null };
			},
			single: async () => {
				if (mode !== "insert") return { data: null, error: { message: "no rows" } };
				calls.inserts.push({ table, payload });
				return scenario.insertError
					? { data: null, error: scenario.insertError }
					: { data: { id: FEEDBACK_ID }, error: null };
			},
		};
		return b;
	};
	const client = fakeSupabaseClient({
		auth: {
			getUser: async (_token: string) =>
				scenario.authUserId
					? {
							data: {
								user: { id: scenario.authUserId, email: "token@example.com" },
							},
							error: null,
						}
					: { data: { user: null }, error: { message: "bad jwt" } },
		},
		from: (table: string) => builder(table),
		rpc: async () => ({ data: null, error: null }),
	});
	return { client, calls };
}

interface Stub {
	emails: Array<{ body: Row; headers: Headers }>;
	limiterCalls: Row[];
}

/**
 * Stub fetch: Resend, and the real limiter's check_rate_limit RPC, which
 * answers from a per-bucket counter against the caller's own p_max_requests.
 */
function withFetchStub(
	opts: { resendOk?: boolean; limiterFails?: boolean },
	fn: (stub: Stub) => Promise<void>,
): () => Promise<void> {
	return async () => {
		const prevFetch = globalThis.fetch;
		const stub: Stub = { emails: [], limiterCalls: [] };
		const counts = new Map<string, number>();
		globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
			const url =
				typeof input === "string"
					? input
					: input instanceof URL
						? input.href
						: input.url;
			const bodyText = typeof init?.body === "string" ? init.body : "{}";
			const parsed: unknown = JSON.parse(bodyText);
			const body: Row =
				typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)
					? { ...parsed }
					: {};
			if (url.includes("/rest/v1/rpc/check_rate_limit")) {
				stub.limiterCalls.push(body);
				if (opts.limiterFails) {
					return new Response(JSON.stringify({ message: "down" }), {
						status: 503,
						headers: { "Content-Type": "application/json" },
					});
				}
				const key = String(body.p_bucket_key);
				const limit =
					typeof body.p_max_requests === "number" ? body.p_max_requests : 0;
				const count = (counts.get(key) ?? 0) + 1;
				counts.set(key, count);
				return new Response(
					JSON.stringify({
						allowed: count <= limit,
						limit_value: limit,
						remaining: Math.max(0, limit - count),
						reset_at_ms: Date.now() + 3_600_000,
					}),
					{ status: 200, headers: { "Content-Type": "application/json" } },
				);
			}
			stub.emails.push({ body, headers: new Headers(init?.headers) });
			return new Response(JSON.stringify({ id: "resend-1" }), {
				status: opts.resendOk === false ? 500 : 200,
			});
		}) as typeof fetch;
		try {
			await fn(stub);
		} finally {
			globalThis.fetch = prevFetch;
		}
	};
}

function request(body: unknown, init: { token?: string | null; method?: string } = {}): Request {
	const headers = new Headers({ "Content-Type": "application/json" });
	if (init.token !== null) {
		headers.set("Authorization", `Bearer ${init.token ?? "owner-jwt"}`);
	}
	const method = init.method ?? "POST";
	return new Request("http://localhost/functions/v1/send-feedback", {
		method,
		headers,
		...(method === "POST"
			? { body: typeof body === "string" ? body : JSON.stringify(body) }
			: {}),
	});
}

async function run(
	scenario: Scenario,
	body: unknown,
	init: { token?: string | null; method?: string } = {},
) {
	const { client, calls } = makeClient(scenario);
	const response = await handleRequest(request(body, init), {
		createClient: () => client,
	});
	const textBody = await response.text();
	let json: Row = {};
	try {
		const parsed: unknown = JSON.parse(textBody);
		if (typeof parsed === "object" && parsed !== null) json = { ...parsed };
	} catch {
		// A non-JSON body (the 405) stays {}.
	}
	return { response, json, calls };
}

/** What `fn` resolved to, and everything the console was handed while it ran. */
async function captureLogs<T>(
	fn: () => Promise<T>,
): Promise<{ value: T; logs: string }> {
	const lines: string[] = [];
	const { error, log, warn } = console;
	const keep = (...args: unknown[]) => {
		lines.push(args.map((a) => (typeof a === "string" ? a : JSON.stringify(a))).join(" "));
	};
	console.error = keep;
	console.log = keep;
	console.warn = keep;
	try {
		const value = await fn();
		return { value, logs: lines.join("\n") };
	} finally {
		console.error = error;
		console.log = log;
		console.warn = warn;
	}
}

const FULL = {
	liked: "  The rent roll.  ",
	disliked: "Importing tenants took two tries.",
	wanted: "A way to attach receipts.",
	rating: 4,
};

Deno.test(
	"a GET answers 405",
	withFetchStub({}, async (stub) => {
		const { response, calls } = await run(baseScenario(), null, { method: "GET" });
		assertEquals(response.status, 405);
		assertEquals(calls.inserts.length, 0);
		assertEquals(stub.limiterCalls.length, 0);
	}),
);

Deno.test(
	"no Bearer, or one the auth server rejects, answers 401 and writes nothing",
	withFetchStub({}, async (stub) => {
		const missing = await run(baseScenario(), FULL, { token: null });
		assertEquals(missing.response.status, 401);
		const rejected = await run(baseScenario({ authUserId: null }), FULL);
		assertEquals(rejected.response.status, 401);
		for (const result of [missing, rejected]) {
			assertEquals(result.calls.inserts.length, 0);
			assertEquals(result.calls.reads.length, 0);
		}
		assertEquals(stub.limiterCalls.length, 0);
		assertEquals(stub.emails.length, 0);
	}),
);

Deno.test(
	"an invalid body answers 400 invalid_request, writes nothing and uses up no submission",
	withFetchStub({}, async (stub) => {
		const bodies: unknown[] = [
			"not json",
			[],
			{},
			{ liked: "", disliked: "   ", wanted: null, rating: null },
			{ liked: "x".repeat(2001) },
			{ liked: 7 },
			{ wanted: ["a"] },
			{ liked: "fine", rating: 0 },
			{ liked: "fine", rating: 6 },
			{ liked: "fine", rating: 2.5 },
			{ liked: "fine", rating: "4" },
		];
		for (const body of bodies) {
			const { response, json, calls } = await run(baseScenario(), body);
			assertEquals(response.status, 400, JSON.stringify(body).slice(0, 60));
			assertEquals(json.code, "invalid_request");
			assertEquals(json.error, "An error occurred");
			assertEquals(calls.inserts.length, 0);
		}
		assertEquals(stub.limiterCalls.length, 0);
		assertEquals(stub.emails.length, 0);
	}),
);

Deno.test(
	"saves one row for the token's user and emails the support inbox",
	withFetchStub({}, async (stub) => {
		const { response, json, calls } = await run(baseScenario(), {
			...FULL,
			// Identity in the body is ignored: the row is the token's user's.
			owner_user_id: OTHER_OWNER_ID,
			user_id: OTHER_OWNER_ID,
			email: "someone.else@example.com",
		});
		assertEquals(response.status, 200);
		assertEquals(json, { success: true });
		assertEquals(calls.inserts, [
			{
				table: "owner_feedback",
				payload: {
					owner_user_id: OWNER_ID,
					liked: "The rent roll.",
					disliked: "Importing tenants took two tries.",
					wanted: "A way to attach receipts.",
					rating: 4,
				},
			},
		]);
		// The one read is the caller's own users row.
		assertEquals(calls.reads, [{ table: "users", filters: [["id", OWNER_ID]] }]);
		assertEquals(stub.limiterCalls.length, 1);
		assertEquals(stub.limiterCalls[0]?.p_bucket_key, `owner-feedback:${OWNER_ID}`);
		assertEquals(stub.limiterCalls[0]?.p_max_requests, 5);
		assertEquals(stub.limiterCalls[0]?.p_window_ms, 3_600_000);

		assertEquals(stub.emails.length, 1);
		const email = stub.emails[0];
		assert(email);
		assertEquals(email.body.to, ["support@tenantflow.app"]);
		assertEquals(email.body.from, "TenantFlow <noreply@tenantflow.app>");
		assertEquals(email.body.subject, "Feedback from olivia.owner@example.com");
		assertEquals(email.body.reply_to, "olivia.owner@example.com");
		assertEquals(email.headers.get("Idempotency-Key"), `owner-feedback-${FEEDBACK_ID}`);
		const html = String(email.body.html);
		for (const part of [
			"Olivia Owner (olivia.owner@example.com)",
			"growth (trialing)",
			"2026-12-14 (UTC)",
			"What do you like?",
			"The rent roll.",
			"What don&#39;t you like?",
			"Importing tenants took two tries.",
			"What would you change or add?",
			"A way to attach receipts.",
			"How likely are you to keep using TenantFlow?",
			"4 of 5",
			"https://app.tenantflow.app/admin/feedback",
		]) {
			assertStringIncludes(html, part);
		}
		assert(!html.includes("someone.else@example.com"));
	}),
);

Deno.test(
	"a rating alone, or one answer alone, is enough; absent answers are stored null",
	withFetchStub({}, async (stub) => {
		const ratingOnly = await run(baseScenario(), { rating: 5 });
		assertEquals(ratingOnly.response.status, 200);
		assertEquals(ratingOnly.calls.inserts[0]?.payload, {
			owner_user_id: OWNER_ID,
			liked: null,
			disliked: null,
			wanted: null,
			rating: 5,
		});
		const oneAnswer = await run(baseScenario(), { wanted: "Bulk edits", liked: " " });
		assertEquals(oneAnswer.response.status, 200);
		assertEquals(oneAnswer.calls.inserts[0]?.payload, {
			owner_user_id: OWNER_ID,
			liked: null,
			disliked: null,
			wanted: "Bulk edits",
			rating: null,
		});
		const html = String(stub.emails[1]?.body.html);
		assertStringIncludes(html, "No answer");
		assertStringIncludes(html, "No rating");
	}),
);

Deno.test(
	"escapes every owner value in the email, and keeps the subject on one line",
	withFetchStub({}, async (stub) => {
		const hostile = '<img src=x onerror="alert(1)">';
		const { response } = await run(
			baseScenario({
				users: [
					ownerRow({
						full_name: `Olivia <b>Owner</b>`,
						email: "olivia.owner@example.com\r\nBcc: x@example.com",
						subscription_plan: "<i>growth</i>",
						subscription_status: "<u>trialing</u>",
					}),
				],
			}),
			{ liked: hostile, disliked: `line one\n${hostile}`, wanted: hostile, rating: 1 },
		);
		assertEquals(response.status, 200);
		const email = stub.emails[0];
		assert(email);
		const html = String(email.body.html);
		// The layout has its own logo <img>; the planted one must not survive.
		for (const raw of ["<img src=x", "<b>Owner", "<i>growth", "<u>trialing"]) {
			assert(!html.includes(raw), raw);
		}
		assertStringIncludes(html, "&lt;img src=x onerror=&quot;alert(1)&quot;&gt;");
		assertStringIncludes(html, "line one<br>&lt;img");
		assertStringIncludes(html, "Olivia &lt;b&gt;Owner&lt;/b&gt;");
		const subject = String(email.body.subject);
		assert(!/[\r\n]/.test(subject));
		// A folded address is no longer one plain address: no Reply-To.
		assertEquals(email.body.reply_to, undefined);
	}),
);

Deno.test(
	"a failed email still answers success: the row is saved",
	withFetchStub({ resendOk: false }, async (stub) => {
		const { value, logs } = await captureLogs(() => run(baseScenario(), FULL));
		const { response, json, calls } = value;
		assertEquals(response.status, 200);
		assertEquals(json, { success: true });
		assertEquals(calls.inserts.length, 1);
		assertEquals(stub.emails.length, 1);
		assertStringIncludes(logs, "owner feedback email failed");
		assertStringIncludes(logs, FEEDBACK_ID);
		assert(!logs.includes("The rent roll."));
		assert(!logs.includes("olivia.owner@example.com"));
	}),
);

Deno.test(
	"a failed account read still saves and emails, from the token's address",
	withFetchStub({}, async (stub) => {
		const { value } = await captureLogs(() =>
			run(baseScenario({ usersError: { message: "boom", code: "57014" } }), FULL),
		);
		const { response, json } = value;
		assertEquals(response.status, 200);
		assertEquals(json, { success: true });
		assertEquals(stub.emails.length, 1);
		assertEquals(stub.emails[0]?.body.subject, "Feedback from token@example.com");
		assertStringIncludes(String(stub.emails[0]?.body.html), "No plan (no status)");
	}),
);

Deno.test(
	"a failed insert answers the generic 500, sends nothing and logs no answer",
	withFetchStub({}, async (stub) => {
		const { value, logs } = await captureLogs(() =>
			run(
				baseScenario({
					insertError: {
						message: 'new row violates check constraint "owner_feedback_liked_check"',
						code: "23514",
						details: "Failing row contains (The rent roll.)",
					},
				}),
				FULL,
			),
		);
		const { response, json } = value;
		assertEquals(response.status, 500);
		assertEquals(json, { error: "An error occurred" });
		assertEquals(stub.emails.length, 0);
		assertStringIncludes(logs, "owner_feedback insert failed (23514)");
		assert(!logs.includes("The rent roll."));
	}),
);

Deno.test(
	"the sixth submission in an hour answers 429, and writes nothing",
	withFetchStub({}, async (stub) => {
		for (let i = 0; i < 5; i += 1) {
			const ok = await run(baseScenario(), FULL);
			assertEquals(ok.response.status, 200);
		}
		const { value: sixth } = await captureLogs(() => run(baseScenario(), FULL));
		const { response, calls } = sixth;
		assertEquals(response.status, 429);
		assertEquals(calls.inserts.length, 0);
		assertEquals(stub.emails.length, 5);
		// Another owner has their own five.
		const other = await run(
			baseScenario({ authUserId: OTHER_OWNER_ID, users: [ownerRow({ id: OTHER_OWNER_ID })] }),
			FULL,
		);
		assertEquals(other.response.status, 200);
	}),
);

Deno.test(
	"a limiter that cannot answer denies: 429, nothing written, nothing sent",
	withFetchStub({ limiterFails: true }, async (stub) => {
		const { value } = await captureLogs(() => run(baseScenario(), FULL));
		const { response, calls } = value;
		assertEquals(response.status, 429);
		assertEquals(calls.inserts.length, 0);
		assertEquals(stub.emails.length, 0);
	}),
);
