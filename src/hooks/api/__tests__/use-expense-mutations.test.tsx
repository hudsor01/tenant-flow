/**
 * Expense Hooks Tests (Phase 6 TEST-03; 66.4 D-23)
 *
 * Covers useExpenses' bare row array, the current-year default on
 * useTaxDocuments, the three expense writes (`expenseMutations` through
 * their hooks): what each sends, that a failure goes through
 * handlePostgrestError, and that only a taken recurring date skips the toast;
 * and the three recurring-rule hooks: their toasts, and the 12-month cap
 * refusal left to the form.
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
	mockToastInfo,
} = vi.hoisted(() => ({
	mockFrom: vi.fn(),
	mockRpc: vi.fn(),
	mockGetUser: vi.fn(),
	mockGetCachedUser: vi.fn(),
	mockHandlePostgrestError: vi.fn(),
	mockToastSuccess: vi.fn(),
	mockToastError: vi.fn(),
	mockToastInfo: vi.fn(),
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
	toast: {
		success: mockToastSuccess,
		error: mockToastError,
		info: mockToastInfo,
	},
}));

// Observed; each test makes it rethrow, as the real handler does after it
// captures the error.
vi.mock("#lib/postgrest-error-handler", async (importOriginal) => {
	const actual =
		await importOriginal<typeof import("#lib/postgrest-error-handler")>();
	return { ...actual, handlePostgrestError: mockHandlePostgrestError };
});

import {
	EXPENSE_REFUSAL_HINTS,
	isExpenseDateRefusal,
} from "#lib/validation/expense-refusals";
import { createQueryChain } from "#test/mocks/supabase-query-mock";
import { expectConsole } from "#test/utils/expect-console";
import { EXPENSE_SELECT, expenseKeys } from "../query-keys/expense-keys";
import {
	expenseFanout,
	useCreateExpenseMutation,
	useCreateExpenseRecurrenceMutation,
	useCreateExpenseSplitMutation,
	useDeleteExpenseMutation,
	useExpenses,
	useStopExpenseRecurrenceMutation,
	useTaxDocuments,
	useUpdateExpenseMutation,
	useUpdateExpenseRecurrenceMutation,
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

describe("useExpenses", () => {
	it("returns the bare expense array", async () => {
		const row = {
			id: "exp-1",
			amount: 100.5,
			description: null,
			expense_date: "2024-01-01",
			vendor_name: null,
			category: "repairs",
			property_id: "prop-1",
			unit_id: null,
			maintenance_request_id: null,
			recurrence_id: null,
			split_id: null,
			status: "active",
			created_at: null,
			// The select's embeds: the property's row, and no unit.
			properties: { name: "Maple Court", status: "active" },
			units: null,
		};
		mockFrom.mockReturnValue(
			createQueryChain({
				data: [
					row,
					{ ...row, id: "exp-2", expense_date: "2023-12-31", amount: 250.25 },
				],
				error: null,
			}),
		);

		const { result } = renderWithClient(() => useExpenses());

		await waitFor(() => expect(result.current.isSuccess).toBe(true));

		expect(Array.isArray(result.current.data)).toBe(true);
		expect(result.current.data).toHaveLength(2);
		expect(result.current.data?.[0]?.id).toBe("exp-1");
		// Dollar magnitude preserved through the read boundary — no cents math.
		expect(result.current.data?.[0]?.amount).toBe(100.5);
	});
});

describe("useTaxDocuments default year", () => {
	beforeEach(() => {
		vi.useFakeTimers({ toFake: ["Date"] });
		// The deposit entries kept in the year: none.
		mockFrom.mockReturnValue(createQueryChain({ data: [], error: null }));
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

		// 66.4-22 review cycle 34: the running year ends on the owner's day,
		// rent and expenses alike, so nothing dated ahead is counted.
		expect(mockRpc).toHaveBeenCalledWith("get_expense_summary", {
			p_user_id: "user-1",
			p_start_date: "2026-01-01",
			p_end_date: "2026-12-01",
			p_today: "2026-12-01",
		});
		expect(mockRpc).toHaveBeenCalledWith("get_billing_insights", {
			owner_id_param: "user-1",
			end_date_param: "2026-12-01",
		});
		expect(mockRpc).toHaveBeenCalledWith("get_billing_insights", {
			owner_id_param: "user-1",
			end_date_param: "2025-12-31",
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

	// Phase 77: one receipt, an expense per property.
	describe("useCreateExpenseSplitMutation", () => {
		const { property_id, unit_id, ...receipt } = FORM_VALUES;
		const input = {
			...receipt,
			amount: "300",
			parts: [
				{ property_id, unit_id: UNIT, amount: "180.25" },
				{ property_id: UNIT, unit_id, amount: "119.75" },
			],
		};

		it("saves every part in one insert, tied by one split id, and returns the first", async () => {
			const chain = createQueryChain({
				data: [{ id: EXPENSE }, { id: UNIT }],
				error: null,
			});
			mockFrom.mockReturnValue(chain);
			const { result } = renderWithClient(() =>
				useCreateExpenseSplitMutation(),
			);

			expect(await result.current.mutateAsync(input)).toBe(EXPENSE);
			expect(chain.insert).toHaveBeenCalledOnce();
			const rows = chain.insert?.mock.calls[0]?.[0];
			const shared = {
				category: "insurance",
				expense_date: "2026-11-15",
				vendor_name: "State Farm",
				description: "Annual premium",
				owner_user_id: OWNER,
				status: "active",
				split_id: expect.stringMatching(/^[0-9a-f-]{36}$/),
			};
			expect(rows).toEqual([
				{ ...shared, property_id: PROPERTY, unit_id: UNIT, amount: 180.25 },
				{ ...shared, property_id: UNIT, unit_id: null, amount: 119.75 },
			]);
			expect(rows[0].split_id).toBe(rows[1].split_id);
			await waitFor(() =>
				expect(mockToastSuccess).toHaveBeenCalledWith(
					"Receipt split into 2 expenses",
				),
			);
		});

		it("sends nothing when the parts don't add up", async () => {
			expectConsole("error");
			const { result } = renderWithClient(() =>
				useCreateExpenseSplitMutation(),
			);
			await expect(
				result.current.mutateAsync({ ...input, amount: "301" }),
			).rejects.toBeDefined();
			expect(mockFrom).not.toHaveBeenCalled();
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

		// 66.4-22 review cycle 4: the form's property and unit come from the
		// cached request; if it moved since, sending them made the derive
		// trigger refuse the insert (42501). The trigger takes both from the
		// request, so a request's cost sends neither.
		it("links a maintenance request's cost to the request, and leaves its property and unit to the request", async () => {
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

			expect(chain.insert).toHaveBeenCalledExactlyOnceWith({
				maintenance_request_id: request,
				category: "repairs",
				amount: 1234.5,
				expense_date: "2026-11-15",
				// An empty payee and description are left out of the INSERT, not
				// sent as NULL, so a column default applies (CLAUDE.md writes rule).
				owner_user_id: OWNER,
				status: "active",
			});
		});

		// 66.4-22 review cycle 27: the date refusals (the entry check, the
		// entries' date key) apply to entries of a recurring expense only, and
		// the create never sends a recurrence_id, so it reads none.
		it("inserts no recurrence_id, so no date refusal is left to the form", async () => {
			const chain = createQueryChain({ data: { id: EXPENSE }, error: null });
			mockFrom.mockReturnValue(chain);
			const { result } = renderWithClient(() => useCreateExpenseMutation());

			await result.current.mutateAsync({
				...FORM_VALUES,
				// Not part of the input type: a caller cannot link an entry.
				...{ recurrence_id: "00000000-0000-4000-8000-0000000000aa" },
			});

			expect(chain.insert).toHaveBeenCalledWith(
				expect.not.objectContaining({ recurrence_id: expect.anything() }),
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
			expect(mockHandlePostgrestError).toHaveBeenCalledExactlyOnceWith(
				error,
				"expenses",
			);
			await waitFor(() => expect(mockToastError).toHaveBeenCalledOnce());
			expect(mockToastError.mock.calls[0]?.[0]).toBe(
				"You don't have permission to perform this action.",
			);
			expect(consoleError).toHaveBeenCalledOnce();
		});
	});

	describe("useUpdateExpenseMutation", () => {
		// The saved row as the update's select returns it (EXPENSE_SELECT).
		const SAVED_ROW = {
			id: EXPENSE,
			amount: "1234.50",
			description: null,
			expense_date: "2026-11-15",
			vendor_name: null,
			category: "insurance",
			property_id: PROPERTY,
			unit_id: UNIT,
			maintenance_request_id: null,
			recurrence_id: null,
			split_id: null,
			status: "active",
			created_at: "2026-11-15T12:00:00Z",
			properties: { name: "Maple Court", status: "active" },
			units: { unit_number: "4B" },
		};

		it("sends every editable field, null for an emptied payee and description", async () => {
			const chain = createQueryChain({ data: SAVED_ROW, error: null });
			mockFrom.mockReturnValue(chain);
			const { result } = renderWithClient(() => useUpdateExpenseMutation());

			const saved = await result.current.mutateAsync({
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
			// A row deleted meanwhile matches nothing (66.4-22 review cycle 13).
			expect(chain.neq).toHaveBeenCalledWith("status", "inactive");
			// An edit that matched no row is an error, not a silent success.
			expect(chain.single).toHaveBeenCalled();
			// The saved row, as the lists read it: an edit dialog left open
			// shows it even once a filter hides the row.
			expect(chain.select).toHaveBeenCalledExactlyOnceWith(EXPENSE_SELECT);
			expect(saved).toMatchObject({
				id: EXPENSE,
				amount: 1234.5,
				property_id: PROPERTY,
				property_name: "Maple Court",
				unit_number: "4B",
			});
			await waitFor(() =>
				expect(mockToastSuccess).toHaveBeenCalledWith("Changes saved"),
			);
		});

		// 66.4-22 review cycle 2, finding 2: a locked location (a maintenance
		// row, a recurring entry, a deleted property) is the database's; a stale
		// cached row must not write an old property or unit back.
		it("leaves property and unit out when the location is locked", async () => {
			const chain = createQueryChain({ data: SAVED_ROW, error: null });
			mockFrom.mockReturnValue(chain);
			const { result } = renderWithClient(() => useUpdateExpenseMutation());

			await result.current.mutateAsync({
				...FORM_VALUES,
				id: EXPENSE,
				unit_id: UNIT,
				locationLocked: true,
			});

			expect(chain.update).toHaveBeenCalledExactlyOnceWith({
				category: "insurance",
				amount: 1234.5,
				expense_date: "2026-11-15",
				vendor_name: "State Farm",
				description: "Annual premium",
			});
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
				{ expected: isExpenseDateRefusal },
			);
			expect(mockToastError).not.toHaveBeenCalled();
			expect(mockToastSuccess).not.toHaveBeenCalled();
		});

		// 66.4-22 review cycle 5 (M8): an entry date past its rule's bound is
		// the dialog's to show on Date too.
		it("leaves an entry date past its rule's bound to the form: no toast", async () => {
			const refusal = {
				code: "22023",
				message:
					"The date must be before Dec 15, 2026, the date of the next entry this recurring expense adds.",
				details: "",
				hint: `${EXPENSE_REFUSAL_HINTS.entryNotBeforeNextEntry}:2026-12-15`,
			};
			mockFrom.mockReturnValue(
				createQueryChain({ data: null, error: refusal }),
			);
			const { result } = renderWithClient(() => useUpdateExpenseMutation());

			await expect(
				result.current.mutateAsync({ ...FORM_VALUES, id: EXPENSE }),
			).rejects.toBe(refusal);
			expect(mockToastError).not.toHaveBeenCalled();
			expect(mockToastSuccess).not.toHaveBeenCalled();
		});

		// 66.4-22 review cycle 15: deleted in another tab, the edit says so,
		// reports no failure, and the lists drop the row. Cycle 18: every
		// expense reader is refreshed, since this tab's figures still count it.
		it("says an expense deleted meanwhile can't be edited, and refreshes every expense reader", async () => {
			const error = {
				code: "PGRST116",
				message: "JSON object requested, multiple (or no) rows returned",
				details: "The result contains 0 rows",
				hint: null,
			};
			mockFrom.mockReturnValue(createQueryChain({ data: null, error }));
			const { result, queryClient } = renderWithClient(() =>
				useUpdateExpenseMutation(),
			);
			const invalidate = vi.spyOn(queryClient, "invalidateQueries");

			await expect(
				result.current.mutateAsync({ ...FORM_VALUES, id: EXPENSE }),
			).rejects.toBe(error);
			await waitFor(() =>
				expect(mockToastInfo).toHaveBeenCalledExactlyOnceWith(
					"This expense was deleted, so it can't be edited.",
				),
			);
			expect(mockToastError).not.toHaveBeenCalled();
			for (const queryKey of expenseFanout()) {
				expect(invalidate).toHaveBeenCalledWith(
					expect.objectContaining({ queryKey }),
				);
			}
		});

		it("toasts any other failure once", async () => {
			const consoleError = expectConsole("error");
			const error = {
				code: "42501",
				message: "permission denied for table expenses",
				details: null,
				hint: null,
			};
			mockFrom.mockReturnValue(createQueryChain({ data: null, error }));
			const { result } = renderWithClient(() => useUpdateExpenseMutation());

			await expect(
				result.current.mutateAsync({ ...FORM_VALUES, id: EXPENSE }),
			).rejects.toBe(error);
			expect(mockHandlePostgrestError).toHaveBeenCalledWith(error, "expenses", {
				expected: isExpenseDateRefusal,
			});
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
			// An expense already deleted is not written (66.4-22 review cycle 13).
			expect(chain.neq).toHaveBeenCalledWith("status", "inactive");
			expect(chain.maybeSingle).toHaveBeenCalled();
			expect(chain.delete).not.toHaveBeenCalled();
			await waitFor(() =>
				expect(mockToastSuccess).toHaveBeenCalledWith("Expense deleted"),
			);
		});

		// 66.4-22 review cycle 15: deleted in another tab, it is gone either
		// way; the delete is done and the lists drop it.
		it("counts an expense already deleted as deleted, and refreshes the lists", async () => {
			const chain = createQueryChain({ data: null, error: null });
			mockFrom.mockReturnValue(chain);
			const { result, queryClient } = renderWithClient(() =>
				useDeleteExpenseMutation(),
			);
			const invalidate = vi.spyOn(queryClient, "invalidateQueries");

			await result.current.mutateAsync(EXPENSE);

			expect(chain.maybeSingle).toHaveBeenCalled();
			expect(mockHandlePostgrestError).not.toHaveBeenCalled();
			await waitFor(() =>
				expect(mockToastSuccess).toHaveBeenCalledWith("Expense deleted"),
			);
			expect(invalidate).toHaveBeenCalledWith(
				expect.objectContaining({ queryKey: expenseKeys.all }),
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

const RULE = "00000000-0000-4000-8000-0000000000f1";

/** A monthly HOA rule on the whole property. */
const RULE_VALUES = {
	property_id: PROPERTY,
	unit_id: null,
	category: "hoa",
	amount: "250.00",
	expense_date: "2026-06-01",
	vendor_name: "Oak HOA",
	description: "",
	frequency: "monthly" as const,
	end_date: "",
	today: "2026-12-04",
};

