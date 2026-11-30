"use client";

import { Download, UserPlus, Users } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { BulkImportDialog } from "#components/bulk-import/bulk-import-dialog";
import { BlurFade } from "#components/ui/blur-fade";
import { Button } from "#components/ui/button";
import {
	Empty,
	EmptyContent,
	EmptyDescription,
	EmptyHeader,
	EmptyMedia,
	EmptyTitle,
} from "#components/ui/empty";
import { intersectSelection } from "#lib/intersect-selection";
import { handleMutationError } from "#lib/mutation-error-handler";
import { CSV_MIME_TYPE } from "#lib/reports/csv";
import { downloadBlob } from "#lib/reports/download-blob";
import { useTenantsStore } from "#stores/tenants-store";
import type { TenantItem, TenantsProps } from "#types/sections/tenants";
import { tenantBulkImportConfig } from "./bulk-import-config";
import { TenantActionBar } from "./tenant-action-bar";
import { TenantDetailSheet } from "./tenant-detail-sheet";
import { TenantGrid } from "./tenant-grid";
import { TenantStats } from "./tenant-stats";
import { TenantTable } from "./tenant-table";
import { TenantToolbar } from "./tenant-toolbar";
import { buildTenantsCsv, tenantsCsvFilename } from "./tenants-csv";

function exportTenantsCsv(list: readonly TenantItem[]): void {
	try {
		downloadBlob(
			new Blob([buildTenantsCsv(list)], { type: CSV_MIME_TYPE }),
			tenantsCsvFilename(new Date()),
		);
	} catch (exportError) {
		handleMutationError(
			exportError,
			"Export tenants",
			"Couldn't export the tenants. Please try again.",
		);
	}
}

