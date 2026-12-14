/**
 * leaseMutations.delete: a soft delete to 'inactive' of a lease that is not
 * running or out for signature. The status filter is in the UPDATE itself, so
 * a lease another tab activated or sent for signature matches no row and the
 * delete fails with copy the one toast shows, never a silent success.
 */
import { describe, expect, it, vi } from "vitest";
import { createQueryChain } from "#test/mocks/supabase-query-mock";

const { mockFrom } = vi.hoisted(() => ({ mockFrom: vi.fn() }));

vi.mock("#lib/supabase/client", () => ({
	createClient: () => ({ from: mockFrom }),
}));

import { leaseMutations } from "../lease-mutation-options";

async function runDelete(id: string): Promise<void> {
	const { mutationFn } = leaseMutations.delete();
	if (!mutationFn) throw new Error("no mutationFn");
	await mutationFn(id, {} as never);
}

describe("leaseMutations.delete", () => {
	it("marks a not-running lease inactive, only in a deletable status", async () => {
		const chain = createQueryChain({ data: { id: "lease-1" }, error: null });
		mockFrom.mockReturnValue(chain);

		await runDelete("lease-1");

		expect(mockFrom).toHaveBeenCalledWith("leases");
		expect(chain.update).toHaveBeenCalledWith({ lease_status: "inactive" });
		expect(chain.eq).toHaveBeenCalledWith("id", "lease-1");
		expect(chain.in).toHaveBeenCalledWith("lease_status", [
			"draft",
			"ended",
			"terminated",
			"expired",
		]);
		expect(chain.maybeSingle).toHaveBeenCalled();
	});

	it("fails with its own copy when the lease is active or out for signature", async () => {
		mockFrom.mockReturnValue(createQueryChain({ data: null, error: null }));

		await expect(runDelete("lease-1")).rejects.toMatchObject({
			message: expect.stringContaining(
				"This lease can't be deleted now: it is active or out for signature.",
			),
		});
	});
});
