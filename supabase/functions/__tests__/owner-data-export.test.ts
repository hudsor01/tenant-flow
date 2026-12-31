/**
 * The GDPR export's owner tables (66.4-22 review cycle 4): every row of
 * every table, past PostgREST's max_rows. Each table was one
 * `.limit(10000)` read that PostgREST cut at 1000 rows, and a failed read
 * fell back to `[]`, so the file silently lacked rows. The fake reader here
 * answers as PostgREST does for the keyset page the function asks for.
 */
import { describe, expect, it, vi } from "vitest";
import {
	type OwnerExportPageReader,
	readOwnerExportTables,
} from "../_shared/owner-data-export";
import { POSTGREST_MAX_ROWS, readAllPages } from "../_shared/read-all-pages";

/** A uuid-shaped id whose text order is `n`'s order. */
function id(n: number): string {
	return `00000000-0000-4000-8000-${n.toString(16).padStart(12, "0")}`;
}

const TABLES = [
	"properties",
	"units",
	"leases",
	"tenants",
	"maintenance_requests",
	"documents",
	"expenses",
	"expense_recurrences",
	"tenant_communications",
	"property_key_dates",
] as const;

/** A reader over in-memory tables: ids after the cursor, by id, `limit` at most. */
function fakeTables(sizes: Partial<Record<(typeof TABLES)[number], number>>) {
	const readPage = vi.fn<OwnerExportPageReader>(
		async ({ table, afterId, limit }) => {
			const rows = Array.from({ length: sizes[table] ?? 0 }, (_, i) => ({
				id: id(i),
				table,
			}));
			return {
				data: rows
					.filter((row) => afterId === null || row.id > afterId)
					.slice(0, limit),
				error: null,
			};
		},
	);
	return readPage;
}

describe("readOwnerExportTables", () => {
	it("reads every table past max_rows, each from the last id read", async () => {
		const readPage = fakeTables({ expenses: 2500, properties: 3 });

		const tables = await readOwnerExportTables(readAllPages, readPage);

		expect(Object.keys(tables)).toEqual([...TABLES]);
		expect(tables.expenses).toHaveLength(2500);
		expect(new Set(tables.expenses.map((row) => row.id)).size).toBe(2500);
		expect(tables.properties).toHaveLength(3);
		expect(tables.units).toEqual([]);
		const expensePages = readPage.mock.calls
			.map(([page]) => page)
			.filter((page) => page.table === "expenses");
		expect(expensePages.map((page) => page.afterId)).toEqual([
			null,
			id(999),
			id(1999),
		]);
		expect(new Set(expensePages.map((page) => page.limit))).toEqual(
			new Set([POSTGREST_MAX_ROWS]),
		);
	});

	it("exports each table's columns, id first", async () => {
		const readPage = fakeTables({});
		await readOwnerExportTables(readAllPages, readPage);
		const columns = new Map(
			readPage.mock.calls.map(([page]) => [page.table, page.columns]),
		);
		expect([...columns.keys()].sort()).toEqual([...TABLES].sort());
		for (const value of columns.values()) {
			expect(value.startsWith("id, ")).toBe(true);
		}
		expect(columns.get("expenses")).toContain("recurrence_id");
		expect(columns.get("expenses")).toContain("split_id");
		expect(columns.get("expense_recurrences")).toContain("next_due_date");
	});

	it("fails the export when a page fails, never a file without the table", async () => {
		const failure = { code: "57014", message: "canceling statement" };
		const readPage = vi.fn<OwnerExportPageReader>(async ({ table }) =>
			table === "leases"
				? { data: null, error: failure }
				: { data: [], error: null },
		);
		await expect(readOwnerExportTables(readAllPages, readPage)).rejects.toBe(failure);
	});

	it("fails on a row without a string id", async () => {
		const readPage = vi.fn<OwnerExportPageReader>(async ({ table }) => ({
			data: table === "documents" ? [{ id: 7 }] : [],
			error: null,
		}));
		await expect(readOwnerExportTables(readAllPages, readPage)).rejects.toMatchObject({
			message: "owner data export: a documents row has no string id",
		});
	});
});
