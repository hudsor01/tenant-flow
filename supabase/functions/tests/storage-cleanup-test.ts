// Unit tests for the storage-cleanup Edge Function
// (supabase/functions/storage-cleanup/index.ts), in process against a
// hand-rolled fake SupabaseClient: no network, no `functions serve`, no
// deploy.
//
//   - not POST -> 405, nothing read
//   - no Authorization header, or one that is not `Bearer <token>` -> 401
//     before a client is created or app_config is read
//   - secret missing or blank in app_config -> 401 whatever the header
//   - Bearer mismatch -> 401, nothing claimed
//   - claim -> remove per bucket -> settle done; stops on a short claim
//   - a failed remove settles its batch as failed with a sanitized error,
//     never the raw message, and the other bucket's batch still settles done
//   - an unsafe name is never sent to Storage, is settled failed and is
//     reported (storage_cleanup_unsafe_path) by bucket and count, no path
//   - the rows a settle parks (its returned count, for a failed remove or an
//     unsafe name) are reported parked (storage_cleanup_parked) once, by
//     bucket and count; a settle that parks none reports nothing
//   - a run that stops between its claim and its settle (a settle error)
//     reports nothing parked: parking is the settle's, and the database side
//     (a lost claim never parks a row) is the replay's
//   - a full claim claims again, up to the round cap
//   - a claim error or a malformed claim is a generic 500, and so is a
//     settle that returns no parked count
//   - a remove past its deadline is a failed remove (TimeoutError), settled
//     and reported; a claim or the secret read past its deadline is a
//     generic 500
//   - the run is registered with EdgeRuntime.waitUntil, so it outlives a
//     caller that stops waiting, and the caller that waits gets its counts
//
// Run: deno test --allow-all --no-check \
//   --import-map=supabase/functions/deno.json \
//   supabase/functions/tests/storage-cleanup-test.ts

import { assert, assertEquals } from "jsr:@std/assert@1";
import { fakeSupabaseClient } from "./fake-supabase-client.ts";

Deno.env.set("DENO_TEST_NO_SERVE", "1");
Deno.env.set("SUPABASE_URL", "http://localhost");
Deno.env.set("SUPABASE_SERVICE_ROLE_KEY", "service-role-key");

const { handleRequest } = await import("../storage-cleanup/index.ts");

const SECRET = "a".repeat(64);

interface Row {
	id: number;
	bucket_id: string;
	object_path: string;
}

interface Scenario {
	secret: string | null;
	/** Each claim's answer, in order; past the end, an empty claim. */
	claims: Array<{ data: unknown; error: unknown }>;
	/** Buckets whose remove fails. */
	failingBuckets?: ReadonlySet<string>;
	/** Buckets whose remove never answers. */
	hangingBuckets?: ReadonlySet<string>;
	/** The claim never answers. */
	hangingClaim?: boolean;
	/** The secret read never answers. */
	hangingSecret?: boolean;
	/**
	 * Each settle's answer, in order; past the end, 0 parked and no error. A
	 * number is the parked count the settle returns.
	 */
	settles?: Array<{ data: unknown; error: unknown }>;
}

interface Recorded {
	claims: unknown[];
	removes: Array<{ bucket: string; paths: string[] }>;
	settles: Array<Record<string, unknown>>;
	configReads: number;
	/** Calls of the createClient seam that handed this client out. */
	created: number;
}

