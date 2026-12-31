/**
 * A property write refreshes exactly the readers its change reaches (66.4-22
 * review cycle 2, the property case of the invalidation class).
 *
 * A rename or a new address changes every query that prints a property's
 * name or address; a soft delete (`status = 'inactive'`) every query that
 * hides a soft-deleted property, names it "(deleted)", stops its rules or
 * drops it from a count or a property list; any other change (the bulk
 * edit's type) only the property lists and the dashboard. Each key below
 * comes from its own factory, seeded into the cache; the write is a no-op.
 */

import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { createElement } from "react";
import { describe, expect, it, vi } from "vitest";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const { PROPERTY_ID } = vi.hoisted(() => ({
	PROPERTY_ID: "00000000-0000-4000-8000-0000000000c1",
}));

vi.mock("../query-keys/property-keys", async (importOriginal) => {
	const actual =
		await importOriginal<typeof import("../query-keys/property-keys")>();
	return {
		...actual,
		propertyMutations: {
			...actual.propertyMutations,
			update: () => ({
				mutationKey: ["properties", "update"],
				mutationFn: async () => ({ id: PROPERTY_ID }),
			}),
			delete: () => ({
				mutationKey: ["properties", "delete"],
				mutationFn: async () => undefined,
			}),
			create: () => ({
				mutationKey: ["properties", "create"],
				mutationFn: async () => ({ id: PROPERTY_ID }),
			}),
		},
	};
});

import type { Property } from "#types/core";
import { blogQueries } from "../query-keys/blog-keys";
import { expenseKeys, expenseQueries } from "../query-keys/expense-keys";
import { inspectionQueries } from "../query-keys/inspection-keys";
import { leaseQueries } from "../query-keys/lease-keys";
import { maintenanceQueries } from "../query-keys/maintenance-keys";
import { ownerDashboardKeys } from "../query-keys/owner-dashboard-keys";
import { propertyQueries } from "../query-keys/property-keys";
import { reportAnalyticsQueries } from "../query-keys/report-analytics-keys";
import { scheduleEQueries } from "../query-keys/schedule-e-keys";
import { tenantQueries } from "../query-keys/tenant-keys";
import { unitQueries } from "../query-keys/unit-keys";
import { analyticsQueries } from "../use-analytics";
import {
	useCreatePropertyMutation,
	useDeletePropertyMutation,
	useUpdatePropertyMutation,
} from "../use-property-mutations";

const TODAY = "2026-12-05";
const OTHER = "00000000-0000-4000-8000-0000000000c2";
const ID = "00000000-0000-4000-8000-0000000000f1";

/** Each property-fed query, by the factory that owns its key. */
const READERS = {
	propertyList: propertyQueries.list().queryKey,
	propertyPicker: propertyQueries.allProperties().queryKey,
	propertySelectOptions: propertyQueries.selectOptions().queryKey,
	deletedPropertyOptions: propertyQueries.deletedSelectOptions().queryKey,
	propertyName: propertyQueries.nameById(OTHER).queryKey,
	unitList: unitQueries.list().queryKey,
	unitPicker: unitQueries.allUnits().queryKey,
	unitsOfProperty: unitQueries.byProperty(OTHER).queryKey,
	leaseList: leaseQueries.list().queryKey,
	leaseDetail: leaseQueries.detail(ID).queryKey,
	expiringLeases: leaseQueries.expiringEnriched(TODAY).queryKey,
	maintenanceList: maintenanceQueries.list().queryKey,
	maintenanceDetail: maintenanceQueries.detail(ID).queryKey,
	inspectionList: inspectionQueries.list().queryKey,
	tenantList: tenantQueries.list().queryKey,
	tenantWithLease: tenantQueries.withLease(ID).queryKey,
	expenseList: expenseQueries.list().queryKey,
	recurringExpenses: expenseKeys.recurrences(),
	reportProperties: reportAnalyticsQueries.properties(
		"2026-01-01",
		"2026-12-31",
		TODAY,
	).queryKey,
	reportYearEnd: reportAnalyticsQueries.yearEnd(2026, TODAY).queryKey,
	reportScheduleE: scheduleEQueries.summary(2026, TODAY).queryKey,
	reportOccupancy: reportAnalyticsQueries.occupancyMetrics(TODAY).queryKey,
	propertyPerformancePage:
		analyticsQueries.propertyPerformancePageData(TODAY).queryKey,
	leaseProfitability: analyticsQueries.leaseProfitability(TODAY).queryKey,
	financialPage: analyticsQueries.financialPageData(TODAY).queryKey,
	dashboard: ownerDashboardKeys.all,
} as const;

type Reader = keyof typeof READERS;

/** A query no property write can change. */
const UNRELATED = blogQueries.reviewQueue().queryKey;

