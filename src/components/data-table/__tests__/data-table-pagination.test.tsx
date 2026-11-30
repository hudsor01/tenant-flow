/**
 * Pin the DataTablePagination selection-summary contract.
 *
 * - Default (`showSelectedCount` unset): renders "N of M row(s) selected" only
 *   when the table has a `select` column; without one the count was always
 *   "0 of N" (QA 2026-11-29, /units).
 * - `showSelectedCount={false}` suppresses it explicitly. The pagination
 *   controls render either way.
 */

import {
	type ColumnDef,
	getCoreRowModel,
	getPaginationRowModel,
	useReactTable,
} from "@tanstack/react-table";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { DataTablePagination } from "#components/data-table/data-table-pagination";

interface Row {
	id: string;
}

const columns: ColumnDef<Row>[] = [{ id: "id", accessorKey: "id" }];
const selectableColumns: ColumnDef<Row>[] = [{ id: "select" }, ...columns];

function PaginationHarness({
	showSelectedCount,
	selectable = true,
}: {
	showSelectedCount?: boolean;
	selectable?: boolean;
}) {
	const table = useReactTable({
		data: [{ id: "a" }, { id: "b" }, { id: "c" }],
		columns: selectable ? selectableColumns : columns,
		getRowId: (row) => row.id,
		getCoreRowModel: getCoreRowModel(),
		getPaginationRowModel: getPaginationRowModel(),
	});
	return (
		<DataTablePagination
			table={table}
			{...(showSelectedCount === undefined ? {} : { showSelectedCount })}
		/>
	);
}

describe("DataTablePagination", () => {
	it("renders the selection summary by default on a table with a select column", () => {
		render(<PaginationHarness />);
		expect(screen.getByText(/row\(s\) selected/i)).toBeInTheDocument();
		expect(screen.getByText(/rows per page/i)).toBeInTheDocument();
	});

	it("omits the selection summary by default on a table nothing can be selected in", () => {
		render(<PaginationHarness selectable={false} />);
		expect(screen.queryByText(/row\(s\) selected/i)).toBeNull();
		expect(screen.getByText(/rows per page/i)).toBeInTheDocument();
	});

	it("suppresses the selection summary when showSelectedCount is false", () => {
		render(<PaginationHarness showSelectedCount={false} />);
		expect(screen.queryByText(/row\(s\) selected/i)).toBeNull();
		// Pagination controls still render.
		expect(screen.getByText(/rows per page/i)).toBeInTheDocument();
		expect(
			screen.getByRole("button", { name: /go to next page/i }),
		).toBeInTheDocument();
	});
});
