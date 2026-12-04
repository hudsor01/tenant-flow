/**
 * Expense Hooks Tests (Phase 6 TEST-03; 66.4 D-23)
 *
 * Covers the page.data unwrap on useExpenses, the current-year default on
 * useTaxDocuments, and the three expense writes (`expenseMutations` through
 * their hooks): what each sends, that a failure goes through
 * handlePostgrestError, and that only a taken recurring date skips the toast.
 */

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// --- hoisted mock fns referenced inside vi.mock (CLAUDE.md rule) ---
const {
	mockFrom,
	mockRpc,
	mockGetUser,
	mockGetCachedUser,
	mockHandlePostgrestError,
	mockToastSuccess,
	mockToastError,
} = vi.hoisted(() => ({
	mockFrom: vi.fn(),
	mockRpc: vi.fn(),
	mockGetUser: vi.fn(),
	mockGetCachedUser: vi.fn(),
	mockHandlePostgrestError: vi.fn(),
	mockToastSuccess: vi.fn(),
	mockToastError: vi.fn(),
}));

// Supabase client factory boundary — never reach into Supabase internals.
vi.mock("#lib/supabase/client", () => ({
	createClient: () => ({
		from: mockFrom,
		rpc: mockRpc,
		auth: {
			getUser: mockGetUser,
		},
	}),
}));

// Cached-user accessor used by financialTaxQueries.taxDocuments.
vi.mock("#lib/supabase/get-cached-user", () => ({
	getCachedUser: mockGetCachedUser,
}));

vi.mock("#lib/frontend-logger", () => ({
	logger: { info: vi.fn(), error: vi.fn(), warn: vi.fn(), debug: vi.fn() },
	createLogger: () => ({
		info: vi.fn(),
		error: vi.fn(),
		warn: vi.fn(),
		debug: vi.fn(),
	}),
}));

vi.mock("sonner", () => ({
	toast: { success: mockToastSuccess, error: mockToastError },
}));

// Observed; each test makes it rethrow, as the real handler does after it
// captures the error.
vi.mock("#lib/postgrest-error-handler", async (importOriginal) => {
	const actual =
		await importOriginal<typeof import("#lib/postgrest-error-handler")>();
	return { ...actual, handlePostgrestError: mockHandlePostgrestError };
});

import { createQueryChain } from "#test/mocks/supabase-query-mock";
import { expectConsole } from "#test/utils/expect-console";
import {
	useCreateExpenseMutation,
	useDeleteExpenseMutation,
	useExpenses,
	useTaxDocuments,
	useUpdateExpenseMutation,
} from "../use-expense-mutations";

function renderWithClient<TReturn>(hook: () => TReturn): {
	result: { current: TReturn };
	queryClient: QueryClient;
} {
	const queryClient = new QueryClient({
		defaultOptions: {
			queries: { retry: false, gcTime: 0 },
		},
	});
	const wrapper = ({ children }: { children: ReactNode }) =>
		createElement(QueryClientProvider, { client: queryClient }, children);
	const { result } = renderHook(hook, { wrapper });
	return { result, queryClient };
}

beforeEach(() => {
	vi.clearAllMocks();
});

afterEach(() => {
	vi.resetAllMocks();
});

describe("useExpenses select unwrap", () => {
	it("unwraps page.data so the hook returns the bare expense array", async () => {
		// expenseQueries.list queryFn: from→select→neq→order→limit, returns
		// { data, total }. The hook's select must surface only `data`.
		const orderChain = { limit: vi.fn() };
		const neqChain = { order: vi.fn().mockReturnValue(orderChain) };
		const selectChain = { neq: vi.fn().mockReturnValue(neqChain) };
		orderChain.limit.mockResolvedValue({
			data: [
				{ id: "exp-1", amount: 100.5, expense_date: "2024-01-01" },
				{ id: "exp-2", amount: 250.25, expense_date: "2024-02-01" },
			],
			count: null,
			error: null,
		});
		mockFrom.mockReturnValue({
			select: vi.fn().mockReturnValue(selectChain),
		});

		const { result } = renderWithClient(() => useExpenses());

		await waitFor(() => expect(result.current.isSuccess).toBe(true));

		// page.data unwrapped: an ARRAY, not the { data, total } envelope.
		expect(Array.isArray(result.current.data)).toBe(true);
		expect(result.current.data).toHaveLength(2);
		expect(result.current.data?.[0]?.id).toBe("exp-1");
		// Dollar magnitude preserved through the read boundary — no cents math.
		expect(result.current.data?.[0]?.amount).toBe(100.5);
		// select() drops the { data, total } envelope: the bare array carries no
		// `total`. Had select been a no-op the hook would expose `total`.
		expect(Object.hasOwn(result.current.data ?? [], "total")).toBe(false);
	});
});

