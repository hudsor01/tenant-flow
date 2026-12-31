import { QueryClient } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createQueryChain } from "#test/mocks/supabase-query-mock";

const { mockFrom, mockRpc } = vi.hoisted(() => ({
	mockFrom: vi.fn(),
	mockRpc: vi.fn(),
}));

vi.mock("#lib/supabase/client", () => ({
	createClient: () => ({ from: mockFrom, rpc: mockRpc }),
}));
vi.mock("#lib/supabase/get-cached-user", () => ({
	getCachedUser: async () => ({ id: "owner-1" }),
}));

import { reportKeys } from "../report-keys";
import { scheduleEQueries } from "../schedule-e-keys";

const A = "00000000-0000-4000-8000-00000000000a";
const B = "00000000-0000-4000-8000-00000000000b";
const C = "00000000-0000-4000-8000-00000000000c";

const performanceRow = (id: string, name: string, rent: number) => ({
	property_id: id,
	property_name: name,
	occupancy_rate: 0,
	total_revenue: rent,
	total_expenses: 0,
	net_income: 0,
	timeframe: "2026-01-01/2026-12-26",
});
const propertyRow = (id: string, status: string) => ({
	id,
	status,
	address_line1: "1 Oak St",
	address_line2: null,
	city: "Denton",
	state: "TX",
	postal_code: "76201",
});
const expense = (
	n: number,
	property_id: string,
	category: string,
	amount: number,
) => ({
	id: `00000000-0000-4000-8000-0000000001${String(n).padStart(2, "0")}`,
	property_id,
	category,
	amount,
});

const properties = createQueryChain({
	data: [
		propertyRow(A, "active"),
		propertyRow(B, "inactive"),
		propertyRow(C, "active"),
	],
});
let expenses: ReturnType<typeof createQueryChain>;

const load = (rows: ReturnType<typeof expense>[]) => {
	expenses = createQueryChain({ data: rows });
	return new QueryClient({
		defaultOptions: { queries: { retry: false } },
	}).query(scheduleEQueries.summary(2026, "2026-12-26"));
};

describe("scheduleEQueries.summary", () => {
	beforeEach(() => {
		mockFrom.mockImplementation((table: string) =>
			table === "expenses" ? expenses : properties,
		);
		mockRpc.mockResolvedValue({
			data: [
				performanceRow(A, "Elm", 1200),
				performanceRow(B, "Fir", 0),
				performanceRow(C, "Gum", 0),
			],
			error: null,
		});
	});

	it("adds each property's expenses by category, and drops a property with nothing", async () => {
		const summary = await load([
			expense(1, A, "repairs", 0.1),
			expense(2, A, "repairs", 0.2),
			expense(3, B, "utilities", 40),
		]);
		expect(summary).toEqual({
			year: 2026,
			properties: [
				{
					id: A,
					name: "Elm",
					address: "1 Oak St, Denton, TX 76201",
					rentReceived: 1200,
					expenses: { repairs: 0.3 },
				},
				expect.objectContaining({
					name: "Fir (deleted)",
					expenses: { utilities: 40 },
				}),
			],
		});
	});

	// Phase 77 RECEIPT-03: a split receipt is saved as an expense per property.
	it("counts each part of a split receipt under its own property", async () => {
		const summary = await load([
			expense(1, A, "supplies", 180.25),
			expense(2, C, "supplies", 119.75),
		]);
		expect(
			summary?.properties.map(({ name, expenses: parts }) => [name, parts]),
		).toEqual([
			["Elm", { supplies: 180.25 }],
			["Gum", { supplies: 119.75 }],
		]);
	});

	it("reads only the owner's expenses of the year, deleted ones left out", async () => {
		await load([]);
		expect(expenses.eq).toHaveBeenCalledWith("owner_user_id", "owner-1");
		expect(expenses.neq).toHaveBeenCalledWith("status", "inactive");
		expect(expenses.gte).toHaveBeenCalledWith("expense_date", "2026-01-01");
		expect(expenses.lte).toHaveBeenCalledWith("expense_date", "2026-12-26");
	});

	it("fails rather than leave out an expense it cannot place", async () => {
		await expect(
			load([expense(1, "00000000-0000-4000-8000-0000000000ff", "repairs", 9)]),
		).rejects.toMatchObject({ name: "DiagnosticError" });
	});

	it("refreshes with the year-end report", () => {
		expect(
			scheduleEQueries.summary(2026, "2026-12-26").queryKey.slice(0, 2),
		).toEqual(reportKeys.yearEndReports());
	});
});
