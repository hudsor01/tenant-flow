// In-process tests for the tenant notice email
// (supabase/functions/send-tenant-notice/index.ts), against a hand-rolled
// fake SupabaseClient that applies the query filters it is given, and a
// stubbed fetch for Resend and the limiter's check_rate_limit RPC: no network,
// no `functions serve`, no deploy, no email.
//
// Branches:
//   - missing or rejected Bearer -> 401, nothing read
//   - the limiter: 20 send attempts per owner per day, counted after every
//     refusal (a refused request costs nothing), the 21st 429; a limiter error 429
//   - a malformed body (rentIsLate missing or not a boolean included) -> 400
//     invalid_request
//   - another owner's lease, a missing or deleted lease -> 404 lease_not_found and no
//     document read
//   - a document on another lease, of another owner, not a PDF, over 2 MB, of
//     unknown size or stored outside the lease folder -> 404 not_found, no download
//   - Starter, or Growth past due -> 402 + upgrade_url, gate_events row, no send
//   - no tenant, no address, a multi-line address -> 422 no_tenant_email
//   - suppressed on either layer -> 422 email_suppressed; a lookup error -> 500
//   - a month already emailed -> 409 already_sent, no limiter count, unless resend is true
//   - a downloaded object that is not a PDF or is too large -> 422 invalid_document
//   - success -> one send (Reply-To, attachment, idempotency key, no abort signal: it
//     waits for Resend's answer), row sent
//   - rentIsLate false -> the "Unpaid balance notice" subject, layout title and
//     attachment name; the record's kind stays late_rent
//   - Resend failure -> 502 email_failed, row failed
//   - S8 copy, escaping, a subject without CR/LF, the local unit-label rule
//
// Run (on a machine whose repo root has a bun node_modules):
//   deno test --allow-all --no-check --node-modules-dir=none --no-lock \
//     --import-map=supabase/functions/deno.json \
//     supabase/functions/tests/send-tenant-notice-test.ts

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

const { handleRequest, formatUnitName } = await import(
	"../send-tenant-notice/index.ts"
);

const APP_URL = "https://app.tenantflow.app";
const OWNER_ID = "0a0a0a0a-0a0a-4a0a-8a0a-0a0a0a0a0a0a";
const OTHER_OWNER_ID = "0b0b0b0b-0b0b-4b0b-8b0b-0b0b0b0b0b0b";
const LEASE_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const OTHER_LEASE_ID = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const DOC_ID = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const TENANT_ID = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const NOTICE_ID = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
const PERIOD = "2026-03-01";
const PDF_BYTES = new TextEncoder().encode("%PDF-1.7\nlate rent notice\n%%EOF");

type Row = Record<string, unknown>;

interface Scenario {
	authUserId: string | null;
	leases: Row[];
	users: Row[];
	documents: Row[];
	tenantNotices: Row[];
	emailSuppressions: Row[];
	suppressed: boolean;
	suppressedError: { message: string } | null;
	emailSuppressionsError: { message: string } | null;
	priorError: { message: string } | null;
	insertError: { message: string } | null;
	objectBytes: Uint8Array<ArrayBuffer> | null;
	downloadError: { message: string } | null;
	/** How many tenant_notices stamp writes fail before one succeeds. */
	stampFailures?: number;
}

function leaseRow(overrides: Row = {}): Row {
	return {
		id: LEASE_ID,
		owner_user_id: OWNER_ID,
		lease_status: "active",
		primary_tenant_id: TENANT_ID,
		tenants: {
			first_name: "Ada",
			last_name: "Lane",
			name: "Ada Lane",
			email: "ada.lane@example.com",
		},
		units: {
			unit_number: "4B",
			properties: {
				name: "Elm Court",
				address_line1: "12 Elm St",
				city: "Austin",
				state: "TX",
			},
		},
		...overrides,
	};
}

function documentRow(overrides: Row = {}): Row {
	return {
		id: DOC_ID,
		owner_user_id: OWNER_ID,
		entity_type: "lease",
		entity_id: LEASE_ID,
		mime_type: "application/pdf",
		file_size: PDF_BYTES.length,
		file_path: `lease/${LEASE_ID}/1767225600000-late-rent-notice.pdf`,
		...overrides,
	};
}

function ownerRow(overrides: Row = {}): Row {
	return {
		id: OWNER_ID,
		full_name: "Olivia Owner",
		email: "olivia.owner@example.com",
		subscription_status: "active",
		subscription_plan: "growth",
		...overrides,
	};
}

function baseScenario(overrides: Partial<Scenario> = {}): Scenario {
	return {
		authUserId: OWNER_ID,
		leases: [leaseRow()],
		users: [ownerRow()],
		documents: [documentRow()],
		tenantNotices: [],
		emailSuppressions: [],
		suppressed: false,
		suppressedError: null,
		emailSuppressionsError: null,
		priorError: null,
		insertError: null,
		objectBytes: PDF_BYTES,
		downloadError: null,
		...overrides,
	};
}