describe("useTaxDocuments default year", () => {
	beforeEach(() => {
		vi.useFakeTimers({ toFake: ["Date"] });
	});

	afterEach(() => {
		vi.useRealTimers();
	});

	it("defaults to the owner's local year, not the UTC one", async () => {
		// 23:30 CST on December 31, 2026 is already 2027 in UTC.
		vi.setSystemTime(new Date(2026, 11, 31, 23, 30));
		expect(new Date().toISOString().slice(0, 4)).toBe("2027");
		mockGetCachedUser.mockResolvedValue({ id: "user-1" });
		mockRpc.mockImplementation((fn: string, args: Record<string, unknown>) => {
			if (fn === "get_billing_insights") {
				// The ledger as of December 31 of the year, and of the year before.
				return Promise.resolve({
					data: {
						collectedTotal:
							args.end_date_param === "2026-12-31" ? 650000 : 50000,
					},
					error: null,
				});
			}
			// get_expense_summary
			return Promise.resolve({
				data: { total_amount: 200000, categories: [] },
				error: null,
			});
		});

		const { result } = renderWithClient(() => useTaxDocuments());

		await waitFor(() => expect(result.current.isSuccess).toBe(true));

		const data = result.current.data;
		if (data?.status !== "ready") throw new Error("expected documents");
		expect(data.documents.taxYear).toBe(2026);
		expect(data.documents.period.label).toBe("Tax Year 2026");
		expect(data.documents.period.start_date).toBe("2026-01-01");
		expect(mockRpc).toHaveBeenCalledWith("get_expense_summary", {
			p_user_id: "user-1",
			p_start_date: "2026-01-01",
			p_end_date: "2026-12-31",
			p_today: "2026-12-31",
		});
		// Dollar magnitude preserved: rent received / expenses pass through as-is.
		expect(data.documents.totals.totalIncome).toBe(600000);
		expect(data.documents.totals.totalExpenses).toBe(200000);
		expect(data.documents.totals.netIncome).toBe(400000);
	});

	it("asks for the current year at 23:30 CST on December 1", async () => {
		vi.setSystemTime(new Date(2026, 11, 1, 23, 30));
		mockGetCachedUser.mockResolvedValue({ id: "user-1" });
		mockRpc.mockResolvedValue({ data: { unpaidTotal: 0 }, error: null });

		const { result } = renderWithClient(() => useTaxDocuments());

		await waitFor(() => expect(result.current.isSuccess).toBe(true));

		expect(mockRpc).toHaveBeenCalledWith("get_expense_summary", {
			p_user_id: "user-1",
			p_start_date: "2026-01-01",
			p_end_date: "2026-12-31",
			p_today: "2026-12-01",
		});
	});

	it("honors an explicit taxYear over the current-year default", async () => {
		vi.setSystemTime(new Date(2026, 11, 1, 23, 30));
		mockGetCachedUser.mockResolvedValue({ id: "user-1" });
		mockRpc.mockResolvedValue({ data: { unpaidTotal: 0 }, error: null });

		const { result } = renderWithClient(() => useTaxDocuments(2021));

		await waitFor(() => expect(result.current.isSuccess).toBe(true));

		expect(result.current.data).toEqual({ status: "ledger-unavailable" });
		expect(mockRpc).toHaveBeenCalledWith("get_billing_insights", {
			owner_id_param: "user-1",
			end_date_param: "2021-12-31",
		});
		expect(mockRpc).toHaveBeenCalledWith("get_expense_summary", {
			p_user_id: "user-1",
			p_start_date: "2021-01-01",
			p_end_date: "2021-12-31",
			p_today: "2026-12-01",
		});
	});
});

const OWNER = "00000000-0000-4000-8000-0000000000a1";
const PROPERTY = "00000000-0000-4000-8000-0000000000c1";
const UNIT = "00000000-0000-4000-8000-0000000000d1";
const EXPENSE = "00000000-0000-4000-8000-0000000000e1";

/** The form's values for a $1,234.50 insurance premium on the whole property. */
const FORM_VALUES = {
	property_id: PROPERTY,
	unit_id: null,
	category: "insurance",
	amount: "1234.50",
	expense_date: "2026-11-15",
	vendor_name: "  State Farm  ",
	description: "Annual premium",
};

