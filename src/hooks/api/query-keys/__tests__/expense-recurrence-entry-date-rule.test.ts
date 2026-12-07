import { QueryClient } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createQueryChain } from "#test/mocks/supabase-query-mock";
import { expenseRecurrenceQueries } from "../expense-recurrence-keys";

const mocks = vi.hoisted(() => ({ from: vi.fn() }));

vi.mock("#lib/supabase/client", () => ({
	createClient: () => ({ from: mocks.from }),
}));

const RULE = "00000000-0000-4000-8000-0000000000e1";

function read(data: unknown) {
	mocks.from.mockReturnValue(createQueryChain({ data }));
	const queryClient = new QueryClient({
		defaultOptions: { queries: { retry: false } },
	});
	return queryClient.query(expenseRecurrenceQueries.entryDateRule(RULE));
}

describe("expenseRecurrenceQueries.entryDateRule", () => {
	beforeEach(() => {
		mocks.from.mockReset();
	});

	it("reads the rule's three bounding columns under the recurrences key", async () => {
		await expect(
			read({ active: true, end_date: null, next_due_date: "2026-12-20" }),
		).resolves.toEqual({
			active: true,
			end_date: null,
			next_due_date: "2026-12-20",
		});
		expect(mocks.from).toHaveBeenCalledWith("expense_recurrences");
		expect(expenseRecurrenceQueries.entryDateRule(RULE).queryKey).toEqual([
			"expenses",
			"recurrences",
			RULE,
			"entry-date-rule",
		]);
	});

	it("is null for a rule RLS hides", async () => {
		await expect(read(null)).resolves.toBeNull();
	});

	it("throws on a row without a boolean active or a next date", async () => {
		await expect(
			read({ active: "yes", end_date: null, next_due_date: "2026-12-20" }),
		).rejects.toMatchObject({
			message: expect.stringContaining("'active' missing or non-boolean"),
		});
		await expect(
			read({ active: true, end_date: null, next_due_date: null }),
		).rejects.toMatchObject({
			message: expect.stringContaining("'next_due_date'"),
		});
	});
});
