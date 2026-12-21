"use no memo";

import type { Table } from "@tanstack/react-table";
import {
	ChevronLeft,
	ChevronRight,
	ChevronsLeft,
	ChevronsRight,
} from "lucide-react";
import type { ComponentProps } from "react";

import { IconButton } from "#components/ui/icon-button";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "#components/ui/select";
import { cn } from "#lib/utils";

interface DataTablePaginationProps<TData> extends ComponentProps<"div"> {
	table: Table<TData>;
	pageSizeOptions?: number[];
	/**
	 * Render the "N of M row(s) selected" summary. Defaults to whether the
	 * table has a `select` column: a table nothing can be selected in read
	 * "0 of N row(s) selected" (QA 2026-11-29, /units). A spacer keeps the
	 * pagination controls right-aligned either way.
	 */
	showSelectedCount?: boolean;
}

export function DataTablePagination<TData>({
	table,
	pageSizeOptions = [10, 20, 30, 40, 50],
	showSelectedCount,
	className,
	...props
}: DataTablePaginationProps<TData>) {
	// The table's own page size is always an option (fix list P2-8): a size
	// the list lacks matched no item, and the select rendered blank.
	const pageSize = table.getState().pagination.pageSize;
	const sizeOptions = pageSizeOptions.includes(pageSize)
		? pageSizeOptions
		: [...pageSizeOptions, pageSize].sort((a, b) => a - b);
	const showsSelection =
		showSelectedCount ??
		table.getAllLeafColumns().some((column) => column.id === "select");
	return (
		<div
			className={cn(
				"flex w-full flex-col-reverse items-center justify-between gap-4 overflow-auto p-1 sm:flex-row sm:gap-8",
				className,
			)}
			{...props}
		>
			<div className="flex-1 whitespace-nowrap text-muted-foreground text-sm">
				{showsSelection
					? `${table.getFilteredSelectedRowModel().rows.length} of ${
							table.getFilteredRowModel().rows.length
						} row(s) selected.`
					: null}
			</div>
			<div className="flex flex-col-reverse items-center gap-4 sm:flex-row sm:gap-6 lg:gap-8">
				<div className="flex items-center space-x-2">
					<p className="mb-0 whitespace-nowrap font-medium text-sm">
						Rows per page
					</p>
					<Select
						value={`${pageSize}`}
						onValueChange={(value) => {
							table.setPageSize(Number(value));
						}}
					>
						<SelectTrigger aria-label="Rows per page" className="w-18">
							<SelectValue placeholder={pageSize} />
						</SelectTrigger>
						<SelectContent side="top">
							{sizeOptions.map((size) => (
								<SelectItem key={size} value={`${size}`}>
									{size}
								</SelectItem>
							))}
						</SelectContent>
					</Select>
				</div>
				<div className="flex items-center justify-center font-medium text-sm">
					Page {table.getState().pagination.pageIndex + 1} of{" "}
					{table.getPageCount()}
				</div>
				<div className="flex items-center space-x-2">
					<IconButton
						label="Go to first page"
						variant="outline"
						className="hidden size-8 lg:flex"
						onClick={() => table.setPageIndex(0)}
						disabled={!table.getCanPreviousPage()}
					>
						<ChevronsLeft />
					</IconButton>
					<IconButton
						label="Go to previous page"
						variant="outline"
						className="size-8"
						onClick={() => table.previousPage()}
						disabled={!table.getCanPreviousPage()}
					>
						<ChevronLeft />
					</IconButton>
					<IconButton
						label="Go to next page"
						variant="outline"
						className="size-8"
						onClick={() => table.nextPage()}
						disabled={!table.getCanNextPage()}
					>
						<ChevronRight />
					</IconButton>
					<IconButton
						label="Go to last page"
						variant="outline"
						className="hidden size-8 lg:flex"
						onClick={() => table.setPageIndex(table.getPageCount() - 1)}
						disabled={!table.getCanNextPage()}
					>
						<ChevronsRight />
					</IconButton>
				</div>
			</div>
		</div>
	);
}
