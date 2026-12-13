/**
 * Signed on paper activates only a draft (dashboard audit 2026-12-12 S9): a
 * stale tab must not flip a lease already sent for signature. The write is
 * filtered on `lease_status = 'draft'`, and a lease that is no longer a draft
 * matches no row and fails the save with its own copy, never a silent success.
 */

import { QueryClient } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createQueryChain } from "#test/mocks/supabase-query-mock";

const { mockFrom } = vi.hoisted(() => ({ mockFrom: vi.fn() }));

vi.mock("#lib/supabase/client", () => ({
	createClient: () => ({ from: mockFrom }),
}));

import { userFacingErrorMessage } from "#lib/mutation-error-handler";
import { mutationKeys } from "../mutation-keys";
import { leaseMutations } from "./lease-mutation-options";

const NOT_DRAFT =
	"This lease is no longer a draft, so it can't be marked as signed. Refresh the page to see its status.";

const mutationCtx = { client: new QueryClient(), meta: undefined };

function run(id: string) {
	const { mutationFn } = leaseMutations.markSignedOnPaper();
	if (!mutationFn) throw new Error("markSignedOnPaper mutationFn is undefined");
	return mutationFn(id, mutationCtx);
}

describe("leaseMutations.markSignedOnPaper", () => {
	beforeEach(() => {
		mockFrom.mockReset();
	});

	it("has its own mutation key, not the edit form's", () => {
		expect(leaseMutations.markSignedOnPaper().mutationKey).toEqual(
			mutationKeys.leases.markSignedOnPaper,
		);
		expect(mutationKeys.leases.markSignedOnPaper).not.toEqual(
			mutationKeys.leases.update,
		);
	});

	it("activates the lease only while it is a draft", async () => {
		const row = { id: "lease-1", lease_status: "active" };
		const chain = createQueryChain({ data: row });
		mockFrom.mockReturnValue(chain);

		await expect(run("lease-1")).resolves.toEqual(row);

		expect(mockFrom).toHaveBeenCalledWith("leases");
		expect(chain.update).toHaveBeenCalledWith({ lease_status: "active" });
		expect(chain.eq).toHaveBeenCalledWith("id", "lease-1");
		expect(chain.eq).toHaveBeenCalledWith("lease_status", "draft");
	});

	it("fails with its own copy when the lease is no longer a draft (no row matched)", async () => {
		mockFrom.mockReturnValue(createQueryChain({ data: null }));

		const failure = run("lease-1");
		await expect(failure).rejects.toMatchObject({
			message: NOT_DRAFT,
		});
		// The one sanitized toast shows it as written.
		const error = await failure.catch((caught: unknown) => caught);
		expect(userFacingErrorMessage(error)).toBe(NOT_DRAFT);
	});
});