interface Filter {
	op: "eq" | "neq" | "lte";
	column: string;
	value: unknown;
}

interface Calls {
	reads: Array<{ table: string; select: string; filters: Filter[] }>;
	inserts: Array<{ table: string; payload: Row }>;
	updates: Array<{ table: string; payload: Row; filters: Filter[] }>;
	rpcs: Array<{ name: string; args: Row }>;
	downloads: Array<{ bucket: string; path: string }>;
}

function matches(row: Row, filters: Filter[]): boolean {
	return filters.every((f) => {
		const value = row[f.column];
		if (f.op === "eq") return value === f.value;
		if (f.op === "neq") return value !== f.value;
		return (
			typeof value === "number" &&
			typeof f.value === "number" &&
			value <= f.value
		);
	});
}

function tableRows(scenario: Scenario, table: string): Row[] {
	if (table === "leases") return scenario.leases;
	if (table === "users") return scenario.users;
	if (table === "documents") return scenario.documents;
	if (table === "tenant_notices") return scenario.tenantNotices;
	if (table === "email_suppressions") return scenario.emailSuppressions;
	return [];
}

function makeClient(scenario: Scenario): {
	client: SupabaseClient;
	calls: Calls;
} {
	const calls: Calls = {
		reads: [],
		inserts: [],
		updates: [],
		rpcs: [],
		downloads: [],
	};
	let stampFailuresLeft = scenario.stampFailures ?? 0;

	const builder = (table: string) => {
		let select = "";
		let mode: "read" | "insert" | "update" = "read";
		let payload: Row = {};
		const filters: Filter[] = [];

		const readError = () => {
			if (table === "email_suppressions") return scenario.emailSuppressionsError;
			if (table === "tenant_notices") return scenario.priorError;
			return null;
		};
		const resolveRead = () => {
			calls.reads.push({ table, select, filters: [...filters] });
			return tableRows(scenario, table).filter((row) => matches(row, filters));
		};
		const resolveWrite = () => {
			if (mode === "insert") {
				calls.inserts.push({ table, payload });
				if (table === "tenant_notices") {
					if (scenario.insertError) {
						return { data: null, error: scenario.insertError };
					}
					return { data: { id: NOTICE_ID }, error: null };
				}
				return { data: null, error: null };
			}
			calls.updates.push({ table, payload, filters: [...filters] });
			if (table === "tenant_notices" && stampFailuresLeft > 0) {
				stampFailuresLeft -= 1;
				return { data: null, error: { message: "transient" } };
			}
			return { data: null, error: null };
		};

		const b: Record<string, unknown> = {
			select: (arg?: unknown) => {
				if (mode === "read") select = typeof arg === "string" ? arg : "";
				return b;
			},
			eq: (column: string, value: unknown) => {
				filters.push({ op: "eq", column, value });
				return b;
			},
			neq: (column: string, value: unknown) => {
				filters.push({ op: "neq", column, value });
				return b;
			},
			lte: (column: string, value: unknown) => {
				filters.push({ op: "lte", column, value });
				return b;
			},
			order: () => b,
			limit: () => b,
			insert: (p: Row) => {
				mode = "insert";
				payload = p;
				return b;
			},
			update: (p: Row) => {
				mode = "update";
				payload = p;
				return b;
			},
			maybeSingle: async () => {
				if (mode !== "read") return resolveWrite();
				const error = readError();
				if (error) {
					calls.reads.push({ table, select, filters: [...filters] });
					return { data: null, error };
				}
				return { data: resolveRead()[0] ?? null, error: null };
			},
			single: async () => {
				if (mode !== "read") return resolveWrite();
				const row = resolveRead()[0];
				return row
					? { data: row, error: null }
					: { data: null, error: { message: "no rows" } };
			},
			then: (resolve: (v: { data: unknown; error: unknown }) => void) => {
				if (mode !== "read") {
					resolve(resolveWrite());
					return;
				}
				const error = readError();
				if (error) {
					calls.reads.push({ table, select, filters: [...filters] });
					resolve({ data: null, error });
					return;
				}
				resolve({ data: resolveRead(), error: null });
			},
		};
		return b;
	};

	const client = fakeSupabaseClient({
		auth: {
			getUser: async (_token: string) =>
				scenario.authUserId
					? { data: { user: { id: scenario.authUserId } }, error: null }
					: { data: { user: null }, error: { message: "bad jwt" } },
		},
		from: (table: string) => builder(table),
		rpc: async (name: string, args: Row) => {
			calls.rpcs.push({ name, args });
			if (name === "is_notification_suppressed") {
				return scenario.suppressedError
					? { data: null, error: scenario.suppressedError }
					: { data: scenario.suppressed, error: null };
			}
			return { data: null, error: null };
		},
		storage: {
			from: (bucket: string) => ({
				download: async (path: string) => {
					calls.downloads.push({ bucket, path });
					if (scenario.downloadError) {
						return { data: null, error: scenario.downloadError };
					}
					return scenario.objectBytes
						? { data: new Blob([scenario.objectBytes]), error: null }
						: { data: null, error: null };
				},
			}),
		},
	});

	return { client, calls };
}

