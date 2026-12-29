import type { ColumnDef, FilterFn } from "@tanstack/react-table";
import { act, renderHook } from "@testing-library/react";
import {
	NuqsTestingAdapter,
	type OnUrlUpdateFunction,
} from "nuqs/adapters/testing";
import type { ReactNode } from "react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useClientDataTable } from "#hooks/use-client-data-table";
import { getSortingStateParser } from "#lib/parsers";

// The global unit-setup.ts mocks nuqs so `useQueryState`/`useQueryStates` return
// null and swallow writes (to avoid the Next.js app-router dependency elsewhere).
// This hook's entire contract IS the nuqs round-trip, so we restore the real
// implementation here and drive it through nuqs's own NuqsTestingAdapter.
vi.unmock("nuqs");

interface TestRow {
	id: string;
	n: number;
	address: string;
}

// Faceted (array) filter: keep a row when its stringified value is one of the
// selected option values. The TanStack default filterFn does string `includes`,
// which would not match a numeric cell against a selected string array; an
// explicit fn makes the client-side faceted filter (DT-04) behave like the real
// portfolio status filter.
const inSelectedValues: FilterFn<TestRow> = (row, columnId, filterValue) => {
	if (!Array.isArray(filterValue) || filterValue.length === 0) return true;
	return (filterValue as string[]).includes(String(row.getValue(columnId)));
};

// Plain-string search filter: case-insensitive substring against the address.
// Mirrors the portfolio "property" search column (a single string, NOT faceted),
// so a multi-word query must survive as one string rather than being split.
const addressIncludes: FilterFn<TestRow> = (row, columnId, filterValue) => {
	const query = String(filterValue).toLowerCase();
	return String(row.getValue(columnId)).toLowerCase().includes(query);
};

const columns: ColumnDef<TestRow>[] = [
	{ id: "id", accessorKey: "id" },
	{
		id: "n",
		accessorKey: "n",
		enableSorting: true,
		enableColumnFilter: true,
		filterFn: inSelectedValues,
		meta: { options: [{ label: "Five", value: "5" }] },
	},
	{
		// Plain (non-faceted) search column: no meta.options.
		id: "address",
		accessorKey: "address",
		enableColumnFilter: true,
		filterFn: addressIncludes,
	},
];

function makeRows(count: number): TestRow[] {
	return Array.from({ length: count }, (_, index) => ({
		id: String(index),
		n: index,
		address: `${index} Main St`,
	}));
}

function makeWrapper(options?: {
	searchParams?: string | Record<string, string>;
	onUrlUpdate?: OnUrlUpdateFunction;
}) {
	return function Wrapper({ children }: { children: ReactNode }) {
		return (
			<NuqsTestingAdapter
				hasMemory
				{...(options?.searchParams !== undefined
					? { searchParams: options.searchParams }
					: {})}
				{...(options?.onUrlUpdate ? { onUrlUpdate: options.onUrlUpdate } : {})}
			>
				{children}
			</NuqsTestingAdapter>
		);
	};
}

// The hook as a rendered table uses it: every render builds the row model.
// TanStack computes row models lazily and, when the filtered rows change,
// queues a page-index reset on a microtask. A table that renders its rows runs
// that inside the render (and so inside act()); a bare hook would leave it to
// the first assertion that reads a row model, outside act().
function useRenderedClientDataTable(
	props: Parameters<typeof useClientDataTable<TestRow>>[0],
) {
	const value = useClientDataTable<TestRow>(props);
	value.table.getRowModel();
	return value;
}

// renderHook + flush nuqs's mount effects (the testing adapter resolves
// searchParams/defaults inside a useEffect, so a synchronous render leaves the
// state pending for one cycle).
async function renderClientHook(
	props: Parameters<typeof useClientDataTable<TestRow>>[0],
	wrapperOptions?: Parameters<typeof makeWrapper>[0],
) {
	let result!: ReturnType<
		typeof renderHook<ReturnType<typeof useClientDataTable<TestRow>>, void>
	>["result"];
	await act(async () => {
		result = renderHook(() => useRenderedClientDataTable(props), {
			wrapper: makeWrapper(wrapperOptions),
		}).result;
	});
	return result;
}

// Flush nuqs's URL-write queue, which resolves on a real macrotask
// (setTimeout-based throttle). 400ms covers the hook's 300ms filter debounce
// plus the nuqs throttle window.
async function flushUrlWrites(ms = 400) {
	await act(async () => {
		await new Promise((resolve) => setTimeout(resolve, ms));
	});
}

