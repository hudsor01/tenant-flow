/**
 * PostgREST Error Handler
 *
 * Shared utility for handling PostgrestError from Supabase PostgREST calls.
 * Captures the error to Sentry and throws so TanStack Query registers the failure.
 *
 * IMPORTANT: This function does NOT show a toast. The single toast is shown by
 * handleMutationError in the mutation's onError callback. This prevents the
 * double-toast pattern where both handlePostgrestError and onError fire toasts.
 *
 * Usage:
 * ```typescript
 * const { data, error } = await supabase.from('properties').select()
 * if (error) handlePostgrestError(error, 'properties')
 * ```
 */

import type { PostgrestError } from "@supabase/supabase-js";
import { captureException } from "#lib/sentry-lazy";

/**
 * Handle a PostgREST error by capturing to Sentry and throwing.
 * No user-facing side effects (no toast) — callers handle UI feedback.
 * Returns never because it always throws the original error.
 *
 * @param error - The PostgrestError from a Supabase PostgREST call
 * @param domain - Human-readable domain context (e.g. 'properties', 'tenants')
 */
export function handlePostgrestError(
	error: PostgrestError,
	domain: string,
): never {
	// A `.single()` read that found nothing is the page's "not found" state,
	// not a failure: it is thrown so the query errors and the page renders
	// its not-found view, but it is not reported. Opening a deleted or
	// mistyped record put four events in Sentry per visit (2026-11-28).
	if (isPostgrestNotFound(error)) throw error;

	captureException(
		new Error(`PostgREST error in ${domain}: ${error.message}`),
		{
			extra: {
				code: error.code,
				details: error.details,
				hint: error.hint,
				domain,
			},
		},
	);

	throw error;
}

/**
 * True for PostgREST's "exactly one row expected, none found" (`PGRST116`
 * whose details say 0 rows): a `.single()` read of a record that does not
 * exist or is not the caller's. `PGRST116` for MORE than one row is a query
 * bug and stays false.
 */
export function isPostgrestNotFound(error: unknown): boolean {
	if (typeof error !== "object" || error === null) return false;
	const { code, details } = error as { code?: unknown; details?: unknown };
	return (
		code === "PGRST116" &&
		typeof details === "string" &&
		/\b0 rows\b/.test(details)
	);
}
