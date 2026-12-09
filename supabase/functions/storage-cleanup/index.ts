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
// A row is attempted at most 10 times (migration 20261209010526): the claim
// marks the tenth attempt final_attempt, and a row that fails it is parked,
// kept in the queue with its error and never claimed again, until a person
// sets its attempts back to 0. Every parked row is reported to Sentry once,
// by bucket and count (action storage_cleanup_parked), and every unsafe name
// each time it is claimed (action storage_cleanup_unsafe_path); neither
// report carries a path.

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
/** No new round starts once a run has taken this long. */
const TIME_BUDGET_MS = 60_000;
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
	/** The row's tenth attempt: if it fails, the row is parked. */
	final_attempt: boolean;
}

/** Dependency seams for the in-process Deno test. */
export interface StorageCleanupDeps {
	createClient?: (url: string, key: string) => SupabaseClient;
	now?: () => number;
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

function isClaimedRow(row: unknown): row is ClaimedRow {
	if (typeof row !== "object" || row === null) return false;
	const id = Reflect.get(row, "id");
	const bucket = Reflect.get(row, "bucket_id");
	const path = Reflect.get(row, "object_path");
	const finalAttempt = Reflect.get(row, "final_attempt");
	return (
		typeof id === "number" &&
		Number.isSafeInteger(id) &&
		typeof bucket === "string" &&
		BUCKETS.has(bucket) &&
		typeof path === "string" &&
		path.trim() !== "" &&
		typeof finalAttempt === "boolean"
	);
}

/** The error a queued name that is not a plain relative path is settled with. */
const UNSAFE_PATH_ERROR = "unsafe object path, not removed";

/**
 * Report the rows of `bucket` that failed their final attempt, once, by
 * count: they are parked and wait for a person. Never a path.
 */
function reportParked(bucket: string, failedRows: ClaimedRow[]): number {
	const parked = failedRows.filter((row) => row.final_attempt).length;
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

	try {
		const env = validateEnv({
			required: ["SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY"],
		});
		const supabase = (deps.createClient ?? createAdminClient)(
			env["SUPABASE_URL"],
			env["SUPABASE_SERVICE_ROLE_KEY"],
		);

		// 1. Machine-caller auth, first: constant-time compare against the
		//    database's secret. A missing or blank secret admits nobody.
		const secret = await readSecret(supabase);
		const authHeader = req.headers.get("Authorization") ?? "";
		if (!secret || !timingSafeEqualStr(authHeader, `Bearer ${secret}`)) {
			return json(req, 401, { error: "unauthorized" });
		}

		// 2. Claim, remove, settle, until the queue runs short or the budget
		//    is spent.
		const now = deps.now ?? Date.now;
		const startedAt = now();
		let rounds = 0;
		let claimed = 0;
		let removed = 0;
		let failed = 0;
		let parked = 0;
		while (rounds < MAX_ROUNDS && now() - startedAt < TIME_BUDGET_MS) {
			rounds++;
			const { data, error: claimError } = await supabase.rpc(
				"claim_storage_object_deletions",
				{ p_limit: CLAIM_LIMIT },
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
				// (a dot segment, a leading or doubled "/", a control character)
				// is never sent. It is settled failed with its error, reported,
				// sinks below every other row (attempts order) and is parked at
				// its final attempt, for a person to look at.
				const group = claimedGroup.filter((row) =>
					isSafeStorageObjectPath(row.object_path),
				);
				const unsafeRows = claimedGroup.filter(
					(row) => !isSafeStorageObjectPath(row.object_path),
				);
				if (unsafeRows.length > 0) {
					const { error: unsafeError } = await supabase.rpc(
						"settle_storage_object_deletions",
						{
							p_done: [],
							p_failed: unsafeRows.map((row) => row.id),
							p_error: UNSAFE_PATH_ERROR,
						},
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
					parked += reportParked(bucket, unsafeRows);
				}
				for (let at = 0; at < group.length; at += CLAIM_LIMIT) {
					const batch = group.slice(at, at + CLAIM_LIMIT);
					const ids = batch.map((row) => row.id);
					let removeError: unknown = null;
					try {
						const { error } = await supabase.storage
							.from(bucket)
							.remove(batch.map((row) => row.object_path));
						removeError = error;
					} catch (thrown) {
						removeError = thrown ?? new Error("storage remove threw");
					}
					const { error: settleError } = await supabase.rpc(
						"settle_storage_object_deletions",
						removeError
							? {
									p_done: [],
									p_failed: ids,
									p_error: sanitizeRemoveError(removeError),
								}
							: { p_done: ids, p_failed: [], p_error: null },
					);
					if (settleError) {
						return errorResponse(req, 500, settleError, {
							action: "settle",
						});
					}
					if (removeError) {
						failed += ids.length;
						// The sanitized text, never Storage's message, which may
						// name an object path.
						captureWebhookError(new Error(sanitizeRemoveError(removeError)), {
							action: "storage_cleanup_remove",
							bucket,
							count: ids.length,
						});
						parked += reportParked(bucket, batch);
					} else {
						removed += ids.length;
					}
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
	Deno.serve((req: Request) => handleRequest(req));
}
