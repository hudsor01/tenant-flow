// In-process tests for the late-rent email drain
// (supabase/functions/send-rent-late-alerts/index.ts), against a hand-rolled
// stateful fake SupabaseClient and a stubbed Resend fetch: no network, no
// `functions serve`, no deploy. Same conventions as send-lease-reminders-test.ts.
//
// Branches:
//   - missing or wrong Bearer -> 401, nothing read, nothing claimed
//   - flag off, cron body -> 200 skipped, no claim, zero sends (an ungated send fails here)
//   - flag off, one valid charge_id -> claim(p_limit 1, p_charge_id), every gate applies
//   - flag on -> claim(p_limit 100); each email gate layer stamps 'suppressed' with zero sends
//   - entitled + all clear -> one send keyed rent-late-<charge_id>, stamped 'sent', its
//     request carrying the send timeout's abort signal
//   - a refused send (a 4xx about the message) -> 'failed'; a retryable answer (401, 403,
//     409, 429, 5xx, no answer) stamps nothing and stays 'claimed' for a later run; a 2xx
//     with an unreadable body is still 'sent'
//   - further claims until a batch comes back short, each sized to the time left; no row
//     reached past the send deadline is sent; sends spaced apart; 3 stamp attempts; the
//     run registered with EdgeRuntime.waitUntil
//   - a gate lookup error or a thrown row error sends nothing and leaves the row claimed
//   - the email copy (UI-SPEC S9): escaped values, CTA, grace wording
//   - the drain never writes an in-app notification (SQL owns it, D-24)
//
// Run (on a machine whose repo root has a bun node_modules):
//   deno test --allow-all --no-check --node-modules-dir=none --no-lock \
//     --import-map=supabase/functions/deno.json \
//     supabase/functions/tests/send-rent-late-alerts-test.ts

import { assert, assertEquals, assertStringIncludes } from "jsr:@std/assert@1";
import type { SupabaseClient } from "@supabase/supabase-js";
import { fakeSupabaseClient } from "./fake-supabase-client.ts";

// validateEnv() caches its first call, so every required var is set before the
// import; DENO_TEST_NO_SERVE keeps the module from binding a listener.
Deno.env.set("DENO_TEST_NO_SERVE", "1");
Deno.env.set("SUPABASE_URL", "http://localhost");
Deno.env.set("SUPABASE_SERVICE_ROLE_KEY", "service-role-key");
Deno.env.set("NEXT_PUBLIC_APP_URL", "https://app.tenantflow.app/");
Deno.env.set("RESEND_API_KEY", "test-key");
Deno.env.set("RENT_LATE_INVOKE_SECRET", "late-secret");

const { handleRequest } = await import("../send-rent-late-alerts/index.ts");

const INVOKE_SECRET = "late-secret";
const APP_URL = "https://app.tenantflow.app";
const CHARGE_A = "11111111-1111-4111-8111-111111111111";
const CHARGE_B = "22222222-2222-4222-8222-222222222222";
const LEASE_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

interface ClaimRow {
	charge_id: unknown;
	lease_id: unknown;
	owner_user_id: unknown;
	late_on: unknown;
	attempt_count: unknown;
	owner_email: unknown;
	owner_name: unknown;
	subscription_status: unknown;
	subscription_plan: unknown;
	tenant_name: unknown;
	property_name: unknown;
	unit_label: unknown;
	amount: unknown;
	due_date: unknown;
	grace_days: unknown;
}

interface Scenario {
	/** app_config.rent_late_delivery_enabled; null = no row. */
	flagValue: string | null;
	claimed: ClaimRow[];
	/** Later claims' rows, one array per call after the first (default: none). */
	laterBatches?: ClaimRow[][];
	claimError: { message: string } | null;
	suppressed: boolean;
	suppressedError: { message: string } | null;
	/** Throw from the is_notification_suppressed rpc (a non-PostgREST failure). */
	suppressedThrowsFor: string | null;
	emailSuppression: { email: string } | null;
	emailSuppressionError: { message: string } | null;
	notificationSettings: Record<string, boolean> | null;
	notificationSettingsError: { message: string } | null;
	/** A settings payload that is not an object (overrides notificationSettings). */
	notificationSettingsRaw?: unknown;
	/** How many rent_late_alerts stamp writes fail before one succeeds. */
	stampFailures?: number;
}

interface UpdateCall {
	table: string;
	payload: Record<string, unknown>;
	filters: Array<[string, unknown]>;
}

interface FakeCalls {
	rpcs: Array<{ name: string; args: Record<string, unknown> }>;
	updates: UpdateCall[];
	tables: string[];
	selects: Array<{ table: string; columns: string }>;
}

