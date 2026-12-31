"use client";

import { useQuery } from "@tanstack/react-query";
import {
	AlertTriangle,
	CalendarDays,
	Clock,
	CreditCard,
	DollarSign,
} from "lucide-react";
import { useQueryState } from "nuqs";
import { useCallback, useRef, useState } from "react";
import { DepositCard } from "#components/deposits/deposit-card";
import {
	DocumentsSection,
	type DocumentsSectionHandle,
} from "#components/documents/documents-section";
import { LedgerTab } from "#components/ledger/ledger-tab";
import { DeletedRecord } from "#components/shared/deleted-record";
import { NotFoundPage } from "#components/shared/not-found-page";
import { Card, CardContent } from "#components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "#components/ui/tabs";
import {
	type LeaseDetailRow,
	leaseQueries,
} from "#hooks/api/query-keys/lease-keys";
import { rentLedgerQueries } from "#hooks/api/query-keys/rent-ledger-keys";
import { useCancelSignatureRequestMutation } from "#hooks/api/use-lease-signature-mutations";
import { formatCount } from "#lib/formatters/count";
import { getOrdinalSuffix } from "#lib/formatters/date";
import { createLogger } from "#lib/frontend-logger";
import { isPostgrestNotFound } from "#lib/postgrest-error-handler";
import {
	leaseDetailTabParser,
	toLeaseDetailTab,
} from "#lib/routes/page-tab-param";
import { formatLeaseMoney } from "#lib/utils/currency";
import { generateTimelineEvents } from "./lease-detail-utils";
import { LeaseDetailsSkeleton } from "./lease-details-skeleton";
import { LeaseDetailsTab } from "./lease-details-tab";
import { LeaseHeader } from "./lease-header";
import { LeaseSidebar } from "./lease-sidebar";
import { LeaseTermsTab } from "./lease-terms-tab";
import { LeaseTimelineTab } from "./lease-timeline-tab";

interface LeaseDetailsProps {
	id: string;
}

const logger = createLogger({ component: "LeaseDetails" });

/** The unit's property's street address, for the rent-increase notice. */
function propertyAddress(unit: LeaseDetailRow["unit"]): string | null {
	const property = unit?.property;
	if (!property) return null;
	const line1 = property.address_line1.trim();
	const cityState = [property.city.trim(), property.state.trim()]
		.filter(Boolean)
		.join(", ");
	const parts = [line1, cityState].filter(Boolean);
	return parts.length > 0 ? parts.join(", ") : null;
}

