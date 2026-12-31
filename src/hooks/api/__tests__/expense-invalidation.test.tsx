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
 * must leave every one invalidated and each query beside them that reads no
 * expense (NOT_EXPENSE_FED: a request's detail, photos and status history, a
 * property's detail, the reports and pages that read none) as it was. `EXPENSE_READERS` pins the modules in src/hooks/api
 * that call an expense-backed RPC or fetcher or read the expenses table, so a
 * new reader fails here until its keys join `expenseFanout` and this list.
 */

import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { createElement } from "react";
import { toast } from "sonner";
import { describe, expect, it, vi } from "vitest";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

vi.mock("../query-keys/expense-recurrence-keys", () => ({
	expenseRecurrenceMutations: {
		create: () => ({ mutationFn: async () => "rule-1" }),
		update: () => ({ mutationFn: async () => undefined }),
		stop: () => ({ mutationFn: async () => undefined }),
	},
}));

const { UNIT_ID, REQUEST_ID } = vi.hoisted(() => ({
	UNIT_ID: "00000000-0000-4000-8000-0000000000d1",
	REQUEST_ID: "00000000-0000-4000-8000-0000000000b1",
}));

// A unit write's own factory, with no-op writes (move, renumber, delete).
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
			delete: () => ({
				mutationKey: ["units", "delete"],
				mutationFn: async () => undefined,
			}),
		},
	};
});

