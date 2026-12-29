import { QueryClient } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createQueryChain } from "#test/mocks/supabase-query-mock";
import { maintenanceMutations } from "../maintenance-keys";

const { from } = vi.hoisted(() => ({ from: vi.fn() }));
vi.mock("#lib/supabase/client", () => ({ createClient: () => ({ from }) }));

/** What the update wrote; the row that comes back is not under test. */
async function written(
	data: Parameters<
		NonNullable<ReturnType<typeof maintenanceMutations.update>["mutationFn"]>
	>[0]["data"],
) {
	const chain = createQueryChain({
		data: null,
		error: { message: "stop after the write", code: "PGRST116" },
	});
	from.mockReturnValue(chain);
	const client = new QueryClient();
	await client
		.getMutationCache()
		.build(client, { ...maintenanceMutations.update(), retry: false })
		.execute({ id: "request-1", data })
		.catch(() => undefined);
	return chain.update?.mock.calls[0]?.[0];
}

describe("maintenance status update", () => {
	beforeEach(() => from.mockReset());

	it("clears the completion date of a request that is not completed", async () => {
		expect(await written({ status: "open" })).toEqual({
			status: "open",
			completed_at: null,
		});
		expect(await written({ status: "cancelled" })).toEqual({
			status: "cancelled",
			completed_at: null,
		});
	});

	it("keeps the date a completion sends", async () => {
		const completed_at = "2026-12-29T18:00:00.000Z";
		expect(await written({ status: "completed", completed_at })).toEqual({
			status: "completed",
			completed_at,
		});
	});

	it("leaves the date alone when the status is not changing", async () => {
		expect(await written({ title: "Leaking tap" })).toEqual({
			title: "Leaking tap",
		});
	});
});
