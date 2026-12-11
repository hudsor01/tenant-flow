// Supabase Edge Function: storage-cleanup
//
// Removes the files of deleted rows. Postgres cannot delete from
// storage.objects (storage.protect_delete), so the database queues the path
// of every deleted documents and maintenance_request_photos row in
// public.storage_object_deletions (migration 20261208125801) and this
// function removes them through the Storage API.
//
// Machine-invoked (verify_jwt=false): pg_cron calls invoke_storage_cleanup()
// every 10 minutes, which POSTs here with `Bearer <app_config
// storage_cleanup.secret>` while the queue holds a row. The secret is
// generated in the database and compared here, in constant time, against
// the same row read with the service-role client, so it is never an Edge
// secret. A missing or blank secret admits nobody.
//
// Each round claims up to CLAIM_LIMIT rows (claim_storage_object_deletions,
// which first drops any path a live row names again), removes them bucket by
// bucket (Storage's bulk limit is 1000 paths a call; a path already gone is
// no error), and settles them (settle_storage_object_deletions): a removed
// batch is deleted from the queue, a failed one keeps its rows with the
// error recorded, for a later run. The run stops when a claim returns fewer
// than CLAIM_LIMIT rows, after MAX_ROUNDS rounds, or once TIME_BUDGET_MS has
// passed. It answers with counts only.
//
// The run outlives its caller: it is registered with EdgeRuntime.waitUntil,
// so the instance keeps it running when the cron caller stops waiting (pg_net
// hangs up after 5 s, so its worker is never held by a run), and only the
// wall-clock limit ends it. The secret read and each queue call have
// RPC_DEADLINE_MS and each Storage remove REMOVE_DEADLINE_MS: a remove past
// its deadline is a failed remove, settled and counted like any other, and a
// read or queue call past its deadline ends the request with a 500
// (reported). The deadlines and the budget
// keep a run inside the wall-clock limit; an instance shut down with a run
// still going reports it (action storage_cleanup_cut_short).
//
// Attempts and parking are the settle's (migrations *_storage_cleanup_parking
// and *_storage_cleanup_attempts_at_settle): a claim only leases its rows for
// 5 minutes; each failure a settle records is an attempt, and the settle that
// records a row's tenth parks it (parked_at), keeps it in the queue with its
// error, never claimed again until a person clears parked_at, and returns how
// many rows it parked. A run that stops between its claim and its settle (a
// queue error answered 500, its instance shut down mid-run) parks
// nothing and spends no attempt: the claimed rows are claimed again by a
// later run. Each settle's parked count is reported to
// Sentry once, by bucket and count (action storage_cleanup_parked), and every
// unsafe name each time it is claimed (action storage_cleanup_unsafe_path);
// neither report carries a path.
//
// The Authorization header is checked for its shape before anything is
// read: a request without `Bearer <token>` is refused without creating a
// client or reading app_config, so an anonymous POST to this public endpoint
// costs no database query.

import type { SupabaseClient } from "@supabase/supabase-js";
import { getJsonHeaders, handleCorsOptions } from "../_shared/cors.ts";
import { validateEnv } from "../_shared/env.ts";
import { captureWebhookError, errorResponse, logEvent } from "../_shared/errors.ts";
import { isSafeStorageObjectPath } from "../_shared/storage-path.ts";
import { createAdminClient } from "../_shared/supabase-client.ts";
import { timingSafeEqualStr } from "../_shared/timing-safe.ts";

/** Rows per claim, and paths per Storage remove call (its bulk limit). */
const CLAIM_LIMIT = 1000;
/** Claims per run at most. */
const MAX_ROUNDS = 20;
/**
 * No new round starts once a run has taken this long. With the deadlines
 * below, the secret read ends within 10 s and the slowest round (a claim,
 * then per bucket a settle of unsafe names, a remove and its settle) within
 * 90 s of its start, so a request ends within 145 s: inside the 150 s
 * wall-clock limit.
 */
const TIME_BUDGET_MS = 45_000;
/** The longest a claim or settle call may take. */
const RPC_DEADLINE_MS = 10_000;
/** The longest a Storage remove call may take. */
const REMOVE_DEADLINE_MS = 20_000;
/** The buckets the queue may name (its CHECK constraint). */
const BUCKETS: ReadonlySet<string> = new Set([
	"tenant-documents",
	"maintenance-photos",
]);
/** The longest error recorded on a failed row. */
const ERROR_MAX_LENGTH = 200;