function makeClient(s: Scenario) {
	const rec: Recorded = {
		claims: [],
		removes: [],
		settles: [],
		configReads: 0,
		created: 0,
	};
	let claimIndex = 0;
	let settleIndex = 0;
	const fake = fakeSupabaseClient({
		from: (table: string) => {
			const filters: Record<string, unknown> = {};
			const b = {
				select: () => b,
				eq: (column: string, value: unknown) => {
					filters[column] = value;
					return b;
				},
				maybeSingle: async () => {
					rec.configReads++;
					if (s.hangingSecret) return await new Promise<never>(() => {});
					if (table !== "app_config" || filters.key !== "storage_cleanup.secret") {
						return { data: null, error: { message: "unexpected read" } };
					}
					return {
						data: s.secret === null ? null : { value: s.secret },
						error: null,
					};
				},
			};
			return b;
		},
		rpc: async (name: string, args: Record<string, unknown>) => {
			if (name === "claim_storage_object_deletions") {
				rec.claims.push(args);
				if (s.hangingClaim) return await new Promise<never>(() => {});
				const answer = s.claims[claimIndex] ?? { data: [], error: null };
				claimIndex++;
				return answer;
			}
			if (name === "settle_storage_object_deletions") {
				rec.settles.push(args);
				const answer = s.settles?.[settleIndex] ?? { data: 0, error: null };
				settleIndex++;
				return answer;
			}
			return { data: null, error: { message: `no ${name}` } };
		},
		storage: {
			from: (bucket: string) => ({
				remove: async (paths: string[]) => {
					rec.removes.push({ bucket, paths });
					if (s.hangingBuckets?.has(bucket)) {
						return await new Promise<never>(() => {});
					}
					if (s.failingBuckets?.has(bucket)) {
						const error = new Error(
							`Object at tenant-documents/${paths[0]} could not be removed`,
						);
						error.name = "StorageApiError";
						Reflect.set(error, "statusCode", "403");
						return { data: null, error };
					}
					return { data: paths.map((name) => ({ name })), error: null };
				},
			}),
		},
	});
	/** The createClient seam: counts each call, then hands out the fake. */
	const client = () => {
		rec.created++;
		return fake;
	};
	return { client, rec };
}

function post(authorization: string | null): Request {
	const headers = new Headers({ "Content-Type": "application/json" });
	if (authorization !== null) headers.set("Authorization", authorization);
	return new Request("https://supabase.test/functions/v1/storage-cleanup", {
		method: "POST",
		headers,
		body: "{}",
	});
}

function rows(count: number, bucket: string, from = 1): Row[] {
	return Array.from({ length: count }, (_, at) => ({
		id: from + at,
		bucket_id: bucket,
		object_path: `${bucket === "maintenance-photos" ? "" : "expense/"}x/${from + at}.pdf`,
	}));
}

/**
 * Runs `fn` with console.error captured: captureWebhookError logs one
 * structured JSON line per report there. Returns the JSON lines parsed (a
 * plain-text line, such as the CORS module's unset-origin warning, is not a
 * report and is skipped).
 */
async function capturingErrors(
	fn: () => Promise<void>,
): Promise<Array<Record<string, unknown>>> {
	const previous = console.error;
	const lines: string[] = [];
	console.error = (...args: unknown[]) => {
		lines.push(args.map((arg) => String(arg)).join(" "));
	};
	try {
		await fn();
	} finally {
		console.error = previous;
	}
	return lines.flatMap((line) => {
		if (!line.startsWith("{")) return [];
		const parsed: unknown = JSON.parse(line);
		assert(typeof parsed === "object" && parsed !== null, line);
		return [Object.fromEntries(Object.entries(parsed))];
	});
}

/** The logged reports of `action`. */
function reports(
	logged: Array<Record<string, unknown>>,
	action: string,
): Array<Record<string, unknown>> {
	return logged.filter((line) => line.action === action);
}

Deno.test("refuses a method other than POST before reading anything", async () => {
	const { client, rec } = makeClient({ secret: SECRET, claims: [] });
	const res = await handleRequest(
		new Request("https://supabase.test/functions/v1/storage-cleanup", {
			method: "GET",
			headers: { Authorization: `Bearer ${SECRET}` },
		}),
		{ createClient: client },
	);
	assertEquals(res.status, 405);
	assertEquals(rec.configReads, 0);
	assertEquals(rec.claims.length, 0);
});

Deno.test("refuses a request with no Authorization header before creating a client or reading app_config", async () => {
	const { client, rec } = makeClient({ secret: SECRET, claims: [] });
	const res = await handleRequest(post(null), { createClient: client });
	assertEquals(res.status, 401);
	assertEquals(await res.json(), { error: "unauthorized" });
	assertEquals(rec.created, 0);
	assertEquals(rec.configReads, 0);
	assertEquals(rec.claims.length, 0);
});

Deno.test("refuses a header that is not `Bearer <token>` before creating a client or reading app_config", async () => {
	for (const header of [
		"",
		SECRET,
		`bearer ${SECRET}`,
		`Basic ${SECRET}`,
		"Bearer",
		"Bearer ",
		"Bearer  ",
		`Bearer\t${SECRET}`,
		`BearerX${SECRET}`,
	]) {
		const { client, rec } = makeClient({ secret: SECRET, claims: [] });
		const res = await handleRequest(post(header), { createClient: client });
		assertEquals(res.status, 401, JSON.stringify(header));
		assertEquals(await res.json(), { error: "unauthorized" });
		assertEquals(rec.created, 0, JSON.stringify(header));
		assertEquals(rec.configReads, 0, JSON.stringify(header));
	}
});