// A maintenance write's own factory, with no-op writes (a unit move, a
// status change, the hard delete).
vi.mock("../query-keys/maintenance-keys", async (importOriginal) => {
	const actual =
		await importOriginal<typeof import("../query-keys/maintenance-keys")>();
	return {
		...actual,
		maintenanceMutations: {
			...actual.maintenanceMutations,
			update: () => ({
				mutationKey: ["maintenance", "update"],
				mutationFn: async () => ({ id: REQUEST_ID }),
			}),
			delete: () => ({
				mutationKey: ["maintenance", "delete"],
				mutationFn: async () => undefined,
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
}));

import { DEFAULT_MAINTENANCE_REQUEST } from "#test/utils/test-data";
import type { Unit } from "#types/core";
import { blogQueries } from "../query-keys/blog-keys";
import { documentQueries } from "../query-keys/document-keys";
import {
	expenseKeys,
	expenseQueries,
	financialTaxQueries,
} from "../query-keys/expense-keys";
import { financialQueries } from "../query-keys/financial-keys";
import { maintenanceQueries } from "../query-keys/maintenance-keys";
import type { MaintenanceDetailRow } from "../query-keys/maintenance-mappers";
import { ownerDashboardKeys } from "../query-keys/owner-dashboard-keys";
import { propertyQueries } from "../query-keys/property-keys";
import { reportAnalyticsQueries } from "../query-keys/report-analytics-keys";
import { reportKeys } from "../query-keys/report-keys";
import { scheduleEQueries } from "../query-keys/schedule-e-keys";
import { unitQueries } from "../query-keys/unit-keys";
import { analyticsQueries } from "../use-analytics";
import {
	useCreateExpenseMutation,
	useCreateExpenseRecurrenceMutation,
	useDeleteExpenseMutation,
	useStopExpenseRecurrenceMutation,
	useUpdateExpenseMutation,
	useUpdateExpenseRecurrenceMutation,
} from "../use-expense-mutations";
import {
	useDeleteMaintenanceRequest,
	useMaintenanceRequestUpdateMutation,
	useMaintenanceVendorMutation,
} from "../use-maintenance";
import { useDeleteUnitMutation, useUpdateUnitMutation } from "../use-unit";

const TODAY = "2026-12-01";
const REQUEST = REQUEST_ID;
const OTHER_REQUEST = "00000000-0000-4000-8000-0000000000a9";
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
	["maintenance expenses", maintenanceQueries.expenses(REQUEST).queryKey],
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
	["schedule e", scheduleEQueries.summary(2025, TODAY).queryKey],
	["analytics financial", analyticsQueries.financialPageData(TODAY).queryKey],
	[
		"analytics maintenance",
		analyticsQueries.maintenancePageData(TODAY).queryKey,
	],
	["lease profitability", analyticsQueries.leaseProfitability(TODAY).queryKey],
	["analytics overview", analyticsQueries.overviewPageData(TODAY).queryKey],
	[
		"property performance page",
		analyticsQueries.propertyPerformancePageData(TODAY).queryKey,
	],
	[
		"dashboard chart",
		ownerDashboardKeys.financial.chartData(2026, "6m", 6, TODAY),
	],
	// Read no expense, but every domain mutation refreshes the dashboard
	// root (CLAUDE.md, Data layer: `ownerDashboardKeys.all`).
	["dashboard page data", ownerDashboardKeys.analytics.pageData(TODAY)],
	["collection rate", ownerDashboardKeys.financial.collectionRate(TODAY)],
	[
		"property Performance card",
		propertyQueries.performance(PROPERTY, TODAY).queryKey,
	],
];

/**
 * Queries beside the expense readers that read no expense (66.4-22 review
 * cycle 5): an expense write must leave each one as it was, so the fan-out
 * refetches no request detail, photo or status history, no property detail
 * and no report or page that reads no expense.
 */
const NOT_EXPENSE_FED: ReadonlyArray<readonly [string, readonly unknown[]]> = [
	["maintenance list", maintenanceQueries.list().queryKey],
	["maintenance detail", maintenanceQueries.detail(REQUEST).queryKey],
	["maintenance stats", maintenanceQueries.stats().queryKey],
	["maintenance photos", maintenanceQueries.photos(REQUEST).queryKey],
	[
		"maintenance status history",
		maintenanceQueries.statusHistory(REQUEST).queryKey,
	],
	["property detail", propertyQueries.detail(PROPERTY).queryKey],
	["property name", propertyQueries.nameById(PROPERTY).queryKey],
	["report revenue", reportKeys.revenue(12, TODAY)],
	["report occupancy", reportAnalyticsQueries.occupancyMetrics(TODAY).queryKey],
	[
		"report tenants",
		reportAnalyticsQueries.tenants(PERIOD.start_date, PERIOD.end_date, TODAY)
			.queryKey,
	],
	["analytics occupancy", analyticsQueries.occupancyPageData(TODAY).queryKey],
	["payment summary", analyticsQueries.ownerPaymentSummary().queryKey],
	["blog review queue", blogQueries.reviewQueue().queryKey],
];

function seeded(): QueryClient {
	const queryClient = new QueryClient({
		defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
	});
	for (const [, key] of [...EXPENSE_FED, ...NOT_EXPENSE_FED]) {
		queryClient.setQueryData(key, { seeded: 1 });
	}
	return queryClient;
}

function wrapperFor(queryClient: QueryClient) {
	return ({ children }: { children: ReactNode }) =>
		createElement(QueryClientProvider, { client: queryClient }, children);
}

/**
 * The expense readers a write left stale and the queries that read no
 * expense it invalidated, by name.
 */
function invalidatedAfterWrite(queryClient: QueryClient) {
	return {
		stale: EXPENSE_FED.filter(
			([, key]) => !queryClient.getQueryState(key)?.isInvalidated,
		).map(([name]) => name),
		unrelated: NOT_EXPENSE_FED.filter(
			([, key]) => queryClient.getQueryState(key)?.isInvalidated,
		).map(([name]) => name),
	};
}

describe("an expense write invalidates every expense-fed query", () => {
	it("seeds a distinct key for every reader (the check is not vacuous)", () => {
		const all = [...EXPENSE_FED, ...NOT_EXPENSE_FED];
		const keys = all.map(([, key]) => JSON.stringify(key));
		expect(new Set(keys).size).toBe(all.length);
		const queryClient = seeded();
		expect(invalidatedAfterWrite(queryClient)).toEqual({
			stale: EXPENSE_FED.map(([name]) => name),
			unrelated: [],
		});
		for (const [, key] of NOT_EXPENSE_FED) {
			queryClient.invalidateQueries({ queryKey: key });
		}
		expect(invalidatedAfterWrite(queryClient).unrelated).toEqual(
			NOT_EXPENSE_FED.map(([name]) => name),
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
			unrelated: [],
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
			unrelated: [],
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
			unrelated: [],
		});
	});
});

/** The expense-fed queries a write left invalidated, by name. */
function invalidatedNames(queryClient: QueryClient): string[] {
	return EXPENSE_FED.filter(
		([, key]) => queryClient.getQueryState(key)?.isInvalidated,
	).map(([name]) => name);
}

/** The lists under `expenseKeys.all`: rows that show a unit's number. */
const EXPENSE_LISTS = [
	"expense list",
	"filtered expense list",
	"recurring expenses",
] as const;

/**
 * The dashboard queries every domain mutation refreshes through
 * `ownerDashboardKeys.all`, in EXPENSE_FED order.
 */
const DASHBOARD_ROOT = [
	"dashboard chart",
	"dashboard page data",
	"collection rate",
] as const;

/** Every expense-fed query in EXPENSE_FED order, for the subset checks. */
function inFedOrder(names: readonly string[]): string[] {
	return EXPENSE_FED.map(([name]) => name).filter((name) =>
		names.includes(name),
	);
}

const UNIT_FIELDS = { bedrooms: 2, rent_amount: 1500 };

// 66.4-22: a unit write refreshes the expense readers by what it sends (a
// sent column counts as a change; only the database knows the old value).
// Moving a unit to another property moves its expenses and recurring
// expenses (`trg_unit_property_to_expenses`), so every reader refreshes; a
// unit number shows in the expense and recurring rows; a soft delete stops
// the unit's rules (`trg_unit_delete_stops_expense_recurrences`, M6).
// Anything else changes no expense, so the fan-out stays out (review cycle 2,
// finding 5).
describe("a unit write invalidates the expense readers it changes", () => {
	it("moving a unit refreshes every expense-fed query", async () => {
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
			unrelated: ["maintenance list", "maintenance detail"],
		});
	});

	it("renumbering a unit refreshes the expense and recurring lists only", async () => {
		const queryClient = seeded();
		const { result } = renderHook(() => useUpdateUnitMutation(), {
			wrapper: wrapperFor(queryClient),
		});
		await result.current.mutateAsync({
			id: UNIT_ID,
			data: { ...UNIT_FIELDS, unit_number: "4C" },
		});
		expect(invalidatedNames(queryClient)).toEqual(
			inFedOrder([...EXPENSE_LISTS, ...DASHBOARD_ROOT]),
		);
	});

	it("an edit that neither moves nor renumbers leaves the expense readers alone", async () => {
		const queryClient = seeded();
		const { result } = renderHook(() => useUpdateUnitMutation(), {
			wrapper: wrapperFor(queryClient),
		});
		await result.current.mutateAsync({ id: UNIT_ID, data: UNIT_FIELDS });
		expect(invalidatedNames(queryClient)).toEqual([...DASHBOARD_ROOT]);
	});

	// Review cycle 8: the unit form sends its whole payload, and a cached unit
	// can be stale (another tab, the persisted cache): moved to another
	// property elsewhere, an unrelated edit that re-sends the cached property
	// moves the unit and its expenses back, so a sent property or number
	// counts as a change even when it equals the cached unit.
	describe("the unit form's whole payload, counted by what it sends", () => {
		const OLD_PROPERTY = "00000000-0000-4000-8000-0000000000c9";
		const CACHED: Unit = {
			id: UNIT_ID,
			owner_user_id: "00000000-0000-4000-8000-0000000000aa",
			property_id: OLD_PROPERTY,
			unit_number: "4B",
			bedrooms: 2,
			bathrooms: 1,
			square_feet: null,
			rent_amount: 1500,
			rent_currency: "USD",
			rent_period: "monthly",
			status: "available",
			created_at: "2026-01-01T00:00:00Z",
			updated_at: "2026-01-01T00:00:00Z",
		};
		const PAYLOAD = {
			...UNIT_FIELDS,
			property_id: OLD_PROPERTY,
			unit_number: "4B",
		};

		async function updateCached(
			data: Partial<typeof PAYLOAD>,
		): Promise<QueryClient> {
			const queryClient = seeded();
			queryClient.setQueryData(unitQueries.detail(UNIT_ID).queryKey, CACHED);
			const { result } = renderHook(() => useUpdateUnitMutation(), {
				wrapper: wrapperFor(queryClient),
			});
			await result.current.mutateAsync({ id: UNIT_ID, data });
			return queryClient;
		}

		it("a property equal to the cached unit's still refreshes every expense-fed query", async () => {
			const queryClient = await updateCached(PAYLOAD);
			expect(invalidatedAfterWrite(queryClient)).toEqual({
				stale: [],
				unrelated: ["maintenance list", "maintenance detail"],
			});
		});

		it("a number equal to the cached unit's still refreshes the expense and recurring lists", async () => {
			const queryClient = await updateCached({
				...UNIT_FIELDS,
				unit_number: "4B",
			});
			expect(invalidatedNames(queryClient)).toEqual(
				inFedOrder([...EXPENSE_LISTS, ...DASHBOARD_ROOT]),
			);
		});

		it("a new number refreshes the expense and recurring lists only", async () => {
			const queryClient = await updateCached({
				...UNIT_FIELDS,
				unit_number: "4C",
			});
			expect(invalidatedNames(queryClient)).toEqual(
				inFedOrder([...EXPENSE_LISTS, ...DASHBOARD_ROOT]),
			);
			// The request rows print the number too (unitLabelReaders).
			expect(invalidatedAfterWrite(queryClient).unrelated).toEqual([
				"maintenance list",
				"maintenance detail",
			]);
		});

		it("a new property refreshes every expense-fed query", async () => {
			const queryClient = await updateCached({
				...PAYLOAD,
				property_id: PROPERTY,
			});
			expect(invalidatedAfterWrite(queryClient)).toEqual({
				stale: [],
				unrelated: ["maintenance list", "maintenance detail"],
			});
		});

		it("a payload with neither leaves the expense readers alone", async () => {
			const queryClient = await updateCached(UNIT_FIELDS);
			expect(invalidatedNames(queryClient)).toEqual([...DASHBOARD_ROOT]);
			expect(invalidatedAfterWrite(queryClient).unrelated).toEqual([]);
		});
	});

	// The analytics financial and overview pages read each month's scheduled
	// rent, which counts no soft-deleted unit's lease (fix list P0-3).
	it("deleting a unit refreshes the recurring list its rules stop in", async () => {
		const queryClient = seeded();
		const { result } = renderHook(() => useDeleteUnitMutation(), {
			wrapper: wrapperFor(queryClient),
		});
		await result.current.mutateAsync(UNIT_ID);
		expect(invalidatedNames(queryClient)).toEqual(
			inFedOrder([
				...EXPENSE_LISTS,
				...DASHBOARD_ROOT,
				"analytics financial",
				"analytics overview",
			]),
		);
	});
});

