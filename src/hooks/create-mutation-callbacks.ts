/**
 * Mutation callback factory.
 * Creates onSuccess/onError/onMutate/onSettled callbacks for useMutation.
 *
 * Tier 1: Simple invalidation + toast
 * Tier 2: + setQueryData for detail cache (updateDetail) or removeQueries (removeDetail)
 * Tier 3: + optimistic updates with cancel/snapshot/rollback/apply
 */

import {
	hashKey,
	partialMatchKey,
	type Query,
	type QueryClient,
} from "@tanstack/react-query";
import { toast } from "sonner";

import { createLogger } from "#lib/frontend-logger";
import {
	handleMutationError,
	handleMutationSuccess,
} from "#lib/mutation-error-handler";

const logger = createLogger({ component: "createMutationCallbacks" });

/**
 * The deleted entities' queries a component still read when the delete
 * landed (`removeDetail`), by client, and the one cache listener that
 * removes each once its last reader unmounts (66.4-22 review cycle 7). One
 * listener per client however many deletes keep a query, and it ends as soon
 * as none is waiting: a query leaves the set when it is removed, by this
 * listener or any other route (a `removeQueries`, garbage collection, a
 * cleared cache). A reader that never unmounts keeps its query, and the
 * listener, until it does. Meanwhile the listener ends every fetch of a
 * waiting query back to the data it had, so nothing reads the deleted row.
 */
const waitingForUnmount = new WeakMap<
	QueryClient,
	{ readonly hashes: Set<string> }
>();

/**
 * Ends a kept query's fetch with the state from before it: its data, not a
 * CancelledError its readers would show, nor a read of the deleted row. Only
 * a query with data (66.4-22 review cycle 27): one still on its first load
 * has nothing to end on, and the revert would leave it pending with no
 * fetch, its reader loading (or a suspense reader suspending again) for as
 * long as it stays. Its fetch runs, as it would without the delete.
 */
function endFetchOnItsData(query: Query): void {
	if (query.state.data === undefined) return;
	void query.cancel({ revert: true });
}

function removeOnceUnobserved(
	queryClient: QueryClient,
	hashes: Iterable<string>,
): void {
	let waiting = waitingForUnmount.get(queryClient);
	if (!waiting) {
		const cache = queryClient.getQueryCache();
		const pending = new Set<string>();
		const unsubscribe = cache.subscribe((event) => {
			const hash = event.query.queryHash;
			if (!pending.has(hash)) return;
			if (event.type === "updated" && event.action.type === "fetch") {
				// A refetch while a reader stays (window focus, reconnect, an
				// interval: 66.4-22 review cycle 26) would read the deleted row
				// and fail into the reader's error boundary. It ends on the data
				// it had, as `removeDeleted`'s cancel does (`endFetchOnItsData`).
				// After the event, since the fetch starts its request after it.
				const { query } = event;
				queueMicrotask(() => endFetchOnItsData(query));
				return;
			}
			if (event.type === "removed") {
				pending.delete(hash);
			} else if (
				event.type === "observerRemoved" &&
				event.query.getObserversCount() === 0
			) {
				pending.delete(hash);
				cache.remove(event.query);
			} else {
				return;
			}
			if (pending.size === 0) {
				unsubscribe();
				waitingForUnmount.delete(queryClient);
			}
		});
		waiting = { hashes: pending };
		waitingForUnmount.set(queryClient, waiting);
	}
	for (const hash of hashes) waiting.hashes.add(hash);
}

/**
 * The keys of an invalidate list that reach a query no other key of the list
 * reaches already (66.4-22 review cycle 10). A key under another key's prefix
 * (`["properties", "list"]` under `["properties"]`), or listed twice, adds no
 * query, and a second `invalidateQueries` over a query cancels the refetch
 * the first one started (its default `cancelRefetch`) and sends the request
 * again. Keys that are not prefixes of each other can still share a query:
 * `["x", { a: 1 }]` and `["x", { b: 2 }]` both reach `["x", { a: 1, b: 2 }]`
 * (filter objects match partially). `invalidateAll` leaves such a query to
 * the first of them (`mayShareQuery`).
 */
