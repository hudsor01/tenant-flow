/**
 * Every expense write invalidates every query that reads expenses (66.4
 * D-23, V-06b).
 *
 * The expense list, a maintenance request's Expenses card and spend, the
 * expense summary and the statements, the tax documents, the financial,
 * property, maintenance and year-end reports, the financial, maintenance,
 * lease profitability and property performance pages, the dashboard's
 * revenue and expenses chart and each property's Performance card read
 * expenses. An expense saved, edited or deleted from any entry point must
 * leave none of them showing the figures from before it.
 *
 * Each key below comes from its own factory, seeded into the cache; a write
 * must leave every one invalidated and a query that reads no expense (the
 * blog list) as it was. `EXPENSE_READERS` pins the modules in src/hooks/api
 * that call an expense-backed RPC or fetcher or read the expenses table, so a
 * new reader fails here until its keys join `expenseFanout` and this list.
 */

import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { createElement } from "react";
import { describe, expect, it, vi } from "vitest";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

vi.mock("../query-keys/expense-recurrence-keys", () => ({
	expenseRecurrenceMutations: {
		create: () => ({ mutationFn: async () => "rule-1" }),
		update: () => ({ mutationFn: async () => undefined }),
		stop: () => ({ mutationFn: async () => undefined }),
	},
	isRecurrenceCapError: () => false,
}));

const { UNIT_ID } = vi.hoisted(() => ({
	UNIT_ID: "00000000-0000-4000-8000-0000000000d1",
}));

// A unit write's own factory, with a no-op update (the moved-unit case).
vi.mock("../query-keys/unit-keys", async (importOriginal) => {
	const actual =
		await importOriginal<typeof import("../query-keys/unit-keys")>();
	return {
		...actual,
		unitMutations: {
			...actual.unitMutations,
			update: () => ({
				mutationKey: ["units", "update"],
				mutationFn: async () => ({ id: UNIT_ID }),
			}),
		},
	};
});

vi.mock("../query-keys/expense-mutation-options", () => ({
	expenseMutations: {
		create: () => ({ mutationFn: async () => "expense-1" }),
		update: () => ({ mutationFn: async () => undefined }),
		softDelete: () => ({ mutationFn: async () => undefined }),
	},
	isExpenseDateTaken: () => false,
}));

import { blogQueries } from "../query-keys/blog-keys";
import {
	expenseKeys,
	expenseQueries,
	financialTaxQueries,
} from "../query-keys/expense-keys";
import { financialQueries } from "../query-keys/financial-keys";
import { maintenanceQueries } from "../query-keys/maintenance-keys";
import { ownerDashboardKeys } from "../query-keys/owner-dashboard-keys";
import { propertyQueries } from "../query-keys/property-keys";
import { reportAnalyticsQueries } from "../query-keys/report-analytics-keys";
import { analyticsQueries } from "../use-analytics";
import {
	useCreateExpenseMutation,
	useCreateExpenseRecurrenceMutation,
	useDeleteExpenseMutation,
	useStopExpenseRecurrenceMutation,
	useUpdateExpenseMutation,
	useUpdateExpenseRecurrenceMutation,
} from "../use-expense-mutations";
import { useUpdateUnitMutation } from "../use-unit";

const TODAY = "2026-12-01";
const REQUEST = "00000000-0000-4000-8000-0000000000b1";
const PROPERTY = "00000000-0000-4000-8000-0000000000c1";
const EXPENSE = "00000000-0000-4000-8000-0000000000e1";
const PERIOD = { start_date: "2026-01-01", end_date: "2026-03-31" };

/** The form's values; the mutation is a no-op, so only their shape matters. */
const VALUES = {
	property_id: PROPERTY,
	unit_id: null,
	category: "repairs",
	amount: "120.00",
	expense_date: "2026-11-15",
	vendor_name: "",
	description: "",
};

