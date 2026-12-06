/**
 * Expense reads (66.4 D-22, D-27, Pitfalls 7 and 11): the list behind
 * useExpenses, the server-filtered list (`expenseQueries.filtered`) and a
 * maintenance request's Expenses card, each through its typed mapper.
 */

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { createElement } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockFrom } = vi.hoisted(() => ({ mockFrom: vi.fn() }));

vi.mock("#lib/supabase/client", () => ({
	createClient: () => ({ from: mockFrom }),
}));

// Observed; rethrows as the real handler does after it captures the error.
const { mockHandlePostgrestError } = vi.hoisted(() => ({
	mockHandlePostgrestError: vi.fn((error: unknown) => {
		throw error;
	}),
}));
vi.mock("#lib/postgrest-error-handler", () => ({
	handlePostgrestError: mockHandlePostgrestError,
}));

import { createQueryChain } from "#test/mocks/supabase-query-mock";
import { expenseKeys, expenseQueries } from "../query-keys/expense-keys";
import { maintenanceQueries } from "../query-keys/maintenance-keys";
import { useExpenses } from "../use-expense-mutations";

const PROPERTY = "00000000-0000-4000-8000-0000000000c1";
const UNIT = "00000000-0000-4000-8000-0000000000d1";

/** A property expense: no unit, no maintenance request. */
const PROPERTY_EXPENSE = {
	id: "exp-1",
	amount: 1234.5,
	description: "Annual premium",
	expense_date: "2026-11-15",
	vendor_name: "State Farm",
	category: "insurance",
	property_id: PROPERTY,
	unit_id: null,
	maintenance_request_id: null,
	recurrence_id: null,
	status: "active",
	created_at: "2026-11-15T10:00:00Z",
	properties: { name: "Maple Court", status: "active" },
	units: null,
};

/** A repair on a unit, from a maintenance request, embeds as arrays. */
const REPAIR = {
	...PROPERTY_EXPENSE,
	id: "exp-2",
	amount: "412.37",
	category: "repairs",
	unit_id: UNIT,
	maintenance_request_id: "req-1",
	recurrence_id: null,
	properties: [{ name: "Maple Court", status: "inactive" }],
	units: [{ unit_number: "2B" }],
};

function createWrapper() {
	const queryClient = new QueryClient({
		defaultOptions: { queries: { retry: false, gcTime: 0 } },
	});
	return function Wrapper({ children }: { children: ReactNode }) {
		return createElement(
			QueryClientProvider,
			{ client: queryClient },
			children,
		);
	};
}

function client() {
	return new QueryClient({ defaultOptions: { queries: { retry: false } } });
}

beforeEach(() => {
	mockFrom.mockReset();
	mockHandlePostgrestError.mockClear();
});

describe("expenseKeys", () => {
	it("generates correct query keys", () => {
		expect(expenseKeys.all).toEqual(["expenses"]);
		expect(expenseKeys.list()).toEqual(["expenses", "list"]);
	});
});

