/**
 * A save made offline is never written to the browser's storage (66.7): it
 * holds everything being saved, such as a bank file's transactions, and the
 * app resumes none after a reload.
 */
import {
	dehydrate,
	MutationObserver,
	onlineManager,
	QueryClient,
} from "@tanstack/react-query";
import { afterEach, expect, it, vi } from "vitest";
import { mutationKeys } from "#hooks/api/mutation-keys";
import { buildPersistOptions } from "../query-persistence";

afterEach(() => onlineManager.setOnline(true));

it("keeps a paused save out of what is stored", () => {
	onlineManager.setOnline(false);
	const client = new QueryClient();
	const mutationFn = vi.fn();
	void new MutationObserver(client, {
		mutationKey: mutationKeys.bankImports.save,
		mutationFn,
	}).mutate(undefined);
	expect(client.getMutationCache().getAll()[0]?.state.isPaused).toBe(true);
	// The library's default stores it.
	expect(dehydrate(client).mutations).toHaveLength(1);

	const { dehydrateOptions } = buildPersistOptions({
		persister: {
			persistClient: vi.fn(),
			restoreClient: vi.fn(),
			removeClient: vi.fn(),
		},
		maxAge: 1,
		buster: "test",
	});
	expect(dehydrate(client, dehydrateOptions).mutations).toEqual([]);
	client.clear();
});