/** Each expense-fed query, by the factory that owns its key. */
const EXPENSE_FED: ReadonlyArray<readonly [string, readonly unknown[]]> = [
	["expense list", expenseQueries.list().queryKey],
	[
		"filtered expense list",
		expenseQueries.filtered({ propertyId: PROPERTY, limit: 5 }).queryKey,
	],
	["recurring expenses", expenseKeys.recurrences()],
	["tax documents", financialTaxQueries.taxDocuments(2025, TODAY).queryKey],
	["maintenance detail", maintenanceQueries.detail(REQUEST).queryKey],
	["maintenance expenses", maintenanceQueries.expenses(REQUEST).queryKey],
	["maintenance stats", maintenanceQueries.stats().queryKey],
	["expense summary", financialQueries.expenseSummary(TODAY).queryKey],
	[
		"income statement",
		financialQueries.incomeStatement(PERIOD, TODAY).queryKey,
	],
	["cash flow", financialQueries.cashFlow(PERIOD, TODAY).queryKey],
	[
		"report financial",
		reportAnalyticsQueries.financial(PERIOD.start_date, PERIOD.end_date, TODAY)
			.queryKey,
	],
	[
		"report properties",
		reportAnalyticsQueries.properties(PERIOD.start_date, PERIOD.end_date, TODAY)
			.queryKey,
	],
	[
		"report maintenance",
		reportAnalyticsQueries.maintenance(
			PERIOD.start_date,
			PERIOD.end_date,
			TODAY,
		).queryKey,
	],
	["year-end summary", reportAnalyticsQueries.yearEnd(2025, TODAY).queryKey],
	["analytics financial", analyticsQueries.financialPageData(TODAY).queryKey],
	[
		"analytics maintenance",
		analyticsQueries.maintenancePageData(TODAY).queryKey,
	],
	["lease profitability", analyticsQueries.leaseProfitability(TODAY).queryKey],
	[
		"property performance page",
		analyticsQueries.propertyPerformancePageData(TODAY).queryKey,
	],
	[
		"dashboard chart",
		ownerDashboardKeys.financial.chartData(2026, "6m", 6, TODAY),
	],
	["property detail", propertyQueries.detail(PROPERTY).queryKey],
	[
		"property Performance card",
		propertyQueries.performance(PROPERTY, TODAY).queryKey,
	],
];

/** A query no expense write can change. */
const UNRELATED = blogQueries.reviewQueue().queryKey;

function seeded(): QueryClient {
	const queryClient = new QueryClient({
		defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
	});
	for (const [, key] of EXPENSE_FED)
		queryClient.setQueryData(key, { seeded: 1 });
	queryClient.setQueryData(UNRELATED, []);
	return queryClient;
}

function wrapperFor(queryClient: QueryClient) {
	return ({ children }: { children: ReactNode }) =>
		createElement(QueryClientProvider, { client: queryClient }, children);
}

function invalidatedAfterWrite(queryClient: QueryClient) {
	return {
		stale: EXPENSE_FED.filter(
			([, key]) => !queryClient.getQueryState(key)?.isInvalidated,
		).map(([name]) => name),
		unrelated: queryClient.getQueryState(UNRELATED)?.isInvalidated,
	};
}

describe("an expense write invalidates every expense-fed query", () => {
	it("seeds a distinct key for every reader (the check is not vacuous)", () => {
		const keys = EXPENSE_FED.map(([, key]) => JSON.stringify(key));
		expect(new Set(keys).size).toBe(EXPENSE_FED.length);
		const queryClient = seeded();
		expect(invalidatedAfterWrite(queryClient).stale).toHaveLength(
			EXPENSE_FED.length,
		);
	});

	it("adding an expense", async () => {
		const queryClient = seeded();
		const { result } = renderHook(() => useCreateExpenseMutation(), {
			wrapper: wrapperFor(queryClient),
		});
		await result.current.mutateAsync({
			...VALUES,
			maintenance_request_id: REQUEST,
		});
		expect(invalidatedAfterWrite(queryClient)).toEqual({
			stale: [],
			unrelated: false,
		});
	});

	it("editing an expense", async () => {
		const queryClient = seeded();
		const { result } = renderHook(() => useUpdateExpenseMutation(), {
			wrapper: wrapperFor(queryClient),
		});
		await result.current.mutateAsync({ ...VALUES, id: EXPENSE });
		expect(invalidatedAfterWrite(queryClient)).toEqual({
			stale: [],
			unrelated: false,
		});
	});

	it("deleting an expense", async () => {
		const queryClient = seeded();
		const { result } = renderHook(() => useDeleteExpenseMutation(), {
			wrapper: wrapperFor(queryClient),
		});
		await result.current.mutateAsync(EXPENSE);
		expect(invalidatedAfterWrite(queryClient)).toEqual({
			stale: [],
			unrelated: false,
		});
	});
});

// 66.4-22: moving a unit to another property moves its expenses and
// recurring expenses (`_expense_rule_safety.sql`), and expense rows show the
// unit's number, so a unit edit refreshes every expense-fed query.
describe("a unit edit invalidates every expense-fed query", () => {
	it("moving a unit", async () => {
		const queryClient = seeded();
		const { result } = renderHook(() => useUpdateUnitMutation(), {
			wrapper: wrapperFor(queryClient),
		});
		await result.current.mutateAsync({
			id: UNIT_ID,
			data: { property_id: PROPERTY },
		});
		expect(invalidatedAfterWrite(queryClient)).toEqual({
			stale: [],
			unrelated: false,
		});
	});
});

