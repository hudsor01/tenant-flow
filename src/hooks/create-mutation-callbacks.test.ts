import {
	focusManager,
	QueryClient,
	QueryObserver,
} from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mockToastSuccess = vi.hoisted(() => vi.fn());
const mockToastInfo = vi.hoisted(() => vi.fn());
const mockHandleMutationError = vi.hoisted(() => vi.fn());
const mockHandleMutationSuccess = vi.hoisted(() => vi.fn());
const mockLoggerInfo = vi.hoisted(() => vi.fn());

vi.mock("sonner", () => ({
	toast: { success: mockToastSuccess, info: mockToastInfo },
}));

vi.mock("#lib/mutation-error-handler", () => ({
	handleMutationError: mockHandleMutationError,
	handleMutationSuccess: mockHandleMutationSuccess,
}));

vi.mock("#lib/frontend-logger", () => ({
	createLogger: () => ({
		debug: vi.fn(),
		info: mockLoggerInfo,
		warn: vi.fn(),
		error: vi.fn(),
	}),
}));

import { isExpenseDateRefusal } from "#lib/validation/expense-refusals";
import { createMutationCallbacks } from "./create-mutation-callbacks";

/** A 23505 on the recurring-expense day index, as PostgREST returns it. */
const DATE_TAKEN = {
	code: "23505",
	message:
		'duplicate key value violates unique constraint "expenses_recurrence_date_key"',
	details: "Key (recurrence_id, expense_date)=(r, 2026-11-15) already exists.",
	hint: null,
};

function createTestQueryClient(): QueryClient {
	const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
	vi.spyOn(qc, "invalidateQueries");
	vi.spyOn(qc, "setQueryData");
	vi.spyOn(qc, "removeQueries");
	vi.spyOn(qc, "cancelQueries");
	vi.spyOn(qc, "getQueryData");
	vi.spyOn(qc, "getQueriesData");
	return qc;
}