export function LeaseDetails({ id }: LeaseDetailsProps) {
	const {
		data: lease,
		isLoading,
		isError,
		error,
	} = useQuery(leaseQueries.detail(id));
	// The Timeline tab's other two sources, fetched alongside the detail so the
	// tab opens without a second wait: the lease's lifecycle activity rows and
	// its ledger entries.
	const history = useQuery(leaseQueries.history(id));
	// The factory's own gate (a UUID id) plus the lease being tracked: an
	// untracked lease has no ledger, so its RPC is skipped. The Ledger tab reads
	// the same key, so whichever tab loads first fills the other's cache.
	const isTracked = lease?.ledger_start_date != null;
	const ledgerOptions = rentLedgerQueries.entries(id);
	const ledgerEnabled = isTracked && ledgerOptions.enabled === true;
	const ledger = useQuery({ ...ledgerOptions, enabled: ledgerEnabled });

	const cancelSignature = useCancelSignatureRequestMutation();
	// The header's "Upload signed copy" opens this page's Documents picker.
	const documentsRef = useRef<DocumentsSectionHandle>(null);

	// The tab lives in `?tab=` (66.5 D-10a): the rent roll's unit and Start
	// tracking links, the rent_late notification and the late-rent alert
	// email's Open the ledger button open `?tab=ledger`. A page opened on a tab
	// other than Details scrolls the tab list into view once, instantly, so
	// the ledger is not below the four metric tiles at 320px (UI-15). The list
	// mounts only once the lease has loaded, so this runs from its ref, not a
	// mount effect; the flag keeps a remount (or React's dev double-invoke)
	// from scrolling again, and a click never scrolls because the list is
	// already mounted by then. The list's scroll-mt-20 (80px) clears the app
	// header, sticky at the top at 56px, with a 24px gap, as the lease
	// wizard's does: with no scroll margin the scroll parked the tabs under
	// the header (66.5-24). The scroll waits a frame, so Next's own route
	// scroll (a parent's layout effect, after this ref) cannot undo it, and is
	// "instant": `html` has scroll-behavior: smooth, which a default scroll
	// would animate.
	const [tab, setTab] = useQueryState("tab", leaseDetailTabParser);
	const scrolledToTabsRef = useRef(false);
	const openedOnDetails = useRef(tab === "details");
	const tabListRef = useCallback((node: HTMLDivElement | null) => {
		if (!node || scrolledToTabsRef.current) return;
		scrolledToTabsRef.current = true;
		if (!openedOnDetails.current) {
			requestAnimationFrame(() =>
				node.scrollIntoView({ block: "start", behavior: "instant" }),
			);
		}
	}, []);

	// The lease this page has shown live. When that lease is deleted while
	// the page is open (the late notice dialog's lease_not_found refreshes it,
	// or a refetch after a delete elsewhere), the page swaps to DeletedRecord,
	// the controls the owner was using go with the live page, and focus moves
	// to its way back. A deleted lease the page opened on (a bookmark, an old
	// link) moves no focus. Render-phase state, as the rent roll's framed
	// flag: the React Compiler rules out reading a ref during render.
	const [shownLiveId, setShownLiveId] = useState<string | null>(null);

	if (isLoading) {
		return <LeaseDetailsSkeleton />;
	}

	if (isPostgrestNotFound(error)) {
		return (
			<NotFoundPage dashboardHref="/leases" dashboardLabel="Back to leases" />
		);
	}

	if (isError || !lease) {
		logger.error("Failed to load lease details", {
			action: "loadLeaseDetails",
			error,
		});

		return (
			// The Card pads itself (py-6, CardContent px-6): a v3 p-6 here doubled
			// the top and bottom. mb-0: the message is the last child.
			<Card className="border-destructive/50 bg-destructive/10">
				<CardContent className="text-center">
					<AlertTriangle className="mx-auto h-10 w-10 text-destructive mb-3" />
					<h3 className="text-lg font-semibold text-destructive-text mb-2">
						Unable to load lease
					</h3>
					<p className="mb-0 text-muted-foreground">
						Something went wrong while loading this lease. Please refresh and
						try again.
					</p>
				</CardContent>
			</Card>
		);
	}

	if (lease.lease_status === "inactive") {
		return (
			<DeletedRecord
				noun="lease"
				listHref="/leases"
				listLabel="Leases"
				focusOnMount={shownLiveId === lease.id}
			/>
		);
	}

	if (shownLiveId !== lease.id) setShownLiveId(lease.id);

	const handleCancelSignature = async () => {
		await cancelSignature.mutateAsync(lease.id);
	};

	const timeline = generateTimelineEvents(
		lease,
		ledger.data ?? [],
		history.data ?? [],
	);
	// The tenant and the unit come from the lease's own embeds. The tenant and
	// unit lists hold only the 50 newest non-inactive rows, so a lease on an
	// owner's 51st tenant or unit, or a deleted one, found neither there: no
	// tenant, unit card or View Unit link, no Send for Signature on a draft.
	const { tenant, unit } = lease;

	return (
		<div className="@container/lease-detail space-y-6">
			{/* Header with status and actions */}
			<LeaseHeader
				lease={lease}
				tenant={tenant}
				unitName={unit?.unit_number ?? null}
				propertyName={unit?.property?.name ?? null}
				propertyAddress={propertyAddress(unit)}
				onCancelSignature={handleCancelSignature}
				isCancelling={cancelSignature.isPending}
				onUploadSignedCopy={() => documentsRef.current?.openFilePicker()}
			/>

			{/* Main content grid. Its columns step on the page's own width, not
			    the viewport's: at lg with the rail expanded the sidebar column
			    was 210px, and its Maintenance Requests button's label ran
			    8.69px past the button (66.2-39 fix round 4, Part 8e). Three
			    columns from 56rem, where the sidebar is 282.67px (at 1280 with
			    the rail expanded, 320px; at 1024, one column). */}
			<div className="grid grid-cols-1 gap-6 @min-[56rem]/lease-detail:grid-cols-3">
				{/* Left column - Main details */}
				<div className="@min-[56rem]/lease-detail:col-span-2 space-y-6">
					{/* Key metrics: 16px tiles, py-4 on the Card and px-4 on its
					    content (the v4 Card pads itself; a v3 p-4 here added to
					    it). mb-0: each figure is its tile's last child. The columns
					    step on this column's own width, which the rail and the
					    sidebar beside it set (66.2-39 fix round 4, Part 8c): two
					    once a tile holds Security Deposit's label on one line and
					    $1,234,567.00 (130.44px), four once four do. At lg the grid
					    put four in two-thirds of the page: at 1024 with the rail
					    expanded a tile held 109px, owner A's $1,500.00 overflowed
					    it, and Security Deposit wrapped, shrinking its icon to 11px
					    and dropping its figure 20px below the others'. */}
					<div className="@container/lease-metrics">
						<div className="grid grid-cols-1 gap-4 @min-[22.5rem]/lease-metrics:grid-cols-2 @min-[45.5rem]/lease-metrics:grid-cols-4">
							<Card className="py-4">
								<CardContent className="px-4">
									<div className="flex items-center gap-2 text-muted-foreground text-sm mb-1">
										<DollarSign className="w-4 h-4 shrink-0" />
										Monthly Rent
									</div>
									<p className="mb-0 whitespace-nowrap text-xl font-semibold tabular-nums">
										{formatLeaseMoney(lease.rent_amount)}
									</p>
								</CardContent>
							</Card>
							<Card className="py-4">
								<CardContent className="px-4">
									<div className="flex items-center gap-2 text-muted-foreground text-sm mb-1">
										<CreditCard className="w-4 h-4 shrink-0" />
										Security Deposit
									</div>
									<p className="mb-0 whitespace-nowrap text-xl font-semibold tabular-nums">
										{formatLeaseMoney(lease.security_deposit)}
									</p>
								</CardContent>
							</Card>
							<Card className="py-4">
								<CardContent className="px-4">
									<div className="flex items-center gap-2 text-muted-foreground text-sm mb-1">
										<CalendarDays className="w-4 h-4 shrink-0" />
										Payment Day
									</div>
									<p className="mb-0 whitespace-nowrap text-xl font-semibold">
										{lease.payment_day
											? `${lease.payment_day}${getOrdinalSuffix(lease.payment_day)} of month`
											: "N/A"}
									</p>
								</CardContent>
							</Card>
							<Card className="py-4">
								<CardContent className="px-4">
									<div className="flex items-center gap-2 text-muted-foreground text-sm mb-1">
										<Clock className="w-4 h-4 shrink-0" />
										Grace Period
									</div>
									<p className="mb-0 whitespace-nowrap text-xl font-semibold">
										{lease.grace_period_days
											? formatCount(lease.grace_period_days, "day")
											: "None"}
									</p>
								</CardContent>
							</Card>
						</div>
					</div>

					{/* Tabbed content */}
					<Tabs
						value={tab}
						onValueChange={(value) => {
							void setTab(toLeaseDetailTab(value));
						}}
						className="w-full"
					>
						<TabsList
							ref={tabListRef}
							className="grid w-full grid-cols-4 scroll-mt-20"
						>
							<TabsTrigger value="details">Details</TabsTrigger>
							<TabsTrigger value="ledger">Ledger</TabsTrigger>
							<TabsTrigger value="timeline">Timeline</TabsTrigger>
							<TabsTrigger value="terms">Terms</TabsTrigger>
						</TabsList>

						<TabsContent value="details" className="mt-4">
							<LeaseDetailsTab lease={lease} tenant={tenant} unit={unit} />
						</TabsContent>

						<TabsContent value="ledger" className="mt-4">
							{/* No ledger_start_date means the owner has not started tracking
							    this lease, so the tab shows its empty state instead of an
							    all-zero ledger (D-04). */}
							<LedgerTab
								leaseId={lease.id}
								ledgerStart={lease.ledger_start_date}
								lease={lease}
							/>
						</TabsContent>

						<TabsContent value="timeline" className="mt-4">
							<LeaseTimelineTab
								events={timeline.events}
								ledgerCapped={timeline.ledgerCapped}
								isLoading={
									// isLoading, not isPending: a disabled or paused query
									// stays pending, and the tab would never leave its
									// skeleton.
									history.isLoading || (ledgerEnabled && ledger.isLoading)
								}
								historyError={history.isError}
								ledgerError={ledgerEnabled && ledger.isError}
							/>
						</TabsContent>

						<TabsContent value="terms" className="mt-4">
							<LeaseTermsTab lease={lease} />
						</TabsContent>
					</Tabs>
				</div>

				{/* Right column - Sidebar */}
				<div className="space-y-4">
					<LeaseSidebar lease={lease} unit={unit} />
					<DepositCard
						leaseId={lease.id}
						agreedDeposit={lease.security_deposit ?? 0}
						propertyId={unit?.property_id ?? null}
						propertyState={unit?.property?.state ?? null}
					/>
				</div>
			</div>

			{/* Filed as Lease by default: the signed copy is the usual upload. */}
			<DocumentsSection
				ref={documentsRef}
				entityType="lease"
				entityId={lease.id}
				defaultCategory="lease"
			/>
		</div>
	);
}