/** A row claim_storage_object_deletions returns. */
interface ClaimedRow {
	id: number;
	bucket_id: string;
	object_path: string;
}

/** Dependency seams for the in-process Deno test. */
export interface StorageCleanupDeps {
	createClient?: (url: string, key: string) => SupabaseClient;
	now?: () => number;
	/** The call deadlines, in ms (RPC_DEADLINE_MS, REMOVE_DEADLINE_MS). */
	deadlines?: { rpc: number; remove: number };
}

/** A call that did not settle before its deadline. */
class DeadlineError extends Error {
	constructor(what: string) {
		super(`${what} did not answer in time`);
		this.name = "TimeoutError";
	}
}

/**
 * The call's result, or a DeadlineError once `ms` have passed. The call is
 * not aborted (supabase-js offers no signal for a Storage remove); a remove
 * that lands later only removes files, and a later run finds them gone.
 */
async function withDeadline<T>(
	call: PromiseLike<T>,
	ms: number,
	what: string,
): Promise<T> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	try {
		return await Promise.race([
			Promise.resolve(call),
			new Promise<never>((_resolve, reject) => {
				timer = setTimeout(() => reject(new DeadlineError(what)), ms);
			}),
		]);
	} finally {
		clearTimeout(timer);
	}
}

/** Runs still going in this instance (see the beforeunload report). */
let runsInFlight = 0;

/**
 * Keeps the instance running until `run` settles, past a caller that stops
 * waiting (EdgeRuntime.waitUntil; absent outside the Edge runtime, where
 * the run goes on as any promise does).
 */
function keepRunning(run: Promise<unknown>): void {
	runsInFlight++;
	const done = () => {
		runsInFlight--;
	};
	run.then(done, done);
	const runtime: unknown = Reflect.get(globalThis, "EdgeRuntime");
	const waitUntil =
		typeof runtime === "object" && runtime !== null
			? Reflect.get(runtime, "waitUntil")
			: undefined;
	if (typeof waitUntil === "function") {
		Reflect.apply(waitUntil, runtime, [run]);
	}
}

function json(req: Request, status: number, body: unknown): Response {
	return new Response(JSON.stringify(body), {
		status,
		headers: getJsonHeaders(req),
	});
}

async function readSecret(supabase: SupabaseClient): Promise<string | null> {
	const { data, error } = await supabase
		.from("app_config")
		.select("value")
		.eq("key", "storage_cleanup.secret")
		.maybeSingle();
	if (error) throw error;
	const value =
		data && typeof data === "object" ? Reflect.get(data, "value") : null;
	return typeof value === "string" && value.trim() !== "" ? value : null;
}

/**
 * A claimed row's shape. Any string path passes: the table's CHECK
 * (btrim(object_path) <> '') trims spaces only, so a name of tabs can be
 * queued, and a row this refused would fail every run. A blank or
 * whitespace name is left to isSafeStorageObjectPath, which settles it
 * failed like any other unsafe name.
 */
function isClaimedRow(row: unknown): row is ClaimedRow {
	if (typeof row !== "object" || row === null) return false;
	const id = Reflect.get(row, "id");
	const bucket = Reflect.get(row, "bucket_id");
	const path = Reflect.get(row, "object_path");
	return (
		typeof id === "number" &&
		Number.isSafeInteger(id) &&
		typeof bucket === "string" &&
		BUCKETS.has(bucket) &&
		typeof path === "string"
	);
}

/** The error a queued name that is not a plain relative path is settled with. */
const UNSAFE_PATH_ERROR = "unsafe object path, not removed";

/**
 * The settle's answer: how many rows that call parked. Anything but a
 * non-negative whole number is an error (a settle that returns nothing, as
 * before the parking migration, would hide a parked row).
 */
function parseParked(data: unknown): number {
	if (typeof data !== "number" || !Number.isSafeInteger(data) || data < 0) {
		throw new Error(
			"settle_storage_object_deletions did not return a parked count",
		);
	}
	return data;
}

/**
 * Report the rows of `bucket` one settle parked, once, by count: they wait
 * for a person. Never a path.
 */
function reportParked(bucket: string, parked: number): number {
	if (parked > 0) {
		captureWebhookError(
			new Error("storage cleanup parked rows after their final attempt"),
			{ action: "storage_cleanup_parked", bucket, count: parked },
		);
	}
	return parked;
}

