"use client";

/**
 * Leases Page
 *
 * Uses Zustand store for state management (useLeasesStore).
 * See stores/leases-store.ts for state structure.
 */

import { FileText, Plus } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useQueryState } from "nuqs";
import { Suspense, useEffect } from "react";
import {
	LeaseInsightsSection,
	LeaseInsightsSkeleton,
} from "#components/analytics/lease-insights-section";
import { BulkImportDialog } from "#components/bulk-import/bulk-import-dialog";
import { leaseBulkImportConfig } from "#components/leases/bulk-import-config";
import { LeasesDialogs } from "#components/leases/dialogs/leases-dialogs";
import {
	isActiveLease,
	type LeaseDisplay,
	matchesLeaseStatusFilter,
	transformLease,
} from "#components/leases/table/lease-utils";
import { LeasesPageSkeleton } from "#components/leases/table/leases-page-skeleton";
import { LeasesTable } from "#components/leases/table/leases-table";
import { OwnerErrorBox } from "#components/shared/owner-error-box";
import { BlurFade } from "#components/ui/blur-fade";
import { Button } from "#components/ui/button";
import {
	Empty,
	EmptyDescription,
	EmptyHeader,
	EmptyMedia,
	EmptyTitle,
} from "#components/ui/empty";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "#components/ui/tabs";
import { useLeaseList } from "#hooks/api/use-lease";
import { pageTabParser, toPageTab } from "#lib/routes/page-tab-param";
import { useLeasesStore } from "#stores/leases-store";
import { LeasesStatCards } from "./leases-stat-cards";

// Fetch bound for the leases list. The whole realistic dataset is loaded in a
// single page and search / sort / pagination run client-side — client-side
// tenant & property name search (LEASE-01) needs the full set loaded, so a
// per-page server fetch is intentionally NOT used.
// DOCUMENTED LIMIT: an owner with more than 1000 leases would have rows beyond
// this cap unreachable and would need a future dedicated search RPC (server-side
// search + pagination). Realistic owner lease volumes are far below 1000.
const LEASES_FETCH_CAP = 1000;