describe("useExpenses", () => {
	it("reads the new columns through the direct embeds, newest first, in 1000-row pages", async () => {
		const chain = createQueryChain({
			data: [PROPERTY_EXPENSE, REPAIR],
			error: null,
		});
		mockFrom.mockReturnValue(chain);

		const { result } = renderHook(() => useExpenses(), {
			wrapper: createWrapper(),
		});
		await waitFor(() => expect(result.current.isSuccess).toBe(true));

		expect(mockFrom).toHaveBeenCalledWith("expenses");
		expect(chain.select?.mock.calls).toEqual([
			[
				"id, amount, description, expense_date, vendor_name, category, property_id, unit_id, maintenance_request_id, recurrence_id, status, created_at, properties(name, status), units(unit_number)",
				{ count: "exact" },
			],
		]);
		expect(chain.neq).toHaveBeenCalledWith("status", "inactive");
		expect(chain.order?.mock.calls).toEqual([
			["expense_date", { ascending: false }],
			["id", { ascending: false }],
		]);
		// A short first page is the last one.
		expect(chain.range?.mock.calls).toEqual([[0, 999]]);
		expect(chain.limit).not.toHaveBeenCalled();

		expect(result.current.data).toEqual([
			{
				id: "exp-1",
				amount: 1234.5,
				description: "Annual premium",
				expense_date: "2026-11-15",
				vendor_name: "State Farm",
				category: "insurance",
				property_id: PROPERTY,
				unit_id: null,
				maintenance_request_id: null,
				recurrence_id: null,
				status: "active",
				created_at: "2026-11-15T10:00:00Z",
				property_name: "Maple Court",
				property_status: "active",
				unit_number: null,
			},
			{
				id: "exp-2",
				amount: 412.37,
				description: "Annual premium",
				expense_date: "2026-11-15",
				vendor_name: "State Farm",
				category: "repairs",
				property_id: PROPERTY,
				unit_id: UNIT,
				maintenance_request_id: "req-1",
				recurrence_id: null,
				status: "active",
				created_at: "2026-11-15T10:00:00Z",
				property_name: "Maple Court",
				property_status: "inactive",
				unit_number: "2B",
			},
		]);
	});

	it("keeps a property expense's request null, never an empty string (Pitfall 7)", async () => {
		mockFrom.mockReturnValue(
			createQueryChain({ data: [PROPERTY_EXPENSE], error: null }),
		);
		const rows = await client().query(expenseQueries.list());
		expect(rows[0]?.maintenance_request_id).toBeNull();
	});

	it("names a property hidden from the embed as null", async () => {
		mockFrom.mockReturnValue(
			createQueryChain({
				data: [{ ...PROPERTY_EXPENSE, properties: null }],
				error: null,
			}),
		);
		const rows = await client().query(expenseQueries.list());
		expect(rows[0]?.property_name).toBeNull();
		expect(rows[0]?.property_status).toBeNull();
	});

	it("rejects a category outside the shared list", async () => {
		mockFrom.mockReturnValue(
			createQueryChain({
				data: [{ ...PROPERTY_EXPENSE, category: "Acme Plumbing" }],
				error: null,
			}),
		);
		await expect(client().query(expenseQueries.list())).rejects.toMatchObject({
			name: "DiagnosticError",
			message: expect.stringContaining(
				"mapExpenseRow: invalid category 'Acme Plumbing'",
			),
		});
	});

	it.each([
		["id", { id: null }],
		["property_id", { property_id: undefined }],
		["amount", { amount: "twelve" }],
		["property status", { properties: { name: "X", status: "sold-out" } }],
	])("rejects a row with a bad %s", async (_field, override) => {
		mockFrom.mockReturnValue(
			createQueryChain({
				data: [{ ...PROPERTY_EXPENSE, ...override }],
				error: null,
			}),
		);
		await expect(client().query(expenseQueries.list())).rejects.toMatchObject({
			message: expect.stringContaining("mapExpenseRow"),
		});
	});

	it("handles an empty expense list", async () => {
		mockFrom.mockReturnValue(createQueryChain({ data: [], error: null }));
		const { result } = renderHook(() => useExpenses(), {
			wrapper: createWrapper(),
		});
		await waitFor(() => expect(result.current.isSuccess).toBe(true));
		expect(result.current.data).toEqual([]);
	});

	it("respects the enabled option", () => {
		const { result } = renderHook(() => useExpenses({ enabled: false }), {
			wrapper: createWrapper(),
		});
		expect(result.current.isFetching).toBe(false);
		expect(mockFrom).not.toHaveBeenCalled();
	});

	// 66.4-22 review finding 5: the Expense Report's table, search and CSV
	// read this list, so it must hold every row, not PostgREST's first 1000.
	it("pages past PostgREST's 1000-row max until a short page", async () => {
		const fullPage = Array.from({ length: 1000 }, (_, i) => ({
			...PROPERTY_EXPENSE,
			id: `exp-a${i}`,
		}));
		const first = createQueryChain({ data: fullPage, error: null });
		const second = createQueryChain({
			data: [{ ...PROPERTY_EXPENSE, id: "exp-last" }],
			error: null,
		});
		mockFrom.mockReturnValueOnce(first).mockReturnValueOnce(second);

		const rows = await client().query(expenseQueries.list());

		expect(rows).toHaveLength(1001);
		expect(rows.at(-1)?.id).toBe("exp-last");
		expect(first.range?.mock.calls).toEqual([[0, 999]]);
		expect(second.range?.mock.calls).toEqual([[1000, 1999]]);
		expect(mockFrom).toHaveBeenCalledTimes(2);
	});

	it("reads a third page when the second is full too", async () => {
		const fullPage = Array.from({ length: 1000 }, (_, i) => ({
			...PROPERTY_EXPENSE,
			id: `exp-${i}`,
		}));
		const third = createQueryChain({ data: [], error: null });
		mockFrom
			.mockReturnValueOnce(createQueryChain({ data: fullPage, error: null }))
			.mockReturnValueOnce(createQueryChain({ data: fullPage, error: null }))
			.mockReturnValueOnce(third);

		const rows = await client().query(expenseQueries.list());

		expect(rows).toHaveLength(2000);
		expect(third.range?.mock.calls).toEqual([[2000, 2999]]);
	});

	// 66.4-22 review cycle 3: the pages after the first are known from its
	// count and read in parallel, then joined in page order.
	it("reads the pages after a counted first page in parallel, in page order", async () => {
		const page = (prefix: string, length: number) =>
			Array.from({ length }, (_, i) => ({
				...PROPERTY_EXPENSE,
				id: `${prefix}${i}`,
			}));
		const first = createQueryChain({
			data: page("a", 1000),
			count: 2500,
			error: null,
		});
		const releases: Array<() => void> = [];
		const deferred = (data: unknown[]) => {
			const chain = createQueryChain({ data, error: null });
			chain.range = vi.fn(
				() =>
					new Promise((resolve) => {
						releases.push(() => resolve({ data, error: null, count: null }));
					}),
			);
			return chain;
		};
		const second = deferred(page("b", 1000));
		const third = deferred(page("c", 500));
		mockFrom
			.mockReturnValueOnce(first)
			.mockReturnValueOnce(second)
			.mockReturnValueOnce(third);

		const pending = client().query(expenseQueries.list());
		// Both later pages are in flight before either settles.
		await waitFor(() => expect(releases).toHaveLength(2));
		expect(second.range).toHaveBeenCalledWith(1000, 1999);
		expect(third.range).toHaveBeenCalledWith(2000, 2999);
		expect(second.select?.mock.calls[0]?.[1]).toBeUndefined();
		// The last page settles first; the order is still the pages'.
		releases[1]?.();
		releases[0]?.();
		const rows = await pending;

		expect(rows).toHaveLength(2500);
		expect(rows[999]?.id).toBe("a999");
		expect(rows[1000]?.id).toBe("b0");
		expect(rows[2000]?.id).toBe("c0");
		expect(mockFrom).toHaveBeenCalledTimes(3);
	});

	it("fails the whole list when a later page fails", async () => {
		const fullPage = Array.from({ length: 1000 }, (_, i) => ({
			...PROPERTY_EXPENSE,
			id: `exp-${i}`,
		}));
		const error = { code: "57014", message: "canceling statement" };
		mockFrom
			.mockReturnValueOnce(createQueryChain({ data: fullPage, error: null }))
			.mockReturnValueOnce(createQueryChain({ data: null, error }));

		await expect(client().query(expenseQueries.list())).rejects.toBe(error);
		expect(mockHandlePostgrestError).toHaveBeenCalledWith(error, "expenses");
	});
});

