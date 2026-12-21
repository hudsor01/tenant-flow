"use client";

import { useVirtualizer } from "@tanstack/react-virtual";
import { ChevronLeft, ChevronRight, Search } from "lucide-react";
import { useRef } from "react";
import { BlurFade } from "#components/ui/blur-fade";
import { Checkbox } from "#components/ui/checkbox";
import { handleMutationError } from "#lib/mutation-error-handler";
import { CSV_MIME_TYPE } from "#lib/reports/csv";
import { downloadBlob } from "#lib/reports/download-blob";
import { cn } from "#lib/utils";
import type { StatusFilter } from "#stores/leases-store";
import { BulkMarkSignedButton } from "./bulk-mark-signed-button";
import type { LeaseDisplay, SortDirection, SortField } from "./lease-utils";
import { buildLeasesCsv, leasesCsvFilename } from "./leases-csv";
import {
	LEASE_COLUMN_CLASS,
	LEASE_HEADER_LABEL_CLASS,
	LeaseRow,
	SortHeader,
} from "./leases-table-columns";
import { LeasesTableToolbar } from "./leases-table-toolbar";

interface LeasesTableProps {
	/** The leases the search and status filter keep, in table order. */
	leases: LeaseDisplay[];
	/**
	 * Every fetched lease in table order: Export writes each selected one from
	 * here, one the filter hides included.
	 */
	allLeases: LeaseDisplay[];
	paginatedLeases: LeaseDisplay[];
	searchQuery: string;
	statusFilter: StatusFilter;
	sortField: SortField;
	sortDirection: SortDirection;
	selectedRows: Set<string>;
	currentPage: number;
	totalPages: number;
	itemsPerPage: number;
	onSearchChange: (value: string) => void;
	onStatusFilterChange: (filter: StatusFilter) => void;
	onSort: (field: SortField) => void;
	onToggleSelectAll: () => void;
	onToggleSelect: (id: string) => void;
	onPageChange: (page: number) => void;
	onView: (id: string) => void;
	onEdit: (id: string) => void;
	onRenew: (lease: LeaseDisplay) => void;
	onTerminate: (lease: LeaseDisplay) => void;
	onClearSelection: () => void;
}

