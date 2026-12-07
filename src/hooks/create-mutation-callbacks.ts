/**
 * Mutation callback factory.
 * Creates onSuccess/onError/onMutate/onSettled callbacks for useMutation.
 *
 * Tier 1: Simple invalidation + toast
 * Tier 2: + setQueryData for detail cache (updateDetail) or removeQueries (removeDetail),
 *         + a read of the cache before the write (capture) that invalidation can use
 * Tier 3: + optimistic updates with cancel/snapshot/rollback/apply
 */

import type { QueryClient } from "@tanstack/react-query";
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
 * listener, until it does.
 */
const waitingForUnmount = new WeakMap<
	QueryClient,
	{ readonly hashes: Set<string> }
>();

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
	 * Static array, or a function of the variables and of what `capture`
	 * (Tier 2) or `optimistic.snapshot` (Tier 3) read before the write.
	 */
	invalidate:
		| ReadonlyArray<readonly unknown[]>
		| ((
				variables: TVariables,
				context: TContext | undefined,
		  ) => ReadonlyArray<readonly unknown[]>);
	/**
	 * Tier 2: reads the cache before the write (`onMutate`), e.g. the cached
	 * row an update is about to change. Its result reaches `invalidate`, so a
	 * hook can refresh by what the write changed rather than by what it sent:
	 * a form sends its whole payload, and the hook compares it with the row.
	 * Ignored with `optimistic` (its `snapshot` plays this part).
	 */
	capture?: (queryClient: QueryClient, variables: TVariables) => TContext;
	/**
	 * Toast message on success, or a function of the mutation's result and
	 * variables for a message that depends on them (a recurring expense whose
	 * first entry is added later names its date).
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
	 * queryFn refetches the full shape.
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
	onError: (error: unknown) => void;
}

/** Return type when `capture` is provided (Tier 2) */
interface CapturingCallbacks<TData, TVariables, TContext> {
	onMutate: (variables: TVariables) => TContext;
	onSuccess: (
		data: TData,
		variables: TVariables,
		context: TContext | undefined,
	) => void;
	onError: (error: unknown) => void;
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
 * Creates mutation callback objects for useMutation (Tier 2 with a read of
 * the cache before the write).
 */
export function createMutationCallbacks<TData, TVariables, TContext>(
	queryClient: QueryClient,
	config: MutationCallbackConfig<TData, TVariables, TContext> & {
		capture: (queryClient: QueryClient, variables: TVariables) => TContext;
	},
): CapturingCallbacks<TData, TVariables, TContext>;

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
	| CapturingCallbacks<TData, TVariables, TContext>
	| StandardCallbacks<TData, TVariables> {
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

	const reportError = (error: unknown) => {
		if (config.inlineError?.(error)) {
			logger.info(`${config.errorContext} failed; shown inline`, {
				action: config.errorContext.toLowerCase().replace(/\s+/g, "_"),
			});
			return;
		}
		handleMutationError(error, config.errorContext);
	};

	const invalidateAll = (
		variables: TVariables,
		context: TContext | undefined,
		kept: ReadonlySet<string> = new Set(),
	) => {
		const keys =
			typeof config.invalidate === "function"
				? config.invalidate(variables, context)
				: config.invalidate;
		for (const key of keys) {
			queryClient.invalidateQueries(
				kept.size === 0
					? { queryKey: key }
					: {
							queryKey: key,
							predicate: (query) => !kept.has(query.queryHash),
						},
			);
		}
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
					void query.cancel();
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
				reportError(error);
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
	const capture = config.capture;
	return {
		...(capture
			? {
					onMutate: (variables: TVariables): TContext =>
						capture(queryClient, variables),
				}
			: {}),
		onSuccess: (
			data: TData,
			variables: TVariables,
			context?: TContext | undefined,
		) => {
			if (config.updateDetail) {
				const result = config.updateDetail(data);
				queryClient.setQueryData(result.queryKey, result.data);
			}
			const kept = config.removeDetail
				? removeDeleted(config.removeDetail(data, variables))
				: undefined;
			invalidateAll(variables, context, kept);
			showSuccess(data, variables);
			config.onSuccessExtra?.(data);
		},
		onError: (error: unknown) => {
			reportError(error);
		},
	};
}

/**
 * Whether an update that sends `sent` for a column changes it from `current`,
 * the value in the cached row a `capture` read before the write. An unsent
 * column (`undefined`) changes nothing; with no cached row (`current`
 * undefined) any sent value counts as a change, so a refresh errs toward too
 * much, never too little.
 */
export function sendsChange(sent: unknown, current: unknown): boolean {
	return sent !== undefined && (current === undefined || sent !== current);
}