describe("createMutationCallbacks", () => {
	let qc: QueryClient;

	beforeEach(() => {
		vi.clearAllMocks();
		qc = createTestQueryClient();
	});

	describe("Tier 1 + Tier 2 (standard callbacks)", () => {
		it("onSuccess calls invalidateQueries for each key in invalidate array", () => {
			const callbacks = createMutationCallbacks(qc, {
				invalidate: [["a"], ["b", "c"]],
				errorContext: "Test",
			});

			callbacks.onSuccess({ id: "1" }, undefined);

			expect(qc.invalidateQueries).toHaveBeenCalledTimes(2);
			expect(qc.invalidateQueries).toHaveBeenCalledWith({ queryKey: ["a"] });
			expect(qc.invalidateQueries).toHaveBeenCalledWith({
				queryKey: ["b", "c"],
			});
		});

		it("onSuccess calls toast.success with successMessage when provided", () => {
			const callbacks = createMutationCallbacks(qc, {
				invalidate: [],
				successMessage: "Created!",
				errorContext: "Test",
			});

			callbacks.onSuccess({ id: "1" }, undefined);

			expect(mockToastSuccess).toHaveBeenCalledWith("Created!");
		});

		it("onSuccess toasts a successMessage function's message, given the result and variables", () => {
			const successMessage = vi.fn(
				(data: { id: string }, variables: { first: string }) =>
					`Saved ${data.id}; first on ${variables.first}`,
			);
			const callbacks = createMutationCallbacks<
				{ id: string },
				{ first: string }
			>(qc, {
				invalidate: [],
				successMessage,
				errorContext: "Test",
			});

			callbacks.onSuccess({ id: "r1" }, { first: "2026-12-15" });

			expect(successMessage).toHaveBeenCalledWith(
				{ id: "r1" },
				{ first: "2026-12-15" },
			);
			expect(mockToastSuccess).toHaveBeenCalledWith(
				"Saved r1; first on 2026-12-15",
			);
		});

		it("broadcasts a successMessage function's message instead of a toast when broadcastSuccess is set", () => {
			const callbacks = createMutationCallbacks<string, number>(qc, {
				invalidate: [],
				successMessage: (data, variables) => `${data} x${variables}`,
				broadcastSuccess: true,
				errorContext: "Broadcast",
			});

			callbacks.onSuccess("Done", 2);

			expect(mockHandleMutationSuccess).toHaveBeenCalledWith(
				"Broadcast",
				"Done x2",
			);
			expect(mockToastSuccess).not.toHaveBeenCalled();
		});

		it("does not toast when a successMessage function returns an empty message", () => {
			const callbacks = createMutationCallbacks<string, string>(qc, {
				invalidate: [],
				successMessage: () => "",
				errorContext: "Test",
			});

			callbacks.onSuccess("x", "y");

			expect(mockToastSuccess).not.toHaveBeenCalled();
		});

		it("onSuccess does NOT call toast when successMessage is omitted", () => {
			const callbacks = createMutationCallbacks(qc, {
				invalidate: [],
				errorContext: "Test",
			});

			callbacks.onSuccess({ id: "1" }, undefined);

			expect(mockToastSuccess).not.toHaveBeenCalled();
		});

		it("onError calls handleMutationError with error and errorContext", () => {
			const callbacks = createMutationCallbacks(qc, {
				invalidate: [],
				errorContext: "Create widget",
			});

			const err = new Error("fail");
			callbacks.onError(err, undefined);

			expect(mockHandleMutationError).toHaveBeenCalledWith(
				err,
				"Create widget",
			);
		});

		it("onSuccess calls setQueryData when updateDetail config is provided (Tier 2)", () => {
			const callbacks = createMutationCallbacks<{ id: string }>(qc, {
				invalidate: [],
				errorContext: "Test",
				updateDetail: (data) => ({
					queryKey: ["items", data.id],
					data,
				}),
			});

			const data = { id: "42" };
			callbacks.onSuccess(data, undefined);

			expect(qc.setQueryData).toHaveBeenCalledWith(["items", "42"], data);
		});

		// 66.4-22 review cycle 10: a second invalidateQueries over a query
		// cancels the refetch the first one started and sends it again.
		it("invalidates each query once: a key under another key, or listed twice, is dropped", () => {
			const callbacks = createMutationCallbacks(qc, {
				invalidate: [
					["items", "list"],
					["items"],
					["dashboard"],
					["dashboard"],
					["items", "list", { page: 1 }],
					["other", "list"],
				],
				errorContext: "Test",
			});

			callbacks.onSuccess({ id: "1" }, undefined);

			expect(vi.mocked(qc.invalidateQueries).mock.calls).toEqual([
				[{ queryKey: ["items"] }],
				[{ queryKey: ["dashboard"] }],
				[{ queryKey: ["other", "list"] }],
			]);
		});

		// 66.4-22 review cycle 12: sibling filter keys share the query that
		// matches both; the second leaves it to the first.
		it("refetches a query two sibling filter keys both reach once", async () => {
			const fetches = { both: 0, onlyA: 0, onlyB: 0 };
			const watch = (
				queryKey: readonly unknown[],
				name: keyof typeof fetches,
			) =>
				new QueryObserver(qc, {
					queryKey,
					queryFn: async () => {
						fetches[name] += 1;
						return name;
					},
				}).subscribe(() => {});
			const unsubscribe = [
				watch(["x", { a: 1, b: 2 }], "both"),
				watch(["x", { a: 1 }], "onlyA"),
				watch(["x", { b: 2 }], "onlyB"),
			];
			await vi.waitFor(() =>
				expect(
					qc
						.getQueryCache()
						.getAll()
						.map((query) => query.state.status),
				).toEqual(["success", "success", "success"]),
			);
			expect(fetches).toEqual({ both: 1, onlyA: 1, onlyB: 1 });
			const callbacks = createMutationCallbacks(qc, {
				invalidate: [
					["x", { a: 1 }],
					["x", { b: 2 }],
					["y", { a: 2 }],
				],
				errorContext: "Test",
			});

			callbacks.onSuccess({ id: "1" }, undefined);

			await vi.waitFor(() =>
				expect(fetches).toEqual({ both: 2, onlyA: 2, onlyB: 2 }),
			);
			expect(vi.mocked(qc.invalidateQueries).mock.calls[2]).toEqual([
				{ queryKey: ["y", { a: 2 }] },
			]);
			for (const stop of unsubscribe) stop();
		});

		it("skips the detail entry updateDetail just wrote, and refreshes the rest under its key", async () => {
			const callbacks = createMutationCallbacks<{ id: string }>(qc, {
				invalidate: [["items"]],
				errorContext: "Test",
				updateDetail: (data) => ({
					queryKey: ["items", "detail", data.id],
					data,
				}),
			});
			qc.setQueryData(["items", "list"], []);

			callbacks.onSuccess({ id: "42" }, undefined);
			await Promise.resolve();

			expect(qc.getQueryState(["items", "detail", "42"])?.isInvalidated).toBe(
				false,
			);
			expect(qc.getQueryData(["items", "detail", "42"])).toEqual({ id: "42" });
			expect(qc.getQueryState(["items", "list"])?.isInvalidated).toBe(true);
		});

		it("onSuccess calls removeQueries once per key when removeDetail returns an array of keys", () => {
			const callbacks = createMutationCallbacks<
				{ id: string },
				{ deletedId: string }
			>(qc, {
				invalidate: [],
				errorContext: "Test",
				removeDetail: (_data, vars) => [
					["items", "detail", vars.deletedId],
					["items", "with-lease", vars.deletedId],
				],
			});

			callbacks.onSuccess({ id: "1" }, { deletedId: "99" });

			expect(qc.removeQueries).toHaveBeenCalledTimes(2);
			expect(qc.removeQueries).toHaveBeenCalledWith({
				queryKey: ["items", "detail", "99"],
			});
			expect(qc.removeQueries).toHaveBeenCalledWith({
				queryKey: ["items", "with-lease", "99"],
			});
		});

		it("keeps a deleted entity's query a mounted reader still reads, skips its refresh and removes it when the reader leaves", () => {
			const queryFn = vi.fn(async () => ({ id: "99" }));
			qc.setQueryData(["items", "detail", "99"], { id: "99" });
			qc.setQueryData(["items", "photos", "99"], { id: "99" });
			qc.setQueryData(["items", "list"], { id: "99" });
			const observer = new QueryObserver(qc, {
				queryKey: ["items", "detail", "99"],
				queryFn,
				staleTime: Number.POSITIVE_INFINITY,
			});
			const unsubscribe = observer.subscribe(() => {});
			const callbacks = createMutationCallbacks<void, string>(qc, {
				invalidate: [["items"]],
				errorContext: "Test",
				removeDetail: (_data, id) => [
					["items", "detail", id],
					["items", "photos", id],
				],
			});

			callbacks.onSuccess(undefined, "99");

			const cache = qc.getQueryCache();
			const detail = cache.find({ queryKey: ["items", "detail", "99"] });
			expect(detail?.state.isInvalidated).toBe(false);
			expect(
				cache.find({ queryKey: ["items", "photos", "99"] }),
			).toBeUndefined();
			expect(
				cache.find({ queryKey: ["items", "list"] })?.state.isInvalidated,
			).toBe(true);
			expect(queryFn).not.toHaveBeenCalled();

			unsubscribe();
			expect(
				cache.find({ queryKey: ["items", "detail", "99"] }),
			).toBeUndefined();
		});

		// 66.4-22 review cycle 11: a kept query caught mid-fetch keeps the data
		// it had, never a CancelledError in its error state.
		it("cancels a kept query's fetch back to its data, not to an error", async () => {
			qc.setQueryData(["items", "detail", "99"], { id: "99" });
			const observer = new QueryObserver(qc, {
				queryKey: ["items", "detail", "99"],
				queryFn: () => new Promise<{ id: string }>(() => {}),
				staleTime: Number.POSITIVE_INFINITY,
			});
			const unsubscribe = observer.subscribe(() => {});
			const fetching = qc
				.getQueryCache()
				.find({ queryKey: ["items", "detail", "99"] });
			void fetching?.fetch();
			expect(fetching?.state.fetchStatus).toBe("fetching");
			const callbacks = createMutationCallbacks<void, string>(qc, {
				invalidate: [["items"]],
				errorContext: "Test",
				removeDetail: (_data, id) => [["items", "detail", id]],
			});

			callbacks.onSuccess(undefined, "99");
			await vi.waitFor(() => expect(fetching?.state.fetchStatus).toBe("idle"));

			expect(fetching?.state.status).toBe("success");
			expect(fetching?.state.error).toBeNull();
			expect(fetching?.state.data).toEqual({ id: "99" });
			unsubscribe();
		});

		// 66.4-22 review cycle 27: a kept query still on its first load has no
		// data to end on; cancelling it left its reader loading for good.
		it("lets a kept query's first load finish rather than cancel it to nothing", async () => {
			let resolve: (value: { id: string }) => void = () => {};
			const observer = new QueryObserver(qc, {
				queryKey: ["items", "detail", "99"],
				queryFn: () =>
					new Promise<{ id: string }>((done) => {
						resolve = done;
					}),
				staleTime: Number.POSITIVE_INFINITY,
			});
			const unsubscribe = observer.subscribe(() => {});
			const loading = qc
				.getQueryCache()
				.find({ queryKey: ["items", "detail", "99"] });
			expect(loading?.state.fetchStatus).toBe("fetching");
			const callbacks = createMutationCallbacks<void, string>(qc, {
				invalidate: [["items"]],
				errorContext: "Test",
				removeDetail: (_data, id) => [["items", "detail", id]],
			});

			callbacks.onSuccess(undefined, "99");
			await Promise.resolve();
			expect(loading?.state.fetchStatus).toBe("fetching");
			resolve({ id: "99" });

			await vi.waitFor(() => expect(loading?.state.status).toBe("success"));
			expect(loading?.state.data).toEqual({ id: "99" });
			unsubscribe();
		});

		// 66.4-22 review cycle 26: a kept query refetched before its reader
		// leaves (window focus here) keeps its data, never the deleted row's
		// not-found error.
		it("ends a kept query's later refetch back to its data", async () => {
			qc.setQueryData(["items", "detail", "99"], { id: "99" });
			const queryFn = vi.fn(async (): Promise<{ id: string }> => {
				throw new Error("not found");
			});
			const observer = new QueryObserver(qc, {
				queryKey: ["items", "detail", "99"],
				queryFn,
				staleTime: Number.POSITIVE_INFINITY,
				refetchOnWindowFocus: "always",
				retry: false,
			});
			const unsubscribe = observer.subscribe(() => {});
			const callbacks = createMutationCallbacks<void, string>(qc, {
				invalidate: [["items"]],
				errorContext: "Test",
				removeDetail: (_data, id) => [["items", "detail", id]],
			});
			callbacks.onSuccess(undefined, "99");

			qc.mount();
			try {
				focusManager.setFocused(false);
				focusManager.setFocused(true);
				await vi.waitFor(() => expect(queryFn).toHaveBeenCalledOnce());
				const kept = qc
					.getQueryCache()
					.find({ queryKey: ["items", "detail", "99"] });
				await vi.waitFor(() => expect(kept?.state.fetchStatus).toBe("idle"));
				expect(kept?.state.status).toBe("success");
				expect(kept?.state.error).toBeNull();
				expect(kept?.state.data).toEqual({ id: "99" });
			} finally {
				focusManager.setFocused(undefined);
				qc.unmount();
				unsubscribe();
			}
		});

		// 66.4-22 review cycle 7: one cache listener per client, however many
		// deletes keep a query, and none once nothing waits.
		it("waits on every kept query with one cache listener, and drops it once none is left", () => {
			const cache = qc.getQueryCache();
			const keep = (id: string) => {
				qc.setQueryData(["items", "detail", id], { id });
				return new QueryObserver(qc, {
					queryKey: ["items", "detail", id],
					queryFn: async () => ({ id }),
					staleTime: Number.POSITIVE_INFINITY,
				}).subscribe(() => {});
			};
			const leaveA = keep("a");
			const leaveB = keep("b");
			const callbacks = createMutationCallbacks<void, string>(qc, {
				invalidate: [],
				errorContext: "Test",
				removeDetail: (_data, id) => [["items", "detail", id]],
			});
			const subscribe = vi.spyOn(cache, "subscribe");

			callbacks.onSuccess(undefined, "a");
			callbacks.onSuccess(undefined, "b");

			expect(subscribe).toHaveBeenCalledOnce();
			expect(cache.hasListeners()).toBe(true);
			leaveA();
			expect(
				cache.find({ queryKey: ["items", "detail", "a"] }),
			).toBeUndefined();
			expect(cache.hasListeners()).toBe(true);
			leaveB();
			expect(
				cache.find({ queryKey: ["items", "detail", "b"] }),
			).toBeUndefined();
			expect(cache.hasListeners()).toBe(false);
		});

		it("stops waiting on a kept query removed another way", () => {
			const cache = qc.getQueryCache();
			qc.setQueryData(["items", "detail", "c"], { id: "c" });
			const leave = new QueryObserver(qc, {
				queryKey: ["items", "detail", "c"],
				queryFn: async () => ({ id: "c" }),
				staleTime: Number.POSITIVE_INFINITY,
			}).subscribe(() => {});
			const callbacks = createMutationCallbacks<void, string>(qc, {
				invalidate: [],
				errorContext: "Test",
				removeDetail: (_data, id) => [["items", "detail", id]],
			});

			callbacks.onSuccess(undefined, "c");
			expect(cache.hasListeners()).toBe(true);
			cache.clear();

			expect(cache.hasListeners()).toBe(false);
			leave();
		});

		it("onSuccess calls onSuccessExtra callback after standard operations", () => {
			const extra = vi.fn();
			const callbacks = createMutationCallbacks(qc, {
				invalidate: [["a"]],
				successMessage: "Done",
				errorContext: "Test",
				onSuccessExtra: extra,
			});

			const data = { id: "1" };
			callbacks.onSuccess(data, undefined);

			expect(extra).toHaveBeenCalledWith(data);
			expect(qc.invalidateQueries).toHaveBeenCalled();
			expect(mockToastSuccess).toHaveBeenCalled();
		});

		it("onSuccess calls handleMutationSuccess instead of toast.success when broadcastSuccess is true", () => {
			const callbacks = createMutationCallbacks(qc, {
				invalidate: [],
				successMessage: "Saved!",
				errorContext: "Save item",
				broadcastSuccess: true,
			});

			callbacks.onSuccess({ id: "1" }, undefined);

			expect(mockHandleMutationSuccess).toHaveBeenCalledWith(
				"Save item",
				"Saved!",
			);
			expect(mockToastSuccess).not.toHaveBeenCalled();
		});
	});

	// 66.4-22 review cycle 8: an update hook refreshes by the columns it sends,
	// never by a diff against the cached row (a stale cache hides a change), so
	// below Tier 3 `invalidate` sees the variables and no context.
	describe("a function invalidate", () => {
		it("reads the variables, with no context and no onMutate", () => {
			const invalidate = vi.fn(
				(vars: { id: string; name?: string }, context: unknown) => {
					expect(context).toBeUndefined();
					return vars.name !== undefined ? [["named"]] : [["unnamed"]];
				},
			);
			const callbacks = createMutationCallbacks<
				{ id: string; name: string },
				{ id: string; name?: string }
			>(qc, {
				invalidate,
				errorContext: "Test",
			});

			const vars = { id: "42", name: "New" };
			callbacks.onSuccess(vars, vars);

			expect(invalidate).toHaveBeenCalledTimes(1);
			expect(qc.invalidateQueries).toHaveBeenCalledTimes(1);
			expect(qc.invalidateQueries).toHaveBeenCalledWith({
				queryKey: ["named"],
			});
			expect(callbacks).not.toHaveProperty("onMutate");
		});
	});

	describe("Tier 3 (optimistic callbacks)", () => {
		it("onMutate calls cancelQueries for each cancel key", async () => {
			const callbacks = createMutationCallbacks<
				{ id: string },
				{ id: string },
				Record<string, unknown>
			>(qc, {
				invalidate: [],
				errorContext: "Test",
				optimistic: {
					cancel: [["a"], ["b"]],
					snapshot: () => ({}),
					rollback: () => undefined,
				},
			});

			await callbacks.onMutate({ id: "1" });

			expect(qc.cancelQueries).toHaveBeenCalledTimes(2);
			expect(qc.cancelQueries).toHaveBeenCalledWith({ queryKey: ["a"] });
			expect(qc.cancelQueries).toHaveBeenCalledWith({ queryKey: ["b"] });
		});

		it("onMutate calls snapshot function and returns its result as context", async () => {
			const snapshotResult = { prev: "data" };
			const callbacks = createMutationCallbacks<
				{ id: string },
				{ id: string },
				{ prev: string }
			>(qc, {
				invalidate: [],
				errorContext: "Test",
				optimistic: {
					cancel: [],
					snapshot: () => snapshotResult,
					rollback: () => undefined,
				},
			});

			const context = await callbacks.onMutate({ id: "1" });
			expect(context).toBe(snapshotResult);
		});

		it("onMutate calls apply function with queryClient and variables when provided", async () => {
			const applyFn = vi.fn();
			const callbacks = createMutationCallbacks<
				{ id: string },
				{ id: string },
				Record<string, unknown>
			>(qc, {
				invalidate: [],
				errorContext: "Test",
				optimistic: {
					cancel: [],
					snapshot: () => ({}),
					rollback: () => undefined,
					apply: applyFn,
				},
			});

			const vars = { id: "1" };
			await callbacks.onMutate(vars);

			expect(applyFn).toHaveBeenCalledWith(qc, vars);
		});

		it("onError calls rollback with queryClient and context when optimistic config provided", () => {
			const rollbackFn = vi.fn();
			const callbacks = createMutationCallbacks<
				{ id: string },
				{ id: string },
				{ old: boolean }
			>(qc, {
				invalidate: [],
				errorContext: "Opt test",
				optimistic: {
					cancel: [],
					snapshot: () => ({ old: true }),
					rollback: rollbackFn,
				},
			});

			const ctx = { old: true };
			const vars = { id: "1" };
			callbacks.onError(new Error("fail"), vars, ctx);

			expect(rollbackFn).toHaveBeenCalledWith(qc, ctx, vars);
			expect(mockHandleMutationError).toHaveBeenCalledWith(
				expect.any(Error),
				"Opt test",
			);
		});

		it("onSettled calls invalidateQueries for all invalidate keys", () => {
			const callbacks = createMutationCallbacks<
				{ id: string },
				{ id: string },
				Record<string, unknown>
			>(qc, {
				invalidate: [["x"], ["y", "z"]],
				errorContext: "Test",
				optimistic: {
					cancel: [],
					snapshot: () => ({}),
					rollback: () => undefined,
				},
			});

			callbacks.onSettled(undefined, undefined, { id: "test" });

			expect(qc.invalidateQueries).toHaveBeenCalledTimes(2);
			expect(qc.invalidateQueries).toHaveBeenCalledWith({ queryKey: ["x"] });
			expect(qc.invalidateQueries).toHaveBeenCalledWith({
				queryKey: ["y", "z"],
			});
		});

		it("optimistic onSuccess passes the variables to a successMessage function", () => {
			const callbacks = createMutationCallbacks<
				{ id: string },
				{ name: string },
				Record<string, unknown>
			>(qc, {
				invalidate: [],
				successMessage: (data, variables) => `${variables.name} ${data.id}`,
				errorContext: "Test",
				optimistic: {
					cancel: [],
					snapshot: () => ({}),
					rollback: () => undefined,
				},
			});

			callbacks.onSuccess({ id: "7" }, { name: "Rule" });

			expect(mockToastSuccess).toHaveBeenCalledWith("Rule 7");
		});

		it("when optimistic config provided, onSuccess does NOT invalidate (onSettled handles it)", () => {
			const callbacks = createMutationCallbacks<
				{ id: string },
				{ id: string },
				Record<string, unknown>
			>(qc, {
				invalidate: [["a"]],
				errorContext: "Test",
				optimistic: {
					cancel: [],
					snapshot: () => ({}),
					rollback: () => undefined,
				},
			});

			callbacks.onSuccess({ id: "1" }, { id: "1" });

			expect(qc.invalidateQueries).not.toHaveBeenCalled();
		});

		it("onMutate resolves cancel as function when cancel is a function", async () => {
			const cancelFn = vi.fn().mockReturnValue([["dynamic", "1"]]);
			const callbacks = createMutationCallbacks<
				{ id: string },
				{ id: string },
				Record<string, unknown>
			>(qc, {
				invalidate: [],
				errorContext: "Test",
				optimistic: {
					cancel: cancelFn,
					snapshot: () => ({}),
					rollback: () => undefined,
				},
			});

			const vars = { id: "1" };
			await callbacks.onMutate(vars);

			expect(cancelFn).toHaveBeenCalledWith(vars);
			expect(qc.cancelQueries).toHaveBeenCalledWith({
				queryKey: ["dynamic", "1"],
			});
		});
	});
	describe("inlineError (an error the form shows next to its field)", () => {
		it("skips the toast and only logs when it returns true", () => {
			const inlineError = vi.fn(() => true);
			const callbacks = createMutationCallbacks(qc, {
				invalidate: [["a"]],
				errorContext: "Update expense",
				inlineError,
			});

			callbacks.onError(DATE_TAKEN, undefined);

			expect(inlineError).toHaveBeenCalledWith(DATE_TAKEN);
			expect(mockHandleMutationError).not.toHaveBeenCalled();
			expect(mockLoggerInfo).toHaveBeenCalledWith(
				"Update expense failed; shown inline",
				{ action: "update_expense" },
			);
			expect(qc.invalidateQueries).not.toHaveBeenCalled();
		});

		it("keeps the single sanitized toast when it returns false", () => {
			const error = { code: "42501", message: "permission denied" };
			const callbacks = createMutationCallbacks(qc, {
				invalidate: [],
				errorContext: "Update expense",
				inlineError: () => false,
			});

			callbacks.onError(error, undefined);

			expect(mockHandleMutationError).toHaveBeenCalledOnce();
			expect(mockHandleMutationError).toHaveBeenCalledWith(
				error,
				"Update expense",
			);
			expect(mockLoggerInfo).not.toHaveBeenCalled();
		});

		it("applies to optimistic callbacks too, after the rollback", () => {
			const rollback = vi.fn();
			const callbacks = createMutationCallbacks<
				{ id: string },
				{ id: string },
				{ old: boolean }
			>(qc, {
				invalidate: [],
				errorContext: "Update expense",
				inlineError: isExpenseDateRefusal,
				optimistic: {
					cancel: [],
					snapshot: () => ({ old: true }),
					rollback,
				},
			});

			callbacks.onError(DATE_TAKEN, { id: "1" }, { old: true });

			expect(rollback).toHaveBeenCalledOnce();
			expect(mockHandleMutationError).not.toHaveBeenCalled();
			expect(mockLoggerInfo).toHaveBeenCalledOnce();
		});
	});
	// 66.4-22 review cycle 19: an edit that finds its row deleted elsewhere is
	// moot, not a failure, and the readers drop the row through the same
	// invalidation a success runs.
	describe("goneError (the entity was deleted elsewhere)", () => {
		const GONE = { code: "PGRST116", message: "no rows" };
		const gone = {
			when: (error: unknown) => error === GONE,
			notice: "This expense was deleted, so it can't be edited.",
		};

		it("shows its notice as info, logs it as info, and invalidates as a success does", () => {
			const callbacks = createMutationCallbacks(qc, {
				invalidate: [["a"], ["a", "list"], ["b"]],
				errorContext: "Update expense",
				goneError: gone,
			});

			callbacks.onError(GONE, undefined);

			expect(mockToastInfo).toHaveBeenCalledExactlyOnceWith(gone.notice);
			expect(mockHandleMutationError).not.toHaveBeenCalled();
			expect(mockLoggerInfo).toHaveBeenCalledWith(
				"Update expense reached a deleted record",
				{ action: "update_expense" },
			);
			// The covering keys only, as on success.
			expect(qc.invalidateQueries).toHaveBeenCalledTimes(2);
			expect(qc.invalidateQueries).toHaveBeenCalledWith({ queryKey: ["a"] });
			expect(qc.invalidateQueries).toHaveBeenCalledWith({ queryKey: ["b"] });
		});

		it("leaves every other error to the one sanitized toast, with no invalidation", () => {
			const error = { code: "42501", message: "permission denied" };
			const callbacks = createMutationCallbacks(qc, {
				invalidate: [["a"]],
				errorContext: "Update expense",
				goneError: gone,
			});

			callbacks.onError(error, undefined);

			expect(mockHandleMutationError).toHaveBeenCalledExactlyOnceWith(
				error,
				"Update expense",
			);
			expect(mockToastInfo).not.toHaveBeenCalled();
			expect(qc.invalidateQueries).not.toHaveBeenCalled();
		});

		it("applies to optimistic callbacks too: rolled back, shown as info, invalidated on settle", () => {
			const rollback = vi.fn();
			const callbacks = createMutationCallbacks<
				{ id: string },
				{ id: string },
				{ old: boolean }
			>(qc, {
				invalidate: [["a"]],
				errorContext: "Update expense",
				goneError: gone,
				optimistic: {
					cancel: [],
					snapshot: () => ({ old: true }),
					rollback,
				},
			});

			callbacks.onError(GONE, { id: "1" }, { old: true });
			callbacks.onSettled(undefined, GONE, { id: "1" }, { old: true });

			expect(rollback).toHaveBeenCalledOnce();
			expect(mockToastInfo).toHaveBeenCalledExactlyOnceWith(gone.notice);
			expect(mockHandleMutationError).not.toHaveBeenCalled();
			expect(qc.invalidateQueries).toHaveBeenCalledWith({ queryKey: ["a"] });
		});
	});
});