function makeClient(scenario: Scenario): {
	client: SupabaseClient;
	calls: FakeCalls;
} {
	const calls: FakeCalls = { rpcs: [], updates: [], tables: [], selects: [] };
	let stampFailuresLeft = scenario.stampFailures ?? 0;

	const builder = (table: string) => {
		calls.tables.push(table);
		const filters: Array<[string, unknown]> = [];
		let updatePayload: Record<string, unknown> | null = null;
		const b: Record<string, unknown> = {
			select: (columns: string) => {
				calls.selects.push({ table, columns });
				return b;
			},
			eq: (col: string, val: unknown) => {
				filters.push([col, val]);
				return b;
			},
			update: (payload: Record<string, unknown>) => {
				updatePayload = payload;
				return b;
			},
			maybeSingle: async () => {
				if (table === "app_config") {
					return {
						data: scenario.flagValue === null ? null : { value: scenario.flagValue },
						error: null,
					};
				}
				if (table === "email_suppressions") {
					return scenario.emailSuppressionError
						? { data: null, error: scenario.emailSuppressionError }
						: { data: scenario.emailSuppression, error: null };
				}
				if (table === "notification_settings") {
					return scenario.notificationSettingsError
						? { data: null, error: scenario.notificationSettingsError }
						: {
								data:
									scenario.notificationSettingsRaw !== undefined
										? scenario.notificationSettingsRaw
										: scenario.notificationSettings,
								error: null,
							};
				}
				return { data: null, error: null };
			},
			// Awaiting an update chain (the delivery stamp) lands here.
			then: (resolve: (v: { data: null; error: { message: string } | null }) => void) => {
				if (updatePayload) {
					calls.updates.push({ table, payload: updatePayload, filters: [...filters] });
					if (table === "rent_late_alerts" && stampFailuresLeft > 0) {
						stampFailuresLeft -= 1;
						resolve({ data: null, error: { message: "transient" } });
						return;
					}
				}
				resolve({ data: null, error: null });
			},
		};
		return b;
	};

	const client = fakeSupabaseClient({
		from: (table: string) => builder(table),
		rpc: async (name: string, args: Record<string, unknown>) => {
			calls.rpcs.push({ name, args });
			if (name === "claim_rent_late_alerts") {
				if (scenario.claimError) return { data: null, error: scenario.claimError };
				const call = calls.rpcs.filter((r) => r.name === "claim_rent_late_alerts").length;
				const batch = call === 1 ? scenario.claimed : (scenario.laterBatches?.[call - 2] ?? []);
				return { data: batch, error: null };
			}
			if (name === "is_notification_suppressed") {
				if (scenario.suppressedThrowsFor === args.p_email) {
					throw new Error("socket closed");
				}
				return scenario.suppressedError
					? { data: null, error: scenario.suppressedError }
					: { data: scenario.suppressed, error: null };
			}
			return { data: null, error: null };
		},
	});

	return { client, calls };
}

interface ResendCapture {
	idempotencyKeys: Array<string | null>;
	bodies: Array<Record<string, unknown>>;
	/** Each request's abort signal, or null when it had none. */
	signals: Array<AbortSignal | null>;
}

function withResendStub(
	opts: { ok: boolean; status?: number; body?: string; throws?: boolean },
	fn: (fetchCount: () => number, captured: ResendCapture) => Promise<void>,
): () => Promise<void> {
	return async () => {
		const prevFetch = globalThis.fetch;
		let count = 0;
		const captured: ResendCapture = { idempotencyKeys: [], bodies: [], signals: [] };
		globalThis.fetch = async (
			_url: string | URL | Request,
			init?: RequestInit,
		): Promise<Response> => {
			count++;
			const headers = new Headers(init?.headers);
			captured.idempotencyKeys.push(headers.get("Idempotency-Key"));
			if (typeof init?.body === "string") captured.bodies.push(JSON.parse(init.body));
			captured.signals.push(init?.signal ?? null);
			// What fetch throws when the send timeout's signal fires.
			if (opts.throws) throw new DOMException("Signal timed out.", "TimeoutError");
			return new Response(opts.body ?? JSON.stringify({ id: `email-${count}` }), {
				status: opts.ok ? 200 : (opts.status ?? 422),
			});
		};
		try {
			await fn(() => count, captured);
		} finally {
			globalThis.fetch = prevFetch;
		}
	};
}

function makeReq(bearer: string | null, body?: string): Request {
	const headers: Record<string, string> = { "Content-Type": "application/json" };
	if (bearer !== null) headers["Authorization"] = bearer;
	return new Request(`${APP_URL}/functions/v1/send-rent-late-alerts`, {
		method: "POST",
		headers,
		body,
	});
}