describe("expenseQueries.filtered", () => {
	it("applies every set filter, newest first, bounded by range with the exact count", async () => {
		const chain = createQueryChain({
			data: [PROPERTY_EXPENSE],
			count: 37,
			error: null,
		});
		mockFrom.mockReturnValue(chain);

		const result = await client().query(
			expenseQueries.filtered({
				propertyId: PROPERTY,
				category: "insurance",
				from: "2026-01-01",
				to: "2026-12-31",
				limit: 25,
				offset: 50,
			}),
		);

		expect(chain.select?.mock.calls[0]?.[1]).toEqual({ count: "exact" });
		expect(chain.neq).toHaveBeenCalledWith("status", "inactive");
		expect(chain.eq?.mock.calls).toEqual([
			["property_id", PROPERTY],
			["category", "insurance"],
		]);
		expect(chain.gte).toHaveBeenCalledWith("expense_date", "2026-01-01");
		expect(chain.lte).toHaveBeenCalledWith("expense_date", "2026-12-31");
		expect(chain.order?.mock.calls).toEqual([
			["expense_date", { ascending: false }],
			["id", { ascending: false }],
		]);
		expect(chain.range).toHaveBeenCalledWith(50, 74);
		expect(chain.limit).not.toHaveBeenCalled();
		expect(result.total).toBe(37);
		expect(result.rows.map((r) => r.id)).toEqual(["exp-1"]);
		expect(result.rows[0]?.maintenance_request_id).toBeNull();
	});

	it("applies no filter that is unset, and starts at the first row", async () => {
		const chain = createQueryChain({ data: [], count: 0, error: null });
		mockFrom.mockReturnValue(chain);

		const result = await client().query(
			expenseQueries.filtered({ propertyId: null, limit: 5 }),
		);

		expect(chain.eq).not.toHaveBeenCalled();
		expect(chain.gte).not.toHaveBeenCalled();
		expect(chain.lte).not.toHaveBeenCalled();
		expect(chain.neq).toHaveBeenCalledWith("status", "inactive");
		expect(chain.range).toHaveBeenCalledWith(0, 4);
		expect(result).toEqual({ rows: [], total: 0 });
	});

	it("keys on the filter object, unset filters as null", () => {
		expect(
			expenseQueries.filtered({ propertyId: PROPERTY, limit: 5 }).queryKey,
		).toEqual([
			"expenses",
			"list",
			"filtered",
			{
				propertyId: PROPERTY,
				category: null,
				from: null,
				to: null,
				limit: 5,
				offset: 0,
				withTotal: true,
			},
		]);
		expect(
			expenseQueries.filtered({ category: "hoa", limit: 1000 }).queryKey,
		).not.toEqual(expenseQueries.filtered({ limit: 1000 }).queryKey);
	});

	// 66.4-22 review cycle 3: a property's 5 newest never print a total, so
	// the card skips the count; the option is in the key.
	it("skips the count without withTotal, and keys on it", async () => {
		const chain = createQueryChain({ data: [PROPERTY_EXPENSE], error: null });
		mockFrom.mockReturnValue(chain);

		const result = await client().query(
			expenseQueries.filtered({
				propertyId: PROPERTY,
				limit: 5,
				withTotal: false,
			}),
		);

		expect(chain.select?.mock.calls[0]?.[1]).toBeUndefined();
		expect(chain.range).toHaveBeenCalledWith(0, 4);
		expect(result.total).toBeNull();
		expect(result.rows.map((r) => r.id)).toEqual(["exp-1"]);
		expect(
			expenseQueries.filtered({
				propertyId: PROPERTY,
				limit: 5,
				withTotal: false,
			}).queryKey,
		).not.toEqual(
			expenseQueries.filtered({ propertyId: PROPERTY, limit: 5 }).queryKey,
		);
	});

	it.each([
		[{ limit: 0 }],
		[{ limit: 1001 }],
		[{ limit: 2.5 }],
		[{ limit: 10, offset: -1 }],
	])("refuses an unbounded or malformed page %j", async (page) => {
		await expect(
			client().query(expenseQueries.filtered(page)),
		).rejects.toMatchObject({
			message: expect.stringContaining("filtered expense list: limit must be"),
		});
		expect(mockFrom).not.toHaveBeenCalled();
	});

	it("passes a PostgREST error to handlePostgrestError", async () => {
		const error = { code: "42501", message: "denied", details: "", hint: "" };
		mockFrom.mockReturnValue(createQueryChain({ data: null, error }));
		await expect(
			client().query(expenseQueries.filtered({ limit: 5 })),
		).rejects.toBe(error);
		expect(mockHandlePostgrestError).toHaveBeenCalledWith(error, "expenses");
	});
});