interface SentEmail {
	body: Row;
	headers: Headers;
	/** The request's abort signal, or null when it had none. */
	signal: AbortSignal | null;
}

interface Stub {
	emails: SentEmail[];
	limiterCalls: Row[];
}

/**
 * Stub fetch: Resend, and the real limiter's check_rate_limit RPC. The limiter
 * answers from a per-bucket counter against the caller's own p_max_requests,
 * so the 21st call in one bucket is denied exactly as the database would.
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
						reset_at_ms: Date.now() + 86_400_000,
					}),
					{ status: 200, headers: { "Content-Type": "application/json" } },
				);
			}
			stub.emails.push({
				body,
				headers: new Headers(init?.headers),
				signal: init?.signal ?? null,
			});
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

function validBody(overrides: Row = {}): Row {
	return {
		leaseId: LEASE_ID,
		documentId: DOC_ID,
		periodMonth: PERIOD,
		totalOwed: 1234.5,
		rentIsLate: true,
		...overrides,
	};
}

/** `row` without `key`. */
function without(row: Row, key: string): Row {
	return Object.fromEntries(Object.entries(row).filter(([k]) => k !== key));
}

function makeReq(body: unknown, auth: string | null = "Bearer owner-jwt"): Request {
	const headers: Record<string, string> = { "Content-Type": "application/json" };
	if (auth !== null) headers.Authorization = auth;
	return new Request(`${APP_URL}/functions/v1/send-tenant-notice`, {
		method: "POST",
		headers,
		body: typeof body === "string" ? body : JSON.stringify(body),
	});
}

async function run(
	scenario: Scenario,
	body: unknown = validBody(),
	auth: string | null = "Bearer owner-jwt",
): Promise<{ res: Response; json: Row; calls: Calls }> {
	const { client, calls } = makeClient(scenario);
	const res = await handleRequest(makeReq(body, auth), {
		createClient: () => client,
	});
	const parsed: unknown = await res.json();
	const json: Row =
		typeof parsed === "object" && parsed !== null ? { ...parsed } : {};
	return { res, json, calls };
}

function readTables(calls: Calls): string[] {
	return calls.reads.map((r) => r.table);
}

function noticeInserts(calls: Calls): Row[] {
	return calls.inserts
		.filter((i) => i.table === "tenant_notices")
		.map((i) => i.payload);
}

function noticeStamps(calls: Calls): Row[] {
	return calls.updates
		.filter((u) => u.table === "tenant_notices")
		.map((u) => u.payload);
}

function emailHtml(stub: Stub): string {
	const html = stub.emails[0]?.body.html;
	return typeof html === "string" ? html : "";
}

// -----------------------------------------------------------------------------
// Auth and the limiter
// -----------------------------------------------------------------------------

Deno.test(
	"no Bearer -> 401, nothing read, nothing sent",
	withFetchStub({}, async (stub) => {
		const { res, calls } = await run(baseScenario(), validBody(), null);
		assertEquals(res.status, 401);
		assertEquals(calls.reads.length, 0);
		assertEquals(stub.limiterCalls.length, 0);
		assertEquals(stub.emails.length, 0);
	}),
);

Deno.test(
	"a rejected token -> 401, nothing read, nothing sent",
	withFetchStub({}, async (stub) => {
		const { res, calls } = await run(baseScenario({ authUserId: null }));
		assertEquals(res.status, 401);
		assertEquals(calls.reads.length, 0);
		assertEquals(stub.emails.length, 0);
	}),
);

Deno.test(
	"a refused request is never counted: 25 invalid bodies -> 400, no limiter call",
	withFetchStub({}, async (stub) => {
		for (let i = 0; i < 25; i++) {
			const { res } = await run(baseScenario(), { leaseId: "nope" });
			assertEquals(res.status, 400);
		}
		assertEquals(stub.limiterCalls.length, 0);
		const { res } = await run(baseScenario());
		assertEquals(res.status, 200);
	}),
);

Deno.test(
	"20 sends a day per owner pass the limiter; the 21st -> 429, nothing recorded or sent",
	withFetchStub({}, async (stub) => {
		for (let i = 0; i < 20; i++) {
			const { res } = await run(baseScenario());
			assertEquals(res.status, 200);
		}
		assertEquals(stub.emails.length, 20);
		const { res, calls } = await run(baseScenario());
		assertEquals(res.status, 429);
		assertEquals(noticeInserts(calls).length, 0);
		assertEquals(stub.emails.length, 20);
		assertEquals(stub.limiterCalls.length, 21);
		const call = stub.limiterCalls[20];
		assertEquals(call?.p_bucket_key, `tenant-notice-email:${OWNER_ID}`);
		assertEquals(call?.p_max_requests, 20);
		assertEquals(call?.p_window_ms, 86_400_000);
	}),
);