export function Tenants({
	tenants,
	selectedTenant,
	onViewTenant,
	onEditTenant,
	onContactTenant,
	onViewLease,
	onDeleteTenant,
	onBulkDelete,
	listRegionRef,
	emptyStateActionRef,
}: TenantsProps) {
	const router = useRouter();

	const {
		viewMode,
		setViewMode,
		searchQuery,
		setSearchQuery,
		statusFilter,
		setStatusFilter,
		clearFilters,
		selectedIds,
		setSelectedIds,
		selectAll,
		clearSelection,
		pruneSelection,
		isDetailSheetOpen,
		openDetailSheet,
		setDetailSheetOpen,
	} = useTenantsStore();

	const handleAddClick = () => {
		router.push("/tenants/new");
	};

	// STATE-12: reconcile the selection against the fetched tenant list. After a
	// single-delete invalidates and refetches the list, the deleted id drops
	// out of `tenants`, so its phantom entry (and the action bar) disappears.
	useEffect(() => {
		pruneSelection(tenants.map((t) => t.id));
	}, [tenants, pruneSelection]);

	// Calculate summary stats
	const totalTenants = tenants.length;
	const activeTenants = tenants.filter(
		(t) => t.leaseStatus === "active",
	).length;
	const pendingTenants = tenants.filter(
		(t) => t.leaseStatus === "pending_signature",
	).length;
	// "Past tenants" tile — count both manually ended and naturally expired
	// (cron-set) leases; both are no longer active. DATA-03 widened the status so
	// expired no longer folds into 'ended' at the transform.
	const endedTenants = tenants.filter(
		(t) => t.leaseStatus === "ended" || t.leaseStatus === "expired",
	).length;

	// Filter tenants
	const filteredTenants = tenants.filter((t) => {
		if (searchQuery) {
			const query = searchQuery.toLowerCase();
			const fullName = t.fullName ?? "";
			const email = t.email ?? "";
			if (
				!fullName.toLowerCase().includes(query) &&
				!email.toLowerCase().includes(query)
			) {
				return false;
			}
		}
		if (statusFilter !== "all" && t.leaseStatus !== statusFilter) {
			return false;
		}
		return true;
	});

	const handleSelectChange = (ids: string[]) => {
		setSelectedIds(ids);
	};

	const handleSelectAll = () => {
		selectAll(filteredTenants.map((t) => t.id));
	};

	const handleDeselectAll = () => {
		clearSelection();
	};

	const handleBulkDelete = () => {
		// STATE-12: target only ids that are actually in the current list —
		// closes the delete→refetch race where a just-deleted id is still
		// selected when the user submits.
		const ids = intersectSelection(
			selectedIds,
			tenants.map((t) => t.id),
		);
		if (ids.length === 0) return;
		// Clear the selection only after the delete is CONFIRMED (passed as the
		// onConfirmed callback), not on dialog-open — otherwise cancelling the
		// confirm dialog would wipe the selection with nothing deleted.
		onBulkDelete(ids, clearSelection);
	};

	// The selected tenants still in the list (the delete guard's STATE-12 rule),
	// in list order. Exporting writes a file and leaves the selection as it is.
	const handleBulkExport = () => {
		const ids = new Set(
			intersectSelection(
				selectedIds,
				tenants.map((t) => t.id),
			),
		);
		if (ids.size === 0) return;
		exportTenantsCsv(tenants.filter((t) => ids.has(t.id)));
	};

	// The tenants the list shows under the current search and status filter.
	const handleExportShown = () => {
		exportTenantsCsv(filteredTenants);
	};

	const handleViewTenant = (tenantId: string) => {
		onViewTenant(tenantId);
		openDetailSheet();
	};

	// The page's h1 and description, in the header and on the empty page (QA
	// 2026-11-29 F13: the empty state replaced the header, so no h1).
	const pageTitle = (
		<div>
			<h1 className="typography-h1">Tenants</h1>
			<p className="mb-0 text-sm text-muted-foreground mt-1">
				Manage your tenant records
			</p>
		</div>
	);

	if (tenants.length === 0) {
		return (
			<div className="p-6 lg:p-8 bg-background min-h-full">
				<BlurFade delay={0.1}>
					<div className="mb-6">{pageTitle}</div>
					<Empty>
						<EmptyMedia className="bg-primary/10 text-primary size-16 rounded-sm mb-6 [&_svg]:size-8">
							<Users />
						</EmptyMedia>
						<EmptyHeader>
							<EmptyTitle>No tenants yet</EmptyTitle>
							<EmptyDescription className="mb-0">
								Tenants are records you keep for your own tracking — they
								don&apos;t log in. Add one to start building a lease.
							</EmptyDescription>
						</EmptyHeader>
						<EmptyContent>
							<div className="flex flex-wrap items-center justify-center gap-3">
								<BulkImportDialog
									config={tenantBulkImportConfig()}
									triggerLabel="Import Tenants"
								/>
								<Button ref={emptyStateActionRef} onClick={handleAddClick}>
									<UserPlus className="size-5 mr-2" />
									Add Your First Tenant
								</Button>
							</div>
						</EmptyContent>
					</Empty>
				</BlurFade>
			</div>
		);
	}

	return (
		<div className="p-6 lg:p-8 bg-background min-h-full">
			{/* Page Header */}
			<BlurFade delay={0.1}>
				<div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 mb-6">
					{pageTitle}
					{/* The actions wrap, and Add Tenant keeps its width: at 320 it
					    shrank beside Import Tenants and its label ran 2.84px past
					    it (66.2-39 fix round 4, Part 8e). */}
					<div className="flex flex-wrap items-center gap-2">
						<BulkImportDialog
							config={tenantBulkImportConfig()}
							triggerLabel="Import Tenants"
						/>
						{/* Export sits with Import in the header: it was a card under
						    the stats, beside an Analytics card the sidebar duplicates
						    (QA 2026-11-29 F45). It downloads the tenants the list
						    shows. */}
						<Button
							type="button"
							variant="outline"
							className="min-h-11"
							onClick={handleExportShown}
							disabled={filteredTenants.length === 0}
						>
							<Download className="size-4" aria-hidden="true" />
							Export Tenants
						</Button>
						<Button onClick={handleAddClick} type="button" className="shrink-0">
							<UserPlus className="size-4" aria-hidden="true" />
							Add Tenant
						</Button>
					</div>
				</div>
			</BlurFade>

			<TenantStats
				totalTenants={totalTenants}
				activeTenants={activeTenants}
				pendingTenants={pendingTenants}
				endedTenants={endedTenants}
			/>

			{/* View Toggle & Filters. tabIndex -1: where focus lands after a
			    confirmed delete (C-01). */}
			<BlurFade delay={0.6}>
				<div
					ref={listRegionRef}
					role="region"
					aria-label="Tenant list"
					tabIndex={-1}
					className="bg-card border border-border rounded-lg overflow-hidden outline-none"
				>
					<TenantToolbar
						searchQuery={searchQuery}
						onSearchChange={setSearchQuery}
						statusFilter={statusFilter}
						onStatusFilterChange={setStatusFilter}
						viewMode={viewMode}
						onViewModeChange={setViewMode}
						filteredCount={filteredTenants.length}
					/>

					{/* Content Area */}
					{viewMode === "table" ? (
						<TenantTable
							tenants={filteredTenants}
							selectedIds={selectedIds}
							onSelectChange={handleSelectChange}
							onSelectAll={handleSelectAll}
							onDeselectAll={handleDeselectAll}
							onView={handleViewTenant}
							onEdit={onEditTenant}
							onDelete={onDeleteTenant}
							onViewLease={onViewLease}
						/>
					) : (
						<TenantGrid
							tenants={filteredTenants}
							selectedIds={selectedIds}
							onSelectChange={handleSelectChange}
							onView={handleViewTenant}
							onEdit={onEditTenant}
							onDelete={onDeleteTenant}
							onContact={onContactTenant}
						/>
					)}

					{/* No results */}
					{filteredTenants.length === 0 && tenants.length > 0 && (
						<Empty>
							<EmptyHeader>
								<EmptyTitle>No tenants match your filters</EmptyTitle>
							</EmptyHeader>
							<EmptyContent>
								<Button variant="ghost" size="sm" onClick={clearFilters}>
									Clear filters
								</Button>
							</EmptyContent>
						</Empty>
					)}
				</div>
			</BlurFade>

			<TenantActionBar
				selectedCount={selectedIds.size}
				isVisible={selectedIds.size > 0}
				onDelete={handleBulkDelete}
				onExport={handleBulkExport}
				onClose={handleDeselectAll}
			/>

			<TenantDetailSheet
				tenant={selectedTenant ?? null}
				isOpen={isDetailSheetOpen}
				onOpenChange={setDetailSheetOpen}
				onEdit={onEditTenant}
				onContact={onContactTenant}
				onViewLease={onViewLease}
			/>
		</div>
	);
}