beforeEach(() => {
	vi.useRealTimers();
});

afterEach(() => {
	vi.useRealTimers();
});

describe("useClientDataTable", () => {
	it("sets all three manual flags to false (TanStack owns row math)", async () => {
		const result = await renderClientHook({ data: makeRows(3), columns });

		expect(result.current.table.options.manualPagination).toBe(false);
		expect(result.current.table.options.manualSorting).toBe(false);
		expect(result.current.table.options.manualFiltering).toBe(false);
	});

	it("computes page count from the in-memory array and recomputes after a filter", async () => {
		const result = await renderClientHook({ data: makeRows(25), columns });

		// 25 rows / 10 per page = 3 pages, TanStack-computed (not a frozen prop).
		expect(result.current.table.getPageCount()).toBe(3);

		// Narrow to a single matching row -> page count recomputes to 1 (proves the
		// count is NOT frozen by a pageCount prop). Filters now flow through nuqs as
		// the single source of truth (debounced), so flush the write before asserting.
		await act(async () => {
			result.current.table.getColumn("n")?.setFilterValue(["5"]);
		});
		await flushUrlWrites();

		expect(result.current.table.getFilteredRowModel().rows).toHaveLength(1);
		expect(result.current.table.getPageCount()).toBe(1);
	});

	it("writes nothing to the URL when rows land, and a real page change once (LEFT-08)", async () => {
		const updates: string[] = [];
		const onUrlUpdate: OnUrlUpdateFunction = ({ queryString }) => {
			updates.push(queryString);
		};
		let view!: ReturnType<
			typeof renderHook<
				ReturnType<typeof useClientDataTable<TestRow>>,
				{ data: TestRow[] }
			>
		>;
		await act(async () => {
			view = renderHook(
				({ data }) => useRenderedClientDataTable({ data, columns }),
				{
					initialProps: { data: makeRows(0) },
					wrapper: makeWrapper({ onUrlUpdate }),
				},
			);
		});
		// Each new data array makes TanStack reset the page index.
		for (const count of [25, 26]) {
			await act(async () => view.rerender({ data: makeRows(count) }));
			await flushUrlWrites();
		}
		expect(updates).toEqual([]);

		// Positive control: the same wiring does write a page the owner picks.
		await act(async () => view.result.current.table.setPageIndex(1));
		await flushUrlWrites();
		expect(updates).toEqual(["?page=2"]);
		await act(async () => view.result.current.table.setPageSize(20));
		await flushUrlWrites();
		expect(updates.at(-1)).toContain("perPage=20");
	});

	it("stays on the page through a refetch, and leaves one that no longer exists", async () => {
		let view!: ReturnType<
			typeof renderHook<
				ReturnType<typeof useClientDataTable<TestRow>>,
				{ data: TestRow[] }
			>
		>;
		await act(async () => {
			view = renderHook(
				({ data }) => useRenderedClientDataTable({ data, columns }),
				{
					// A linked page, before its rows load.
					initialProps: { data: makeRows(0) },
					wrapper: makeWrapper({ searchParams: "?page=3" }),
				},
			);
		});
		const pageIndex = () =>
			view.result.current.table.getState().pagination.pageIndex;
		for (const count of [25, 26, 25]) {
			await act(async () => view.rerender({ data: makeRows(count) }));
			await flushUrlWrites();
			expect(pageIndex()).toBe(2);
		}
		// Page 3's rows were deleted: the last page left.
		await act(async () => view.rerender({ data: makeRows(20) }));
		await flushUrlWrites();
		expect(pageIndex()).toBe(1);
	});

	it.each([
		[
			"sort",
			(table: ReturnType<typeof useClientDataTable<TestRow>>["table"]) =>
				table.setSorting([{ id: "n", desc: true }]),
		],
		[
			"filter",
			(table: ReturnType<typeof useClientDataTable<TestRow>>["table"]) =>
				table.getColumn("address")?.setFilterValue("Main"),
		],
	])("goes back to page 1 on a new %s", async (_name, change) => {
		const result = await renderClientHook(
			{ data: makeRows(30), columns },
			{ searchParams: "?page=2" },
		);
		expect(result.current.table.getState().pagination.pageIndex).toBe(1);
		await act(async () => change(result.current.table));
		await flushUrlWrites(100);
		expect(result.current.table.getState().pagination.pageIndex).toBe(0);
	});

	it("mirrors sort to the URL in getSortingStateParser wire format", async () => {
		const onUrlUpdate = vi.fn();
		const result = await renderClientHook(
			{ data: makeRows(5), columns },
			{ onUrlUpdate },
		);

		await act(async () => {
			result.current.table.getColumn("n")?.toggleSorting(true);
		});
		await flushUrlWrites();

		const lastCall = onUrlUpdate.mock.calls.at(-1)?.[0];
		expect(lastCall).toBeDefined();
		const sortParam = lastCall?.searchParams.get("sort");
		expect(sortParam).not.toBeNull();
		const deserialized = getSortingStateParser<TestRow>(["id", "n"]).parse(
			sortParam ?? "",
		);
		expect(deserialized).toEqual([{ id: "n", desc: true }]);
	});

	it("writes a comma-joined array filter param and resets page to 1 (debounced)", async () => {
		const onUrlUpdate = vi.fn();
		const result = await renderClientHook(
			{ data: makeRows(25), columns },
			{ searchParams: { page: "2" }, onUrlUpdate },
		);

		// Starts on page 2 from the URL (source of truth on mount).
		expect(result.current.table.getState().pagination.pageIndex).toBe(1);

		await act(async () => {
			result.current.table.getColumn("n")?.setFilterValue(["active", "vacant"]);
		});
		// Past the 300ms debounce -> setPage(1) then setFilterValues, then flush
		// the nuqs throttle so the write lands on the URL.
		await flushUrlWrites();

		const lastCall = onUrlUpdate.mock.calls.at(-1)?.[0];
		expect(lastCall).toBeDefined();
		expect(lastCall?.searchParams.get("n")).toBe("active,vacant");
		expect(lastCall?.searchParams.get("page")).toBe("1");
	});

	it("hydrates table state from the URL on mount (URL is source of truth)", async () => {
		const result = await renderClientHook(
			{ data: makeRows(25), columns },
			{
				searchParams: {
					page: "2",
					sort: '[{"id":"n","desc":true}]',
				},
			},
		);

		expect(result.current.table.getState().pagination.pageIndex).toBe(1);
		expect(result.current.table.getState().sorting).toEqual([
			{ id: "n", desc: true },
		]);
	});

	it("re-filters when an EXTERNAL nuqs write changes property+status (URL is the single source of truth)", async () => {
		const data: TestRow[] = [
			{ id: "0", n: 0, address: "1 Elm Street" },
			{ id: "1", n: 5, address: "2 Oak Avenue" },
			{ id: "2", n: 5, address: "3 Elm Street" },
		];
		// Render under a controllable URL: an external setUrlState write (preset
		// apply / back-forward / shared URL) must re-flow into columnFilters.
		let setUrl!: (params: Record<string, string>) => void;
		function Adapter({ children }: { children: ReactNode }) {
			const [params, setParams] = useState<Record<string, string>>({});
			setUrl = setParams;
			return (
				<NuqsTestingAdapter hasMemory searchParams={params}>
					{children}
				</NuqsTestingAdapter>
			);
		}

		let result!: ReturnType<
			typeof renderHook<ReturnType<typeof useClientDataTable<TestRow>>, void>
		>["result"];
		await act(async () => {
			result = renderHook(() => useRenderedClientDataTable({ data, columns }), {
				wrapper: Adapter,
			}).result;
		});

		// No filters yet -> all rows present.
		expect(result.current.table.getFilteredRowModel().rows).toHaveLength(3);

		// EXTERNAL write to the URL (NOT through the table API): faceted status `n`
		// + plain search `address`. This is the preset-apply path the old useState
		// seed silently dropped.
		await act(async () => {
			setUrl({ n: "5", address: "elm" });
		});

		// Both filters apply: n===5 AND address contains "elm" -> only row "2".
		const filtered = result.current.table.getFilteredRowModel().rows;
		expect(filtered).toHaveLength(1);
		expect(filtered[0]?.id).toBe("2");

		// The SYNCHRONOUS mirror (table.getState().columnFilters) must reflect the
		// external write too — not just the filtered row model. The old mount-only
		// useState seed never adopted post-mount URL changes, so this assertion
		// would have failed there; the resync effect is what makes it pass now.
		const mirror = result.current.table.getState().columnFilters;
		const addressMirror = mirror.find((filter) => filter.id === "address");
		const nMirror = mirror.find((filter) => filter.id === "n");
		expect(addressMirror?.value).toBe("elm");
		expect(nMirror?.value).toEqual(["5"]);
	});

	it("coalesces two rapid filter writes inside the debounce window to a single URL write (P2)", async () => {
		const onUrlUpdate = vi.fn();
		const result = await renderClientHook(
			{ data: makeRows(25), columns },
			{ searchParams: { page: "3" }, onUrlUpdate },
		);

		// Page 3 on mount (1-indexed URL -> 0-indexed pageIndex 2).
		expect(result.current.table.getState().pagination.pageIndex).toBe(2);

		// Baseline: only the mount-time URL resolution so far (no filter write yet).
		const callsBeforeWrites = onUrlUpdate.mock.calls.length;

		// TWO writes back-to-back WITHOUT flushing between them. The debounce timer
		// is reset by the second write, so the first never reaches nuqs.
		await act(async () => {
			result.current.table.getColumn("n")?.setFilterValue(["active"]);
			result.current.table.getColumn("n")?.setFilterValue(["active", "vacant"]);
		});
		// Now let the single trailing debounce fire and the nuqs throttle flush.
		await flushUrlWrites();

		// The synchronous mirror reflects the LAST write immediately.
		const lastCall = onUrlUpdate.mock.calls.at(-1)?.[0];
		expect(lastCall).toBeDefined();
		// Only the final coalesced value lands on the URL.
		expect(lastCall?.searchParams.get("n")).toBe("active,vacant");
		// The intermediate "active"-only value never reached the URL.
		const intermediateLanded = onUrlUpdate.mock.calls
			.slice(callsBeforeWrites)
			.some((call) => call[0]?.searchParams.get("n") === "active");
		expect(intermediateLanded).toBe(false);
		// Page reset to 1 by the (single) debounced filter write.
		expect(lastCall?.searchParams.get("page")).toBe("1");
		expect(result.current.table.getState().pagination.pageIndex).toBe(0);
	});

	it("hydrates a multi-word search from the URL as a single string (no array split)", async () => {
		const data: TestRow[] = [
			{ id: "0", n: 0, address: "42 Elm Street" },
			{ id: "1", n: 1, address: "7 Oak Avenue" },
		];
		const result = await renderClientHook(
			{ data, columns },
			// "elm street" is two words. The old reduce split on non-alphanumerics
			// into ["elm","street"] (an array), which a single-string filterFn could
			// not match. Faceted-keyed array logic keeps it a single string.
			{ searchParams: { address: "elm street" } },
		);

		const addressFilter = result.current.table
			.getState()
			.columnFilters.find((filter) => filter.id === "address");
		expect(addressFilter?.value).toBe("elm street");

		const filtered = result.current.table.getFilteredRowModel().rows;
		expect(filtered).toHaveLength(1);
		expect(filtered[0]?.id).toBe("0");
	});

	it("round-trips controlled columnVisibility and falls back to internal state when uncontrolled", async () => {
		const onColumnVisibilityChange = vi.fn();
		const controlled = await renderClientHook({
			data: makeRows(3),
			columns,
			columnVisibility: { n: false },
			onColumnVisibilityChange,
		});

		// Parent-supplied visibility is reflected in table state.
		expect(controlled.current.table.getState().columnVisibility).toEqual({
			n: false,
		});

		// Toggling fires the PARENT handler (parent owns the change, not internal
		// state).
		await act(async () => {
			controlled.current.table.getColumn("n")?.toggleVisibility();
		});
		expect(onColumnVisibilityChange).toHaveBeenCalledTimes(1);

		// Uncontrolled fallback: no props -> internal useState drives visibility,
		// and the parent spy is never called.
		const uncontrolled = await renderClientHook({
			data: makeRows(3),
			columns,
		});

		expect(uncontrolled.current.table.getColumn("n")?.getIsVisible()).toBe(
			true,
		);
		await act(async () => {
			uncontrolled.current.table.getColumn("n")?.toggleVisibility();
		});
		expect(uncontrolled.current.table.getColumn("n")?.getIsVisible()).toBe(
			false,
		);
		expect(onColumnVisibilityChange).toHaveBeenCalledTimes(1);
	});
});