const AUTH = `Bearer ${INVOKE_SECRET}`;

function claimRow(overrides: Partial<ClaimRow> = {}): ClaimRow {
	return {
		charge_id: CHARGE_A,
		lease_id: LEASE_A,
		owner_user_id: "owner-1",
		late_on: "2026-12-12",
		attempt_count: 1,
		owner_email: "owner@example.com",
		owner_name: "Olivia Owner",
		subscription_status: "active",
		subscription_plan: "growth",
		tenant_name: "Ada Lane",
		property_name: "Elm Court",
		unit_label: "Unit 4B",
		amount: 1234.5,
		due_date: "2026-12-10",
		grace_days: 2,
		...overrides,
	};
}

function scenario(overrides: Partial<Scenario> = {}): Scenario {
	return {
		flagValue: "true",
		claimed: [claimRow()],
		claimError: null,
		suppressed: false,
		suppressedError: null,
		suppressedThrowsFor: null,
		emailSuppression: null,
		emailSuppressionError: null,
		notificationSettings: null,
		notificationSettingsError: null,
		...overrides,
	};
}

function stamps(calls: FakeCalls): UpdateCall[] {
	return calls.updates.filter((u) => u.table === "rent_late_alerts");
}

function claimCalls(calls: FakeCalls) {
	return calls.rpcs.filter((r) => r.name === "claim_rent_late_alerts");
}

/** Nothing in the drain may write an in-app notification. */
function assertNoInApp(calls: FakeCalls): void {
	assert(!calls.rpcs.some((r) => r.name.includes("notification") && r.name !== "is_notification_suppressed"));
	assert(!calls.tables.includes("notifications"));
}

function assertSuppressed(calls: FakeCalls, fetchCount: () => number): void {
	assertEquals(fetchCount(), 0);
	const s = stamps(calls);
	assertEquals(s.length, 1);
	assertEquals(s[0]?.payload, { delivery_status: "suppressed" });
	assertEquals(s[0]?.filters, [
		["charge_id", CHARGE_A],
		["delivery_status", "claimed"],
	]);
}

async function run(
	s: Scenario,
	body?: string,
	sendSpacingMs = 0,
	now: () => number = () => 0,
) {
	const { client, calls } = makeClient(s);
	const res = await handleRequest(makeReq(AUTH, body), {
		createClient: () => client,
		sendSpacingMs,
		now,
	});
	return { res, calls, json: await res.json() };
}

// --- auth -------------------------------------------------------------------

Deno.test(
	"send-rent-late-alerts: missing Bearer -> 401, nothing read or claimed",
	withResendStub({ ok: true }, async (fetchCount) => {
		const { client, calls } = makeClient(scenario());
		const res = await handleRequest(makeReq(null), { createClient: () => client });
		assertEquals(res.status, 401);
		assertEquals(await res.json(), { error: "unauthorized" });
		assertEquals(calls.rpcs.length, 0);
		assertEquals(calls.tables.length, 0);
		assertEquals(fetchCount(), 0);
	}),
);

Deno.test(
	"send-rent-late-alerts: wrong Bearer (even with a charge_id) -> 401, nothing claimed",
	withResendStub({ ok: true }, async (fetchCount) => {
		for (const bearer of [
			"Bearer wrong-secret",
			"late-secret",
			`Bearer ${INVOKE_SECRET}x`,
			`bearer ${INVOKE_SECRET}`,
			"Bearer drain-secret",
		]) {
			const { client, calls } = makeClient(scenario());
			const res = await handleRequest(
				makeReq(bearer, JSON.stringify({ charge_id: CHARGE_A })),
				{ createClient: () => client },
			);
			assertEquals(res.status, 401, bearer);
			assertEquals(calls.rpcs.length, 0);
			assertEquals(calls.tables.length, 0);
		}
		assertEquals(fetchCount(), 0);
	}),
);

// --- the delivery flag ------------------------------------------------------

Deno.test(
	"send-rent-late-alerts: flag 'false', empty body -> 200 skipped, no claim, zero sends",
	withResendStub({ ok: true }, async (fetchCount) => {
		const { res, calls, json } = await run(scenario({ flagValue: "false" }));
		assertEquals(res.status, 200);
		assertEquals(json, { ok: true, skipped: true });
		assertEquals(claimCalls(calls).length, 0);
		assertEquals(stamps(calls).length, 0);
		assertEquals(fetchCount(), 0);
	}),
);