/** The claim's rows, or an error naming what is wrong with them. */
function parseClaimed(data: unknown): ClaimedRow[] {
	if (!Array.isArray(data)) {
		throw new Error("claim_storage_object_deletions did not return an array");
	}
	const rows: ClaimedRow[] = [];
	for (const row of data) {
		if (!isClaimedRow(row)) {
			throw new Error("claim_storage_object_deletions returned a malformed row");
		}
		rows.push(row);
	}
	return rows;
}

/**
 * A failed remove's error as the queue records it: its name and status code
 * when it has them, else a fixed text. Never the raw message, which may
 * carry a path or a server detail.
 */
function sanitizeRemoveError(error: unknown): string {
	const parts: string[] = [];
	if (error instanceof Error && /^[A-Za-z]\w{0,63}$/.test(error.name)) {
		parts.push(error.name);
	}
	const status =
		typeof error === "object" && error !== null
			? (Reflect.get(error, "statusCode") ?? Reflect.get(error, "status"))
			: undefined;
	if (
		(typeof status === "number" && Number.isInteger(status)) ||
		(typeof status === "string" && /^\d{3}$/.test(status))
	) {
		parts.push(`status ${String(status)}`);
	}
	const text = ["storage remove failed", ...parts].join(": ");
	return text.slice(0, ERROR_MAX_LENGTH);
}

/** Core request handler, exported so a Deno test can drive it without a listener. */
export async function handleRequest(
	req: Request,
	deps: StorageCleanupDeps = {},
): Promise<Response> {
	const optionsResponse = handleCorsOptions(req);
	if (optionsResponse) return optionsResponse;
	if (req.method !== "POST") {
		return json(req, 405, { error: "method not allowed" });
	}

	// 1. Machine-caller auth, first. A header that is not `Bearer <token>` is
	//    refused before any client exists or any row is read.
	const authHeader = req.headers.get("Authorization") ?? "";
	if (!/^Bearer \S/.test(authHeader)) {
		return json(req, 401, { error: "unauthorized" });
	}

	try {
		const env = validateEnv({
			required: ["SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY"],
		});
		const supabase = (deps.createClient ?? createAdminClient)(
			env["SUPABASE_URL"],
			env["SUPABASE_SERVICE_ROLE_KEY"],
		);

		//    Then a constant-time compare against the database's secret. A
		//    missing or blank secret admits nobody.
		const deadlines = deps.deadlines ?? {
			rpc: RPC_DEADLINE_MS,
			remove: REMOVE_DEADLINE_MS,
		};
		const secret = await withDeadline(
			readSecret(supabase),
			deadlines.rpc,
			"secret read",
		);
		if (!secret || !timingSafeEqualStr(authHeader, `Bearer ${secret}`)) {
			return json(req, 401, { error: "unauthorized" });
		}

		// 2. Claim, remove, settle, until the queue runs short or the budget
		//    is spent, past a caller that stops waiting.
		const run = drain(req, supabase, deadlines, deps.now ?? Date.now);
		keepRunning(run);
		return await run;
	} catch (err) {
		return errorResponse(req, 500, err, { fn: "storage-cleanup" });
	}
}