Deno.test(
	"a limiter error -> 429 (fail closed), nothing recorded, nothing sent",
	withFetchStub({ limiterFails: true }, async (stub) => {
		const { res, calls } = await run(baseScenario());
		assertEquals(res.status, 429);
		assertEquals(noticeInserts(calls).length, 0);
		assertEquals(stub.emails.length, 0);
	}),
);

// -----------------------------------------------------------------------------
// The body
// -----------------------------------------------------------------------------

Deno.test(
	"a malformed body -> 400 invalid_request, nothing read",
	withFetchStub({}, async (stub) => {
		const bad: unknown[] = [
			"not json",
			[],
			{},
			validBody({ leaseId: "lease-1" }),
			validBody({ documentId: 42 }),
			validBody({ periodMonth: "2026-03-15" }),
			validBody({ periodMonth: "2026-13-01" }),
			validBody({ totalOwed: -1 }),
			validBody({ totalOwed: 1.234 }),
			validBody({ totalOwed: "100" }),
			validBody({ totalOwed: 100_000_000 }),
			validBody({ totalOwed: null }),
			validBody({ resend: "yes" }),
			without(validBody(), "rentIsLate"),
			validBody({ rentIsLate: "true" }),
			validBody({ rentIsLate: 1 }),
			validBody({ rentIsLate: null }),
		];
		for (const body of bad) {
			const { res, json, calls } = await run(baseScenario(), body);
			assertEquals(res.status, 400, JSON.stringify(body));
			assertEquals(json, { error: "An error occurred", code: "invalid_request" });
			assertEquals(calls.reads.length, 0);
		}
		assertEquals(stub.emails.length, 0);
	}),
);

Deno.test(
	"owner_user_id in the body is ignored: the record uses the caller",
	withFetchStub({}, async (stub) => {
		const { res, calls } = await run(
			baseScenario(),
			validBody({ owner_user_id: OTHER_OWNER_ID }),
		);
		assertEquals(res.status, 200);
		assertEquals(noticeInserts(calls)[0]?.owner_user_id, OWNER_ID);
		assertEquals(stub.emails.length, 1);
	}),
);

// -----------------------------------------------------------------------------
// Ownership
// -----------------------------------------------------------------------------

Deno.test(
	"another owner's lease -> 404 lease_not_found, no document read, no send",
	withFetchStub({}, async (stub) => {
		const { res, json, calls } = await run(
			baseScenario({ leases: [leaseRow({ owner_user_id: OTHER_OWNER_ID })] }),
		);
		assertEquals(res.status, 404);
		assertEquals(json, { error: "An error occurred", code: "lease_not_found" });
		assert(!readTables(calls).includes("documents"));
		assertEquals(calls.downloads.length, 0);
		assertEquals(stub.emails.length, 0);
	}),
);

Deno.test(
	"a missing or deleted lease -> 404 lease_not_found, no document read",
	withFetchStub({}, async (stub) => {
		for (const leases of [[], [leaseRow({ lease_status: "inactive" })]]) {
			const { res, json, calls } = await run(baseScenario({ leases }));
			assertEquals(res.status, 404);
			assertEquals(json, { error: "An error occurred", code: "lease_not_found" });
			assert(!readTables(calls).includes("documents"));
		}
		assertEquals(stub.emails.length, 0);
	}),
);

Deno.test(
	"a document that is not this lease's own PDF -> 404 not_found, no download, no send",
	withFetchStub({}, async (stub) => {
		const cases: Row[] = [
			{ entity_id: OTHER_LEASE_ID, file_path: `lease/${OTHER_LEASE_ID}/x.pdf` },
			{ owner_user_id: OTHER_OWNER_ID },
			{ entity_type: "tenant" },
			{ mime_type: "text/html" },
			{ file_size: 2_097_153 },
			{ file_size: null },
			{ file_path: `lease/${OTHER_LEASE_ID}/x.pdf` },
			{ file_path: `lease/${LEASE_ID}/../${OTHER_LEASE_ID}/x.pdf` },
			{ file_path: `tenant/${TENANT_ID}/x.pdf` },
		];
		for (const overrides of cases) {
			const { res, json, calls } = await run(
				baseScenario({ documents: [documentRow(overrides)] }),
			);
			assertEquals(res.status, 404, JSON.stringify(overrides));
			assertEquals(json, { error: "An error occurred", code: "not_found" });
			assertEquals(calls.downloads.length, 0);
			assertEquals(noticeInserts(calls).length, 0);
		}
		assertEquals(stub.emails.length, 0);
	}),
);

Deno.test(
	"the document read is scoped to the caller, the lease, a PDF and 2 MB",
	withFetchStub({}, async () => {
		const { calls } = await run(baseScenario());
		const read = calls.reads.find((r) => r.table === "documents");
		assertEquals(read?.filters, [
			{ op: "eq", column: "id", value: DOC_ID },
			{ op: "eq", column: "owner_user_id", value: OWNER_ID },
			{ op: "eq", column: "entity_type", value: "lease" },
			{ op: "eq", column: "entity_id", value: LEASE_ID },
			{ op: "eq", column: "mime_type", value: "application/pdf" },
			{ op: "lte", column: "file_size", value: 2_097_152 },
		]);
	}),
);