Deno.test(
	"send-rent-late-alerts: flag missing or not exactly 'true' -> skipped",
	withResendStub({ ok: true }, async (fetchCount) => {
		for (const flagValue of [null, "", "TRUE", "true ", "1", "yes"]) {
			const { res, calls, json } = await run(scenario({ flagValue }));
			assertEquals(res.status, 200, String(flagValue));
			assertEquals(json, { ok: true, skipped: true });
			assertEquals(claimCalls(calls).length, 0);
		}
		assertEquals(fetchCount(), 0);
	}),
);

Deno.test(
	"send-rent-late-alerts: flag 'false' with a body that is not one valid charge_id -> skipped",
	withResendStub({ ok: true }, async (fetchCount) => {
		for (const body of [
			"{}",
			"not json",
			"null",
			"[]",
			JSON.stringify({ charge_id: "not-a-uuid" }),
			JSON.stringify({ charge_id: 42 }),
			JSON.stringify({ charge_id: `${CHARGE_A}x` }),
			JSON.stringify({ charge_id: ` ${CHARGE_A}` }),
			JSON.stringify([{ charge_id: CHARGE_A }]),
		]) {
			const { res, calls, json } = await run(scenario({ flagValue: "false" }), body);
			assertEquals(res.status, 200, body);
			assertEquals(json, { ok: true, skipped: true }, body);
			assertEquals(claimCalls(calls).length, 0, body);
		}
		assertEquals(fetchCount(), 0);
	}),
);

Deno.test(
	"send-rent-late-alerts: flag 'false' + one charge_id -> claim(p_limit 1, p_charge_id), sent through the gate",
	withResendStub({ ok: true }, async (fetchCount, captured) => {
		const { res, calls, json } = await run(
			scenario({ flagValue: "false" }),
			JSON.stringify({ charge_id: CHARGE_A }),
		);
		assertEquals(res.status, 200);
		assertEquals(json, { ok: true, processed: 1, sent: 1 });
		assertEquals(claimCalls(calls), [
			{ name: "claim_rent_late_alerts", args: { p_limit: 1, p_charge_id: CHARGE_A } },
		]);
		// The seam skips the flag read entirely.
		assert(!calls.tables.includes("app_config"));
		// Every gate layer still ran.
		assert(calls.rpcs.some((r) => r.name === "is_notification_suppressed"));
		assert(calls.tables.includes("email_suppressions"));
		assert(calls.tables.includes("notification_settings"));
		assertEquals(fetchCount(), 1);
		assertEquals(captured.idempotencyKeys, [`rent-late-${CHARGE_A}`]);
	}),
);

Deno.test(
	"send-rent-late-alerts: the charge_id seam still applies the gate (not entitled -> suppressed)",
	withResendStub({ ok: true }, async (fetchCount) => {
		const { calls } = await run(
			scenario({ flagValue: "false", claimed: [claimRow({ subscription_plan: "starter" })] }),
			JSON.stringify({ charge_id: CHARGE_A.toUpperCase() }),
		);
		assertEquals(claimCalls(calls)[0]?.args, { p_limit: 1, p_charge_id: CHARGE_A.toUpperCase() });
		assertSuppressed(calls, fetchCount);
	}),
);

Deno.test(
	"send-rent-late-alerts: flag 'true' -> claim(p_limit 100) with no charge filter",
	withResendStub({ ok: true }, async () => {
		const { calls } = await run(scenario());
		assertEquals(claimCalls(calls), [
			{ name: "claim_rent_late_alerts", args: { p_limit: 100 } },
		]);
		const flagRead = calls.selects.find((s) => s.table === "app_config");
		assertEquals(flagRead?.columns, "value");
	}),
);

Deno.test(
	"send-rent-late-alerts: a full batch is followed by another claim until one comes back short",
	withResendStub({ ok: true }, async (fetchCount) => {
		const batch = (from: number, count: number) =>
			Array.from({ length: count }, (_, i) =>
				claimRow({ charge_id: `11111111-1111-4111-8111-${String(from + i).padStart(12, "0")}` }),
			);
		const { json, calls } = await run(
			scenario({ claimed: batch(0, 100), laterBatches: [batch(100, 100), batch(200, 3)] }),
		);
		assertEquals(claimCalls(calls).length, 3);
		for (const call of claimCalls(calls)) {
			assertEquals(call.args, { p_limit: 100 });
		}
		assertEquals(json, { ok: true, processed: 203, sent: 203 });
		assertEquals(fetchCount(), 203);
	}),
);

// --- sending ----------------------------------------------------------------

