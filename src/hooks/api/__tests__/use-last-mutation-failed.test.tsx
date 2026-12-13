/**
 * useLastMutationFailed: the sync indicator's "Not saved" (dashboard audit
 * 2026-12-12). It said "Saved" the moment a keyed write errored; the first fix
 * then counted every keyed mutation (a wrong MFA code read as "Not saved"),
 * let a non-save's success clear a failure, ordered attempts by submission,
 * and lost the failure when the mutation was garbage-collected. "Not saved"
 * now means the latest save to settle failed.
 *
 * Mutations run straight off the cache (no observer), so each settles exactly
 * when its deferred is settled and is gc'd on its own gcTime.
 */
import type { QueryClient } from "@tanstack/react-query";
import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
	createTestQueryClient,
	createTestWrapper,
} from "#test/utils/test-render";
import { mutationKeys } from "../mutation-keys";
import { useLastMutationFailed } from "../use-pending-mutations";

const MUTATION_GC_MS = 5 * 60 * 1000;

interface Deferred {
	resolve: () => void;
	reject: () => void;
}

function setup() {
	const queryClient = createTestQueryClient();
	const hook = renderHook(() => useLastMutationFailed(), {
		wrapper: createTestWrapper(queryClient).Wrapper,
	});
	return { queryClient, hook };
}

/** Start a mutation under `key`; it settles when the returned deferred does. */
function start(
	queryClient: QueryClient,
	key: readonly unknown[] | undefined,
): Deferred {
	let deferred: Deferred = { resolve: () => {}, reject: () => {} };
	const settled = new Promise<void>((resolve, reject) => {
		deferred = { resolve, reject: () => reject(new Error("nope")) };
	});
	const mutation = queryClient.getMutationCache().build(queryClient, {
		...(key ? { mutationKey: key } : {}),
		mutationFn: () => settled,
		gcTime: MUTATION_GC_MS,
	});
	void mutation.execute(undefined).catch(() => undefined);
	return deferred;
}

async function settle(fn: () => void) {
	await act(async () => {
		fn();
		// The rejection or result reaches the cache over a few microtask hops;
		// TanStack then flushes its batched notifications on a zero timeout.
		for (let hop = 0; hop < 20; hop++) await Promise.resolve();
		if (vi.isFakeTimers()) vi.advanceTimersByTime(0);
		else await new Promise((r) => setTimeout(r, 0));
	});
}

async function run(
	queryClient: QueryClient,
	key: readonly unknown[] | undefined,
	ok: boolean,
) {
	const d = start(queryClient, key);
	await settle(() => (ok ? d.resolve() : d.reject()));
}

afterEach(() => {
	vi.useRealTimers();
});

describe("useLastMutationFailed", () => {
	it("is false with nothing settled", () => {
		const { hook } = setup();
		expect(hook.result.current).toBe(false);
	});

	it("turns true when a save fails, and clears when that save succeeds", async () => {
		const { queryClient, hook } = setup();
		await run(queryClient, mutationKeys.leases.update, false);
		expect(hook.result.current).toBe(true);

		await run(queryClient, mutationKeys.leases.update, true);
		expect(hook.result.current).toBe(false);
	});

	it("ignores a failure with no mutation key", async () => {
		const { queryClient, hook } = setup();
		await run(queryClient, undefined, false);
		expect(hook.result.current).toBe(false);
	});

	it.each([
		["a wrong MFA code", mutationKeys.mfa.verify],
		["a rejected password change", mutationKeys.auth.updatePassword],
		["a failed PDF download", mutationKeys.reports.downloadYearEndPdf],
		["a paywalled e-sign send", mutationKeys.leases.sendForSignature],
	])("is false after %s: nothing was being saved", async (_name, key) => {
		const { queryClient, hook } = setup();
		await run(queryClient, key, false);
		expect(hook.result.current).toBe(false);
	});

	it.each([
		["a notification read mark", mutationKeys.notifications.markRead],
		["an MFA check", mutationKeys.mfa.verify],
	])(
		"stays true when %s succeeds after a failed save: it is not a save",
		async (_name, key) => {
			const { queryClient, hook } = setup();
			await run(queryClient, mutationKeys.leases.update, false);
			await run(queryClient, key, true);
			expect(hook.result.current).toBe(true);
		},
	);

	it("clears when a later save of another record succeeds: an abandoned save does not stick", async () => {
		const { queryClient, hook } = setup();
		await run(queryClient, mutationKeys.tenants.delete, false);
		await run(queryClient, mutationKeys.properties.update, true);
		expect(hook.result.current).toBe(false);
	});

	it.each([
		["create", mutationKeys.vendors.create],
		["update", mutationKeys.vendors.update],
		["delete", mutationKeys.vendors.delete],
	])("turns true when a vendor %s fails", async (_name, key) => {
		const { queryClient, hook } = setup();
		await run(queryClient, key, false);
		expect(hook.result.current).toBe(true);
	});

	it("orders attempts by when they settled, not when they were submitted", async () => {
		const { queryClient, hook } = setup();
		vi.useFakeTimers({ toFake: ["Date"] });
		vi.setSystemTime(1_000);
		const first = start(queryClient, mutationKeys.leases.update);
		vi.setSystemTime(2_000);
		const second = start(queryClient, mutationKeys.leases.update);
		vi.useRealTimers();

		await settle(() => second.resolve());
		expect(hook.result.current).toBe(false);

		await settle(() => first.reject());
		expect(hook.result.current).toBe(true);
	});

	it("stays true after the failed mutation is garbage-collected", async () => {
		const { queryClient, hook } = setup();
		vi.useFakeTimers();
		const save = start(queryClient, mutationKeys.leases.update);
		await settle(() => save.reject());
		expect(hook.result.current).toBe(true);

		await act(async () => {
			vi.advanceTimersByTime(MUTATION_GC_MS + 1);
		});
		expect(queryClient.getMutationCache().getAll()).toHaveLength(0);
		expect(hook.result.current).toBe(true);
	});
});