const REQUEST_FIELDS = { title: "Leaking faucet", priority: "high" as const };

// 66.4-22 review cycle 2: a maintenance request's hard delete cascades to
// its expenses (`expenses_maintenance_request_id_fkey`), and a new unit moves
// them (`trg_maintenance_unit_to_expenses`), so a sent unit counts as a move
// (review cycle 8); a status, schedule or vendor change moves none.
describe("a maintenance write invalidates the expense readers it changes", () => {
	// Review cycle 4: the deleted request's own queries (detail, expenses,
	// status history, photos) are removed, not invalidated, so the fan-out's
	// `maintenanceQueries.expenseCards()` refetches no row that is gone; every
	// other expense-fed query refreshes, another request's Expenses card too.
	it("deleting a request removes its own queries and refreshes every other expense-fed query", async () => {
		const queryClient = seeded();
		const other = maintenanceQueries.expenses(OTHER_REQUEST).queryKey;
		queryClient.setQueryData(other, []);
		const documents = documentQueries.list({
			entityType: "maintenance_request",
			entityId: REQUEST,
		}).queryKey;
		const otherDocuments = documentQueries.list({
			entityType: "maintenance_request",
			entityId: OTHER_REQUEST,
		}).queryKey;
		queryClient.setQueryData(documents, { rows: [], totalCount: 0 });
		queryClient.setQueryData(otherDocuments, { rows: [], totalCount: 0 });
		const { result } = renderHook(() => useDeleteMaintenanceRequest(), {
			wrapper: wrapperFor(queryClient),
		});
		await result.current.mutateAsync(REQUEST);
		// The hook raises the one success toast for the table row and the
		// detail page alike.
		expect(toast.success).toHaveBeenCalledWith("Request deleted");

		const removed = [
			maintenanceQueries.detail(REQUEST).queryKey,
			maintenanceQueries.expenses(REQUEST).queryKey,
			maintenanceQueries.statusHistory(REQUEST).queryKey,
			maintenanceQueries.photos(REQUEST).queryKey,
			// Cycle 28: its Documents card's list too.
			documents,
		];
		for (const key of removed) {
			expect(queryClient.getQueryState(key)).toBeUndefined();
		}
		// Another record's documents still refresh (the delete's triggers).
		expect(queryClient.getQueryState(otherDocuments)?.isInvalidated).toBe(true);
		expect(invalidatedAfterWrite(queryClient)).toEqual({
			stale: ["maintenance expenses"],
			unrelated: ["maintenance list", "maintenance stats"],
		});
		expect(queryClient.getQueryState(other)?.isInvalidated).toBe(true);
	});

	it("moving a request to another unit refreshes every expense-fed query", async () => {
		const queryClient = seeded();
		const { result } = renderHook(() => useMaintenanceRequestUpdateMutation(), {
			wrapper: wrapperFor(queryClient),
		});
		await result.current.mutateAsync({
			id: REQUEST,
			data: { ...REQUEST_FIELDS, unit_id: UNIT_ID },
		});
		expect(invalidatedAfterWrite(queryClient)).toEqual({
			stale: [],
			unrelated: [
				"maintenance list",
				"maintenance stats",
				"maintenance status history",
			],
		});
	});

	it.each([
		["an edit that sends no unit", REQUEST_FIELDS],
		["a status change", { status: "in_progress" as const }],
	])("%s leaves the expense readers alone", async (_name, data) => {
		const queryClient = seeded();
		const { result } = renderHook(() => useMaintenanceRequestUpdateMutation(), {
			wrapper: wrapperFor(queryClient),
		});
		await result.current.mutateAsync({ id: REQUEST, data });
		expect(invalidatedNames(queryClient)).toEqual([...DASHBOARD_ROOT]);
	});

	// Review cycle 8: the edit form sends the unit on every save, and a cached
	// request can be stale: moved to U2 in another tab, an unrelated edit that
	// re-sends the cached U1 moves it and its expenses back to U1, so a sent
	// unit counts as a move even when it equals the cached request's.
	describe("the edit form's unit, counted by what it sends", () => {
		const CACHED: MaintenanceDetailRow = {
			...DEFAULT_MAINTENANCE_REQUEST,
			id: REQUEST,
			unit_id: UNIT_ID,
			tenantEmail: null,
			tenantPhone: null,
			vendorTrade: null,
			vendorPhone: null,
			vendorEmail: null,
		};

		async function updateCached(unitId: string): Promise<QueryClient> {
			const queryClient = seeded();
			queryClient.setQueryData(
				maintenanceQueries.detail(REQUEST).queryKey,
				CACHED,
			);
			const { result } = renderHook(
				() => useMaintenanceRequestUpdateMutation(),
				{ wrapper: wrapperFor(queryClient) },
			);
			await result.current.mutateAsync({
				id: REQUEST,
				data: { ...REQUEST_FIELDS, unit_id: unitId },
			});
			return queryClient;
		}

		it("a unit equal to the cached request's still refreshes every expense-fed query", async () => {
			const queryClient = await updateCached(UNIT_ID);
			expect(invalidatedAfterWrite(queryClient)).toEqual({
				stale: [],
				unrelated: [
					"maintenance list",
					"maintenance stats",
					"maintenance status history",
				],
			});
		});

		it("a new unit refreshes every expense-fed query", async () => {
			const queryClient = await updateCached(OTHER_REQUEST);
			expect(invalidatedAfterWrite(queryClient)).toEqual({
				stale: [],
				unrelated: [
					"maintenance list",
					"maintenance stats",
					"maintenance status history",
				],
			});
		});
	});

	it("a vendor assignment leaves the expense readers alone", async () => {
		const queryClient = seeded();
		const { result } = renderHook(() => useMaintenanceVendorMutation(), {
			wrapper: wrapperFor(queryClient),
		});
		await result.current.mutateAsync({
			id: REQUEST,
			data: { vendor_id: null },
		});
		expect(invalidatedNames(queryClient)).toEqual([...DASHBOARD_ROOT]);
	});
});