/** Readers of the name and address (`propertyLabelReaders`). */
const LABEL_READERS: readonly Reader[] = [
	"propertyList",
	"propertyPicker",
	"propertySelectOptions",
	"deletedPropertyOptions",
	"propertyName",
	"unitList",
	"unitPicker",
	"unitsOfProperty",
	"leaseList",
	"leaseDetail",
	"expiringLeases",
	"maintenanceList",
	"maintenanceDetail",
	"inspectionList",
	"tenantList",
	"tenantWithLease",
	"expenseList",
	"recurringExpenses",
	"reportProperties",
	"reportYearEnd",
	"reportScheduleE",
	"reportOccupancy",
	"propertyPerformancePage",
	"leaseProfitability",
	"financialPage",
	"dashboard",
];

/**
 * Readers of the status (`propertyLifecycleReaders`): not the leases,
 * tenants, inspections or another property's name, which print the name but
 * never read the status.
 */
const LIFECYCLE_READERS: readonly Reader[] = [
	"propertyList",
	"propertyPicker",
	"propertySelectOptions",
	"deletedPropertyOptions",
	"unitList",
	"unitPicker",
	"unitsOfProperty",
	"maintenanceList",
	"maintenanceDetail",
	"expenseList",
	"recurringExpenses",
	"reportProperties",
	"reportYearEnd",
	"reportScheduleE",
	"reportOccupancy",
	"propertyPerformancePage",
	"leaseProfitability",
	"financialPage",
	"dashboard",
];

function seeded(): QueryClient {
	const queryClient = new QueryClient({
		defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
	});
	for (const key of Object.values(READERS)) {
		queryClient.setQueryData(key, { seeded: 1 });
	}
	queryClient.setQueryData(UNRELATED, []);
	return queryClient;
}

function wrapperFor(queryClient: QueryClient) {
	return ({ children }: { children: ReactNode }) =>
		createElement(QueryClientProvider, { client: queryClient }, children);
}

/** The readers a write left invalidated, in READERS order. */
function invalidated(queryClient: QueryClient): Reader[] {
	expect(queryClient.getQueryState(UNRELATED)?.isInvalidated).toBe(false);
	return (Object.keys(READERS) as Reader[]).filter(
		(name) => queryClient.getQueryState(READERS[name])?.isInvalidated,
	);
}

function inOrder(names: readonly Reader[]): Reader[] {
	return (Object.keys(READERS) as Reader[]).filter((name) =>
		names.includes(name),
	);
}

async function update(
	data: Record<string, string | number | null>,
	cached?: Property,
): Promise<Reader[]> {
	const queryClient = seeded();
	if (cached) {
		queryClient.setQueryData(
			propertyQueries.detail(PROPERTY_ID).queryKey,
			cached,
		);
	}
	const { result } = renderHook(() => useUpdatePropertyMutation(), {
		wrapper: wrapperFor(queryClient),
	});
	await result.current.mutateAsync({ id: PROPERTY_ID, data });
	return invalidated(queryClient);
}