function coveringKeys(
	keys: ReadonlyArray<readonly unknown[]>,
): ReadonlyArray<readonly unknown[]> {
	return keys.filter(
		(key, index) =>
			!keys.some(
				(other, at) =>
					at !== index &&
					partialMatchKey(key, other) &&
					// Equal keys: the first one stays.
					(at < index || !partialMatchKey(other, key)),
			),
	);
}

/**
 * Whether some query key can match both keys partially, as `invalidateQueries`
 * matches (`partialMatchKey`): no position or property both keys name holds
 * values that differ, objects compared property by property.
 */
function mayShareQuery(a: unknown, b: unknown): boolean {
	if (a === b) return true;
	if (
		typeof a !== "object" ||
		a === null ||
		typeof b !== "object" ||
		b === null
	) {
		return false;
	}
	const left = new Map(Object.entries(a));
	return Object.entries(b).every(
		([name, value]) => !left.has(name) || mayShareQuery(left.get(name), value),
	);
}

export interface OptimisticConfig<TVariables, TContext> {
	/** Query keys to cancel before mutation. Static array or function receiving variables. */
	cancel:
		| ReadonlyArray<readonly unknown[]>
		| ((variables: TVariables) => ReadonlyArray<readonly unknown[]>);
	/** Captures previous state for rollback */
	snapshot: (queryClient: QueryClient, variables: TVariables) => TContext;
	/** Restores previous state on error */
	rollback: (
		queryClient: QueryClient,
		context: TContext,
		variables: TVariables,
	) => void;
	/** Applies optimistic update to cache */
	apply?: (queryClient: QueryClient, variables: TVariables) => void;
}

export interface MutationCallbackConfig<
	TData,
	TVariables = unknown,
	TContext = unknown,
> {
	/**
	 * Query keys to invalidate on success (on settle in optimistic mode).
	 * Static array, or a function of the variables and of what
	 * `optimistic.snapshot` (Tier 3) read before the write (undefined below
	 * Tier 3).
	 */
	invalidate:
		| ReadonlyArray<readonly unknown[]>
		| ((
				variables: TVariables,
				context: TContext | undefined,
		  ) => ReadonlyArray<readonly unknown[]>);
	/**
	 * Toast message on success, or a function of the mutation's result and
	 * variables for a message that depends on them (a recurring expense whose
	 * first entry is still ahead names its date).
	 */
	successMessage?: string | ((data: TData, variables: TVariables) => string);
	/** Context for handleMutationError (e.g., "Create property") */
	errorContext: string;
	/**
	 * Tier 2: set detail cache on success.
	 *
	 * WARNING — superset rule: only use `updateDetail` when the mutation's
	 * returned `data` is a SUPERSET of the target key's queryFn return shape.
	 * `setQueryData` full-replaces the entry AND stamps it fresh, so writing a
	 * bare row (e.g. a `.select().single()` with no embeds) over an enriched
	 * detail cache silently drops the missing fields for the whole staleTime.
	 * If the mutation returns a narrower shape than the detail queryFn, do NOT
	 * use `updateDetail` — add the detail key to `invalidate` instead so the
	 * queryFn refetches the full shape. The entry it writes is skipped by
	 * `invalidate` (an `all()` key there would otherwise refetch the row just
	 * written).
	 */
	updateDetail?: (data: TData) => { queryKey: readonly unknown[]; data: TData };
	/**
	 * Remove a deleted entity's cache entries on success. Returns one or more
	 * keys (each removes every query under it). A query nothing reads is
	 * removed at once. One a mounted component still reads (the detail page
	 * that ran the delete, until its navigation lands) is kept as it is,
	 * skipped by `invalidate` and removed when its last reader unmounts:
	 * removing it under a mounted `useSuspenseQuery` makes the next render
	 * build and fetch it again, the deleted row's read errors, and the page
	 * falls to its error boundary before it navigates away.
	 */
	removeDetail?: (
		data: TData,
		variables: TVariables,
	) => ReadonlyArray<readonly unknown[]>;
	/** Custom callback after standard operations */
	onSuccessExtra?: (data: TData) => void;
	/** When true, use handleMutationSuccess (structured logging) instead of toast.success */
	broadcastSuccess?: boolean;
	/** Tier 3: optimistic update config */
	optimistic?: OptimisticConfig<TVariables, TContext>;
	/**
	 * An error the form shows inline next to its field (a recurring expense's
	 * taken date). When this returns true the toast is skipped and the error
	 * is only logged; the form renders its own copy, never the raw message.
	 * Every other error keeps the one sanitized toast (handleMutationError).
	 * A mutationFn that reports through `handlePostgrestError` passes the
	 * same predicate as its `expected`, so the refusal is not captured there
	 * either.
	 */
	inlineError?: (error: unknown) => boolean;
	/**
	 * An error that means the entity is gone (an edit that matched no row
	 * because another tab deleted it): the write is moot, not a failure.
	 * When `when` returns true nothing is toasted as an error or reported;
	 * `notice` is shown as an info toast, the outcome is logged as info, and
	 * `invalidate` runs as it does on success (on settle in optimistic mode),
	 * so the row leaves every reader. A mutationFn that reports through
	 * `handlePostgrestError` leaves a no-row error uncaptured already
	 * (`isPostgrestNotFound`).
	 */
	goneError?: { when: (error: unknown) => boolean; notice: string };
}