Deno.test(
	"upper-case ids are read lower-case, as Postgres prints a uuid",
	withFetchStub({}, async (stub) => {
		const { res } = await run(
			baseScenario(),
			validBody({
				leaseId: LEASE_ID.toUpperCase(),
				documentId: DOC_ID.toUpperCase(),
			}),
		);
		assertEquals(res.status, 200);
		assertEquals(stub.emails.length, 1);
	}),
);

// -----------------------------------------------------------------------------
// The paid-email gate
// -----------------------------------------------------------------------------

Deno.test(
	"a Starter owner -> 402 with upgrade_url, gate_events tenant_notice, no send, no record",
	withFetchStub({}, async (stub) => {
		const { res, json, calls } = await run(
			baseScenario({ users: [ownerRow({ subscription_plan: "starter" })] }),
		);
		assertEquals(res.status, 402);
		assertEquals(json.upgrade_url, "/billing/plans?source=tenant_notice_gate");
		const gate = calls.inserts.find((i) => i.table === "gate_events");
		assertEquals(gate?.payload.feature, "tenant_notice");
		assertEquals(gate?.payload.user_id, OWNER_ID);
		assertEquals(noticeInserts(calls).length, 0);
		assertEquals(calls.downloads.length, 0);
		assertEquals(stub.emails.length, 0);
	}),
);

Deno.test(
	"a Growth owner past due -> 402 to Billing Settings, no send",
	withFetchStub({}, async (stub) => {
		const { res, json } = await run(
			baseScenario({ users: [ownerRow({ subscription_status: "past_due" })] }),
		);
		assertEquals(res.status, 402);
		assertEquals(json.upgrade_url, "/settings?tab=billing");
		assertEquals(stub.emails.length, 0);
	}),
);

Deno.test(
	"a trialing Max owner sends",
	withFetchStub({}, async (stub) => {
		const { res } = await run(
			baseScenario({
				users: [ownerRow({ subscription_status: "trialing", subscription_plan: "max" })],
			}),
		);
		assertEquals(res.status, 200);
		assertEquals(stub.emails.length, 1);
	}),
);

// -----------------------------------------------------------------------------
// The tenant address
// -----------------------------------------------------------------------------

Deno.test(
	"no tenant email -> 422 no_tenant_email, no send, no record",
	withFetchStub({}, async (stub) => {
		const leases = [
			leaseRow({ tenants: { first_name: "Ada", last_name: "Lane", name: "Ada Lane", email: null } }),
			leaseRow({ tenants: { first_name: "Ada", last_name: "Lane", name: "Ada Lane", email: "   " } }),
			leaseRow({ tenants: { first_name: "Ada", last_name: "Lane", name: "Ada Lane", email: "ada.lane@example.com\r\nBcc: x@example.com" } }),
			leaseRow({ tenants: { first_name: "Ada", last_name: "Lane", name: "Ada Lane", email: "a@example.com, b@example.com" } }),
			leaseRow({ tenants: { first_name: "Ada", last_name: "Lane", name: "Ada Lane", email: "not-an-address" } }),
			leaseRow({ primary_tenant_id: null, tenants: null }),
		];
		for (const lease of leases) {
			const { res, json, calls } = await run(baseScenario({ leases: [lease] }));
			assertEquals(res.status, 422);
			assertEquals(json, { error: "An error occurred", code: "no_tenant_email" });
			assertEquals(noticeInserts(calls).length, 0);
		}
		assertEquals(stub.emails.length, 0);
	}),
);

Deno.test(
	"a suppressed tenant address (is_notification_suppressed) -> 422 email_suppressed, no send",
	withFetchStub({}, async (stub) => {
		const { res, json, calls } = await run(baseScenario({ suppressed: true }));
		assertEquals(res.status, 422);
		assertEquals(json, { error: "An error occurred", code: "email_suppressed" });
		assertEquals(noticeInserts(calls).length, 0);
		assertEquals(stub.emails.length, 0);
	}),
);

Deno.test(
	"a bounced tenant address (email_suppressions, matched lower-case) -> 422 email_suppressed, no send",
	withFetchStub({}, async (stub) => {
		const { res, json, calls } = await run(
			baseScenario({
				leases: [
					leaseRow({
						tenants: { first_name: "Ada", last_name: "Lane", name: "Ada Lane", email: "Ada.Lane@Example.com" },
					}),
				],
				emailSuppressions: [{ email: "ada.lane@example.com", reason: "bounced" }],
			}),
		);
		assertEquals(res.status, 422);
		assertEquals(json.code, "email_suppressed");
		const rpc = calls.rpcs.find((r) => r.name === "is_notification_suppressed");
		assertEquals(rpc?.args, { p_email: "ada.lane@example.com" });
		assertEquals(noticeInserts(calls).length, 0);
		assertEquals(stub.emails.length, 0);
	}),
);