describe("a property write invalidates the readers its change reaches", () => {
	it("seeds a distinct key for every reader (the check is not vacuous)", () => {
		const keys = Object.values(READERS).map((key) => JSON.stringify(key));
		expect(new Set(keys).size).toBe(keys.length);
		expect(invalidated(seeded())).toEqual([]);
	});

	it("a rename refreshes every reader that prints the name", async () => {
		expect(await update({ name: "Maple Court East" })).toEqual(
			inOrder(LABEL_READERS),
		);
	});

	it.each(["address_line1", "address_line2", "city", "state", "postal_code"])(
		"a new %s refreshes every reader that prints the address",
		async (column) => {
			expect(await update({ [column]: "x" })).toEqual(inOrder(LABEL_READERS));
		},
	);

	it("the bulk edit's Inactive refreshes every reader of the status", async () => {
		expect(await update({ status: "inactive" })).toEqual(
			inOrder(LIFECYCLE_READERS),
		);
	});

	it("a save that sends no name or address refreshes only the lists and the dashboard", async () => {
		expect(
			await update({
				country: "US",
				property_type: "SINGLE_FAMILY",
				acquisition_cost: 250000,
				acquisition_date: null,
			}),
		).toEqual(inOrder(["propertyList", "propertyPicker", "dashboard"]));
	});

	it("the bulk edit's type refreshes only the property lists and the dashboard", async () => {
		expect(await update({ property_type: "condo" })).toEqual(
			inOrder(["propertyList", "propertyPicker", "dashboard"]),
		);
	});

	// 66.4-22 review cycle 8: the edit form sends its whole payload (a stale
	// form never drops the owner's value), and only the database knows the
	// old value: a cached row can be stale (another tab, the persisted cache),
	// so a sent name or address counts as a change whatever the cache holds.
	describe("the edit form's whole payload, counted by what it sends", () => {
		const CACHED: Property = {
			id: PROPERTY_ID,
			owner_user_id: OTHER,
			name: "Maple Court",
			address_line1: "1 Main St",
			address_line2: null,
			city: "Austin",
			state: "TX",
			postal_code: "78701",
			country: "US",
			property_type: "SINGLE_FAMILY",
			status: "active",
			date_sold: null,
			sale_price: null,
			acquisition_cost: null,
			acquisition_date: null,
			created_at: "2026-01-01T00:00:00Z",
			updated_at: "2026-01-01T00:00:00Z",
			search_vector: null,
		};
		const PAYLOAD = {
			name: "Maple Court",
			address_line1: "1 Main St",
			address_line2: null,
			city: "Austin",
			state: "TX",
			postal_code: "78701",
			country: "US",
			property_type: "SINGLE_FAMILY",
			acquisition_cost: 250000,
			acquisition_date: null,
		};

		it("a cached property equal to the payload still refreshes the label readers", async () => {
			expect(await update(PAYLOAD, CACHED)).toEqual(inOrder(LABEL_READERS));
		});

		it.each([
			["name", "Maple Court East"],
			["address_line2", "Suite 2"],
			["city", "Round Rock"],
		])(
			"a new %s refreshes every reader that prints it",
			async (column, value) => {
				expect(await update({ ...PAYLOAD, [column]: value }, CACHED)).toEqual(
					inOrder(LABEL_READERS),
				);
			},
		);

		it("a payload that differs from a newer cached name refreshes the label readers", async () => {
			expect(
				await update(PAYLOAD, { ...CACHED, name: "Maple Court (renamed)" }),
			).toEqual(inOrder(LABEL_READERS));
		});

		it("with no cached property every sent name or address counts as a change", async () => {
			expect(await update(PAYLOAD)).toEqual(inOrder(LABEL_READERS));
		});

		it("a payload with no name or address column refreshes only the lists and the dashboard, whatever the cache holds", async () => {
			const rest = {
				country: PAYLOAD.country,
				property_type: PAYLOAD.property_type,
				acquisition_cost: PAYLOAD.acquisition_cost,
				acquisition_date: PAYLOAD.acquisition_date,
			};
			expect(await update(rest, { ...CACHED, name: "Other" })).toEqual(
				inOrder(["propertyList", "propertyPicker", "dashboard"]),
			);
		});
	});

	// 66.4-22 review cycle 3: the pickers sit outside lists(); without them a
	// new property was missing from the expense dialog and /expenses filter.
	// Cycle 27: not the deleted properties' list, which a new property (never
	// inactive) cannot change.
	it("creating a property refreshes the lists, the active pickers and the dashboard", async () => {
		const queryClient = seeded();
		const { result } = renderHook(() => useCreatePropertyMutation(), {
			wrapper: wrapperFor(queryClient),
		});
		await result.current.mutateAsync({
			name: "New Place",
			address_line1: "1 Main St",
			city: "Austin",
			state: "TX",
			postal_code: "78701",
			country: "US",
			property_type: "SINGLE_FAMILY",
			status: "active",
		});
		expect(invalidated(queryClient)).toEqual(
			inOrder([
				"propertyList",
				"propertyPicker",
				"propertySelectOptions",
				"dashboard",
			]),
		);
	});

	it("deleting a property refreshes every reader of the status", async () => {
		const queryClient = seeded();
		const { result } = renderHook(() => useDeletePropertyMutation(), {
			wrapper: wrapperFor(queryClient),
		});
		await result.current.mutateAsync(PROPERTY_ID);
		expect(invalidated(queryClient)).toEqual(inOrder(LIFECYCLE_READERS));
	});

	// Its Performance card is keyed under performances(), not detail(id), so
	// removing the detail alone left it in the (persisted) cache.
	it("deleting a property drops its Performance card, every day's, and no other", async () => {
		const queryClient = seeded();
		const performance = (id: string, today: string) => [
			...propertyQueries.performances(),
			id,
			today,
		];
		expect(
			propertyQueries.performance(PROPERTY_ID, "2026-12-08").queryKey,
		).toEqual(performance(PROPERTY_ID, "2026-12-08"));
		queryClient.setQueryData(performance(PROPERTY_ID, "2026-12-08"), {});
		queryClient.setQueryData(performance(PROPERTY_ID, "2026-12-07"), {});
		queryClient.setQueryData(performance("other-property", "2026-12-08"), {});
		const { result } = renderHook(() => useDeletePropertyMutation(), {
			wrapper: wrapperFor(queryClient),
		});
		await result.current.mutateAsync(PROPERTY_ID);
		expect(
			queryClient.getQueryState(performance(PROPERTY_ID, "2026-12-08")),
		).toBeUndefined();
		expect(
			queryClient.getQueryState(performance(PROPERTY_ID, "2026-12-07")),
		).toBeUndefined();
		expect(
			queryClient.getQueryData(performance("other-property", "2026-12-08")),
		).toEqual({});
	});

	// 66.4-22 review cycle 14: the bulk edit's Inactive is the same soft
	// delete, sent through the update; its Performance card goes stale too.
	it("the bulk edit's Inactive refreshes its Performance card, every day's, and no other", async () => {
		const queryClient = seeded();
		const performance = (id: string, today: string) =>
			propertyQueries.performance(id, today).queryKey;
		queryClient.setQueryData(performance(PROPERTY_ID, "2026-12-08"), null);
		queryClient.setQueryData(performance(PROPERTY_ID, "2026-12-07"), null);
		queryClient.setQueryData(performance("other-property", "2026-12-08"), null);
		const { result } = renderHook(() => useUpdatePropertyMutation(), {
			wrapper: wrapperFor(queryClient),
		});
		await result.current.mutateAsync({
			id: PROPERTY_ID,
			data: { status: "inactive" },
		});
		const stale = (id: string, today: string) =>
			queryClient.getQueryState(performance(id, today))?.isInvalidated;
		expect(stale(PROPERTY_ID, "2026-12-08")).toBe(true);
		expect(stale(PROPERTY_ID, "2026-12-07")).toBe(true);
		expect(stale("other-property", "2026-12-08")).toBe(false);
	});
});