Deno.test("a well-formed Bearer reads the secret once, then compares", async () => {
	const { client, rec } = makeClient({ secret: SECRET, claims: [] });
	const res = await handleRequest(post(`Bearer ${SECRET}x`), {
		createClient: client,
	});
	assertEquals(res.status, 401);
	assertEquals(rec.created, 1);
	assertEquals(rec.configReads, 1);
	assertEquals(rec.claims.length, 0);
});

Deno.test("a missing or blank secret admits nobody", async () => {
	for (const secret of [null, "", "   "]) {
		const { client, rec } = makeClient({ secret, claims: [] });
		for (const header of [null, "Bearer ", `Bearer ${secret ?? ""}`, `Bearer ${SECRET}`]) {
			const res = await handleRequest(post(header), {
				createClient: client,
			});
			assertEquals(res.status, 401, `${String(secret)} / ${String(header)}`);
		}
		assertEquals(rec.claims.length, 0);
	}
});

Deno.test("a wrong Bearer is a 401 and claims nothing", async () => {
	const { client, rec } = makeClient({ secret: SECRET, claims: [] });
	for (const header of [null, SECRET, `Bearer ${SECRET}x`, `bearer ${SECRET}`]) {
		const res = await handleRequest(post(header), {
			createClient: client,
		});
		assertEquals(res.status, 401, String(header));
	}
	assertEquals(rec.claims.length, 0);
});

Deno.test("removes each bucket's paths, settles them done, and stops on a short claim", async () => {
	const claimed = [
		...rows(2, "tenant-documents"),
		...rows(1, "maintenance-photos", 3),
	];
	const { client, rec } = makeClient({
		secret: SECRET,
		claims: [{ data: claimed, error: null }],
	});
	const res = await handleRequest(post(`Bearer ${SECRET}`), {
		createClient: client,
	});
	assertEquals(res.status, 200);
	assertEquals(await res.json(), {
		ok: true,
		rounds: 1,
		claimed: 3,
		removed: 3,
		failed: 0,
		parked: 0,
	});
	assertEquals(rec.claims, [{ p_limit: 1000 }]);
	assertEquals(rec.removes, [
		{ bucket: "tenant-documents", paths: ["expense/x/1.pdf", "expense/x/2.pdf"] },
		{ bucket: "maintenance-photos", paths: ["x/3.pdf"] },
	]);
	assertEquals(rec.settles, [
		{ p_done: [1, 2], p_failed: [], p_error: null },
		{ p_done: [3], p_failed: [], p_error: null },
	]);
});

Deno.test("a failed remove keeps its batch queued with a sanitized error, not parked", async () => {
	const { client, rec } = makeClient({
		secret: SECRET,
		claims: [
			{
				data: [...rows(2, "tenant-documents"), ...rows(1, "maintenance-photos", 3)],
				error: null,
			},
		],
		failingBuckets: new Set(["tenant-documents"]),
	});
	let res = new Response(null, { status: 599 });
	const logged = await capturingErrors(async () => {
		res = await handleRequest(post(`Bearer ${SECRET}`), {
			createClient: client,
		});
	});
	assertEquals(res.status, 200);
	const body = await res.json();
	assertEquals(body, {
		ok: true,
		rounds: 1,
		claimed: 3,
		removed: 1,
		failed: 2,
		parked: 0,
	});
	assertEquals(rec.settles, [
		{
			p_done: [],
			p_failed: [1, 2],
			p_error: "storage remove failed: StorageApiError: status 403",
		},
		{ p_done: [3], p_failed: [], p_error: null },
	]);
	for (const settle of rec.settles) {
		assert(!String(settle.p_error ?? "").includes("expense/"), "no path recorded");
	}
	// The failure is reported; its settle parked nothing (it answered 0), so
	// no parked report.
	assertEquals(reports(logged, "storage_cleanup_remove").length, 1);
	// Storage's message names a path; nothing logged or reported carries it.
	for (const line of logged) {
		assert(!JSON.stringify(line).includes("expense/"), "no path reported");
	}
	assertEquals(reports(logged, "storage_cleanup_parked"), []);
});