/** The claim, remove and settle rounds of one run, and its answer. */
async function drain(
	req: Request,
	supabase: SupabaseClient,
	deadlines: { rpc: number; remove: number },
	now: () => number,
): Promise<Response> {
	try {
		const startedAt = now();
		let rounds = 0;
		let claimed = 0;
		let removed = 0;
		let failed = 0;
		let parked = 0;
		while (rounds < MAX_ROUNDS && now() - startedAt < TIME_BUDGET_MS) {
			rounds++;
			const { data, error: claimError } = await withDeadline(
				supabase.rpc("claim_storage_object_deletions", {
					p_limit: CLAIM_LIMIT,
				}),
				deadlines.rpc,
				"claim",
			);
			if (claimError) {
				return errorResponse(req, 500, claimError, { action: "claim" });
			}
			const rows = parseClaimed(data);
			claimed += rows.length;

			const byBucket = new Map<string, ClaimedRow[]>();
			for (const row of rows) {
				const group = byBucket.get(row.bucket_id) ?? [];
				group.push(row);
				byBucket.set(row.bucket_id, group);
			}
			for (const [bucket, claimedGroup] of byBucket) {
				// The queue holds only names of existing objects (M11's triggers
				// read them from storage.objects), but the service role removes
				// whatever it is handed: a name that is not a plain relative path
				// (blank, a dot segment, a leading or doubled "/", a control
				// character) is never sent. It is settled failed with its error, reported,
				// sinks below every other row (attempts order) and is parked by
				// the settle of its tenth failure, for a person to look at.
				const group: ClaimedRow[] = [];
				const unsafeRows: ClaimedRow[] = [];
				for (const row of claimedGroup) {
					(isSafeStorageObjectPath(row.object_path) ? group : unsafeRows).push(
						row,
					);
				}
				if (unsafeRows.length > 0) {
					const { data: unsafeParked, error: unsafeError } = await withDeadline(
						supabase.rpc("settle_storage_object_deletions", {
							p_done: [],
							p_failed: unsafeRows.map((row) => row.id),
							p_error: UNSAFE_PATH_ERROR,
						}),
						deadlines.rpc,
						"settle",
					);
					if (unsafeError) {
						return errorResponse(req, 500, unsafeError, {
							action: "settle",
						});
					}
					failed += unsafeRows.length;
					captureWebhookError(new Error(UNSAFE_PATH_ERROR), {
						action: "storage_cleanup_unsafe_path",
						bucket,
						count: unsafeRows.length,
					});
					parked += reportParked(bucket, parseParked(unsafeParked));
				}
				// One claim returns at most CLAIM_LIMIT rows, so a bucket's safe
				// rows go to Storage in one remove call.
				if (group.length === 0) continue;
				const ids = group.map((row) => row.id);
				let removeError: unknown = null;
				try {
					// Past its deadline the remove is a failed one (TimeoutError).
					const { error } = await withDeadline(
						supabase.storage
							.from(bucket)
							.remove(group.map((row) => row.object_path)),
						deadlines.remove,
						"storage remove",
					);
					removeError = error;
				} catch (thrown) {
					removeError = thrown ?? new Error("storage remove threw");
				}
				// The sanitized text, never Storage's message, which may name an
				// object path: the row records it and the report carries it.
				const removeErrorText = removeError
					? sanitizeRemoveError(removeError)
					: null;
				const { data: settleParked, error: settleError } = await withDeadline(
					supabase.rpc(
						"settle_storage_object_deletions",
						removeErrorText !== null
							? { p_done: [], p_failed: ids, p_error: removeErrorText }
							: { p_done: ids, p_failed: [], p_error: null },
					),
					deadlines.rpc,
					"settle",
				);
				if (settleError) {
					return errorResponse(req, 500, settleError, {
						action: "settle",
					});
				}
				const settledParked = parseParked(settleParked);
				if (removeErrorText !== null) {
					failed += ids.length;
					captureWebhookError(new Error(removeErrorText), {
						action: "storage_cleanup_remove",
						bucket,
						count: ids.length,
					});
					parked += reportParked(bucket, settledParked);
				} else {
					removed += ids.length;
				}
			}
			if (rows.length < CLAIM_LIMIT) break;
		}

		logEvent("storage-cleanup run complete", {
			rounds,
			claimed,
			removed,
			failed,
			parked,
		});
		return json(req, 200, {
			ok: true,
			rounds,
			claimed,
			removed,
			failed,
			parked,
		});
	} catch (err) {
		return errorResponse(req, 500, err, { fn: "storage-cleanup" });
	}
}

// Register the HTTP handler as a module side-effect (as every edge function in
// this repo does). The Deno test sets DENO_TEST_NO_SERVE=1 and dynamic-imports
// this module, driving handleRequest() directly, so no listener binds there.
if (!Deno.env.get("DENO_TEST_NO_SERVE")) {
	// An instance shut down (the wall-clock limit) with a run still going:
	// that run's claimed rows wait for their lease and spend no attempt, so
	// say so. By count, never a path.
	addEventListener("beforeunload", (event) => {
		if (runsInFlight === 0) return;
		const detail: unknown = Reflect.get(event, "detail");
		const reason =
			typeof detail === "object" && detail !== null
				? Reflect.get(detail, "reason")
				: undefined;
		captureWebhookError(new Error("storage cleanup run cut short"), {
			action: "storage_cleanup_cut_short",
			runs: runsInFlight,
			reason: typeof reason === "string" ? reason : "unknown",
		});
	});
	Deno.serve((req: Request) => handleRequest(req));
}