describe("a recurring expense write invalidates the expense readers it changes", () => {
	it("adding a recurring expense (it adds entries up to the owner's day) refreshes every expense-fed query", async () => {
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
			unrelated: [],
		});
	});

	// 66.4-22 review cycle 7: an edit applies to entries added from then on
	// and a stop adds none, so neither changes an expense: the rules (with
	// their date limits) under expenseKeys.all and the dashboard root only.
	it("editing a recurring expense refreshes the rules and the dashboard root only", async () => {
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
		expect(invalidatedNames(queryClient)).toEqual(
			inFedOrder([...EXPENSE_LISTS, ...DASHBOARD_ROOT]),
		);
		expect(invalidatedAfterWrite(queryClient).unrelated).toEqual([]);
	});

	it("stopping a recurring expense refreshes the rules and the dashboard root only", async () => {
		const queryClient = seeded();
		const { result } = renderHook(() => useStopExpenseRecurrenceMutation(), {
			wrapper: wrapperFor(queryClient),
		});
		await result.current.mutateAsync(EXPENSE);
		expect(invalidatedNames(queryClient)).toEqual(
			inFedOrder([...EXPENSE_LISTS, ...DASHBOARD_ROOT]),
		);
		expect(invalidatedAfterWrite(queryClient).unrelated).toEqual([]);
	});
});

