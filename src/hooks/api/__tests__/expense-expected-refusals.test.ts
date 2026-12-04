/**
 * The two refusals the expense dialog shows on its date field are not
 * reported to Sentry as exceptions (66.4-22 review finding 7): the edit's
 * 23505 on `expenses_recurrence_date_key` and the recurring create's 22023
 * first-date cap. The real `handlePostgrestError` runs; only the Sentry
 * entry point is observed. Genuine errors on the same paths, the RPC's
 * other 22023 included, are still captured.
 */

import {
	MutationObserver,
	type MutationObserverOptions,
	QueryClient,
} from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockFrom, mockRpc, captureException } = vi.hoisted(() => ({
	mockFrom: vi.fn(),
	mockRpc: vi.fn(),
	captureException: vi.fn(),
}));

vi.mock("#lib/supabase/client", () => ({
	createClient: () => ({ from: mockFrom, rpc: mockRpc }),
}));
vi.mock("#lib/sentry-lazy", () => ({ captureException }));

import {
	RECURRENCE_FIRST_DATE_CAP_MESSAGE,
	RECURRENCE_LAST_DATE_ORDER_MESSAGE,
} from "#lib/validation/expense-messages";
import { createQueryChain } from "#test/mocks/supabase-query-mock";
import { expenseMutations } from "../query-keys/expense-mutation-options";
import { expenseRecurrenceMutations } from "../query-keys/expense-recurrence-keys";

const EXPENSE_ID = "00000000-0000-4000-8000-0000000000e1";
const PROPERTY_ID = "00000000-0000-4000-8000-0000000000c1";

const VALUES = {
	amount: "120.00",
	expense_date: "2026-11-01",
	property_id: PROPERTY_ID,
	unit_id: null,
	category: "insurance",
	vendor_name: "",
	description: "",
};

function pgError(code: string, message: string) {
	return { code, message, details: "", hint: "" };
}

function runMutation<TData, TVariables>(
	options: MutationObserverOptions<TData, Error, TVariables>,
	variables: NoInfer<TVariables>,
): Promise<TData> {
	const client = new QueryClient({
		defaultOptions: { mutations: { retry: false } },
	});
	return new MutationObserver(client, options).mutate(variables);
}

beforeEach(() => {
	mockFrom.mockReset();
	mockRpc.mockReset();
	captureException.mockClear();
});

describe("expense edit: a recurring entry's taken date", () => {
	it("rejects with the 23505 and reports nothing", async () => {
		mockFrom.mockReturnValue(
			createQueryChain({
				error: pgError(
					"23505",
					'duplicate key value violates unique constraint "expenses_recurrence_date_key"',
				),
			}),
		);
		await expect(
			runMutation(expenseMutations.update(), { ...VALUES, id: EXPENSE_ID }),
		).rejects.toMatchObject({ code: "23505" });
		expect(captureException).not.toHaveBeenCalled();
	});

	it("still reports another unique violation", async () => {
		mockFrom.mockReturnValue(
			createQueryChain({
				error: pgError(
					"23505",
					'duplicate key value violates unique constraint "expenses_pkey"',
				),
			}),
		);
		await expect(
			runMutation(expenseMutations.update(), { ...VALUES, id: EXPENSE_ID }),
		).rejects.toMatchObject({ code: "23505" });
		expect(captureException).toHaveBeenCalledTimes(1);
	});
});

describe("recurring expense create: the first-date cap", () => {
	const input = {
		...VALUES,
		frequency: "monthly" as const,
		end_date: "",
		today: "2026-12-04",
	};

	it("rejects with the 22023 and reports nothing", async () => {
		mockRpc.mockResolvedValue({
			data: null,
			error: pgError("22023", RECURRENCE_FIRST_DATE_CAP_MESSAGE),
		});
		await expect(
			runMutation(expenseRecurrenceMutations.create(), input),
		).rejects.toMatchObject({
			code: "22023",
			message: RECURRENCE_FIRST_DATE_CAP_MESSAGE,
		});
		expect(captureException).not.toHaveBeenCalled();
	});

	it.each([
		[
			"the RPC's other 22023",
			pgError("22023", RECURRENCE_LAST_DATE_ORDER_MESSAGE),
		],
		["an access refusal", pgError("42501", "Access denied")],
	])("still reports %s", async (_name, error) => {
		mockRpc.mockResolvedValue({ data: null, error });
		await expect(
			runMutation(expenseRecurrenceMutations.create(), input),
		).rejects.toMatchObject({ code: error.code });
		expect(captureException).toHaveBeenCalledTimes(1);
	});
});
