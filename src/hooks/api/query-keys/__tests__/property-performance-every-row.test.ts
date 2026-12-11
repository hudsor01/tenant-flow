/**
 * The callers that show a total or a whole list read every property row of
 * get_property_performance_analytics (66.2-39, part M).
 *
 * p_limit NULL meant 100 rows, and PostgREST returns at most max-rows (1000)
 * of a set a request, so an owner's year-end table, property export and
 * analytics page dropped the rest of their properties and their rent
 * received. 20261110123116 lists every property; these callers page through
 * them in keyset pages on property_id until a page comes back short, then
 * sort by name and id (66.4-22 review cycle 4: offset pages over the name
 * order repeated or skipped a renamed property). The function pages itself
 * (20261208125834): each page asks for p_keyset and p_limit, and each later
 * one for p_after_property_id.
 */
import { QueryClient } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { state } = vi.hoisted(() => ({
	state: {
		rows: [] as Record<string, unknown>[],
		pages: [] as Array<{ after: string | null; limit: unknown }>,
		other: {} as Record<string, unknown>,
		/** Runs after each page is read: a write landing between two reads. */
		between: null as null | ((page: number) => void),
	},
}));

/**
 * `supabase.rpc` over a server that caps a request at 1000 rows: without
 * p_keyset the property call returns what the body before returned (100
 * rows); with it, that keyset page (the rows after p_after_property_id, by
 * property_id, at most p_limit). Other RPCs answer from `state.other`.
 */
vi.mock("#lib/supabase/client", async () => {
	const { deletedPropertiesFrom } = await import(
		"#test/mocks/deleted-properties"
	);
	return {
		createClient: () => ({
			from: deletedPropertiesFrom(),
			rpc: (name: string, args: Record<string, unknown>) => {
				if (name !== "get_property_performance_analytics") {
					return Promise.resolve({
						data: state.other[name] ?? null,
						error: null,
					});
				}
				if (args["p_keyset"] !== true) {
					return Promise.resolve({
						data: state.rows.slice(0, 100),
						error: null,
					});
				}
				const cursor = args["p_after_property_id"];
				const after = typeof cursor === "string" ? cursor : null;
				const limit = args["p_limit"];
				state.pages.push({ after, limit });
				return Promise.resolve({
					data: state.rows
						.filter(
							(row) => after === null || String(row["property_id"]) > after,
						)
						.sort((a, b) =>
							String(a["property_id"]) < String(b["property_id"]) ? -1 : 1,
						)
						.slice(0, Math.min(Number(limit ?? 1000), 1000))
						// A copy per answer, as a response is.
						.map((row) => ({ ...row })),
					error: null,
				}).then((answer) => {
					state.between?.(state.pages.length);
					return answer;
				});
			},
		}),
	};
});
vi.mock("#lib/supabase/get-cached-user", () => ({
	getCachedUser: async () => ({ id: "owner-1" }),
}));

import { reportAnalyticsQueries } from "../report-analytics-keys";

const WINDOW = "2025-01-01/2025-12-31";

function portfolio(count: number) {
	return Array.from({ length: count }, (_, at) => ({
		property_id: `p${String(at).padStart(4, "0")}`,
		property_name: `Lot ${String(at).padStart(4, "0")}`,
		occupancy_rate: 0,
		total_revenue: 10,
		total_expenses: 0,
		net_income: 10,
		timeframe: WINDOW,
	}));
}

describe("the year-end report's By Property table", () => {
	beforeEach(() => {
		state.rows = portfolio(1005);
		state.pages = [];
		state.between = null;
		state.other = {
			get_billing_insights: { collectedTotal: 10050 },
			get_expense_summary: { total_amount: 0, categories: [] },
		};
	});

	it("holds every property past one page, in keyset pages so none is read twice, by name", async () => {
		const result = await new QueryClient().query(
			reportAnalyticsQueries.yearEnd(2025, "2026-12-01"),
		);
		if (result.status !== "ready") throw new Error("unavailable");
		expect(result.summary.byProperty).toHaveLength(1005);
		expect(result.summary.byProperty.at(-1)?.propertyName).toBe("Lot 1004");
		expect(state.pages).toEqual([
			{ after: null, limit: 1000 },
			{ after: "p0999", limit: 1000 },
		]);
	});

	// 66.4-22 review cycle 4: an offset page over the name order moved a
	// property renamed between two reads across the page boundary, so it was
	// read twice or not at all. Keyset pages on property_id read each once.
	it("reads a property renamed between two pages exactly once", async () => {
		state.between = (page) => {
			if (page !== 1) return;
			// Lot 0000 (read on the first page) now sorts last, and Lot 1004
			// (not read yet) now sorts first.
			const first = state.rows.find((r) => r["property_id"] === "p0000");
			const last = state.rows.find((r) => r["property_id"] === "p1004");
			if (first) first["property_name"] = "Zinnia Court";
			if (last) last["property_name"] = "Aspen Row";
		};
		const result = await new QueryClient().query(
			reportAnalyticsQueries.yearEnd(2025, "2026-12-01"),
		);
		if (result.status !== "ready") throw new Error("unavailable");
		const names = result.summary.byProperty.map((p) => p.propertyName);
		expect(names).toHaveLength(1005);
		expect(new Set(names).size).toBe(1005);
		expect(names[0]).toBe("Aspen Row");
		expect(names).toContain("Lot 0000");
	});

	it("reads one page when the owner has fewer properties than a page", async () => {
		state.rows = portfolio(3);
		const result = await new QueryClient().query(
			reportAnalyticsQueries.yearEnd(2025, "2026-12-01"),
		);
		if (result.status !== "ready") throw new Error("unavailable");
		expect(result.summary.byProperty).toHaveLength(3);
		expect(state.pages).toHaveLength(1);
	});
});

describe("the property portfolio export", () => {
	beforeEach(() => {
		state.rows = portfolio(1005);
		state.pages = [];
	});

	it("lists every property past one page", async () => {
		const report = await new QueryClient().query(
			reportAnalyticsQueries.properties(
				"2025-01-01",
				"2025-12-31",
				"2026-12-01",
			),
		);
		expect(report.byProperty).toHaveLength(1005);
		expect(report.summary.totalProperties).toBe(1005);
	});
});
