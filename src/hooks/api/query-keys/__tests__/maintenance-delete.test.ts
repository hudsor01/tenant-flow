/**
 * Deleting a maintenance request is one database delete (66.4-22 review
 * cycle 8). The request's photos and expenses cascade with it, the delete
 * triggers drop the documents of the request and of each expense in the same
 * transaction, and every dropped photo or document queues its file for the
 * storage-cleanup function. The client reads no other table and calls no
 * Storage API: removing files first left them gone when the delete then
 * failed, and leaked the ones it skipped.
 */
import { QueryClient } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createQueryChain } from "#test/mocks/supabase-query-mock";

const { mockFrom, mockStorageFrom, mockHandlePostgrestError } = vi.hoisted(
	() => ({
		mockFrom: vi.fn(),
		mockStorageFrom: vi.fn(),
		mockHandlePostgrestError: vi.fn((error: unknown) => {
			throw error;
		}),
	}),
);
vi.mock("#lib/supabase/client", () => ({
	createClient: () => ({
		from: mockFrom,
		storage: { from: mockStorageFrom },
	}),
}));
vi.mock("#lib/postgrest-error-handler", () => ({
	handlePostgrestError: mockHandlePostgrestError,
}));

import { maintenanceMutations } from "../maintenance-keys";

const REQUEST = "00000000-0000-4000-8000-0000000000a1";

function runDelete() {
	const { mutationFn } = maintenanceMutations.delete();
	return mutationFn?.(REQUEST, { client: new QueryClient(), meta: undefined });
}

describe("maintenanceMutations.delete", () => {
	beforeEach(() => {
		mockFrom.mockReset();
		mockStorageFrom.mockReset();
		mockHandlePostgrestError.mockClear();
	});

	it("sends the request's DELETE and nothing else", async () => {
		const chain = createQueryChain({ data: null, error: null });
		mockFrom.mockReturnValue(chain);

		await expect(runDelete()).resolves.toBeUndefined();

		expect(mockFrom.mock.calls).toEqual([["maintenance_requests"]]);
		expect(chain.delete).toHaveBeenCalledTimes(1);
		expect(chain.eq).toHaveBeenCalledExactlyOnceWith("id", REQUEST);
		expect(chain.select).not.toHaveBeenCalled();
		expect(mockStorageFrom).not.toHaveBeenCalled();
		expect(mockHandlePostgrestError).not.toHaveBeenCalled();
	});

	it("hands a refused delete to handlePostgrestError", async () => {
		const refusal = {
			message: "permission denied",
			code: "42501",
			details: "",
			hint: "",
		};
		mockFrom.mockReturnValue(createQueryChain({ data: null, error: refusal }));

		await expect(runDelete()).rejects.toMatchObject({
			message: expect.stringContaining("permission denied"),
		});
		expect(mockHandlePostgrestError).toHaveBeenCalledExactlyOnceWith(
			refusal,
			"maintenance_requests",
		);
		expect(mockStorageFrom).not.toHaveBeenCalled();
	});
});
