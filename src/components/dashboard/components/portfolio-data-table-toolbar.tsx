"use client";

"use no memo";

import type { Table } from "@tanstack/react-table";
import { LayoutGrid, List, Search, X } from "lucide-react";
import type { ReactNode } from "react";

import { DataTableFacetedFilter } from "#components/data-table/data-table-faceted-filter";
import { DataTableViewOptions } from "#components/data-table/data-table-view-options";
import { Button } from "#components/ui/button";
import { Input } from "#components/ui/input";
import { ToggleGroup, ToggleGroupItem } from "#components/ui/toggle-group";
import type { Option } from "#types/data-table";

type ViewMode = "table" | "grid";

interface PortfolioDataTableToolbarProps<TData> {
	table: Table<TData>;
	viewMode: ViewMode;
	onViewModeChange: (mode: ViewMode) => void;
	/**
	 * Occupancy faceted-filter options (DT-04). Defaults to the `occupancy`
	 * column's `meta.options` (occupied / partly vacant / vacant / no units)
	 * when not supplied by the caller.
	 */
	statusOptions?: Option[];
	/**
	 * Controls placed before View (the dashboard's presets menu), so every
	 * control over the table sits in its toolbar, not a row above it
	 * (dashboard audit 2026-12-12).
	 */
	actions?: ReactNode;
}

/**
 * Portfolio DataTable toolbar (DT-04 / DT-05 / DT-07 + W-3 search).
 *
 * Composition:
 * - Search Input -> filters the PINNED Property column on the "property" nuqs
 *   key. The Property column's name||address `filterFn` (Plan 05-01b) matches
 *   NAME or ADDRESS, so an address-only row survives the search (W-3). There is
 *   NO separate `search`/`q` key — search IS the Property column filter.
 * - `DataTableFacetedFilter` for the multi-select occupancy filter (DT-04).
 * - `DataTableViewOptions` for column visibility (DT-05) — reads `meta.label`.
 * - A `role="radiogroup"` grid/table segmented toggle (DT-07) preserving the
 *   `aria-checked` semantics of the now-removed hand-rolled toolbar.
 * - A Reset control surfaced whenever any column filter is active.
 */
export function PortfolioDataTableToolbar<TData>({
	table,
	viewMode,
	onViewModeChange,
	statusOptions,
	actions,
}: PortfolioDataTableToolbarProps<TData>) {
	const propertyColumn = table.getColumn("property");
	const statusColumn = table.getColumn("occupancy");
	// getFilterValue() is `unknown` and can hydrate as a string[] from the URL,
	// so normalize rather than asserting `as string` (which would render
	// "[object Object]"-style garbage for an array value).
	const rawSearch = propertyColumn?.getFilterValue();
	const searchValue = Array.isArray(rawSearch)
		? rawSearch.join(" ")
		: typeof rawSearch === "string"
			? rawSearch
			: "";
	const isFiltered = table.getState().columnFilters.length > 0;
	const resolvedStatusOptions =
		statusOptions ?? statusColumn?.columnDef.meta?.options ?? [];

	return (
		<div className="flex w-full flex-wrap items-center gap-3 border-border border-b bg-muted/30 px-4 py-3">
			<div className="relative w-64">
				<Search
					aria-hidden="true"
					className="-translate-y-1/2 pointer-events-none absolute top-1/2 left-3 size-4 text-muted-foreground"
				/>
				<Input
					aria-label="Search properties"
					placeholder="Search properties..."
					value={searchValue}
					onChange={(event) =>
						propertyColumn?.setFilterValue(event.target.value)
					}
					className="pl-9"
				/>
			</div>

			{statusColumn && (
				<DataTableFacetedFilter
					column={statusColumn}
					title="Occupancy"
					options={resolvedStatusOptions}
					multiple
				/>
			)}

			{isFiltered && (
				<Button
					aria-label="Reset filters"
					variant="outline"
					size="sm"
					className="border-dashed font-normal"
					onClick={() => table.resetColumnFilters()}
				>
					<X />
					Reset
				</Button>
			)}

			{/* Wraps, right-aligned, where Presets, View and the view switch do
			    not fit one line (a 320px phone): they overflowed the toolbar. */}
			<div
				className="ml-auto flex flex-wrap items-center justify-end gap-3"
				data-testid="portfolio-toolbar-actions"
			>
				{actions}
				<DataTableViewOptions table={table} align="end" />

				{/* One view switch (QA 2026-11-28 C-08): the ToggleGroup primitive,
				    as on properties, tenants and maintenance, where hand-built
				    role="radio" buttons drew their own selected state. */}
				<ToggleGroup
					type="single"
					variant="outline"
					value={viewMode}
					onValueChange={(value) => {
						if (value === "grid" || value === "table") onViewModeChange(value);
					}}
					aria-label="View mode"
				>
					<ToggleGroupItem value="grid" className="gap-1.5 px-3 text-sm">
						<LayoutGrid aria-hidden="true" className="size-4" />
						Grid
					</ToggleGroupItem>
					<ToggleGroupItem value="table" className="gap-1.5 px-3 text-sm">
						<List aria-hidden="true" className="size-4" />
						Table
					</ToggleGroupItem>
				</ToggleGroup>
			</div>
		</div>
	);
}