/** An expense-backed RPC or fetcher, or a read of the table, named in source. */
const EXPENSE_READ =
	/\b(?:get_expense_recurrence_bounds|get_expense_summary|get_financial_overview|get_maintenance_analytics|get_property_performance_analytics|calculate_monthly_metrics|fetchEveryPropertyPerformanceRow)\b|from\("expenses"\)/;

/**
 * The modules that read expenses, with where their keys sit in the fan-out:
 * expense-keys' lists and expense-recurrence-keys' rules and a rule's
 * date limits (get_expense_recurrence_bounds) under `expenseKeys.all` and its tax documents under
 * `financialKeys.all`; financial-keys under `financialKeys.all`;
 * maintenance-keys' Expenses card under `maintenanceQueries.expenseCards()`;
 * property-keys' Performance card under `propertyQueries.performances()`;
 * property-performance-mappers (read by the report and analytics queries)
 * and report-analytics-keys (with schedule-e-keys) under the financial, property, maintenance and
 * year-end report prefixes (`reportKeys.financialReports()` …) and the
 * analytics page prefixes; use-analytics under `analyticsQueries.financial()`,
 * `lease()`, `maintenance()`, `overview()` and `propertyPerformance()`;
 * use-owner-dashboard-financial under `ownerDashboardKeys.all`.
 * expense-mutation-options is the writer: it reads the table only to return
 * the new row's id.
 */
