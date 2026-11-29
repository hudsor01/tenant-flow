/**
 * The queries a maintenance request's timeline reads (QA B-10): its status
 * changes, the activity rows log_maintenance_status_activity() writes
 * (migration *_maintenance_status_activity), and its expenses with the time
 * each was added.
 */
import { QueryClient } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createQueryChain } from "#test/mocks/supabase-query-mock";

const { mockFrom } = vi.hoisted(() => ({ mockFrom: vi.fn() }));
vi.mock("#lib/supabase/client", () => ({
	createClient: () => ({ from: mockFrom }),
}));
vi.mock("#lib/supabase/get-cached-user", () => ({
	getCachedUser: async () => ({ id: "owner-1" }),
}));

import { maintenanceQueries } from "../maintenance-keys";

describe("maintenanceQueries.statusHistory", () => {
	beforeEach(() => mockFrom.mockReset());

	it("reads one request's status-change rows, newest first and capped", async () => {
		const chain = createQueryChain({
			data: [
				{
					id: "a1",
					description: "Leaky faucet is now Assigned",
					created_at: "2026-11-28T11:00:00Z",
				},
			],
			error: null,
		});
		mockFrom.mockReturnValue(chain);

		const rows = await new QueryClient().query(
			maintenanceQueries.statusHistory("req-1"),
		);

		expect(mockFrom).toHaveBeenCalledWith("activity");
		expect(chain.select).toHaveBeenCalledWith("id, description, created_at");
		expect(chain.eq).toHaveBeenCalledWith("entity_type", "maintenance_request");
		expect(chain.eq).toHaveBeenCalledWith("entity_id", "req-1");
		expect(chain.eq).toHaveBeenCalledWith(
			"title",
			"Maintenance status changed",
		);
		expect(chain.not).toHaveBeenCalledWith("created_at", "is", null);
		expect(chain.order).toHaveBeenCalledWith("created_at", {
			ascending: false,
		});
		expect(chain.limit).toHaveBeenCalledWith(100);
		expect(rows).toEqual([
			{
				id: "a1",
				description: "Leaky faucet is now Assigned",
				created_at: "2026-11-28T11:00:00Z",
			},
		]);
	});

	it("keys under statusHistories so an update can refresh every timeline", () => {
		expect(maintenanceQueries.statusHistory("req-1").queryKey).toEqual([
			...maintenanceQueries.statusHistories(),
			"req-1",
		]);
	});

	it("rejects a row the select returned without its time", async () => {
		mockFrom.mockReturnValue(
			createQueryChain({
				data: [{ id: "a1", description: null, created_at: null }],
				error: null,
			}),
		);
		await expect(
			new QueryClient({
				defaultOptions: { queries: { retry: false } },
			}).query(maintenanceQueries.statusHistory("req-1")),
		).rejects.toMatchObject({
			message: expect.stringContaining("created_at"),
		});
	});
});

describe("maintenanceQueries.expenses", () => {
	beforeEach(() => mockFrom.mockReset());

	it("selects each expense's created_at, the time the timeline shows it added", async () => {
		const chain = createQueryChain({ data: [], error: null });
		mockFrom.mockReturnValue(chain);
		await new QueryClient().query(maintenanceQueries.expenses("req-1"));
		expect(String(chain.select?.mock.calls[0]?.[0] ?? "")).toContain(
			"created_at",
		);
	});
});