Deno.test(
	"send-rent-late-alerts: entitled owner -> one send keyed rent-late-<charge_id>, stamped sent",
	withResendStub({ ok: true }, async (fetchCount, captured) => {
		const { res, calls, json } = await run(scenario());
		assertEquals(res.status, 200);
		assertEquals(json, { ok: true, processed: 1, sent: 1 });
		assertEquals(fetchCount(), 1);
		assertEquals(captured.idempotencyKeys, [`rent-late-${CHARGE_A}`]);
		// The send timeout (SEND_TIMEOUT_MS) reaches the request as its signal.
		const signal = captured.signals[0];
		assert(signal instanceof AbortSignal, "the send carries an abort signal");
		assert(!signal.aborted);
		const body = captured.bodies[0];
		assertEquals(body?.to, ["owner@example.com"]);
		assertEquals(body?.tags, [{ name: "type", value: "rent_late" }]);
		const s = stamps(calls);
		assertEquals(s.length, 1);
		assertEquals(s[0]?.payload.delivery_status, "sent");
		assertEquals(s[0]?.payload.resend_message_id, "email-1");
		const emailedAt = s[0]?.payload.emailed_at;
		assert(typeof emailedAt === "string" && !Number.isNaN(Date.parse(emailedAt)));
		assertEquals(s[0]?.filters, [
			["charge_id", CHARGE_A],
			["delivery_status", "claimed"],
		]);
		// The settings read asks for the late-rent column, never the leases one.
		const settingsRead = calls.selects.find((x) => x.table === "notification_settings");
		assertEquals(settingsRead?.columns, "email, rent_late");
		assertNoInApp(calls);
	}),
);

Deno.test(
	"send-rent-late-alerts: trialing Max owner is entitled",
	withResendStub({ ok: true }, async (fetchCount) => {
		await run(scenario({ claimed: [claimRow({ subscription_status: "trialing", subscription_plan: "max" })] }));
		assertEquals(fetchCount(), 1);
	}),
);

Deno.test(
	"send-rent-late-alerts: muting lease reminders does not mute late-rent emails",
	withResendStub({ ok: true }, async (fetchCount) => {
		await run(scenario({ notificationSettings: { email: true, leases: false, rent_late: true } }));
		assertEquals(fetchCount(), 1);
	}),
);

Deno.test(
	"send-rent-late-alerts: a refused send (422) -> stamped failed, not counted, error kept out of the response",
	withResendStub({ ok: false, status: 422 }, async (fetchCount) => {
		const { res, calls, json } = await run(scenario());
		assertEquals(res.status, 200);
		assertEquals(json, { ok: true, processed: 1, sent: 0 });
		assertEquals(fetchCount(), 1);
		const s = stamps(calls);
		assertEquals(s.length, 1);
		assertEquals(s[0]?.payload, { delivery_status: "failed" });
		assertEquals(s[0]?.filters, [
			["charge_id", CHARGE_A],
			["delivery_status", "claimed"],
		]);
	}),
);

Deno.test(
	"send-rent-late-alerts: a failed 'sent' stamp is written again, so the next run does not re-send",
	withResendStub({ ok: true }, async (fetchCount) => {
		const { json, calls } = await run(scenario({ stampFailures: 2 }));
		assertEquals(json, { ok: true, processed: 1, sent: 1 });
		assertEquals(fetchCount(), 1);
		const s = stamps(calls);
		assertEquals(s.length, 3);
		for (const stamp of s) {
			assertEquals(stamp.payload.delivery_status, "sent");
			assertEquals(stamp.filters, [
				["charge_id", CHARGE_A],
				["delivery_status", "claimed"],
			]);
		}
	}),
);

Deno.test(
	"send-rent-late-alerts: a stamp that keeps failing stops after three writes",
	withResendStub({ ok: true }, async (fetchCount) => {
		const { json, calls } = await run(scenario({ stampFailures: 5 }));
		assertEquals(json, { ok: true, processed: 1, sent: 1 });
		assertEquals(fetchCount(), 1);
		assertEquals(stamps(calls).length, 3);
	}),
);

for (const status of [401, 403, 409, 429, 500, 503]) {
	Deno.test(
		`send-rent-late-alerts: a retryable Resend answer (${status}) stamps nothing, so a later run retries`,
		withResendStub({ ok: false, status }, async (fetchCount) => {
			const { json, calls } = await run(scenario());
			assertEquals(json, { ok: true, processed: 1, sent: 0 });
			assertEquals(fetchCount(), 1);
			assertEquals(stamps(calls).length, 0);
		}),
	);
}

Deno.test(
	"send-rent-late-alerts: no answer from Resend (a timeout) stamps nothing, so a later run retries",
	withResendStub({ ok: false, throws: true }, async (fetchCount) => {
		const { json, calls } = await run(scenario());
		assertEquals(json, { ok: true, processed: 1, sent: 0 });
		assertEquals(fetchCount(), 1);
		assertEquals(stamps(calls).length, 0);
	}),
);