const EXPENSE_READERS = [
	"src/hooks/api/query-keys/expense-keys.ts",
	"src/hooks/api/query-keys/expense-mutation-options.ts",
	"src/hooks/api/query-keys/expense-recurrence-keys.ts",
	"src/hooks/api/query-keys/financial-keys.ts",
	"src/hooks/api/query-keys/maintenance-keys.ts",
	"src/hooks/api/query-keys/property-keys.ts",
	"src/hooks/api/query-keys/property-performance-mappers.ts",
	"src/hooks/api/query-keys/report-analytics-keys.ts",
	"src/hooks/api/query-keys/schedule-e-keys.ts",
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

/**
 * 66.4-22 review cycle 2: every client write whose database effect can
 * change `expenses` or `expense_recurrences`, directly or through a trigger
 * or a cascade, refreshes the expense readers it changes. The scan below
 * finds each write to a table whose write can reach them (the two tables;
 * maintenance_requests, whose delete cascades and whose unit change moves
 * expenses; units, whose property change moves them and whose soft delete
 * stops rules; properties, whose soft delete stops rules and whose name the
 * rows show; a users delete, which would cascade), each write RPC (any
 * `.rpc()` that is not a get_/search_/calculate_ read), and each use of a
 * write factory of those tables outside its defining file. A new path fails
 * here until it is classified, and a path with an effect until its hook has
 * a behaviour test above.
 */
const WRITE_TO_EXPENSE_PARENT =
	/\.from\("(expenses|expense_recurrences|maintenance_requests|units|properties|users)"\)\s*\.(insert|update|upsert|delete)\(/g;
const WRITE_RPC = /\.rpc\(\s*"([a-z_0-9]+)"/g;
const READ_RPC = /^(get_|search_|calculate_)/;
const WRITE_FACTORY_USE =
	/\b(expenseMutations|expenseRecurrenceMutations|maintenanceMutations|unitMutations|propertyMutations)\.(\w+)\(/g;

/** Each write path, with what it does to expenses and what it refreshes. */
const EXPENSE_WRITE_PATHS: ReadonlyArray<readonly [string, string]> = [
	[
		"src/components/leases/bulk-import-config.ts rpc bulk_import_create_lease",
		"none: writes leases, tenants and lease_tenants",
	],
	[
		"src/hooks/api/query-keys/bank-deposit-keys.ts rpc forget_bank_payer",
		"none: only stops a suggestion; no payment or expense changes (phase 76)",
	],
	[
		"src/hooks/api/query-keys/bank-deposit-keys.ts rpc match_bank_deposit",
		"none: a deposit is matched to rent payments",
	],
	[
		"src/hooks/api/query-keys/bank-deposit-keys.ts rpc undo_bank_match",
		"soft-deletes the expense a withdrawal's match recorded: useUndoWithdrawalMutation, expenseFanout (bank-withdrawals.test.tsx); a deposit's reverses rent payments",
	],
	[
		"src/hooks/api/query-keys/bank-import-keys.ts rpc import_bank_transactions",
		"none: a bank row is not an expense until it is matched (66.7 plan 04)",
	],
	[
		"src/hooks/api/query-keys/bank-withdrawal-keys.ts rpc match_bank_withdrawal",
		"adds an expense or links one: useMatchWithdrawalMutation, expenseFanout (bank-withdrawals.test.tsx)",
	],
	[
		"src/hooks/api/query-keys/deposit-keys.ts rpc record_deposit_deduction",
		"none: a security deposit is not an expense",
	],
	[
		"src/hooks/api/query-keys/deposit-keys.ts rpc record_deposit_received",
		"none: a security deposit is not an expense",
	],
	[
		"src/hooks/api/query-keys/deposit-keys.ts rpc record_deposit_returned",
		"none: a security deposit is not an expense",
	],
	[
		"src/hooks/api/query-keys/deposit-keys.ts rpc reverse_deposit_entry",
		"none: a security deposit is not an expense",
	],
	[
		"src/hooks/api/query-keys/deposit-keys.ts rpc set_deposit_moved_out",
		"none: a security deposit is not an expense",
	],
	[
		"src/hooks/api/query-keys/unit-turnover-keys.ts maintenance_requests.insert",
		"none: a new request has no expenses",
	],
	[
		"src/hooks/api/query-keys/unit-turnover-keys.ts rpc finish_unit_turnover",
		"none: a unit's status",
	],
	[
		"src/hooks/api/query-keys/unit-turnover-keys.ts rpc start_unit_turnover",
		"none: a unit's status",
	],
	[
		"src/hooks/api/query-keys/property-key-date-keys.ts rpc complete_property_key_date",
		"none: a property's key date",
	],
	[
		"src/hooks/api/query-keys/onboarding-mutation-options.ts rpc bulk_import_create_lease",
		"none: writes leases and lease_tenants",
	],
	[
		"src/hooks/api/query-keys/portfolio-import-keys.ts rpc import_portfolio",
		"none: writes properties, units, tenants, leases and their ledgers",
	],
	[
		"src/components/legal/legal-acceptance-claim.tsx rpc claim_legal_acceptance",
		"none: saves the accepted Terms and Privacy Policy versions",
	],
	[
		"src/components/maintenance/detail/photos-card.tsx maintenanceMutations.deletePhoto",
		"none: a request photo",
	],
	[
		"src/components/maintenance/detail/photos-card.tsx maintenanceMutations.uploadPhoto",
		"none: a request photo",
	],
	[
		"src/components/maintenance/kanban/maintenance-kanban.client.tsx maintenance_requests.update",
		"none: status only; the unit trigger needs a unit change",
	],
	[
		"src/components/properties/bulk-import-config.ts properties.insert",
		"none: a new property has no expenses",
	],
	[
		"src/components/settings/account-data-section.tsx rpc cancel_account_deletion",
		"none: clears deletion_requested_at",
	],
	[
		"src/components/settings/account-deletion.ts rpc request_account_deletion",
		"none: stamps deletion_requested_at; anonymization runs nightly and keeps expenses",
	],
	[
		"src/components/settings/gdpr-data-actions.tsx rpc cancel_account_deletion",
		"none: clears deletion_requested_at",
	],
	[
		"src/components/units/bulk-import-config.ts units.insert",
		"none: a new unit has no expenses",
	],
	[
		"src/hooks/api/query-keys/admin-campaign-keys.ts rpc import_ad_spend",
		"none: what TenantFlow's own ads cost, not an owner's expense",
	],
	[
		"src/hooks/api/query-keys/application-keys.ts rpc record_application_conversion",
		"none: rental applications",
	],
	[
		"src/hooks/api/query-keys/application-keys.ts rpc set_application_notes",
		"none: rental applications",
	],
	[
		"src/hooks/api/query-keys/application-keys.ts rpc set_application_status",
		"none: rental applications",
	],
	[
		"src/hooks/api/query-keys/application-link-keys.ts rpc create_application_link",
		"none: application links",
	],
	[
		"src/hooks/api/query-keys/application-link-keys.ts rpc revoke_application_link",
		"none: application links",
	],
	[
		"src/hooks/api/query-keys/document-category-keys.ts rpc reassign_document_category",
		"none: documents and categories; no expense reader reads receipts",
	],
	[
		"src/hooks/api/query-keys/document-category-keys.ts rpc reorder_document_categories",
		"none: category order",
	],
	[
		"src/hooks/api/query-keys/expense-mutation-options.ts expenses.insert",
		"fan-out: useCreateExpenseMutation",
	],
	[
		"src/hooks/api/query-keys/expense-mutation-options.ts expenses.insert",
		"fan-out: useCreateExpenseSplitMutation (one receipt's parts)",
	],
	[
		"src/hooks/api/query-keys/expense-mutation-options.ts expenses.update",
		"fan-out: useUpdateExpenseMutation",
	],
	[
		"src/hooks/api/query-keys/expense-mutation-options.ts expenses.update",
		"fan-out: useDeleteExpenseMutation (soft delete)",
	],
	[
		"src/hooks/api/query-keys/expense-recurrence-keys.ts expense_recurrences.update",
		"expenseKeys.all and the dashboard root: useUpdateExpenseRecurrenceMutation (an edit changes no expense)",
	],
	[
		"src/hooks/api/query-keys/expense-recurrence-keys.ts expense_recurrences.update",
		"expenseKeys.all and the dashboard root: useStopExpenseRecurrenceMutation (a stop adds no entry)",
	],
	[
		"src/hooks/api/query-keys/expense-recurrence-keys.ts rpc create_expense_recurrence",
		"fan-out: useCreateExpenseRecurrenceMutation (adds entries up to today)",
	],
	[
		"src/hooks/api/query-keys/maintenance-keys.ts maintenance_requests.delete",
		"fan-out: useDeleteMaintenanceRequest (expenses cascade); the table row and the detail page use it",
	],
	[
		"src/hooks/api/query-keys/maintenance-keys.ts maintenance_requests.insert",
		"none: a new request has no expenses",
	],
	[
		"src/hooks/api/query-keys/maintenance-keys.ts maintenance_requests.update",
		"fan-out when unit_id changes from the cached request (trg_maintenance_unit_to_expenses): useMaintenanceRequestUpdateMutation, useMaintenanceVendorMutation",
	],
	[
		"src/hooks/api/query-keys/property-keys.ts properties.insert",
		"none: a new property has no expenses",
	],
	[
		"src/hooks/api/query-keys/property-keys.ts properties.update",
		"expenseKeys.all when a name or address changes from the cached property or Inactive is sent: useUpdatePropertyMutation (property-invalidation.test.tsx)",
	],
	[
		"src/hooks/api/query-keys/property-keys.ts properties.update",
		"expenseKeys.all: useDeletePropertyMutation (soft delete stops rules; property-invalidation.test.tsx)",
	],
	[
		"src/hooks/api/query-keys/rent-ledger-mutation-options.ts rpc reverse_charge",
		"none: the rent ledger",
	],
	[
		"src/hooks/api/query-keys/rent-ledger-mutation-options.ts rpc reverse_receipt",
		"none: the rent ledger",
	],
	[
		"src/hooks/api/query-keys/rent-ledger-mutation-options.ts rpc start_lease_ledger",
		"none: the rent ledger",
	],
	[
		"src/hooks/api/query-keys/unit-keys.ts units.insert",
		"none: a new unit has no expenses",
	],
	[
		"src/hooks/api/query-keys/unit-keys.ts units.update",
		"fan-out when property_id changes from the cached unit, expenseKeys.all when unit_number does: useUpdateUnitMutation",
	],
	[
		"src/hooks/api/query-keys/unit-keys.ts units.update",
		"expenseKeys.all: useDeleteUnitMutation (soft delete stops rules)",
	],
	[
		"src/hooks/api/use-expense-mutations.ts expenseMutations.create",
		"the hook",
	],
	[
		"src/hooks/api/use-expense-mutations.ts expenseMutations.createSplit",
		"fan-out: useCreateExpenseSplitMutation",
	],
	[
		"src/hooks/api/use-expense-mutations.ts expenseMutations.softDelete",
		"the hook",
	],
	[
		"src/hooks/api/use-expense-mutations.ts expenseMutations.update",
		"the hook",
	],
	[
		"src/hooks/api/use-expense-mutations.ts expenseRecurrenceMutations.create",
		"the hook",
	],
	[
		"src/hooks/api/use-expense-mutations.ts expenseRecurrenceMutations.stop",
		"the hook",
	],
	[
		"src/hooks/api/use-expense-mutations.ts expenseRecurrenceMutations.update",
		"the hook",
	],
	["src/hooks/api/use-maintenance.ts maintenanceMutations.create", "the hook"],
	["src/hooks/api/use-maintenance.ts maintenanceMutations.delete", "the hook"],
	["src/hooks/api/use-maintenance.ts maintenanceMutations.update", "the hook"],
	["src/hooks/api/use-maintenance.ts maintenanceMutations.update", "the hook"],
	["src/hooks/api/use-maintenance.ts maintenanceMutations.update", "the hook"],
	[
		"src/hooks/api/use-property-mutations.ts propertyMutations.create",
		"the hook",
	],
	[
		"src/hooks/api/use-property-mutations.ts propertyMutations.delete",
		"the hook",
	],
	[
		"src/hooks/api/use-property-mutations.ts propertyMutations.deleteImage",
		"the hook (a property image)",
	],
	[
		"src/hooks/api/use-property-mutations.ts propertyMutations.update",
		"the hook",
	],
	[
		"src/hooks/api/use-sessions.ts rpc revoke_user_session",
		"none: an auth session",
	],
	["src/hooks/api/use-unit.ts unitMutations.create", "the hook"],
	["src/hooks/api/use-unit.ts unitMutations.delete", "the hook"],
	["src/hooks/api/use-unit.ts unitMutations.update", "the hook"],
];

/** Every write path in production src/, one entry per call site, sorted. */
function scanWritePaths(): string[] {
	return productionFiles(join(process.cwd(), "src"))
		.filter((file) => !file.startsWith("src/test/"))
		.flatMap((file) => {
			const text = readFileSync(file, "utf8");
			return [
				...[...text.matchAll(WRITE_TO_EXPENSE_PARENT)]
					.filter(([, table, op]) => table !== "users" || op === "delete")
					.map(([, table, op]) => `${file} ${table}.${op}`),
				...[...text.matchAll(WRITE_RPC)]
					.filter(([, name]) => !READ_RPC.test(name ?? ""))
					.map(([, name]) => `${file} rpc ${name}`),
				...[...text.matchAll(WRITE_FACTORY_USE)].map(
					([, factory, op]) => `${file} ${factory}.${op}`,
				),
			];
		})
		.sort();
}

describe("the write paths that can change expenses", () => {
	it("classifies every write path in src/ (a new one fails until it is)", () => {
		expect(scanWritePaths()).toEqual(
			EXPENSE_WRITE_PATHS.map(([path]) => path).sort(),
		);
	});

	it("matches each write form it is meant to catch, and no read", () => {
		const match = (line: string) =>
			[
				...line.matchAll(WRITE_TO_EXPENSE_PARENT),
				...line.matchAll(WRITE_FACTORY_USE),
			].length > 0 ||
			[...line.matchAll(WRITE_RPC)].some(
				([, name]) => !READ_RPC.test(name ?? ""),
			);
		for (const line of [
			'.from("expenses")\n\t\t\t.insert(',
			'supabase.from("units").update({ status: "inactive" })',
			'.from("maintenance_requests")\n\t.delete()',
			'.from("properties").upsert(',
			'.from("users").delete()',
			'.rpc(\n\t\t"create_expense_recurrence",',
			"...unitMutations.delete(),",
		]) {
			expect(match(line), line).toBe(true);
		}
		for (const line of [
			'.from("expenses").select("id")',
			'.rpc("get_expense_summary", {',
			'.from("vendors").delete()',
		]) {
			expect(match(line), line).toBe(false);
		}
	});

	it("names no maintenance table delete outside the hook's factory", () => {
		const direct = scanWritePaths().filter(
			(path) =>
				path.endsWith(" maintenance_requests.delete") &&
				!path.startsWith("src/hooks/api/query-keys/maintenance-keys.ts "),
		);
		expect(direct).toEqual([]);
	});
});