/** A 23505 on the recurring-expense day index, as PostgREST returns it. */
const DATE_TAKEN = {
	code: "23505",
	message:
		'duplicate key value violates unique constraint "expenses_recurrence_date_key"',
	details: null,
	hint: null,
};

describe("expense writes", () => {
	beforeEach(() => {
		mockGetCachedUser.mockResolvedValue({ id: OWNER });
		mockHandlePostgrestError.mockImplementation((error: unknown) => {
			throw error;
		});
	});

	describe("useCreateExpenseMutation", () => {
		it("inserts the owner, the dollar amount and an active status, and returns the id", async () => {
			const chain = createQueryChain({ data: { id: EXPENSE }, error: null });
			mockFrom.mockReturnValue(chain);
			const { result } = renderWithClient(() => useCreateExpenseMutation());

			const id = await result.current.mutateAsync(FORM_VALUES);

			expect(id).toBe(EXPENSE);
			expect(mockFrom).toHaveBeenCalledWith("expenses");
			expect(chain.insert).toHaveBeenCalledExactlyOnceWith({
				property_id: PROPERTY,
				unit_id: null,
				category: "insurance",
				amount: 1234.5,
				expense_date: "2026-11-15",
				vendor_name: "State Farm",
				description: "Annual premium",
				owner_user_id: OWNER,
				status: "active",
			});
			expect(chain.select).toHaveBeenCalledWith("id");
			expect(chain.single).toHaveBeenCalled();
			await waitFor(() =>
				expect(mockToastSuccess).toHaveBeenCalledWith("Expense saved"),
			);
		});

		it("links a maintenance request's cost to the request", async () => {
			const chain = createQueryChain({ data: { id: EXPENSE }, error: null });
			mockFrom.mockReturnValue(chain);
			const request = "00000000-0000-4000-8000-0000000000b1";
			const { result } = renderWithClient(() => useCreateExpenseMutation());

			await result.current.mutateAsync({
				...FORM_VALUES,
				unit_id: UNIT,
				category: "repairs",
				maintenance_request_id: request,
				vendor_name: "",
				description: "",
			});

			expect(chain.insert).toHaveBeenCalledWith(
				expect.objectContaining({
					maintenance_request_id: request,
					unit_id: UNIT,
					category: "repairs",
					vendor_name: null,
					description: null,
				}),
			);
		});

		it("never takes the owner from the input", async () => {
			const chain = createQueryChain({ data: { id: EXPENSE }, error: null });
			mockFrom.mockReturnValue(chain);
			const { result } = renderWithClient(() => useCreateExpenseMutation());

			await result.current.mutateAsync({
				...FORM_VALUES,
				// Not part of the input type: a caller cannot name another owner.
				...{ owner_user_id: "00000000-0000-4000-8000-0000000000ff" },
			});

			expect(chain.insert).toHaveBeenCalledWith(
				expect.objectContaining({ owner_user_id: OWNER }),
			);
		});

		it("sends nothing for an invalid amount", async () => {
			const consoleError = expectConsole("error");
			const { result } = renderWithClient(() => useCreateExpenseMutation());

			await expect(
				result.current.mutateAsync({ ...FORM_VALUES, amount: "12.345" }),
			).rejects.toMatchObject({
				message: expect.stringContaining("Enter dollars and cents"),
			});
			expect(mockFrom).not.toHaveBeenCalled();
			expect(consoleError).toHaveBeenCalledWith(
				"[mutation] Save expense failed",
				expect.anything(),
			);
		});

		it("routes a refused insert through handlePostgrestError and one toast", async () => {
			const consoleError = expectConsole("error");
			const error = {
				code: "42501",
				message: "new row violates row-level security policy",
				details: null,
				hint: null,
			};
			mockFrom.mockReturnValue(createQueryChain({ data: null, error }));
			const { result } = renderWithClient(() => useCreateExpenseMutation());

			await expect(result.current.mutateAsync(FORM_VALUES)).rejects.toBe(error);
			expect(mockHandlePostgrestError).toHaveBeenCalledWith(error, "expenses");
			await waitFor(() => expect(mockToastError).toHaveBeenCalledOnce());
			expect(mockToastError.mock.calls[0]?.[0]).toBe(
				"You don't have permission to perform this action.",
			);
			expect(consoleError).toHaveBeenCalledOnce();
		});

		it("toasts a taken recurring date on create (no inline field for it there)", async () => {
			const consoleError = expectConsole("error");
			mockFrom.mockReturnValue(
				createQueryChain({ data: null, error: DATE_TAKEN }),
			);
			const { result } = renderWithClient(() => useCreateExpenseMutation());

			await expect(result.current.mutateAsync(FORM_VALUES)).rejects.toBe(
				DATE_TAKEN,
			);
			await waitFor(() => expect(mockToastError).toHaveBeenCalledOnce());
			expect(mockToastError.mock.calls[0]?.[0]).toBe(
				"Another entry of this recurring expense is already on that date.",
			);
			expect(consoleError).toHaveBeenCalledOnce();
		});
	});

	describe("useUpdateExpenseMutation", () => {
		it("sends every editable field, null for an emptied payee and description", async () => {
			const chain = createQueryChain({ data: { id: EXPENSE }, error: null });
			mockFrom.mockReturnValue(chain);
			const { result } = renderWithClient(() => useUpdateExpenseMutation());

			await result.current.mutateAsync({
				...FORM_VALUES,
				id: EXPENSE,
				unit_id: UNIT,
				vendor_name: "   ",
				description: "",
			});

			expect(chain.update).toHaveBeenCalledExactlyOnceWith({
				property_id: PROPERTY,
				unit_id: UNIT,
				category: "insurance",
				amount: 1234.5,
				expense_date: "2026-11-15",
				vendor_name: null,
				description: null,
			});
			expect(chain.eq).toHaveBeenCalledWith("id", EXPENSE);
			// An edit that matched no row is an error, not a silent success.
			expect(chain.single).toHaveBeenCalled();
			await waitFor(() =>
				expect(mockToastSuccess).toHaveBeenCalledWith("Changes saved"),
			);
		});

		it("leaves a taken recurring date to the form: no toast", async () => {
			mockFrom.mockReturnValue(
				createQueryChain({ data: null, error: DATE_TAKEN }),
			);
			const { result } = renderWithClient(() => useUpdateExpenseMutation());

			await expect(
				result.current.mutateAsync({ ...FORM_VALUES, id: EXPENSE }),
			).rejects.toBe(DATE_TAKEN);
			expect(mockHandlePostgrestError).toHaveBeenCalledWith(
				DATE_TAKEN,
				"expenses",
			);
			expect(mockToastError).not.toHaveBeenCalled();
			expect(mockToastSuccess).not.toHaveBeenCalled();
		});

		it("toasts any other failure once", async () => {
			const consoleError = expectConsole("error");
			const error = {
				code: "PGRST116",
				message: "JSON object requested, multiple (or no) rows returned",
				details: "The result contains 0 rows",
				hint: null,
			};
			mockFrom.mockReturnValue(createQueryChain({ data: null, error }));
			const { result } = renderWithClient(() => useUpdateExpenseMutation());

			await expect(
				result.current.mutateAsync({ ...FORM_VALUES, id: EXPENSE }),
			).rejects.toBe(error);
			expect(mockHandlePostgrestError).toHaveBeenCalledWith(error, "expenses");
			await waitFor(() => expect(mockToastError).toHaveBeenCalledOnce());
			expect(consoleError).toHaveBeenCalledOnce();
		});
	});

	describe("useDeleteExpenseMutation", () => {
		it("soft deletes: status inactive on the one row", async () => {
			const chain = createQueryChain({ data: { id: EXPENSE }, error: null });
			mockFrom.mockReturnValue(chain);
			const { result } = renderWithClient(() => useDeleteExpenseMutation());

			await result.current.mutateAsync(EXPENSE);

			expect(mockFrom).toHaveBeenCalledWith("expenses");
			expect(chain.update).toHaveBeenCalledExactlyOnceWith({
				status: "inactive",
			});
			expect(chain.eq).toHaveBeenCalledWith("id", EXPENSE);
			expect(chain.delete).not.toHaveBeenCalled();
			await waitFor(() =>
				expect(mockToastSuccess).toHaveBeenCalledWith("Expense deleted"),
			);
		});

		it("routes a failure through handlePostgrestError and one toast", async () => {
			const consoleError = expectConsole("error");
			const error = {
				code: "42501",
				message: "permission denied for table expenses",
				details: null,
				hint: null,
			};
			mockFrom.mockReturnValue(createQueryChain({ data: null, error }));
			const { result } = renderWithClient(() => useDeleteExpenseMutation());

			await expect(result.current.mutateAsync(EXPENSE)).rejects.toBe(error);
			expect(mockHandlePostgrestError).toHaveBeenCalledWith(error, "expenses");
			await waitFor(() => expect(mockToastError).toHaveBeenCalledOnce());
			expect(consoleError).toHaveBeenCalledOnce();
		});
	});
});