describe("maintenanceQueries.expenses", () => {
	it("maps each row through the typed card mapper, with its category", async () => {
		const chain = createQueryChain({
			data: [
				{
					id: "exp-2",
					amount: 412.37,
					description: null,
					expense_date: "2026-11-15",
					vendor_name: "Ace Plumbing",
					category: "repairs",
					maintenance_request_id: "req-1",
					status: "active",
					created_at: "2026-11-15T10:00:00Z",
				},
			],
			error: null,
		});
		mockFrom.mockReturnValue(chain);

		const rows = await client().query(maintenanceQueries.expenses("req-1"));

		expect(String(chain.select?.mock.calls[0]?.[0])).toContain("category");
		expect(chain.eq).toHaveBeenCalledWith("maintenance_request_id", "req-1");
		expect(chain.neq).toHaveBeenCalledWith("status", "inactive");
		expect(chain.limit).toHaveBeenCalledWith(1000);
		expect(rows).toEqual([
			{
				id: "exp-2",
				amount: 412.37,
				description: null,
				expense_date: "2026-11-15",
				vendor_name: "Ace Plumbing",
				category: "repairs",
				maintenance_request_id: "req-1",
				status: "active",
				created_at: "2026-11-15T10:00:00Z",
			},
		]);
	});

	it("rejects a row without its category", async () => {
		mockFrom.mockReturnValue(
			createQueryChain({
				data: [
					{
						id: "exp-2",
						amount: 1,
						expense_date: "2026-11-15",
						status: "active",
					},
				],
				error: null,
			}),
		);
		await expect(
			client().query(maintenanceQueries.expenses("req-1")),
		).rejects.toMatchObject({
			message: expect.stringContaining("mapExpenseCardRow: invalid category"),
		});
	});
});
