import type { Query } from "@tanstack/react-query";
import type { Persister } from "@tanstack/react-query-persist-client";
import type { createLogger } from "#lib/frontend-logger";

type Logger = ReturnType<typeof createLogger>;

type PersistOptions = {
	persister: Persister;
	maxAge: number;
	buster: string;
};

// Auth-namespace prefixes that must NEVER be persisted across reloads.
// Both `authKeys.all` ("auth") and `authKeys.supabase.all` ("supabase-auth")
// hold session/user data — persisting either lets a stale session survive
// a cookie clear, causing the marketing navbar to render the signed-in
// branch for a freshly-cleared visitor (battle-test Session 5, P3-1).
//
// `adminFeedbackKeys.all` ("admin-feedback") holds other accounts' email
// addresses and the free text they sent, and `adminLeadQueries`
// ("admin-leads") their emails and payments; `adminCampaignQueries`
// ("admin-campaigns") holds revenue: read fresh by an admin, never
// written to this browser's IndexedDB. `bankImportKeys.all`
// ("bank-imports") reads what an owner's bank files hold.
const NON_PERSISTED_QUERY_NAMESPACES: ReadonlySet<string> = new Set([
	"auth",
	"supabase-auth",
	"admin-feedback",
	"admin-leads",
	"admin-campaigns",
	"bank-imports",
	"portfolio-import",
	"tenant-communications",
]);

// Narrow keys under a broader namespace that must not outlive the page,
// by namespace. Excluding only these keeps the namespace's other caches
// persistable.
const NON_PERSISTED_SUBKEYS: ReadonlyMap<string, ReadonlySet<string>> = new Map(
	[
		// Auth-adjacent keys under `["user", ...]` that ALSO hold per-identity data
		// (email, stripe_customer_id, active sessions); tenant lists, dashboards
		// and the other user-scoped caches persist.
		[
			"user",
			new Set([
				"me", // authKeys.me() — UserWithStripe { id, email, stripe_customer_id }
				"sessions", // sessionKeys.all — user's auth.sessions list
			]),
		],
		// notificationKeys.unreadCount(): fresh for 30s so a navigation reuses it,
		// but a page load counts again. Restored from IndexedDB it would be fresh
		// for up to 30s more, and the bell would show a stale count after a reload.
		["notifications", new Set(["unread-count"])],
	],
);

const isSerializable = (data: unknown) => {
	try {
		JSON.stringify(data);
		return true;
	} catch {
		return false;
	}
};

const shouldDehydrateQuery = (query: Query) => {
	const queryState = query.state;

	if (
		queryState.status === "pending" ||
		queryState.fetchStatus === "fetching"
	) {
		return false;
	}

	if (queryState.status === "error") {
		return false;
	}

	const queryKey = query.queryKey[0] as string | undefined;
	if (queryKey && NON_PERSISTED_QUERY_NAMESPACES.has(queryKey)) {
		return false;
	}
	const subKey = query.queryKey[1];
	if (
		queryKey &&
		typeof subKey === "string" &&
		NON_PERSISTED_SUBKEYS.get(queryKey)?.has(subKey)
	) {
		return false;
	}

	if (queryState.data && !isSerializable(queryState.data)) {
		return false;
	}

	return queryState.status === "success" && queryState.data !== null;
};

export const buildPersistOptions = ({
	persister,
	maxAge,
	buster,
}: PersistOptions) => {
	return {
		persister,
		maxAge,
		buster,
		dehydrateOptions: {
			shouldDehydrateQuery,
			// A save made offline waits in memory. The default also stores it,
			// with everything being saved, and nothing here resumes a stored one.
			shouldDehydrateMutation: () => false,
		},
	};
};

type IdbKeyval = typeof import("idb-keyval");

/** The error's message and name for a log line. */
function describeError(error: unknown) {
	return {
		error: error instanceof Error ? error.message : String(error),
		errorType: error instanceof Error ? error.name : "Unknown",
	};
}

/**
 * The IndexedDB persister, created synchronously so the provider can render
 * PersistQueryClientProvider from its first render. idb-keyval loads on the
 * first call (once, shared), not before: the provider used to render
 * QueryClientProvider until that import resolved and then swap to
 * PersistQueryClientProvider, a different root component type, which
 * remounted the whole account subtree and restarted its queries (QA
 * 2026-11-28 L-01). A failed import or IndexedDB call is a cache miss or a
 * skipped save, never an error: the cache then lives in memory only.
 */
export const createIdbPersister = (
	logger: Logger,
	cacheKey: string,
): Persister => {
	let idb: Promise<IdbKeyval> | null = null;
	const loadIdb = () => {
		idb ??= import("idb-keyval").catch((error: unknown) => {
			// Retry on the next call rather than caching the failure.
			idb = null;
			throw error;
		});
		return idb;
	};

	return {
		persistClient: async (client: unknown) => {
			try {
				const { set } = await loadIdb();
				await set(cacheKey, client);
			} catch (error) {
				logger.error("IndexedDB persist failed - cache not saved", {
					action: "persist_client_error",
					metadata: describeError(error),
				});
			}
		},
		restoreClient: async () => {
			try {
				const { get } = await loadIdb();
				const cached = await get(cacheKey);
				if (cached === undefined) {
					logger.info("IndexedDB cache miss - no cached data found");
				}
				return cached;
			} catch (error) {
				logger.error("IndexedDB restore failed - treating as cache miss", {
					action: "restore_client_error",
					metadata: { ...describeError(error), isError: true },
				});
				return undefined;
			}
		},
		removeClient: async () => {
			try {
				const { del } = await loadIdb();
				await del(cacheKey);
			} catch (error) {
				logger.error("IndexedDB remove failed - cache may be stale", {
					action: "remove_client_error",
					metadata: describeError(error),
				});
			}
		},
	};
};