Deno.test(
	"a suppression lookup error on either layer -> 500 generic, nothing recorded or sent",
	withFetchStub({}, async (stub) => {
		for (const overrides of [
			{ suppressedError: { message: "rpc down" } },
			{ emailSuppressionsError: { message: "table down" } },
		]) {
			const { res, json, calls } = await run(baseScenario(overrides));
			assertEquals(res.status, 500);
			assertEquals(json, { error: "An error occurred" });
			assertEquals(noticeInserts(calls).length, 0);
			assertEquals(calls.downloads.length, 0);
		}
		assertEquals(stub.emails.length, 0);
	}),
);

// -----------------------------------------------------------------------------
// Once per month
// -----------------------------------------------------------------------------

const PRIOR_SENT: Row = {
	owner_user_id: OWNER_ID,
	lease_id: LEASE_ID,
	kind: "late_rent",
	period_month: PERIOD,
	email_status: "sent",
	emailed_at: "2026-03-08T15:00:00.000Z",
};

Deno.test(
	"a month already emailed -> 409 already_sent with emailedAt, no send",
	withFetchStub({}, async (stub) => {
		const { res, json, calls } = await run(
			baseScenario({ tenantNotices: [PRIOR_SENT] }),
		);
		assertEquals(res.status, 409);
		assertEquals(json, {
			error: "An error occurred",
			code: "already_sent",
			emailedAt: "2026-03-08T15:00:00.000Z",
		});
		assertEquals(noticeInserts(calls).length, 0);
		assertEquals(stub.limiterCalls.length, 0);
		assertEquals(stub.emails.length, 0);
	}),
);

Deno.test(
	"a failed or other-month prior row does not block",
	withFetchStub({}, async (stub) => {
		const { res } = await run(
			baseScenario({
				tenantNotices: [
					{ ...PRIOR_SENT, email_status: "failed" },
					{ ...PRIOR_SENT, period_month: "2026-02-01" },
				],
			}),
		);
		assertEquals(res.status, 200);
		assertEquals(stub.emails.length, 1);
	}),
);

Deno.test(
	"resend true sends again and records a new row",
	withFetchStub({}, async (stub) => {
		const { res, calls } = await run(
			baseScenario({ tenantNotices: [PRIOR_SENT] }),
			validBody({ resend: true }),
		);
		assertEquals(res.status, 200);
		assertEquals(noticeInserts(calls).length, 1);
		assertEquals(stub.emails.length, 1);
	}),
);

Deno.test(
	"a prior-row lookup error -> 500 generic, no send",
	withFetchStub({}, async (stub) => {
		const { res, json } = await run(
			baseScenario({ priorError: { message: "down" } }),
		);
		assertEquals(res.status, 500);
		assertEquals(json, { error: "An error occurred" });
		assertEquals(stub.emails.length, 0);
	}),
);

// -----------------------------------------------------------------------------
// The stored object
// -----------------------------------------------------------------------------

Deno.test(
	"a stored object that is not a PDF -> 422 invalid_document, no record, no send, no limiter count",
	withFetchStub({}, async (stub) => {
		const { res, json, calls } = await run(
			baseScenario({ objectBytes: new TextEncoder().encode("<html>not a pdf</html>") }),
		);
		assertEquals(res.status, 422);
		assertEquals(json, { error: "An error occurred", code: "invalid_document" });
		assertEquals(noticeInserts(calls).length, 0);
		assertEquals(stub.limiterCalls.length, 0);
		assertEquals(stub.emails.length, 0);
	}),
);

Deno.test(
	"a stored object over 2 MB (whatever file_size says) -> 422 invalid_document, no send",
	withFetchStub({}, async (stub) => {
		const big = new Uint8Array(2_097_153);
		big.set(new TextEncoder().encode("%PDF-1.7"));
		const { res, calls } = await run(baseScenario({ objectBytes: big }));
		assertEquals(res.status, 422);
		assertEquals(noticeInserts(calls).length, 0);
		assertEquals(stub.emails.length, 0);
	}),
);

Deno.test(
	"a download error -> 500 generic, no record, no send, no limiter count",
	withFetchStub({}, async (stub) => {
		const { res, json, calls } = await run(
			baseScenario({ downloadError: { message: "storage down" } }),
		);
		assertEquals(res.status, 500);
		assertEquals(json, { error: "An error occurred" });
		assertEquals(noticeInserts(calls).length, 0);
		assertEquals(stub.limiterCalls.length, 0);
		assertEquals(stub.emails.length, 0);
	}),
);

// -----------------------------------------------------------------------------
// The send
// -----------------------------------------------------------------------------

