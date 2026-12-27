// Unit tests for _shared/key-date-reminders.ts against a fake client and a
// stubbed Resend. No network.
//
// Run: deno test --allow-all --no-check \
//   --import-map=supabase/functions/deno.json \
//   supabase/functions/tests/key-date-reminders-test.ts

import { assertEquals, assertStringIncludes } from "jsr:@std/assert@1";
import { fakeSupabaseClient } from "./fake-supabase-client.ts";

Deno.env.set("RESEND_API_KEY", "test-key");
const { drainKeyDateReminders } = await import(
	"../_shared/key-date-reminders.ts"
);

const ROW = {
	id: "reminder-1",
	owner_user_id: "owner-1",
	owner_email: "owner@example.com",
	owner_name: "Olivia Owner",
	subscription_status: "active",
	subscription_plan: "growth",
	property_id: "property-1",
	property_name: "Maple <Court>",
	key_date_name: "Insurance",
	due_date: "2027-01-05",
	days_left: 7,
};

interface Setup {
	rows?: unknown[];
	settings?: Record<string, boolean> | null;
	settingsError?: { message: string };
	claimError?: { message: string };
	status?: number;
}

async function drain(setup: Setup) {
	const stamps: Array<Record<string, unknown>> = [];
	const sends: Array<{ key: string | null; body: Record<string, unknown> }> = [];
	const builder = (table: string) => {
		let payload: Record<string, unknown> | null = null;
		const b: Record<string, unknown> = {
			select: () => b,
			eq: () => b,
			update: (value: Record<string, unknown>) => {
				payload = value;
				return b;
			},
			maybeSingle: async () =>
				table === "notification_settings"
					? {
							data: setup.settingsError ? null : (setup.settings ?? null),
							error: setup.settingsError ?? null,
						}
					: { data: null, error: null },
			then: (resolve: (value: unknown) => void) => {
				if (payload) stamps.push({ table, ...payload });
				resolve({ data: null, error: null });
			},
		};
		return b;
	};
	const client = fakeSupabaseClient({
		from: builder,
		rpc: async (name: string) =>
			name === "claim_key_date_reminders"
				? {
						data: setup.claimError ? null : (setup.rows ?? [ROW]),
						error: setup.claimError ?? null,
					}
				: { data: false, error: null },
	});
	const realFetch = globalThis.fetch;
	globalThis.fetch = (async (_url: unknown, init?: RequestInit) => {
		sends.push({
			key: new Headers(init?.headers).get("Idempotency-Key"),
			body: JSON.parse(String(init?.body)),
		});
		return new Response(JSON.stringify({ id: "email-1" }), {
			status: setup.status ?? 200,
		});
	}) as typeof fetch;
	try {
		const result = await drainKeyDateReminders(client, "https://app.test");
		return { result, sends, stamps };
	} finally {
		globalThis.fetch = realFetch;
	}
}

Deno.test("sends one email, keyed by the row, and stamps it sent", async () => {
	const { result, sends, stamps } = await drain({});
	assertEquals(result, { processed: 1, sent: 1 });
	assertEquals(sends.length, 1);
	assertEquals(sends[0]?.key, "key-date-reminder-1");
	assertEquals(sends[0]?.body.subject, "Insurance due in 7 days: Maple <Court>");
	const html = String(sends[0]?.body.html);
	assertStringIncludes(html, "Maple &lt;Court&gt; is due in 7 days, January 5, 2027.");
	assertStringIncludes(html, "https://app.test/properties/property-1");
	assertEquals(html.includes("<Court>"), false);
	assertEquals(stamps.length, 1);
	assertEquals(stamps[0]?.delivery_status, "sent");
	assertEquals(stamps[0]?.table, "property_key_date_reminders");
});

const REFUSED: Array<[string, Setup]> = [
	["key date emails off", { settings: { email: true, key_dates: false } }],
	["all email off", { settings: { email: false, key_dates: true } }],
	["Starter plan", { rows: [{ ...ROW, subscription_plan: "starter" }] }],
	["lapsed plan", { rows: [{ ...ROW, subscription_status: "canceled" }] }],
];
for (const [name, setup] of REFUSED) {
	Deno.test(`${name}: no email, stamped suppressed`, async () => {
		const { sends, stamps } = await drain(setup);
		assertEquals(sends.length, 0);
		assertEquals(stamps.map((s) => s.delivery_status), ["suppressed"]);
	});
}

Deno.test("a failed settings read sends nothing and leaves the row to retry", async () => {
	const { sends, stamps } = await drain({ settingsError: { message: "x" } });
	assertEquals([sends.length, stamps.length], [0, 0]);
});

Deno.test("Resend down leaves the row to retry; a refusal ends it", async () => {
	assertEquals((await drain({ status: 500 })).stamps, []);
	assertEquals(
		(await drain({ status: 422 })).stamps.map((s) => s.delivery_status),
		["failed"],
	);
});

Deno.test("a bad row and a failed claim never throw", async () => {
	const { result, sends } = await drain({ rows: [{ id: "x" }, ROW] });
	assertEquals(result, { processed: 2, sent: 1 });
	assertEquals(sends.length, 1);
	assertEquals((await drain({ claimError: { message: "x" } })).result, {
		processed: 0,
		sent: 0,
	});
});