Deno.test(
	"send-rent-late-alerts: sends are spaced apart, under Resend's team rate limit",
	withResendStub({ ok: true }, async (fetchCount) => {
		const rows = [0, 1, 2].map((i) =>
			claimRow({ charge_id: `11111111-1111-4111-8111-00000000000${i}` }),
		);
		const started = Date.now();
		const { json } = await run(scenario({ claimed: rows }), undefined, 60, Date.now);
		assertEquals(json, { ok: true, processed: 3, sent: 3 });
		assertEquals(fetchCount(), 3);
		// Three sends, two gaps of at least 60 ms.
		assert(Date.now() - started >= 120);
	}),
);

Deno.test(
	"send-rent-late-alerts: a 2xx with an unreadable body is a send, stamped sent, never retried",
	withResendStub({ ok: true, body: "<html>gateway</html>" }, async (fetchCount) => {
		const { json, calls } = await run(scenario());
		assertEquals(json, { ok: true, processed: 1, sent: 1 });
		assertEquals(fetchCount(), 1);
		const s = stamps(calls);
		assertEquals(s.length, 1);
		assertEquals(s[0]?.payload.delivery_status, "sent");
		assertEquals(s[0]?.payload.resend_message_id, "");
	}),
);

/**
 * A clock that reads `first` for the run's start and its first claim's size
 * (two reads), then `later` for everything after.
 */
function clockFrom(first: number, later: number): () => number {
	let reads = 0;
	return () => (reads++ < 2 ? first : later);
}

Deno.test(
	"send-rent-late-alerts: a claim takes no more rows than the time left allows",
	withResendStub({ ok: true }, async () => {
		const full = Array.from({ length: 100 }, (_, i) =>
			claimRow({ charge_id: `11111111-1111-4111-8111-${String(i).padStart(12, "0")}` }),
		);
		const { calls } = await run(
			scenario({ claimed: full, laterBatches: [[]] }),
			undefined,
			0,
			clockFrom(0, 95_500),
		);
		// 4.5 s of the 100 s budget left at 1 s a row: a claim of 4.
		assertEquals(
			claimCalls(calls).map((c) => c.args),
			[{ p_limit: 100 }, { p_limit: 4 }],
		);
	}),
);

Deno.test(
	"send-rent-late-alerts: a row reached past the send deadline is not sent; the rows stay claimed",
	withResendStub({ ok: true }, async (fetchCount) => {
		const rows = [0, 1, 2].map((i) =>
			claimRow({ charge_id: `11111111-1111-4111-8111-00000000000${i}` }),
		);
		const { json, calls } = await run(
			scenario({ claimed: rows }),
			undefined,
			0,
			clockFrom(0, 121_000),
		);
		assertEquals(json, { ok: true, processed: 3, sent: 0 });
		assertEquals(fetchCount(), 0);
		assertEquals(stamps(calls).length, 0);
	}),
);

Deno.test(
	"send-rent-late-alerts: the run is kept running past its caller with EdgeRuntime.waitUntil",
	withResendStub({ ok: true }, async () => {
		const registered: Array<Promise<unknown>> = [];
		Reflect.set(globalThis, "EdgeRuntime", {
			waitUntil: (task: Promise<unknown>) => {
				registered.push(task);
			},
		});
		try {
			const { client } = makeClient(scenario());
			const res = await handleRequest(makeReq(AUTH), {
				createClient: () => client,
				sendSpacingMs: 0,
			});
			assertEquals(registered.length, 1);
			// The registered run is the one the caller waited for.
			assertEquals(await registered[0], res);
			assertEquals(res.status, 200);

			// A refused request starts no run.
			const { client: refused } = makeClient(scenario());
			await handleRequest(makeReq("Bearer wrong"), { createClient: () => refused });
			assertEquals(registered.length, 1);
		} finally {
			Reflect.deleteProperty(globalThis, "EdgeRuntime");
		}
	}),
);

// --- the email gate ---------------------------------------------------------

Deno.test(
	"send-rent-late-alerts: Starter plan -> suppressed, zero sends",
	withResendStub({ ok: true }, async (fetchCount) => {
		const { calls } = await run(scenario({ claimed: [claimRow({ subscription_plan: "starter" })] }));
		assertSuppressed(calls, fetchCount);
		assertNoInApp(calls);
	}),
);