Deno.test(
	"a failed 'sent' stamp is written again, so the row does not stay pending",
	withFetchStub({}, async (stub) => {
		const { res, calls } = await run({ ...baseScenario(), stampFailures: 2 });
		assertEquals(res.status, 200);
		assertEquals(stub.emails.length, 1);
		const stamps = calls.updates.filter((u) => u.table === "tenant_notices");
		assertEquals(stamps.length, 3);
		for (const stamp of stamps) assertEquals(stamp.payload.email_status, "sent");
	}),
);

Deno.test(
	"success -> one email as the owner, with the PDF and the notice's idempotency key; row sent",
	withFetchStub({}, async (stub) => {
		const { res, json, calls } = await run(baseScenario());
		assertEquals(res.status, 200);
		assertEquals(json.success, true);
		assertEquals(json.noticeId, NOTICE_ID);
		assert(typeof json.emailedAt === "string");

		assertEquals(stub.emails.length, 1);
		const email = stub.emails[0];
		assertEquals(email?.body.from, "TenantFlow <noreply@tenantflow.app>");
		assertEquals(email?.body.to, ["ada.lane@example.com"]);
		assertEquals(email?.body.reply_to, "olivia.owner@example.com");
		assertEquals(email?.body.subject, "Late rent notice from Olivia Owner");
		assertEquals(email?.body.tags, [
			{ name: "type", value: "tenant_notice_late_rent" },
		]);
		assertEquals(email?.headers.get("Idempotency-Key"), `tenant-notice-${NOTICE_ID}`);
		// No send timeout: the request waits for Resend's answer.
		assertEquals(email?.signal, null);
		assertStringIncludes(emailHtml(stub), "<title>Late rent notice</title>");
		const attachments = email?.body.attachments;
		assert(Array.isArray(attachments));
		assertEquals(attachments.length, 1);
		assertEquals(attachments[0].filename, "late-rent-notice-2026-03.pdf");
		assertEquals(attachments[0].content, btoa(String.fromCharCode(...PDF_BYTES)));

		assertEquals(calls.downloads, [
			{ bucket: "tenant-documents", path: `lease/${LEASE_ID}/1767225600000-late-rent-notice.pdf` },
		]);
		assertEquals(noticeInserts(calls), [
			{
				owner_user_id: OWNER_ID,
				lease_id: LEASE_ID,
				tenant_id: TENANT_ID,
				document_id: DOC_ID,
				kind: "late_rent",
				period_month: PERIOD,
				email_status: "pending",
			},
		]);
		const stamps = calls.updates.filter((u) => u.table === "tenant_notices");
		assertEquals(stamps.length, 1);
		assertEquals(stamps[0]?.payload, {
			email_status: "sent",
			emailed_at: json.emailedAt,
			resend_message_id: "resend-1",
		});
		assertEquals(stamps[0]?.filters, [{ op: "eq", column: "id", value: NOTICE_ID }]);
	}),
);

Deno.test(
	"rentIsLate false -> the Unpaid balance notice subject, layout title and attachment; kind stays late_rent",
	withFetchStub({}, async (stub) => {
		const { res, calls } = await run(
			baseScenario(),
			validBody({ rentIsLate: false }),
		);
		assertEquals(res.status, 200);
		assertEquals(stub.emails.length, 1);
		const email = stub.emails[0];
		assertEquals(email?.body.subject, "Unpaid balance notice from Olivia Owner");
		const attachments = email?.body.attachments;
		assert(Array.isArray(attachments));
		assertEquals(attachments[0].filename, "unpaid-balance-notice-2026-03.pdf");
		const html = emailHtml(stub);
		assertStringIncludes(html, "<title>Unpaid balance notice</title>");
		assert(!html.toLowerCase().includes("late rent"), "no late-rent wording");
		assertEquals(noticeInserts(calls)[0]?.kind, "late_rent");
	}),
);

Deno.test(
	"a Resend failure -> 502 email_failed, row failed",
	withFetchStub({ resendOk: false }, async (stub) => {
		const { res, json, calls } = await run(baseScenario());
		assertEquals(res.status, 502);
		assertEquals(json, { error: "An error occurred", code: "email_failed" });
		assertEquals(stub.emails.length, 1);
		assertEquals(noticeStamps(calls), [{ email_status: "failed" }]);
	}),
);

Deno.test(
	"a record insert error -> 500 generic, no send",
	withFetchStub({}, async (stub) => {
		const { res, json } = await run(
			baseScenario({ insertError: { message: "insert failed" } }),
		);
		assertEquals(res.status, 500);
		assertEquals(json, { error: "An error occurred" });
		assertEquals(stub.emails.length, 0);
	}),
);

// -----------------------------------------------------------------------------
// The S8 copy
// -----------------------------------------------------------------------------