/** Return type when optimistic config is provided (Tier 3) */
interface OptimisticCallbacks<TData, TVariables, TContext> {
	onMutate: (variables: TVariables) => Promise<TContext>;
	onSuccess: (data: TData, variables: TVariables) => void;
	onError: (
		error: unknown,
		variables: TVariables,
		context: TContext | undefined,
	) => void;
	onSettled: (
		data: TData | undefined,
		error: unknown,
		variables: TVariables,
		context?: TContext | undefined,
	) => void;
}

/** Return type for standard callbacks (Tier 1 / Tier 2) */
interface StandardCallbacks<TData, TVariables> {
	onSuccess: (data: TData, variables: TVariables) => void;
	onError: (error: unknown, variables: TVariables) => void;
}

/**
 * Creates mutation callback objects for useMutation (Tier 3 optimistic).
 */
export function createMutationCallbacks<TData, TVariables, TContext>(
	queryClient: QueryClient,
	config: MutationCallbackConfig<TData, TVariables, TContext> & {
		optimistic: OptimisticConfig<TVariables, TContext>;
	},
): OptimisticCallbacks<TData, TVariables, TContext>;

/**
 * Creates mutation callback objects for useMutation (Tier 1 / Tier 2).
 */
export function createMutationCallbacks<
	TData,
	TVariables = unknown,
	TContext = unknown,
>(
	queryClient: QueryClient,
	config: MutationCallbackConfig<TData, TVariables, TContext>,
): StandardCallbacks<TData, TVariables>;

/**
 * Implementation.
 */
export function createMutationCallbacks<
	TData,
	TVariables = unknown,
	TContext = unknown,