Deno.test(
	"send-rent-late-alerts: Growth owner past_due or canceled -> suppressed, zero sends",
	withResendStub({ ok: true }, async (fetchCount) => {
		for (const status of ["past_due", "canceled", null]) {
			const { calls } = await run(scenario({ claimed: [claimRow({ subscription_status: status })] }));
			assertSuppressed(calls, fetchCount);
		}
	}),
);

Deno.test(
	"send-rent-late-alerts: is_notification_suppressed -> suppressed, zero sends",
	withResendStub({ ok: true }, async (fetchCount) => {
		const { calls } = await run(scenario({ suppressed: true }));
		assertSuppressed(calls, fetchCount);
	}),
);

Deno.test(
	"send-rent-late-alerts: bounced address -> suppressed, zero sends",
	withResendStub({ ok: true }, async (fetchCount) => {
		const { calls } = await run(scenario({ emailSuppression: { email: "owner@example.com" } }));
		assertSuppressed(calls, fetchCount);
	}),
);

Deno.test(
	"send-rent-late-alerts: rent_late=false or email=false -> suppressed, zero sends",
	withResendStub({ ok: true }, async (fetchCount) => {
		for (const notificationSettings of [
			{ email: true, leases: true, rent_late: false },
			{ email: false, leases: true, rent_late: true },
		]) {
			const { calls } = await run(scenario({ notificationSettings }));
			assertSuppressed(calls, fetchCount);
		}
	}),
);

Deno.test(
	"send-rent-late-alerts: a gate lookup error sends nothing and leaves the row claimed (no stamp)",
	withResendStub({ ok: true }, async (fetchCount) => {
		for (const overrides of [
			{ suppressedError: { message: "timeout" } },
			{ emailSuppressionError: { message: "timeout" } },
			{ notificationSettingsError: { message: "timeout" } },
		]) {
			const { calls, json } = await run(scenario(overrides));
			assertEquals(json, { ok: true, processed: 1, sent: 0 });
			assertEquals(stamps(calls), [], JSON.stringify(overrides));
		}
		assertEquals(fetchCount(), 0);
	}),
);

Deno.test(
	"send-rent-late-alerts: an undecidable row stays claimed while the next row still sends",
	withResendStub({ ok: true }, async (fetchCount, captured) => {
		const { calls, json } = await run(
			scenario({
				notificationSettingsError: { message: "timeout" },
				claimed: [claimRow(), claimRow({ charge_id: CHARGE_B, subscription_plan: "starter" })],
			}),
		);
		assertEquals(json, { ok: true, processed: 2, sent: 0 });
		assertEquals(fetchCount(), 0);
		assertEquals(captured.idempotencyKeys, []);
		// Only the refused row (Starter, decided before any lookup) is stamped.
		const s = stamps(calls);
		assertEquals(s.length, 1);
		assertEquals(s[0]?.filters[0], ["charge_id", CHARGE_B]);
		assertEquals(s[0]?.payload, { delivery_status: "suppressed" });
	}),
);

Deno.test(
	"send-rent-late-alerts: an unreadable settings row is undecidable, not a refusal",
	withResendStub({ ok: true }, async (fetchCount) => {
		const { calls } = await run(scenario({ notificationSettingsRaw: "not-an-object" }));
		assertEquals(fetchCount(), 0);
		assertEquals(stamps(calls), []);
	}),
);

Deno.test(
	"send-rent-late-alerts: a thrown row error leaves that row claimed and the batch continues",
	withResendStub({ ok: true }, async (fetchCount, captured) => {
		const { json, calls } = await run(
			scenario({
				suppressedThrowsFor: "first@example.com",
				claimed: [
					claimRow({ owner_email: "first@example.com" }),
					claimRow({ charge_id: CHARGE_B, owner_email: "second@example.com" }),
				],
			}),
		);
		assertEquals(json, { ok: true, processed: 2, sent: 1 });
		assertEquals(fetchCount(), 1);
		assertEquals(captured.idempotencyKeys, [`rent-late-${CHARGE_B}`]);
		const s = stamps(calls);
		assertEquals(s.length, 1);
		assertEquals(s[0]?.filters[0], ["charge_id", CHARGE_B]);
	}),
);

Deno.test(
	"send-rent-late-alerts: a malformed claim row is left claimed; the rest still send",
	withResendStub({ ok: true }, async (fetchCount, captured) => {
		const { json, calls } = await run(
			scenario({
				claimed: [
					claimRow({ owner_email: null }),
					claimRow({ charge_id: "not-a-uuid" }),
					claimRow({ amount: "lots" }),
					claimRow({ due_date: "12/10/2026" }),
					claimRow({ charge_id: CHARGE_B }),
				],
			}),
		);
		assertEquals(json, { ok: true, processed: 5, sent: 1 });
		assertEquals(fetchCount(), 1);
		assertEquals(captured.idempotencyKeys, [`rent-late-${CHARGE_B}`]);
		assertEquals(stamps(calls).length, 1);
	}),
);