/** The 12-month cap refusal, as PostgREST returns it. */
const CAP = {
	code: "22023",
	message: "The first date can be at most 12 months ago.",
	details: null,
	hint: EXPENSE_REFUSAL_HINTS.firstDateCap,
};

describe("recurring expense hooks", () => {
	beforeEach(() => {
		mockHandlePostgrestError.mockImplementation((error: unknown) => {
			throw error;
		});
	});

	describe("useCreateExpenseRecurrenceMutation", () => {
		it("sends the owner's day and toasts the save when entries were added", async () => {
			mockRpc.mockResolvedValue({ data: RULE, error: null });
			const { result } = renderWithClient(() =>
				useCreateExpenseRecurrenceMutation(),
			);

			const id = await result.current.mutateAsync(RULE_VALUES);

			expect(id).toBe(RULE);
			expect(mockRpc).toHaveBeenCalledWith(
				"create_expense_recurrence",
				expect.objectContaining({
					p_start_date: "2026-06-01",
					p_today: "2026-12-04",
				}),
			);
			await waitFor(() =>
				expect(mockToastSuccess).toHaveBeenCalledWith(
					"Recurring expense saved",
				),
			);
		});

		it("toasts a first date on the owner's day as saved, with no later date", async () => {
			mockRpc.mockResolvedValue({ data: RULE, error: null });
			const { result } = renderWithClient(() =>
				useCreateExpenseRecurrenceMutation(),
			);

			await result.current.mutateAsync({
				...RULE_VALUES,
				expense_date: "2026-12-04",
			});

			await waitFor(() =>
				expect(mockToastSuccess).toHaveBeenCalledWith(
					"Recurring expense saved",
				),
			);
		});

		it("names the first entry's date when the first date is after the owner's day", async () => {
			mockRpc.mockResolvedValue({ data: RULE, error: null });
			const { result } = renderWithClient(() =>
				useCreateExpenseRecurrenceMutation(),
			);

			await result.current.mutateAsync({
				...RULE_VALUES,
				expense_date: "2026-12-15",
			});

			await waitFor(() =>
				expect(mockToastSuccess).toHaveBeenCalledWith(
					"Recurring expense saved. Its first entry is dated Dec 15, 2026.",
				),
			);
		});

		it("leaves the 12-month cap refusal to the form: no toast", async () => {
			mockRpc.mockResolvedValue({ data: null, error: CAP });
			const { result } = renderWithClient(() =>
				useCreateExpenseRecurrenceMutation(),
			);

			await expect(result.current.mutateAsync(RULE_VALUES)).rejects.toBe(CAP);
			expect(mockHandlePostgrestError).toHaveBeenCalledWith(
				CAP,
				"recurring expenses",
				{ expected: isExpenseDateRefusal },
			);
			expect(mockToastError).not.toHaveBeenCalled();
			expect(mockToastSuccess).not.toHaveBeenCalled();
		});

		it("toasts any other refusal once", async () => {
			const consoleError = expectConsole("error");
			const error = {
				code: "22023",
				message: "The last date must be on or after the first date.",
				details: null,
				hint: EXPENSE_REFUSAL_HINTS.lastDateOrder,
			};
			mockRpc.mockResolvedValue({ data: null, error });
			const { result } = renderWithClient(() =>
				useCreateExpenseRecurrenceMutation(),
			);

			await expect(result.current.mutateAsync(RULE_VALUES)).rejects.toBe(error);
			await waitFor(() => expect(mockToastError).toHaveBeenCalledOnce());
			expect(consoleError).toHaveBeenCalledWith(
				"[mutation] Save recurring expense failed",
				expect.anything(),
			);
		});
	});

	describe("useUpdateExpenseRecurrenceMutation", () => {
		it("saves the granted columns and toasts Changes saved", async () => {
			const chain = createQueryChain({ data: { id: RULE }, error: null });
			mockFrom.mockReturnValue(chain);
			const { result } = renderWithClient(() =>
				useUpdateExpenseRecurrenceMutation(),
			);

			await result.current.mutateAsync({
				id: RULE,
				amount: "275.00",
				category: "hoa",
				unit_id: null,
				vendor_name: "Oak HOA",
				description: "",
				end_date: "",
			});

			expect(mockFrom).toHaveBeenCalledWith("expense_recurrences");
			expect(chain.update).toHaveBeenCalledWith(
				expect.objectContaining({ amount: 275, end_date: null }),
			);
			await waitFor(() =>
				expect(mockToastSuccess).toHaveBeenCalledWith("Changes saved"),
			);
		});

		// A last date before an entry the rule added (its HINT, M10) is the
		// dialog's to show on its field, so the hook raises no toast.
		it("leaves the last-date refusal to the form: no toast", async () => {
			const refusal = {
				code: "22023",
				message:
					"The last date must be on or after Dec 6, 2026, the date of the last entry already added.",
				hint: `${EXPENSE_REFUSAL_HINTS.lastDateBeforeEntry}:2026-12-06`,
			};
			mockFrom.mockReturnValue(
				createQueryChain({ data: null, error: refusal }),
			);
			const { result } = renderWithClient(() =>
				useUpdateExpenseRecurrenceMutation(),
			);

			await expect(
				result.current.mutateAsync({
					id: RULE,
					amount: "275.00",
					category: "hoa",
					unit_id: null,
					vendor_name: "",
					description: "",
					end_date: "2026-11-01",
				}),
			).rejects.toBe(refusal);
			expect(mockToastError).not.toHaveBeenCalled();
			expect(mockToastSuccess).not.toHaveBeenCalled();
		});

		// 66.4-22 review cycle 25: a rule stopped meanwhile (another tab, or
		// its property deleted) matches no running rule: the edit says so,
		// reports no failure, and the rules are read again.
		it("says a rule stopped meanwhile can't be edited, and reads the rules again", async () => {
			const error = {
				code: "PGRST116",
				message: "JSON object requested, multiple (or no) rows returned",
				details: "The result contains 0 rows",
				hint: null,
			};
			mockFrom.mockReturnValue(createQueryChain({ data: null, error }));
			const { result, queryClient } = renderWithClient(() =>
				useUpdateExpenseRecurrenceMutation(),
			);
			const invalidate = vi.spyOn(queryClient, "invalidateQueries");

			await expect(
				result.current.mutateAsync({
					id: RULE,
					amount: "275.00",
					category: "hoa",
					unit_id: null,
					vendor_name: "",
					description: "",
					end_date: "",
				}),
			).rejects.toBe(error);
			await waitFor(() =>
				expect(mockToastInfo).toHaveBeenCalledExactlyOnceWith(
					"This recurring expense was stopped, so it can't be edited.",
				),
			);
			expect(mockToastError).not.toHaveBeenCalled();
			expect(mockToastSuccess).not.toHaveBeenCalled();
			expect(invalidate).toHaveBeenCalledWith(
				expect.objectContaining({ queryKey: expenseKeys.all }),
			);
		});
	});

	describe("useStopExpenseRecurrenceMutation", () => {
		it("stops the rule and toasts Recurring expense stopped", async () => {
			const chain = createQueryChain({ data: { id: RULE }, error: null });
			mockFrom.mockReturnValue(chain);
			const { result } = renderWithClient(() =>
				useStopExpenseRecurrenceMutation(),
			);

			await result.current.mutateAsync(RULE);

			expect(chain.update).toHaveBeenCalledWith({ active: false });
			await waitFor(() =>
				expect(mockToastSuccess).toHaveBeenCalledWith(
					"Recurring expense stopped",
				),
			);
		});

		// 66.4-22 review cycle 28: a rule stopped meanwhile matches no row.
		it("says a rule stopped meanwhile was already stopped, and reads the rules again", async () => {
			const error = {
				code: "PGRST116",
				message: "JSON object requested, multiple (or no) rows returned",
				details: "The result contains 0 rows",
				hint: null,
			};
			mockFrom.mockReturnValue(createQueryChain({ data: null, error }));
			const { result, queryClient } = renderWithClient(() =>
				useStopExpenseRecurrenceMutation(),
			);
			const invalidate = vi.spyOn(queryClient, "invalidateQueries");

			await expect(result.current.mutateAsync(RULE)).rejects.toBe(error);
			await waitFor(() =>
				expect(mockToastInfo).toHaveBeenCalledExactlyOnceWith(
					"This recurring expense was already stopped.",
				),
			);
			expect(mockToastError).not.toHaveBeenCalled();
			expect(mockToastSuccess).not.toHaveBeenCalled();
			expect(invalidate).toHaveBeenCalledWith(
				expect.objectContaining({ queryKey: expenseKeys.all }),
			);
		});

		it("toasts a failed stop once", async () => {
			const consoleError = expectConsole("error");
			const error = {
				code: "42501",
				message: "permission denied for table expense_recurrences",
				details: null,
				hint: null,
			};
			mockFrom.mockReturnValue(createQueryChain({ data: null, error }));
			const { result } = renderWithClient(() =>
				useStopExpenseRecurrenceMutation(),
			);

			await expect(result.current.mutateAsync(RULE)).rejects.toBe(error);
			await waitFor(() => expect(mockToastError).toHaveBeenCalledOnce());
			expect(consoleError).toHaveBeenCalledWith(
				"[mutation] Stop recurring expense failed",
				expect.anything(),
			);
		});
	});
});