Deno.test("the rows a failed remove's settle parks are reported parked, once, by its count", async () => {
	const { client, rec } = makeClient({
		secret: SECRET,
		claims: [
			{
				data: [
					...rows(3, "tenant-documents", 1),
					...rows(1, "maintenance-photos", 4),
				],
				error: null,
			},
		],
		failingBuckets: new Set(["tenant-documents"]),
		// The failed batch's settle parks two of its three rows (their tenth
		// attempt or later); the photo batch's settle, done, parks none.
		settles: [
			{ data: 2, error: null },
			{ data: 0, error: null },
		],
	});
	let res = new Response(null, { status: 599 });
	const logged = await capturingErrors(async () => {
		res = await handleRequest(post(`Bearer ${SECRET}`), {
			createClient: client,
		});
	});
	assertEquals(res.status, 200);
	assertEquals(await res.json(), {
		ok: true,
		rounds: 1,
		claimed: 4,
		removed: 1,
		failed: 3,
		parked: 2,
	});
	assertEquals(rec.settles, [
		{
			p_done: [],
			p_failed: [1, 2, 3],
			p_error: "storage remove failed: StorageApiError: status 403",
		},
		{ p_done: [4], p_failed: [], p_error: null },
	]);
	// The settle parked two of the three failed rows: one report of two, for
	// their bucket, from the settle's count alone (the drainer does not know a
	// row's attempts). The removed photo is gone from the queue.
	const parked = reports(logged, "storage_cleanup_parked");
	assertEquals(parked.length, 1);
	assertEquals(parked[0]?.bucket, "tenant-documents");
	assertEquals(parked[0]?.count, 2);
	for (const line of parked) {
		assert(!JSON.stringify(line).includes("x/"), "no path reported");
	}
});

Deno.test("never hands Storage a name that is not a plain relative path", async () => {
	const unsafe = [
		"../other-owner/lease.pdf",
		"/leading/slash.pdf",
		"doubled//slash.pdf",
		"lease/./x.pdf",
		"tab\tname.pdf",
		// Blank names: the table's CHECK trims spaces only, so tabs pass it.
		"\t",
		"  ",
	];
	const { client, rec } = makeClient({
		secret: SECRET,
		claims: [
			{
				data: [
					...rows(1, "tenant-documents"),
					...unsafe.map((object_path, at) => ({
						id: 10 + at,
						bucket_id: "tenant-documents",
						object_path,
					})),
				],
				error: null,
			},
		],
		// The unsafe names' settle parks one of them (on its tenth attempt).
		settles: [
			{ data: 1, error: null },
			{ data: 0, error: null },
		],
	});
	let res = new Response(null, { status: 599 });
	const logged = await capturingErrors(async () => {
		res = await handleRequest(post(`Bearer ${SECRET}`), {
			createClient: client,
		});
	});
	assertEquals(res.status, 200);
	assertEquals(await res.json(), {
		ok: true,
		rounds: 1,
		claimed: 8,
		removed: 1,
		failed: 7,
		parked: 1,
	});
	assertEquals(rec.removes, [
		{ bucket: "tenant-documents", paths: ["expense/x/1.pdf"] },
	]);
	assertEquals(rec.settles, [
		{
			p_done: [],
			p_failed: [10, 11, 12, 13, 14, 15, 16],
			p_error: "unsafe object path, not removed",
		},
		{ p_done: [1], p_failed: [], p_error: null },
	]);
	// Reported by bucket and count, once per claim, and the one its settle
	// parked reported parked; no report names a path.
	const unsafeReports = reports(logged, "storage_cleanup_unsafe_path");
	assertEquals(unsafeReports.length, 1);
	assertEquals(unsafeReports[0]?.bucket, "tenant-documents");
	assertEquals(unsafeReports[0]?.count, 7);
	const parked = reports(logged, "storage_cleanup_parked");
	assertEquals(parked.length, 1);
	assertEquals(parked[0]?.bucket, "tenant-documents");
	assertEquals(parked[0]?.count, 1);
	for (const line of logged) {
		for (const name of unsafe) {
			assert(!JSON.stringify(line).includes(JSON.stringify(name).slice(1, -1)), name);
		}
	}
});