/**
 * A property's name, address or status, read in source: a `properties(...)`
 * embed, a read of the table, or an RPC or fetcher whose SQL reads
 * `properties` (each checked against its latest migration body).
 */
const PROPERTY_READ =
	/\bproperties\s*\(|from\("properties"\)|\b(?:get_property_performance_analytics|get_financial_overview|get_occupancy_trends_optimized|get_revenue_trends_optimized|get_dashboard_data_v2|get_dashboard_stats|fetchDeletedPropertyIds|fetchEveryPropertyPerformanceRow)\b/;

/**
 * The modules in src/hooks/api that read a property, with the key the
 * property hooks invalidate for each (READERS above seeds one per module):
 * analytics-keys and use-analytics under `analyticsQueries.all()`;
 * report-keys, report-analytics-keys, schedule-e-keys and property-performance-mappers under
 * `reportKeys.all` (and `analyticsQueries.all()`, `propertyQueries`);
 * expense-keys and expense-recurrence-keys under `expenseKeys.all`;
 * inspection-keys, lease-keys, maintenance-keys, tenant-keys, unit-keys and
 * property-keys under their own root; use-owner-dashboard (its
 * get_dashboard_data_v2 query) and use-owner-dashboard-financial under
 * `ownerDashboardKeys.all`.
 * portfolio-import-keys is read afresh each time a file is opened.
 * tenant-mutation-options is a write that returns the row it saved, and
 * use-property-mutations the invalidation itself.
 */
const PROPERTY_READERS = [
	"src/hooks/api/query-keys/analytics-keys.ts",
	"src/hooks/api/query-keys/expense-keys.ts",
	"src/hooks/api/query-keys/expense-recurrence-keys.ts",
	"src/hooks/api/query-keys/inspection-keys.ts",
	"src/hooks/api/query-keys/lease-keys.ts",
	"src/hooks/api/query-keys/maintenance-keys.ts",
	"src/hooks/api/query-keys/portfolio-import-keys.ts",
	"src/hooks/api/query-keys/property-keys.ts",
	"src/hooks/api/query-keys/property-performance-mappers.ts",
	"src/hooks/api/query-keys/report-analytics-keys.ts",
	"src/hooks/api/query-keys/report-keys.ts",
	"src/hooks/api/query-keys/schedule-e-keys.ts",
	"src/hooks/api/query-keys/tenant-keys.ts",
	"src/hooks/api/query-keys/tenant-mutation-options.ts",
	"src/hooks/api/query-keys/unit-keys.ts",
	"src/hooks/api/use-analytics.ts",
	"src/hooks/api/use-owner-dashboard-financial.ts",
	"src/hooks/api/use-owner-dashboard.ts",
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

describe("the property readers the property hooks cover", () => {
	it("names every module in src/hooks/api that reads a property", () => {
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
							PROPERTY_READ.test(code)
						);
					}),
			)
			.sort();
		expect(readers).toEqual(PROPERTY_READERS);
	});

	it("matches each reader form it is meant to catch", () => {
		for (const line of [
			'"id, units(unit_number, properties(name, status))"',
			"unit:units(unit_number, property:properties(name))",
			'.from("properties")',
			'.rpc("get_occupancy_trends_optimized", {',
			"fetchDeletedPropertyIds(user.id),",
		]) {
			expect(PROPERTY_READ.test(line), line).toBe(true);
		}
		expect(PROPERTY_READ.test('.from("property_images")')).toBe(false);
	});
});