Deno.test(
	"the S8 body: greeting, balance, reply line, not-a-legal-notice line, footer; no button and no link to a TenantFlow page",
	withFetchStub({}, async (stub) => {
		await run(baseScenario());
		const html = emailHtml(stub);
		assertStringIncludes(html, "Hello Ada,");
		assertStringIncludes(
			html,
			"Olivia Owner sent you the attached notice about a balance of $1,234.50 owed under your lease at 12 Elm St, Austin, TX, Unit 4B.",
		);
		assertStringIncludes(
			html,
			"If you have questions, reply to this email to reach Olivia Owner directly.",
		);
		assertStringIncludes(
			html,
			"This is a reminder of an unpaid balance under your lease. It is not a legal notice.",
		);
		assertStringIncludes(
			html,
			"Sent by TenantFlow on behalf of Olivia Owner. TenantFlow does not process payments.",
		);
		// The shared layout's only links are the support mailto; nothing points
		// at a TenantFlow page and there is no button.
		const hrefs = [...html.matchAll(/href="([^"]*)"/g)].map((m) => m[1]);
		assert(hrefs.every((h) => h === "mailto:support@tenantflow.app"), hrefs.join(","));
		assert(!html.includes("<table role=\"presentation\" cellpadding=\"0\" cellspacing=\"0\" border=\"0\" style=\"margin:8px 0 24px;\">"));
	}),
);

Deno.test(
	"the greeting falls back to the full name, then to no name",
	withFetchStub({}, async (stub) => {
		await run(
			baseScenario({
				leases: [leaseRow({ tenants: { first_name: null, last_name: null, name: "Ada Lane", email: "ada.lane@example.com" } })],
			}),
		);
		assertStringIncludes(emailHtml(stub), "Hello Ada Lane,");
		await run(
			baseScenario({
				leases: [leaseRow({ tenants: { first_name: " ", last_name: null, name: null, email: "ada.lane@example.com" } })],
			}),
			validBody({ resend: true }),
		);
		const second = stub.emails[1]?.body.html;
		assert(typeof second === "string");
		assertStringIncludes(second, "Hello,");
	}),
);

Deno.test(
	"markup in the tenant, owner and property values is escaped",
	withFetchStub({}, async (stub) => {
		await run(
			baseScenario({
				leases: [
					leaseRow({
						tenants: { first_name: "<img src=x>", last_name: null, name: null, email: "ada.lane@example.com" },
						units: {
							unit_number: "<b>4B</b>",
							properties: { name: "P", address_line1: "1 \"Main\" & Co", city: "Austin", state: "TX" },
						},
					}),
				],
				users: [ownerRow({ full_name: "<script>x</script>" })],
			}),
		);
		const html = emailHtml(stub);
		assertStringIncludes(html, "Hello &lt;img src=x&gt;,");
		assert(!html.includes("<img src=x>"));
		assert(!html.includes("<script>"));
		assertStringIncludes(html, "&lt;script&gt;x&lt;/script&gt; sent you");
		assertStringIncludes(html, "1 &quot;Main&quot; &amp; Co, Austin, TX, &lt;b&gt;4B&lt;/b&gt;.");
	}),
);

Deno.test(
	"an owner name carrying CR/LF yields a one-line subject",
	withFetchStub({}, async (stub) => {
		await run(
			baseScenario({
				users: [ownerRow({ full_name: "Olivia\r\nBcc: x@example.com\t" })],
			}),
		);
		const subject = stub.emails[0]?.body.subject;
		assert(typeof subject === "string");
		assert(!/[\r\n\t]/.test(subject), JSON.stringify(subject));
		assertEquals(subject, "Late rent notice from Olivia Bcc: x@example.com");
	}),
);

Deno.test(
	"an owner without a name is named by their email",
	withFetchStub({}, async (stub) => {
		await run(baseScenario({ users: [ownerRow({ full_name: null })] }));
		assertEquals(
			stub.emails[0]?.body.subject,
			"Late rent notice from olivia.owner@example.com",
		);
	}),
);

Deno.test(
	"no property address falls back to the property name, then to the unit alone",
	withFetchStub({}, async (stub) => {
		await run(
			baseScenario({
				leases: [
					leaseRow({
						units: { unit_number: null, properties: { name: "Elm Court", address_line1: null, city: null, state: null } },
					}),
				],
			}),
		);
		assertStringIncludes(emailHtml(stub), "owed under your lease at Elm Court, Unnamed unit.");
		await run(
			baseScenario({ leases: [leaseRow({ units: { unit_number: "Main House", properties: null } })] }),
			validBody({ resend: true }),
		);
		const second = stub.emails[1]?.body.html;
		assert(typeof second === "string");
		assertStringIncludes(second, "owed under your lease at Main House.");
	}),
);

Deno.test("the local unit-label rule matches formatUnitName on plan 11's inputs", () => {
	const cases: Array<[string | null, string]> = [
		["4B", "Unit 4B"],
		["Main House", "Main House"],
		["   ", "Unnamed unit"],
		["PH-A", "Unit PH-A"],
		["b2", "Unit b2"],
		["Loft", "Loft"],
		["#12", "Unit #12"],
		[" 4B", "Unit 4B"],
		[null, "Unnamed unit"],
		["\u00a04B", "Unit 4B"],
	];
	for (const [input, label] of cases) {
		assertEquals(formatUnitName(input), label, JSON.stringify(input));
	}
});