Deno.test("an unsafe name its settle does not park is reported but not parked", async () => {
	const { client, rec } = makeClient({
		secret: SECRET,
		claims: [
			{
				data: [
					{
						id: 7,
						bucket_id: "maintenance-photos",
						object_path: "../x.jpg",
					},
				],
				error: null,
			},
		],
		settles: [{ data: 0, error: null }],
	});
	let res = new Response(null, { status: 599 });
	const logged = await capturingErrors(async () => {
		res = await handleRequest(post(`Bearer ${SECRET}`), {
			createClient: client,
		});
	});
	assertEquals(await res.json(), {
		ok: true,
		rounds: 1,
		claimed: 1,
		removed: 0,
		failed: 1,
		parked: 0,
	});
	assertEquals(rec.removes, []);
	assertEquals(reports(logged, "storage_cleanup_unsafe_path").length, 1);
	assertEquals(reports(logged, "storage_cleanup_parked"), []);
});

Deno.test("a run that stops between its claim and its settle reports nothing parked", async () => {
	for (const failingBuckets of [new Set<string>(), new Set(["tenant-documents"])]) {
		const { client, rec } = makeClient({
			secret: SECRET,
			claims: [{ data: rows(2, "tenant-documents"), error: null }],
			failingBuckets,
			settles: [{ data: null, error: { message: "settle failed" } }],
		});
		let res = new Response(null, { status: 599 });
		const logged = await capturingErrors(async () => {
			res = await handleRequest(post(`Bearer ${SECRET}`), {
				createClient: client,
			});
		});
		assertEquals(res.status, 500);
		assertEquals(await res.json(), { error: "An error occurred" });
		assertEquals(rec.settles.length, 1);
		// Parking is the settle's: a settle that never answered parked nothing,
		// so nothing is reported parked (the rows are claimed again later).
		assertEquals(reports(logged, "storage_cleanup_parked"), []);
	}
});

Deno.test("a settle that returns no parked count is a generic 500, and nothing is reported parked", async () => {
	for (const data of [null, undefined, "1", -1, 1.5, true, [1], { parked: 1 }]) {
		const { client, rec } = makeClient({
			secret: SECRET,
			claims: [{ data: rows(1, "tenant-documents"), error: null }],
			failingBuckets: new Set(["tenant-documents"]),
			settles: [{ data, error: null }],
		});
		let res = new Response(null, { status: 599 });
		const logged = await capturingErrors(async () => {
			res = await handleRequest(post(`Bearer ${SECRET}`), {
				createClient: client,
			});
		});
		assertEquals(res.status, 500, JSON.stringify(data));
		assertEquals(await res.json(), { error: "An error occurred" });
		assertEquals(rec.settles.length, 1);
		assertEquals(reports(logged, "storage_cleanup_parked"), []);
	}
});

Deno.test("claims again after a full claim, up to the round cap", async () => {
	const full = (round: number) => ({
		data: rows(1000, "tenant-documents", round * 1000 + 1),
		error: null,
	});
	const short = makeClient({
		secret: SECRET,
		claims: [full(0), full(1), { data: rows(5, "maintenance-photos", 9001), error: null }],
	});
	const shortRes = await handleRequest(post(`Bearer ${SECRET}`), {
		createClient: short.client,
	});
	assertEquals(await shortRes.json(), {
		ok: true,
		rounds: 3,
		claimed: 2005,
		removed: 2005,
		failed: 0,
		parked: 0,
	});
	for (const remove of short.rec.removes) assert(remove.paths.length <= 1000);

	const endless = makeClient({
		secret: SECRET,
		claims: Array.from({ length: 50 }, (_, at) => full(at)),
	});
	const endlessRes = await handleRequest(post(`Bearer ${SECRET}`), {
		createClient: endless.client,
	});
	const body = await endlessRes.json();
	assertEquals(body.rounds, 20);
	assertEquals(endless.rec.claims.length, 20);
});

Deno.test("stops claiming once the time budget is spent", async () => {
	let clock = 0;
	const { client, rec } = makeClient({
		secret: SECRET,
		claims: Array.from({ length: 50 }, (_, at) => ({
			data: rows(1000, "tenant-documents", at * 1000 + 1),
			error: null,
		})),
	});
	const res = await handleRequest(post(`Bearer ${SECRET}`), {
		createClient: client,
		now: () => {
			clock += 25_000;
			return clock;
		},
	});
	assertEquals(res.status, 200);
	assert(rec.claims.length < 20, `claimed ${rec.claims.length} times`);
});