export default function LeasesPage() {
	const router = useRouter();
	// Tab state in the URL, shallow (QA 2026-11-28 C-08)
	const [activeTab, setActiveTab] = useQueryState("tab", pageTabParser);

	// Get state and actions from Zustand store
	const {
		searchQuery,
		setSearchQuery,
		statusFilter,
		setStatusFilter,
		sortField,
		sortDirection,
		toggleSort,
		selectedRows,
		toggleSelectAll,
		toggleSelect,
		clearSelection,
		currentPage,
		setCurrentPage,
		itemsPerPage,
		selectedLeaseId,
		showRenewDialog,
		showTerminateDialog,
		openRenewDialog,
		openTerminateDialog,
		closeRenewDialog,
		closeTerminateDialog,
		closeAllDialogs,
		pruneSelection,
	} = useLeasesStore();

	const handleTabChange = (value: string) => {
		void setActiveTab(toPageTab(value));
	};

	const {
		data: leasesResponse,
		isLoading,
		error,
	} = useLeaseList({ limit: LEASES_FETCH_CAP, offset: 0 });
	const rawLeases = leasesResponse?.data ?? [];

	const leases: LeaseDisplay[] = (() => {
		return rawLeases.map((lease) => transformLease(lease));
	})();

	// True total from the PostgREST count (accurate even when the fetch is
	// windowed to the cap), never the current-page length.
	const totalLeases = leasesResponse?.total ?? leases.length;
	// Every active lease, the ones ending soon included (P1-4): Expiring Soon
	// is a subset of Active, so Active reads what the dashboard reads.
	const activeLeases = leases.filter(isActiveLease).length;
	const expiringLeases = leases.filter((l) => l.status === "expiring").length;
	const pendingLeases = leases.filter(
		(l) => l.status === "pending_signature",
	).length;

	// Every fetched lease in the table's order. The table shows the ones the
	// search and status filter keep; the selection bar's Export writes every
	// selected lease from this list, one a filter hides included (a filter
	// never clears the selection), in the same order.
	const orderedLeases = [...leases].sort((a, b) => {
		// A month-to-month lease has no end date (QA 2026-11-29 F36): by end
		// date it sorts after every dated lease, in either direction.
		if (sortField === "endDate" && (a.endDate === null || b.endDate === null)) {
			return Number(a.endDate === null) - Number(b.endDate === null);
		}
		const cmp: Record<string, number> = {
			tenant: a.tenantName.localeCompare(b.tenantName),
			property: a.propertyName.localeCompare(b.propertyName),
			startDate:
				new Date(a.startDate).getTime() - new Date(b.startDate).getTime(),
			// Both dated here, YYYY-MM-DD, which sorts as text.
			endDate: (a.endDate ?? "").localeCompare(b.endDate ?? ""),
			rent: a.rentAmount - b.rentAmount,
			status: a.status.localeCompare(b.status),
		};
		return sortDirection === "asc"
			? (cmp[sortField] ?? 0)
			: -(cmp[sortField] ?? 0);
	});

	const sortedLeases = orderedLeases.filter((l) => {
		if (searchQuery) {
			const query = searchQuery.toLowerCase();
			if (
				!(l.tenantName ?? "").toLowerCase().includes(query) &&
				!(l.propertyName ?? "").toLowerCase().includes(query)
			)
				return false;
		}
		if (!matchesLeaseStatusFilter(l, statusFilter)) return false;
		return true;
	});

	const totalPages = Math.ceil(sortedLeases.length / itemsPerPage);
	// STATE-01: clamp to the recomputed totalPages BEFORE slicing so the slice
	// can never land out of range — even for a single frame — when a stale
	// stored page survives a dataset shrink (the write-back effect below then
	// reconciles the store).
	const effectivePage = Math.min(currentPage, Math.max(1, totalPages));
	const paginatedLeases = sortedLeases.slice(
		(effectivePage - 1) * itemsPerPage,
		effectivePage * itemsPerPage,
	);

	const handleView = (id: string) => router.push(`/leases/${id}`);
	const handleEdit = (id: string) => router.push(`/leases/${id}/edit`);

	// Derive the selected lease entity fresh from the query-backed list (STATE-03)
	const selectedLease =
		leases.find((l) => l.id === selectedLeaseId)?.original ?? null;

	// Write the clamp back to the store when they diverge (keeps footer/counter
	// consistent). STATE-01: only during a loaded render — on the isLoading
	// render sortedLeases is transiently [], so effectivePage collapses to 1 and
	// would clobber a valid stored page (losing the user's page position on a
	// cold remount after the list query's gcTime).
	useEffect(() => {
		if (!isLoading && effectivePage !== currentPage) {
			setCurrentPage(effectivePage);
		}
	}, [isLoading, effectivePage, currentPage, setCurrentPage]);

	// Prune stale selections against the fetched id set (STATE-01/05/12 class fix)
	useEffect(() => {
		// STATE-01: only prune once the list has actually loaded. This effect
		// runs even on the isLoading render (effects fire after commit, before
		// the early-return matters), where `leases` is transiently [] — pruning
		// then would wipe a surviving cross-navigation selection with
		// pruneSelection([]). Prune against the FULL fetched list (not the
		// filtered/sorted view) so a filter never wipes a merely-hidden row;
		// only genuinely absent (deleted) ids drop.
		if (!isLoading) {
			pruneSelection(leases.map((l) => l.id));
		}
	}, [leases, isLoading, pruneSelection]);

	// Close dialogs on unmount (STATE-03: kills back/forward auto-reopen)
	useEffect(() => closeAllDialogs, [closeAllDialogs]);

	const handleRenew = (lease: LeaseDisplay) => {
		openRenewDialog(lease.id);
	};

	const handleTerminate = (lease: LeaseDisplay) => {
		openTerminateDialog(lease.id);
	};

	if (isLoading) return <LeasesPageSkeleton />;

	if (error) {
		return (
			<div className="p-6 lg:p-8 bg-background min-h-full">
				<OwnerErrorBox
					title="Error Loading Leases"
					message="Failed to load leases"
				/>
			</div>
		);
	}

	// The page's h1 and description, in the header and on the empty page (QA
	// 2026-11-29 F13: the empty state replaced the header, so no h1).
	const pageTitle = (
		<div>
			<h1 className="typography-h1">Leases</h1>
			<p className="mb-0 text-sm text-muted-foreground mt-1">
				Manage lease agreements and renewals
			</p>
		</div>
	);

	if (leases.length === 0)
		return (
			<div className="p-6 lg:p-8 bg-background min-h-full">
				<BlurFade delay={0.1}>
					<div className="mb-6">{pageTitle}</div>
					<Empty>
						<EmptyMedia className="bg-primary/10 text-primary size-16 rounded-sm mb-6 [&_svg]:size-8">
							<FileText />
						</EmptyMedia>
						<EmptyHeader>
							<EmptyTitle>No leases yet</EmptyTitle>
							<EmptyDescription className="mb-0">
								Create a lease between one of your properties and a tenant
								record to start tracking dates, rent, and deposits.
							</EmptyDescription>
						</EmptyHeader>
						{/* Import from the empty page too: it is where a landlord
					    moving existing leases in starts. */}
						<div className="flex flex-wrap items-center justify-center gap-3 mt-2">
							<BulkImportDialog
								config={leaseBulkImportConfig()}
								triggerLabel="Import Leases"
							/>
							<Button asChild>
								<Link href="/leases/new">
									<Plus className="size-4" aria-hidden="true" />
									Create First Lease
								</Link>
							</Button>
						</div>
					</Empty>
				</BlurFade>
			</div>
		);

	return (
		<div className="p-6 lg:p-8 bg-background min-h-full">
			<BlurFade delay={0.1}>
				<div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 mb-6">
					{pageTitle}
					{/* Wraps at 320px, as on properties and tenants: the Button
					    primitive keeps each label on one line (no-wrap), so the two
					    no longer fit one row there. */}
					<div className="flex flex-wrap items-center gap-2">
						<BulkImportDialog
							config={leaseBulkImportConfig()}
							triggerLabel="Import Leases"
						/>
						<Button asChild>
							<Link href="/leases/new">
								<Plus className="size-4" aria-hidden="true" />
								New Lease
							</Link>
						</Button>
					</div>
				</div>
			</BlurFade>

			<LeasesStatCards
				totalLeases={totalLeases}
				activeLeases={activeLeases}
				expiringLeases={expiringLeases}
				pendingLeases={pendingLeases}
			/>

			<Tabs
				value={activeTab}
				onValueChange={handleTabChange}
				className="w-full"
			>
				<TabsList className="mb-4">
					<TabsTrigger value="overview">Overview</TabsTrigger>
					<TabsTrigger value="insights">Insights</TabsTrigger>
				</TabsList>

				<TabsContent value="overview">
					<LeasesTable
						leases={sortedLeases}
						allLeases={orderedLeases}
						paginatedLeases={paginatedLeases}
						searchQuery={searchQuery}
						statusFilter={statusFilter}
						sortField={sortField}
						sortDirection={sortDirection}
						selectedRows={selectedRows}
						currentPage={effectivePage}
						totalPages={totalPages}
						itemsPerPage={itemsPerPage}
						onSearchChange={setSearchQuery}
						onStatusFilterChange={setStatusFilter}
						onSort={toggleSort}
						onToggleSelectAll={() =>
							toggleSelectAll(sortedLeases.map((l) => l.id))
						}
						onToggleSelect={toggleSelect}
						onPageChange={setCurrentPage}
						onView={handleView}
						onEdit={handleEdit}
						onRenew={handleRenew}
						onTerminate={handleTerminate}
						onClearSelection={clearSelection}
					/>
				</TabsContent>

				<TabsContent value="insights">
					<Suspense fallback={<LeaseInsightsSkeleton />}>
						<LeaseInsightsSection />
					</Suspense>
				</TabsContent>
			</Tabs>

			<LeasesDialogs
				selectedLease={selectedLease}
				showRenewDialog={showRenewDialog}
				showTerminateDialog={showTerminateDialog}
				onRenewOpenChange={(open) => {
					if (!open) closeRenewDialog();
				}}
				onTerminateOpenChange={(open) => {
					if (!open) closeTerminateDialog();
				}}
				onRenewSuccess={closeRenewDialog}
				onTerminateSuccess={closeTerminateDialog}
			/>
		</div>
	);
}
