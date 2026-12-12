/**
 * useLastMutationFailed: the sync indicator's "Not saved" (dashboard audit
 * 2026-12-12). It said "Saved" the moment a keyed write errored, because it
 * counted pending mutations only.
 */
import { useMutation } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import {
	createTestQueryClient,
	createTestWrapper,
} from "#test/utils/test-render";
import { mutationKeys } from "../mutation-keys";
import { useLastMutationFailed } from "../use-pending-mutations";

function setup() {
	const queryClient = createTestQueryClient();
	return renderHook(
		() => ({
			failed: useLastMutationFailed(),
			save: useMutation({
				mutationKey: mutationKeys.leases.update,
				mutationFn: async (ok: boolean) => {
					if (!ok) throw new Error("nope");
					return ok;
				},
			}),
			untracked: useMutation({
				mutationFn: async () => {
					throw new Error("no key");
				},
			}),
		}),
		{ wrapper: createTestWrapper(queryClient).Wrapper },
	);
}

describe("useLastMutationFailed", () => {
	it("is false with nothing settled", () => {
		const { result } = setup();
		expect(result.current.failed).toBe(false);
	});

	it("turns true when the newest keyed change fails, and clears on a later save", async () => {
		const { result } = setup();

		await act(async () => {
			await result.current.save.mutateAsync(false).catch(() => undefined);
		});
		await waitFor(() => expect(result.current.failed).toBe(true));

		await act(async () => {
			await result.current.save.mutateAsync(true);
		});
		await waitFor(() => expect(result.current.failed).toBe(false));
	});

	it("ignores a failure with no mutation key", async () => {
		const { result } = setup();

		await act(async () => {
			await result.current.untracked.mutateAsync().catch(() => undefined);
		});
		expect(result.current.failed).toBe(false);
	});
});