describe("a recurring expense write invalidates every expense-fed query", () => {
	it("adding a recurring expense (it adds entries up to the owner's day)", async () => {
		const queryClient = seeded();
		const { result } = renderHook(() => useCreateExpenseRecurrenceMutation(), {
			wrapper: wrapperFor(queryClient),
		});
		await result.current.mutateAsync({
			...VALUES,
			frequency: "monthly",
			end_date: "",
			today: TODAY,
		});
		expect(invalidatedAfterWrite(queryClient)).toEqual({
			stale: [],
			unrelated: false,
		});
	});

	it("editing a recurring expense", async () => {
		const queryClient = seeded();
		const { result } = renderHook(() => useUpdateExpenseRecurrenceMutation(), {
			wrapper: wrapperFor(queryClient),
		});
		await result.current.mutateAsync({
			id: EXPENSE,
			amount: "120.00",
			category: "repairs",
			unit_id: null,
			vendor_name: "",
			description: "",
			end_date: "",
		});
		expect(invalidatedAfterWrite(queryClient)).toEqual({
			stale: [],
			unrelated: false,
		});
	});

	it("stopping a recurring expense", async () => {
		const queryClient = seeded();
		const { result } = renderHook(() => useStopExpenseRecurrenceMutation(), {
			wrapper: wrapperFor(queryClient),
		});
		await result.current.mutateAsync(EXPENSE);
		expect(invalidatedAfterWrite(queryClient)).toEqual({
			stale: [],
			unrelated: false,
		});
	});
});

/** An expense-backed RPC or fetcher, or a read of the table, named in source. */
const EXPENSE_READ =
	/\b(?:get_expense_summary|get_financial_overview|get_maintenance_analytics|get_property_performance_analytics|calculate_monthly_metrics|fetchEveryPropertyPerformanceRow)\b|from\("expenses"\)/;

/**
 * The modules that read expenses, with where their keys sit in the fan-out:
 * expense-keys' lists (and expense-recurrence-keys' rules, which read
 * `expense_recurrences`, not this table) under `expenseKeys.all` and its tax documents under
 * `financialKeys.all`; financial-keys under `financialKeys.all`;
 * maintenance-keys' Expenses card under `maintenanceQueries.all()`;
 * property-keys' Performance card under `propertyQueries.details()`;
 * property-performance-mappers (read by the report and analytics queries)
 * and report-analytics-keys under `reportKeys.all` and
 * `analyticsQueries.all()`; use-analytics under `analyticsQueries.all()`;
 * use-owner-dashboard-financial under `ownerDashboardKeys.all`.
 * expense-mutation-options is the writer: it reads the table only to return
 * the new row's id.
 */
const EXPENSE_READERS = [
	"src/hooks/api/query-keys/expense-keys.ts",
	"src/hooks/api/query-keys/expense-mutation-options.ts",
	"src/hooks/api/query-keys/financial-keys.ts",
	"src/hooks/api/query-keys/maintenance-keys.ts",
	"src/hooks/api/query-keys/property-keys.ts",
	"src/hooks/api/query-keys/property-performance-mappers.ts",
	"src/hooks/api/query-keys/report-analytics-keys.ts",
	"src/hooks/api/use-analytics.ts",
	"src/hooks/api/use-owner-dashboard-financial.ts",
];

function productionFiles(dir: string): string[] {
	return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
		const path = join(dir, entry.name);
		if (entry.isDirectory()) {
			return entry.name === "__tests__" ? [] : productionFiles(path);
		}
		return /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name)
			? [relative(process.cwd(), path)]
			: [];
	});
}

describe("the expense readers the fan-out covers", () => {
	it("names every module in src/hooks/api that reads expenses", () => {
		const readers = productionFiles(join(process.cwd(), "src/hooks/api"))
			.filter((file) =>
				readFileSync(file, "utf8")
					.split("\n")
					.some((line) => {
						const code = line.trim();
						return (
							!code.startsWith("//") &&
							!code.startsWith("*") &&
							!code.startsWith("/*") &&
							EXPENSE_READ.test(code)
						);
					}),
			)
			.sort();
		expect(readers).toEqual(EXPENSE_READERS);
	});

	it("matches each reader form it is meant to catch", () => {
		for (const line of [
			'supabase.rpc("get_expense_summary", {',
			'.rpc("get_financial_overview")',
			'"get_maintenance_analytics",',
			'"get_property_performance_analytics",',
			'supabase.rpc("calculate_monthly_metrics")',
			"fetchEveryPropertyPerformanceRow({",
			'.from("expenses")',
		]) {
			expect(EXPENSE_READ.test(line), line).toBe(true);
		}
		expect(EXPENSE_READ.test('.from("expense_recurrences")')).toBe(false);
	});
});