Deno.test("a claim error or a malformed claim is a generic 500", async () => {
	for (const claim of [
		{ data: null, error: { message: "permission denied for function claim" } },
		{ data: { not: "an array" }, error: null },
		{ data: [{ id: 1, bucket_id: "avatars", object_path: "a/b.png" }], error: null },
		{ data: [{ id: "1", bucket_id: "tenant-documents", object_path: "a" }], error: null },
		{ data: [{ id: 1.5, bucket_id: "tenant-documents", object_path: "a" }], error: null },
		{ data: [{ id: 1, bucket_id: "tenant-documents", object_path: 7 }], error: null },
		{ data: [{ id: 1, bucket_id: "tenant-documents" }], error: null },
		{ data: [null], error: null },
	]) {
		const { client, rec } = makeClient({ secret: SECRET, claims: [claim] });
		const res = await handleRequest(post(`Bearer ${SECRET}`), {
			createClient: client,
		});
		assertEquals(res.status, 500);
		assertEquals(await res.json(), { error: "An error occurred" });
		assertEquals(rec.removes.length, 0);
		assertEquals(rec.settles.length, 0);
	}
});

/** Deadlines short enough for a test, the remove's shorter than the queue's. */
const SHORT_DEADLINES = { rpc: 200, remove: 20 };

Deno.test("a remove past its deadline is a failed remove, settled and reported", async () => {
	const { client, rec } = makeClient({
		secret: SECRET,
		claims: [
			{
				data: [...rows(2, "tenant-documents"), ...rows(1, "maintenance-photos", 3)],
				error: null,
			},
		],
		hangingBuckets: new Set(["tenant-documents"]),
	});
	let res = new Response(null, { status: 599 });
	const logged = await capturingErrors(async () => {
		res = await handleRequest(post(`Bearer ${SECRET}`), {
			createClient: client,
			deadlines: SHORT_DEADLINES,
		});
	});
	assertEquals(res.status, 200);
	assertEquals(await res.json(), {
		ok: true,
		rounds: 1,
		claimed: 3,
		removed: 1,
		failed: 2,
		parked: 0,
	});
	assertEquals(rec.settles, [
		{
			p_done: [],
			p_failed: [1, 2],
			p_error: "storage remove failed: TimeoutError",
		},
		{ p_done: [3], p_failed: [], p_error: null },
	]);
	assertEquals(reports(logged, "storage_cleanup_remove").length, 1);
});

Deno.test("a claim past its deadline is a generic 500 and settles nothing", async () => {
	const { client, rec } = makeClient({
		secret: SECRET,
		claims: [],
		hangingClaim: true,
	});
	let res = new Response(null, { status: 599 });
	await capturingErrors(async () => {
		res = await handleRequest(post(`Bearer ${SECRET}`), {
			createClient: client,
			deadlines: SHORT_DEADLINES,
		});
	});
	assertEquals(res.status, 500);
	assertEquals(await res.json(), { error: "An error occurred" });
	assertEquals(rec.claims.length, 1);
	assertEquals(rec.removes.length, 0);
	assertEquals(rec.settles.length, 0);
});

Deno.test("the run is kept running past its caller with EdgeRuntime.waitUntil", async () => {
	const registered: Array<Promise<unknown>> = [];
	Reflect.set(globalThis, "EdgeRuntime", {
		waitUntil: (task: Promise<unknown>) => {
			registered.push(task);
		},
	});
	try {
		const { client } = makeClient({
			secret: SECRET,
			claims: [{ data: rows(1, "tenant-documents"), error: null }],
		});
		const res = await handleRequest(post(`Bearer ${SECRET}`), {
			createClient: client,
		});
		assertEquals(registered.length, 1);
		// The registered run is the one the caller waited for.
		assertEquals(await registered[0], res);
		assertEquals(res.status, 200);

		// A refused request starts no run.
		const { client: refused } = makeClient({ secret: SECRET, claims: [] });
		await handleRequest(post("Bearer wrong"), { createClient: refused });
		assertEquals(registered.length, 1);
	} finally {
		Reflect.deleteProperty(globalThis, "EdgeRuntime");
	}
});

Deno.test("a secret read past its deadline is a generic 500 and claims nothing", async () => {
	const { client, rec } = makeClient({
		secret: SECRET,
		claims: [{ data: rows(1, "tenant-documents"), error: null }],
		hangingSecret: true,
	});
	let res = new Response(null, { status: 599 });
	await capturingErrors(async () => {
		res = await handleRequest(post(`Bearer ${SECRET}`), {
			createClient: client,
			deadlines: SHORT_DEADLINES,
		});
	});
	assertEquals(res.status, 500);
	assertEquals(await res.json(), { error: "An error occurred" });
	assertEquals(rec.configReads, 1);
	assertEquals(rec.claims.length, 0);
});
