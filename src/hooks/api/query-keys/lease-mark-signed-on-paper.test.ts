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

/**
 * The leases table's bulk "Mark signed" (P1-9, 2026-12-21): the same guarded
 * write, one lease at a time, never one `.in()` update (a single statement,
 * so one refused lease would undo the rest).
 */
describe("leaseMutations.markSignedOnPaperBulk", () => {
	beforeEach(() => {
		mockFrom.mockReset();
	});

	function runBulk(ids: string[]) {
		const { mutationFn } = leaseMutations.markSignedOnPaperBulk();
		if (!mutationFn) {
			throw new Error("markSignedOnPaperBulk mutationFn is undefined");
		}
		return mutationFn(ids, mutationCtx);
	}

	it("has its own mutation key", () => {
		expect(leaseMutations.markSignedOnPaperBulk().mutationKey).toEqual(
			mutationKeys.leases.markSignedOnPaperBulk,
		);
		expect(mutationKeys.leases.markSignedOnPaperBulk).not.toEqual(
			mutationKeys.leases.markSignedOnPaper,
		);
	});

	it("makes one guarded update per lease, setting only the status", async () => {
		const chains = ["l1", "l2", "l3"].map((id) =>
			createQueryChain({ data: { id, lease_status: "active" } }),
		);
		for (const chain of chains) mockFrom.mockReturnValueOnce(chain);

		await expect(runBulk(["l1", "l2", "l3"])).resolves.toEqual({
			activated: 3,
			failed: 0,
		});

		expect(mockFrom).toHaveBeenCalledTimes(3);
		chains.forEach((chain, index) => {
			expect(chain.update).toHaveBeenCalledTimes(1);
			expect(chain.update).toHaveBeenCalledWith({ lease_status: "active" });
			expect(chain.eq).toHaveBeenCalledWith("id", `l${index + 1}`);
			expect(chain.eq).toHaveBeenCalledWith("lease_status", "draft");
			expect(chain.in).not.toHaveBeenCalled();
		});
	});

	it("counts a lease that is no longer a draft as failed", async () => {
		mockFrom
			.mockReturnValueOnce(createQueryChain({ data: { id: "l1" } }))
			.mockReturnValueOnce(createQueryChain({ data: null }));

		await expect(runBulk(["l1", "l2"])).resolves.toEqual({
			activated: 1,
			failed: 1,
		});
	});

	it("goes on past a lease the database refuses", async () => {
		const refusal = {
			code: "23P01",
			message:
				'conflicting key value violates exclusion constraint "leases_unit_date_overlap_exclusion"',
			details: "",
			hint: "",
		};
		const last = createQueryChain({ data: { id: "l3" } });
		mockFrom
			.mockReturnValueOnce(createQueryChain({ data: { id: "l1" } }))
			.mockReturnValueOnce(createQueryChain({ data: null, error: refusal }))
			.mockReturnValueOnce(last);

		await expect(runBulk(["l1", "l2", "l3"])).resolves.toEqual({
			activated: 2,
			failed: 1,
		});
		expect(last.eq).toHaveBeenCalledWith("id", "l3");
	});

	it("asks for nothing when no lease is given", async () => {
		await expect(runBulk([])).resolves.toEqual({ activated: 0, failed: 0 });
		expect(mockFrom).not.toHaveBeenCalled();
	});
});