>(
	queryClient: QueryClient,
	config: MutationCallbackConfig<TData, TVariables, TContext>,
):
	| OptimisticCallbacks<TData, TVariables, TContext>
	| StandardCallbacks<TData, TVariables> {
	/** The log lines' action name: the error context in snake case. */
	const action = config.errorContext.toLowerCase().replace(/\s+/g, "_");

	const showSuccess = (data: TData, variables: TVariables) => {
		const message =
			typeof config.successMessage === "function"
				? config.successMessage(data, variables)
				: config.successMessage;
		if (!message) return;
		if (config.broadcastSuccess) {
			handleMutationSuccess(config.errorContext, message);
		} else {
			toast.success(message);
		}
	};

	/** Shows a `goneError` as what it is, and says whether it was one. */
	const settleGone = (error: unknown): boolean => {
		if (!config.goneError?.when(error)) return false;
		logger.info(`${config.errorContext} reached a deleted record`, {
			action,
		});
		toast.info(config.goneError.notice);
		return true;
	};

	const reportError = (error: unknown) => {
		if (config.inlineError?.(error)) {
			logger.info(`${config.errorContext} failed; shown inline`, {
				action,
			});
			return;
		}
		handleMutationError(error, config.errorContext);
	};

	const invalidateAll = (
		variables: TVariables,
		context: TContext | undefined,
		skipped: ReadonlySet<string> = new Set(),
	) => {
		const keys =
			typeof config.invalidate === "function"
				? config.invalidate(variables, context)
				: config.invalidate;
		const covering = coveringKeys(keys);
		covering.forEach((key, index) => {
			// A query an earlier key reached was invalidated by it already.
			const earlier = covering
				.slice(0, index)
				.filter((other) => mayShareQuery(key, other));
			queryClient.invalidateQueries(
				skipped.size === 0 && earlier.length === 0
					? { queryKey: key }
					: {
							queryKey: key,
							predicate: (query) =>
								!skipped.has(query.queryHash) &&
								!earlier.some((other) =>
									partialMatchKey(query.queryKey, other),
								),
						},
			);
		});
	};

	/**
	 * Removes the deleted entity's queries nothing reads, and returns the
	 * hashes of the ones still read, which are removed once their last
	 * reader unmounts (see `removeDetail`, `removeOnceUnobserved`).
	 */
	const removeDeleted = (
		keys: ReadonlyArray<readonly unknown[]>,
	): ReadonlySet<string> => {
		const cache = queryClient.getQueryCache();
		const kept = new Set<string>();
		for (const queryKey of keys) {
			const queries = cache.findAll({ queryKey });
			if (queries.every((query) => query.getObserversCount() === 0)) {
				queryClient.removeQueries({ queryKey });
				continue;
			}
			for (const query of queries) {
				if (query.getObserversCount() > 0) {
					kept.add(query.queryHash);
					endFetchOnItsData(query);
				} else {
					cache.remove(query);
				}
			}
		}
		if (kept.size > 0) removeOnceUnobserved(queryClient, kept);
		return kept;
	};

	// Tier 3: optimistic updates
	if (config.optimistic) {
		const opt = config.optimistic;

		return {
			onMutate: async (variables: TVariables): Promise<TContext> => {
				const cancelKeys =
					typeof opt.cancel === "function" ? opt.cancel(variables) : opt.cancel;

				for (const key of cancelKeys) {
					await queryClient.cancelQueries({
						queryKey: key,
					});
				}

				const context = opt.snapshot(queryClient, variables);
				opt.apply?.(queryClient, variables);
				return context;
			},
			onSuccess: (data: TData, variables: TVariables) => {
				showSuccess(data, variables);
				config.onSuccessExtra?.(data);
			},
			onError: (
				error: unknown,
				variables: TVariables,
				context: TContext | undefined,
			) => {
				if (context) {
					opt.rollback(queryClient, context, variables);
				}
				// onSettled invalidates either way.
				if (!settleGone(error)) reportError(error);
			},
			onSettled: (
				_data: TData | undefined,
				_error: unknown,
				variables: TVariables,
				context?: TContext | undefined,
			) => {
				invalidateAll(variables, context);
			},
		};
	}

	// Tier 1 + Tier 2: standard callbacks
	return {
		onSuccess: (data: TData, variables: TVariables) => {
			// Queries the invalidation skips: the detail entry just written from
			// the server's row, and a deleted entity's queries a mounted
			// component still reads.
			const skipped = new Set<string>();
			if (config.updateDetail) {
				const result = config.updateDetail(data);
				queryClient.setQueryData(result.queryKey, result.data);
				skipped.add(hashKey(result.queryKey));
			}
			if (config.removeDetail) {
				for (const hash of removeDeleted(
					config.removeDetail(data, variables),
				)) {
					skipped.add(hash);
				}
			}
			invalidateAll(variables, undefined, skipped);
			showSuccess(data, variables);
			config.onSuccessExtra?.(data);
		},
		onError: (error: unknown, variables: TVariables) => {
			if (settleGone(error)) {
				invalidateAll(variables, undefined);
				return;
			}
			reportError(error);
		},
	};
}
