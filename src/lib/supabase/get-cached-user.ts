/**
 * Cached user accessor for non-React contexts (queryFn, mutationFn).
 *
 * Reads from the TanStack Query cache (the entry AuthStoreProvider's user
 * query owns) to avoid redundant supabase.auth.getUser() network round-trips.
 *
 * Usage:
 *   const user = await getCachedUser()
 *   if (!user) throw new Error('Not authenticated')
 */

import type { User } from "@supabase/supabase-js";
import { type QueryClient, queryOptions } from "@tanstack/react-query";
import { createLogger } from "#lib/frontend-logger";
import { createClient } from "./client";

const logger = createLogger({ component: "getCachedUser" });

/**
 * The auth user's cache key. Must equal `authKeys.user()`
 * (`src/hooks/api/use-auth.ts`; `auth-keys.test.ts` pins both): the sign-out
 * path clears the user through authKeys.
 */
const AUTH_USER_QUERY_KEY = ["auth", "user"] as const;

/** The server-validated user (AUTH-03: getUser(), never getSession()). */
async function fetchAuthUser(): Promise<User | null> {
	const {
		data: { user },
		error,
	} = await createClient().auth.getUser();
	if (error) {
		logger.debug("No authenticated user", { error: error.message });
		return null;
	}
	return user;
}

/**
 * The auth user query, shared by AuthStoreProvider's `useQuery` and by
 * `getCachedUser`, so a cache miss is ONE request however many queryFns ask
 * at once (QA 2026-11-28 API-02: /leases sent four identical GET
 * /auth/v1/user).
 */
export function authUserQueryOptions() {
	return queryOptions({
		queryKey: AUTH_USER_QUERY_KEY,
		queryFn: fetchAuthUser,
		staleTime: 5 * 60 * 1000,
		refetchOnWindowFocus: false,
		retry: 1,
	});
}

let queryClientRef: QueryClient | null = null;

/**
 * Register the QueryClient reference so getCachedUser can read the auth cache.
 * AuthStoreProvider calls it while it renders (before any child's first
 * query runs); `null` clears it (the state before any provider mounts).
 */
export function setQueryClientRef(qc: QueryClient | null) {
	queryClientRef = qc;
}

/** The in-flight lookup for callers outside any QueryClient, shared. */
let pendingUser: Promise<User | null> | null = null;

/**
 * Get the current authenticated user, preferring the TanStack Query cache.
 *
 * 1. With the QueryClient registered, a cached user returns directly (zero
 *    network calls).
 * 2. A miss there (nothing cached yet, or a cached sign-out) fetches through
 *    the same query, so concurrent callers and the provider share one
 *    getUser() call.
 * 3. With no QueryClient, one getUser() call is shared by every caller that
 *    asks while it is in flight.
 */
export async function getCachedUser(): Promise<User | null> {
	const qc = queryClientRef;
	if (qc) {
		const user = qc.getQueryData<User | null>(AUTH_USER_QUERY_KEY);
		if (user) return user;
		return qc.query({ ...authUserQueryOptions(), staleTime: 0 });
	}

	if (!pendingUser) {
		pendingUser = fetchAuthUser().finally(() => {
			pendingUser = null;
		});
	}
	return pendingUser;
}