export function LeasesTable({
	leases,
	allLeases,
	paginatedLeases,
	searchQuery,
	statusFilter,
	sortField,
	sortDirection,
	selectedRows,
	currentPage,
	totalPages,
	itemsPerPage,
	onSearchChange,
	onStatusFilterChange,
	onSort,
	onToggleSelectAll,
	onToggleSelect,
	onPageChange,
	onView,
	onEdit,
	onRenew,
	onTerminate,
	onClearSelection,
}: LeasesTableProps) {
	// Every selected lease, one the search or status filter hides included
	// (the bar counts it), in table order. Exporting writes a file and leaves
	// the selection as it is.
	const handleExportSelected = () => {
		const selected = allLeases.filter((l) => selectedRows.has(l.id));
		if (selected.length === 0) return;
		try {
			downloadBlob(
				new Blob([buildLeasesCsv(selected)], { type: CSV_MIME_TYPE }),
				leasesCsvFilename(new Date()),
			);
		} catch (exportError) {
			handleMutationError(
				exportError,
				"Export leases",
				"Couldn't export the leases. Please try again.",
			);
		}
	};

	// The selected drafts, a hidden one included: what "Mark signed" acts on.
	// By the lease's own status (`status` shows an active lease as "expiring").
	const selectedDraftIds = allLeases
		.filter(
			(l) => selectedRows.has(l.id) && l.original.lease_status === "draft",
		)
		.map((l) => l.id);

	const handleClearFilters = () => {
		onSearchChange("");
		onStatusFilterChange("all");
	};

	// aria-sort belongs on the `<th role="columnheader">`, not the SortHeader
	// button (mirrors getAriaSort in portfolio-data-table.tsx). Sort state arrives
	// via props (sortField/sortDirection) here.
	const ariaSort = (field: SortField): "ascending" | "descending" | "none" =>
		sortField === field
			? sortDirection === "asc"
				? "ascending"
				: "descending"
			: "none";

	const tableScrollRef = useRef<HTMLDivElement>(null);
	const rowVirtualizer = useVirtualizer({
		count: paginatedLeases.length,
		getScrollElement: () => tableScrollRef.current,
		estimateSize: () => 72,
		overscan: 5,
	});

	return (
		<BlurFade delay={0.6}>
			<div className="bg-card border border-border rounded-sm overflow-hidden">
				<LeasesTableToolbar
					searchQuery={searchQuery}
					statusFilter={statusFilter}
					onSearchChange={onSearchChange}
					onStatusFilterChange={onStatusFilterChange}
				/>
				{selectedRows.size > 0 && (
					<div className="px-4 py-2 bg-primary/5 border-b border-primary/20 flex flex-wrap items-center justify-between gap-2">
						<span className="text-sm font-medium text-foreground">
							{selectedRows.size} selected
						</span>
						<div className="flex flex-wrap items-center gap-2">
							<BulkMarkSignedButton draftLeaseIds={selectedDraftIds} />
							<button
								type="button"
								onClick={handleExportSelected}
								className="px-3 py-1.5 text-sm font-medium text-muted-foreground hover:text-foreground border border-border rounded-sm hover:bg-muted transition-colors"
							>
								Export
							</button>
							<button
								onClick={onClearSelection}
								className="px-3 py-1.5 text-sm text-muted-foreground hover:text-foreground transition-colors"
							>
								Clear
							</button>
						</div>
					</div>
				)}
				<div
					ref={tableScrollRef}
					className="overflow-auto max-h-[calc(100vh-420px)]"
				>
					{/* grid/flex strip the implicit table ARIA roles, so explicit
					    role attributes are restored on every structural element
					    (mirrors portfolio-data-table.tsx). */}
					<table
						className="grid w-full"
						role="table"
						aria-rowcount={paginatedLeases.length + 1}
					>
						<thead className="grid sticky top-0 z-10" role="rowgroup">
							<tr
								className="flex w-full border-b border-border bg-muted/30"
								role="row"
								aria-rowindex={1}
							>
								<th
									className={cn(LEASE_COLUMN_CLASS.checkbox, "px-4 py-3")}
									role="columnheader"
								>
									<Checkbox
										checked={
											selectedRows.size === leases.length && leases.length > 0
										}
										onCheckedChange={() => onToggleSelectAll()}
										aria-label="Select all leases"
									/>
								</th>
								<th
									className={cn(LEASE_COLUMN_CLASS.tenant, "px-4 py-3")}
									role="columnheader"
									aria-sort={ariaSort("tenant")}
								>
									<SortHeader
										field="tenant"
										sortField={sortField}
										onSort={onSort}
										className={LEASE_HEADER_LABEL_CLASS}
									>
										Tenant
									</SortHeader>
								</th>
								<th
									className={cn(LEASE_COLUMN_CLASS.property, "px-4 py-3")}
									role="columnheader"
									aria-sort={ariaSort("property")}
								>
									<SortHeader
										field="property"
										sortField={sortField}
										onSort={onSort}
										className={LEASE_HEADER_LABEL_CLASS}
									>
										Property
									</SortHeader>
								</th>
								<th
									className={cn(LEASE_COLUMN_CLASS.rent, "px-4 py-3")}
									role="columnheader"
									aria-sort={ariaSort("rent")}
								>
									<SortHeader
										field="rent"
										sortField={sortField}
										onSort={onSort}
										className={LEASE_HEADER_LABEL_CLASS}
									>
										Rent
									</SortHeader>
								</th>
								<th
									className={cn(LEASE_COLUMN_CLASS.status, "px-4 py-3")}
									role="columnheader"
									aria-sort={ariaSort("status")}
								>
									<SortHeader
										field="status"
										sortField={sortField}
										onSort={onSort}
										className={LEASE_HEADER_LABEL_CLASS}
									>
										Status
									</SortHeader>
								</th>
								{/* Named for assistive tech; the menu buttons say what
								    they are, so no visible label sits over them. */}
								<th
									className={cn(LEASE_COLUMN_CLASS.actions, "px-4 py-3")}
									role="columnheader"
								>
									<span className="sr-only">Actions</span>
								</th>
							</tr>
						</thead>
						<tbody
							className="relative grid divide-y divide-border"
							role="rowgroup"
							style={{
								height: `${rowVirtualizer.getTotalSize()}px`,
							}}
						>
							{rowVirtualizer.getVirtualItems().map((virtualRow) => {
								const lease = paginatedLeases[virtualRow.index]!;
								return (
									<LeaseRow
										key={lease.id}
										lease={lease}
										virtualRow={virtualRow}
										measureElement={rowVirtualizer.measureElement}
										isSelected={selectedRows.has(lease.id)}
										onToggleSelect={onToggleSelect}
										onView={onView}
										onEdit={onEdit}
										onRenew={onRenew}
										onTerminate={onTerminate}
									/>
								);
							})}
						</tbody>
					</table>
				</div>
				{totalPages > 1 && (
					<div className="px-4 py-3 border-t border-border flex items-center justify-between">
						<span className="text-sm text-muted-foreground">
							Showing {(currentPage - 1) * itemsPerPage + 1} to{" "}
							{Math.min(currentPage * itemsPerPage, leases.length)} of{" "}
							{leases.length}
						</span>
						<div className="flex items-center gap-1">
							<button
								onClick={() => onPageChange(Math.max(1, currentPage - 1))}
								disabled={currentPage === 1}
								aria-label="Previous page"
								className="p-2 rounded-sm hover:bg-muted text-muted-foreground hover:text-foreground disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
							>
								<ChevronLeft className="w-4 h-4" />
							</button>
							<span className="px-3 py-1 text-sm text-foreground">
								{currentPage} / {totalPages}
							</span>
							<button
								onClick={() =>
									onPageChange(Math.min(totalPages, currentPage + 1))
								}
								disabled={currentPage === totalPages}
								aria-label="Next page"
								className="p-2 rounded-sm hover:bg-muted text-muted-foreground hover:text-foreground disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
							>
								<ChevronRight className="w-4 h-4" />
							</button>
						</div>
					</div>
				)}
				{leases.length === 0 && (searchQuery || statusFilter !== "all") && (
					<div className="text-center py-12">
						<Search className="w-10 h-10 text-muted-foreground/40 mx-auto mb-3" />
						<p className="mb-0 text-muted-foreground">
							No leases match your filters
						</p>
						<button
							onClick={handleClearFilters}
							className="mt-3 text-sm text-primary-text hover:underline"
						>
							Clear filters
						</button>
					</div>
				)}
			</div>
		</BlurFade>
	);
}