Deno.test(
	"send-rent-late-alerts: a claim error -> 500 with the generic body only",
	withResendStub({ ok: true }, async (fetchCount) => {
		const { res, json } = await run(
			scenario({ claimError: { message: "relation rent_late_alerts does not exist" } }),
		);
		assertEquals(res.status, 500);
		assertEquals(json, { error: "An error occurred" });
		assertEquals(fetchCount(), 0);
	}),
);

Deno.test(
	"send-rent-late-alerts: nothing claimed -> 200, zero sends",
	withResendStub({ ok: true }, async (fetchCount) => {
		const { json } = await run(scenario({ claimed: [] }));
		assertEquals(json, { ok: true, processed: 0, sent: 0 });
		assertEquals(fetchCount(), 0);
	}),
);

// --- the email (UI-SPEC S9) -------------------------------------------------

async function emailFor(row: ClaimRow): Promise<{ subject: string; html: string }> {
	let out = { subject: "", html: "" };
	await withResendStub({ ok: true }, async (_count, captured) => {
		await run(scenario({ claimed: [row] }));
		const body = captured.bodies[0];
		assert(body, "an email was sent");
		out = { subject: String(body.subject), html: String(body.html) };
	})();
	return out;
}

Deno.test("send-rent-late-alerts: S9 subject, heading, body, CTA, secondary line and footer", async () => {
	const { subject, html } = await emailFor(claimRow());
	assertEquals(subject, "Rent is late: Elm Court, Unit 4B");
	assertStringIncludes(html, ">Rent is late</h1>");
	assertStringIncludes(
		html,
		"Rent of $1,234.50 due December 10, 2026 for Ada Lane at Elm Court, Unit 4B is past its 2-day grace period and has not been paid in full.",
	);
	assertStringIncludes(html, `href="${APP_URL}/leases/${LEASE_A}?tab=ledger"`);
	assertStringIncludes(html, ">Open the ledger</a>");
	assertStringIncludes(
		html,
		"From the ledger you can record a payment or send your tenant a late rent notice.",
	);
	assertStringIncludes(
		html,
		"You get this email because Late Rent emails are on in Settings &gt; Notifications. Turning them off there keeps the in-app alert.",
	);
	for (const banned of ["unpaid rent", "paid rent", "pay rent", "collect rent", "record rent"]) {
		assert(!html.toLowerCase().includes(banned), banned);
		assert(!subject.toLowerCase().includes(banned), banned);
	}
});

Deno.test("send-rent-late-alerts: grace 0 reads 'is past due'; grace 5 reads the 5-day grace period", async () => {
	const zero = await emailFor(claimRow({ grace_days: 0 }));
	assertStringIncludes(zero.html, "for Ada Lane at Elm Court, Unit 4B is past due and has not been paid in full.");
	assert(!zero.html.includes("grace period"));
	const five = await emailFor(claimRow({ grace_days: 5 }));
	assertStringIncludes(five.html, "is past its 5-day grace period and has not been paid in full.");
});

Deno.test("send-rent-late-alerts: every value in the HTML is escaped", async () => {
	const { subject, html } = await emailFor(
		claimRow({
			tenant_name: "<b>X</b>",
			property_name: `Elm "Court" & Co`,
			unit_label: "<img src=x onerror=alert(1)>",
			owner_name: "<script>alert(1)</script>",
		}),
	);
	assertStringIncludes(html, "for &lt;b&gt;X&lt;/b&gt; at Elm &quot;Court&quot; &amp; Co, &lt;img src=x onerror=alert(1)&gt;");
	assert(!html.includes("<b>X</b>"));
	assert(!html.includes("<img src=x"));
	assert(!html.includes("<script>"));
	// The subject is plain text; Resend does not render it as HTML.
	assertEquals(subject, `Rent is late: Elm "Court" & Co, <img src=x onerror=alert(1)>`);
});

Deno.test("send-rent-late-alerts: no tenant name drops 'for'; no property drops the property", async () => {
	const { subject, html } = await emailFor(
		claimRow({ tenant_name: null, property_name: null, unit_label: "Unnamed unit", amount: "800", grace_days: 0, due_date: "2026-01-05" }),
	);
	assertEquals(subject, "Rent is late: Unnamed unit");
	assertStringIncludes(html, "Rent of $800.00 due January 5, 2026 at Unnamed unit is past due and has not been paid in full.");
});
