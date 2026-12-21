"use client";

/**
 * The Rent Roll page (66.5 ROLL-01, ROLL-04, UI-SPEC S1, D-06..D-10): what
 * each unit's tenant owes for one month, grouped by property, from the rent
 * ledger, with its totals and CSV and PDF exports.
 *
 * - One RPC (`rentRollQueries.month`) returns the rows, the per-property
 *   subtotals and the totals, already summed in SQL; nothing here adds a
 *   figure up. An untracked lease's figures are null and show as text, and a
 *   month with no tracked lease shows a callout instead of the strip, so no
 *   money total reads $0.00 for want of data (UI-11).
 * - The month lives in `?month=YYYY-MM` (UI-02): a pick pushes history so
 *   Back steps back through months, and the owner's current month leaves no
 *   param. A malformed or future value, the current month spelled out, or a
 *   month before the owner's earliest ledger month is dropped with replace,
 *   and the current month shows. A past month is checked against the floor
 *   its own response carries; until then the page shows the last month that
 *   loaded (keepPreviousData) when that month may be shown, else the
 *   skeleton, never the past month's own rows.
 * - The previous month stays on screen while the next loads
 *   (keepPreviousData); the exports wait for the current month's own result,
 *   so a file always holds exactly the month on screen (D-08). jsPDF loads
 *   only when Export PDF is clicked. Every plan can export (D-09).
 * - The page skeleton stands in only until there is first something to show
 *   (a roll or the load error). After that, a load with nothing to show (a
 *   retry, or a month picked after a failed first load) keeps the header and
 *   the table card and shows the skeleton rows inside the card, so the picker
 *   and the card's heading stay mounted. Try again moves focus to that
 *   heading before it retries, as the button leaves the DOM once the retry
 *   starts.
 * - A late row, and only a late row, offers Send late notice (UI-10, D-17),
 *   which opens the late notice dialog for that row's lease. The dialog is
 *   mounted only while a lease is chosen, and stays on that lease if a
 *   refetch moves the row out of late while it is open. The table card's
 *   heading is its returnFocusTo: focus goes there on a close once that
 *   refetch has taken the row's button, and when the dialog closes on a
 *   deleted lease, whose refetch takes the row (UI-SPEC S6 Focus).
 * - Bulk actions (fix list P3 UX-2, UX-3): the leases with a balance unpaid this
 *   month can be checked and marked paid together, and every lease with no
 *   ledger started at once (`RentRollBulkActions`).
 *
 * Data loads in the browser; the (owner) route group renders no gate, so
 * `/rent-roll` is private only through PRIVATE_ROUTE_PREFIXES (D-07).
 */

import { useQuery } from "@tanstack/react-query";
import {
	AlertTriangle,
	DollarSign,
	FileDown,
	FileSpreadsheet,
	LoaderCircle,
	Plus,
	ReceiptText,
	Scale,
	TableProperties,
	TriangleAlert,
} from "lucide-react";
import Link from "next/link";
import { useQueryState } from "nuqs";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { ReportExportButton } from "#app/(owner)/reports/report-export-button";
import { MetricCard } from "#components/ledger/ledger-metric-card";
import { LateNoticeDialog } from "#components/notices/late-notice-dialog";
import { MonthPicker } from "#components/rent-roll/month-picker";
import {
	payableLeases,
	untrackedLeaseIds,
} from "#components/rent-roll/rent-roll-bulk";
import { RentRollBulkActions } from "#components/rent-roll/rent-roll-bulk-actions";
import {
	buildRentRollCsv,
	buildRentRollReport,
	rentRollFilename,
} from "#components/rent-roll/rent-roll-export";
import { rentRollMonthLabel } from "#components/rent-roll/rent-roll-month";
import { RentRollTable } from "#components/rent-roll/rent-roll-table";
import { BlurFade } from "#components/ui/blur-fade";
import { Button } from "#components/ui/button";
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "#components/ui/card";
import {
	Empty,
	EmptyContent,
	EmptyDescription,
	EmptyHeader,
	EmptyMedia,
	EmptyTitle,
} from "#components/ui/empty";
import { Skeleton } from "#components/ui/skeleton";
import {
	RENT_ROLL_MONTH_PATTERN,
	type RentRoll,
	rentRollQueries,
} from "#hooks/api/query-keys/rent-roll-keys";
import { useLocalToday } from "#hooks/use-local-today";
import { formatCount } from "#lib/formatters/count";
import { formatDate } from "#lib/formatters/date";
import { createLogger } from "#lib/frontend-logger";
import { userFacingErrorMessage } from "#lib/mutation-error-handler";
import { CSV_MIME_TYPE } from "#lib/reports/csv";
import { downloadBlob } from "#lib/reports/download-blob";
import { rentRollMonthParser } from "#lib/routes/page-tab-param";
import { formatCurrency } from "#lib/utils/currency";

const logger = createLogger({ component: "RentRollPage" });

const DROP_MONTH = { history: "replace" as const };

const PAGE_DESCRIPTION =
	"What each unit's tenant owes for the month, from your rent ledger.";

const STRIP_GRID =
	"grid grid-cols-1 gap-4 @min-[22.5rem]/rent-roll-totals:grid-cols-2 @min-[45.5rem]/rent-roll-totals:grid-cols-4";

/** `YYYY-MM` of a roll's `YYYY-MM-01`. */
function monthOf(day: string): string {
	return day.slice(0, 7);
}

/**
 * Whether a roll may be shown: the current month always; a past month only
 * from the owner's earliest ledger month on (never when nothing was ever
 * tracked). Holds back a below-floor month's rows, as a response and as the
 * placeholder while the current month loads after it is dropped.
 */
function isShowable(roll: RentRoll, currentMonth: string): boolean {
	const month = monthOf(roll.month);
	if (month === currentMonth) return true;
	return (
		month < currentMonth &&
		roll.earliestMonth !== null &&
		month >= monthOf(roll.earliestMonth)
	);
}

/** The table card's skeleton rows (States Matrix S1). */
function RentRollRowsSkeleton() {
	return (
		<div className="space-y-2 p-4">
			{[0, 1, 2, 3, 4, 5].map((row) => (
				<Skeleton key={row} className="h-14 w-full" />
			))}
		</div>
	);
}

/** The first-load skeleton (States Matrix S1): header, strip, table card. */
function RentRollPageSkeleton() {
	return (
		<div className="p-6 lg:p-8 bg-background min-h-full">
			<div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-4 mb-6">
				<div className="space-y-2">
					<Skeleton className="h-8 w-40" />
					<Skeleton className="h-4 w-72" />
				</div>
				<Skeleton className="h-11 w-64" />
			</div>
			<div className="space-y-6">
				<div className="@container/rent-roll-totals">
					<div className={STRIP_GRID}>
						{[0, 1, 2, 3].map((tile) => (
							<Skeleton key={tile} className="h-22 w-full" />
						))}
					</div>
				</div>
				<Card>
					<RentRollRowsSkeleton />
				</Card>
			</div>
		</div>
	);
}

/**
 * A strip figure. The strip shows only with a tracked lease, where SQL always
 * sends a figure (the mapper rejects a null there); a null still reads as text,
 * never as $0.00 (ROLL-04).
 */
function stripFigure(value: number | null): string {
	return value === null ? "Not tracked" : formatCurrency(value);
}

/** The strip's note: the as-of day, and the untracked leases it leaves out. */
function stripNote(roll: RentRoll): string {
	const base = `Balances as of ${formatDate(roll.today)}. Totals cover tracked leases only.`;
	const untracked = roll.totals.untrackedLeases;
	if (untracked === 0) return base;
	return `${base} ${formatCount(untracked, "lease")} not tracked ${untracked === 1 ? "is" : "are"} left out.`;
}

export default function RentRollPage() {
	const today = useLocalToday();
	const currentMonth = today.slice(0, 7);
	const [monthParam, setMonthParam] = useQueryState(
		"month",
		rentRollMonthParser,
	);

	// The URL is input. Malformed, future and current-month values are
	// dropped before any query; a past month is queried, then checked against
	// the floor its response carries.
	const requested =
		monthParam !== null &&
		RENT_ROLL_MONTH_PATTERN.test(monthParam) &&
		monthParam < currentMonth
			? monthParam
			: null;
	const month = requested ?? currentMonth;

	const rollQuery = useQuery(rentRollQueries.month(month, today));
	const { data, isPlaceholderData, isFetching, isLoading, isError, refetch } =
		rollQuery;
	// Only the bulk start reads it, and that is on the current month only.
	const upcomingLedgers = useQuery({
		...rentRollQueries.upcomingLedgers(today),
		enabled: month === currentMonth,
	});
	// Whether the result is this month's own, not the previous month kept on
	// screen while this one loads: only it may be exported or decide the floor.
	const current = data !== undefined && !isPlaceholderData;
	const belowFloor =
		current && requested !== null && !isShowable(data, currentMonth);
	const shown =
		data !== undefined && isShowable(data, currentMonth) && !belowFloor
			? data
			: undefined;

	const dropMonth = (monthParam !== null && requested === null) || belowFloor;
	useEffect(() => {
		if (dropMonth) void setMonthParam(null, DROP_MONTH);
	}, [dropMonth, setMonthParam]);

	const [pdfPending, setPdfPending] = useState(false);
	const exportInFlight = useRef(false);
	const [noticeLeaseId, setNoticeLeaseId] = useState<string | null>(null);
	// The leases checked for the bulk Mark paid, with the month they were
	// checked on: a selection never follows the owner to another month.
	const [checked, setChecked] = useState<{
		month: string;
		ids: ReadonlySet<string>;
	}>({ month: "", ids: new Set() });
	const [framed, setFramed] = useState(false);
	// Where Try again moves focus, and where the late notice dialog returns it
	// when the row that opened it has gone, or is going (a deleted lease): the
	// card's heading outlives both.
	const tableHeadingRef = useRef<HTMLHeadingElement>(null);

	const loadFailed = isError && data === undefined;
	// Once there has been something to show (a roll or the load error), a
	// load with nothing to show keeps the page, with the skeleton rows in the
	// table card. The page skeleton would unmount the header and the card's
	// heading, and with them whatever held focus.
	if (!framed && (shown !== undefined || loadFailed)) setFramed(true);
	const exportable = current && shown !== undefined ? shown : undefined;
	const exportUnavailableReason = loadFailed
		? "The rent roll couldn't be loaded."
		: exportable === undefined
			? "The rent roll is still loading."
			: exportable.totals.units === 0
				? "There's nothing to export for this month."
				: null;

	const exportFailed = (error: unknown) => {
		logger.error("Rent roll export failed", {
			error: error instanceof Error ? error.message : String(error),
		});
		toast.error("Couldn't export the rent roll", {
			description: userFacingErrorMessage(error, "Please try again."),
		});
	};

	// Synchronous, so it needs no in-flight guard: it works while a PDF
	// builds, and its button never looks available while ignoring a click.
	const exportCsv = () => {
		if (!exportable) return;
		try {
			downloadBlob(
				new Blob([buildRentRollCsv(exportable)], { type: CSV_MIME_TYPE }),
				rentRollFilename(monthOf(exportable.month), "csv"),
			);
		} catch (error) {
			exportFailed(error);
		}
	};

	const exportPdf = async () => {
		if (!exportable || exportInFlight.current) return;
		exportInFlight.current = true;
		setPdfPending(true);
		try {
			// jsPDF loads here, on the click, never with the page.
			const { generatePdfBlob } = await import("#lib/reports/generate-pdf");
			downloadBlob(
				generatePdfBlob(buildRentRollReport(exportable, exportable.today)),
				rentRollFilename(monthOf(exportable.month), "pdf"),
			);
		} catch (error) {
			exportFailed(error);
		} finally {
			exportInFlight.current = false;
			setPdfPending(false);
		}
	};

	if (!framed && shown === undefined && !loadFailed) {
		return <RentRollPageSkeleton />;
	}

	// The picker always offers the month it shows: after a load error the
	// floor is unknown, so the month asked for stands in for it.
	const floor = shown?.earliestMonth ? monthOf(shown.earliestMonth) : null;
	const pickerFloor =
		month < currentMonth && (floor === null || month < floor) ? month : floor;

	const shownMonthLabel = rentRollMonthLabel(
		shown ? monthOf(shown.month) : month,
	);
	const hasUnits = shown !== undefined && shown.totals.units > 0;
	const tracked = shown !== undefined && shown.totals.trackedLeases > 0;

	// The bulk actions act on the month's own rows only, never on the previous
	// month's while the next one loads. A lease that is no longer payable
	// drops out of the selection; one that could not be marked paid stays.
	const shownMonth = exportable ? monthOf(exportable.month) : month;
	const payable = exportable ? payableLeases(exportable) : [];
	const checkedIds: ReadonlySet<string> =
		checked.month === shownMonth ? checked.ids : new Set();
	const selected = payable.filter(({ leaseId }) => checkedIds.has(leaseId));
	const allSelected = selected.length === payable.length;
	// Until it is known which ledgers start later, none is offered: starting
	// one of those again fails.
	const untracked =
		exportable && upcomingLedgers.data && shownMonth === currentMonth
			? untrackedLeaseIds(exportable, upcomingLedgers.data)
			: [];
	const check = (ids: Iterable<string>) =>
		setChecked({ month: shownMonth, ids: new Set(ids) });
	const selection = {
		selectedIds: checkedIds,
		onToggle: (leaseId: string) => {
			const next = new Set(checkedIds);
			if (!next.delete(leaseId)) next.add(leaseId);
			check(next);
		},
		onToggleAll: () =>
			check(allSelected ? [] : payable.map(({ leaseId }) => leaseId)),
		allSelected,
	};

	return (
		<div className="p-6 lg:p-8 bg-background min-h-full">
			<BlurFade delay={0.1}>
				<div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-4 mb-6">
					<div>
						<h1 className="typography-h1">Rent Roll</h1>
						<p className="mb-0 mt-1 text-sm text-muted-foreground">
							{PAGE_DESCRIPTION}
						</p>
					</div>
					<div className="flex flex-wrap items-center gap-2">
						<MonthPicker
							month={month}
							currentMonth={currentMonth}
							earliestMonth={pickerFloor}
							onChange={(next) => {
								void setMonthParam(next === currentMonth ? null : next);
							}}
						/>
						<ReportExportButton
							label="Export CSV"
							icon={FileSpreadsheet}
							onExport={exportCsv}
							unavailableReason={exportUnavailableReason}
						/>
						<ReportExportButton
							label="Export PDF"
							icon={FileDown}
							onExport={() => {
								void exportPdf();
							}}
							unavailableReason={exportUnavailableReason}
							pending={pdfPending}
						/>
					</div>
				</div>
			</BlurFade>

			<div className="space-y-6">
				{shown && tracked ? (
					<div className="@container/rent-roll-totals">
						<div className={STRIP_GRID}>
							<MetricCard
								icon={DollarSign}
								label={`Charged in ${shownMonthLabel}`}
								value={stripFigure(shown.totals.charged)}
							/>
							<MetricCard
								icon={ReceiptText}
								label="Received"
								value={stripFigure(shown.totals.received)}
							/>
							<MetricCard
								icon={Scale}
								label="Total owed"
								value={stripFigure(shown.totals.totalOwed)}
							/>
							<MetricCard
								icon={TriangleAlert}
								label="Late"
								value={formatCount(shown.totals.lateLeases, "lease")}
								{...(shown.totals.lateLeases > 0
									? { valueClassName: "text-destructive-text" }
									: {})}
							/>
						</div>
						<p className="mb-0 mt-3 text-xs text-muted-foreground">
							{stripNote(shown)}
						</p>
					</div>
				) : hasUnits ? (
					<Card>
						<CardHeader>
							<CardTitle className="text-base">
								{`No lease is tracked for ${shownMonthLabel}`}
							</CardTitle>
							<CardDescription className="mb-0">
								{untracked.length > 0
									? "The rent roll reads your rent ledger. Start tracking all your leases below, or a single lease from its Ledger tab, to see what's charged, received and owed."
									: "The rent roll reads your rent ledger. Start tracking a lease from its Ledger tab to see what's charged, received and owed."}
							</CardDescription>
						</CardHeader>
					</Card>
				) : null}

				<Card
					aria-busy={isFetching || upcomingLedgers.isLoading}
					className="@container/rent-roll"
				>
					<CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 space-y-0">
						{/* A real heading (CardTitle renders a div), sized as
						    CardTitle. tabIndex -1: where Try again and the late
						    notice dialog move focus, as the heading stays through
						    every state of the card. */}
						<h2
							ref={tableHeadingRef}
							tabIndex={-1}
							data-slot="card-title"
							className="flex items-center gap-2 text-base font-medium leading-none outline-none"
						>
							{shownMonthLabel}
							{isFetching && !isLoading ? (
								<LoaderCircle
									className="size-4 animate-spin text-muted-foreground"
									aria-hidden="true"
								/>
							) : null}
						</h2>
						{/* A live region: it names the month, so a month change is
						    announced once that month's own result is in (the counts
						    alone are the same every month). A picked month or a
						    retry that fails is announced there too, out of sight,
						    as the card already shows the error (WCAG 4.1.3). */}
						<p role="status" className="mb-0 text-sm text-muted-foreground">
							{hasUnits ? (
								`${shownMonthLabel}: ${formatCount(shown.totals.units, "unit")} across ${formatCount(shown.totals.properties, "property", "properties")}`
							) : loadFailed ? (
								<span className="sr-only">
									{`${shownMonthLabel}: couldn't load the rent roll.`}
								</span>
							) : (
								""
							)}
						</p>
					</CardHeader>
					{hasUnits ? (
						<p className="mb-0 px-6 text-xs text-muted-foreground">
							{`Charged and Received cover charges due in ${shownMonthLabel}. Earlier balance is what is still owed from before. Lease rent is shown for reference and never added to a total.`}
						</p>
					) : null}
					<RentRollBulkActions
						month={shownMonth}
						canMarkPaid={payable.length > 0}
						selected={selected}
						untrackedLeaseIds={untracked}
						headingRef={tableHeadingRef}
					/>
					<CardContent className="px-0">
						{loadFailed ? (
							<Empty>
								<EmptyMedia className="bg-destructive/10 text-destructive-text size-16 rounded-sm mb-6 [&_svg]:size-8">
									<AlertTriangle aria-hidden="true" />
								</EmptyMedia>
								<EmptyHeader>
									{/* Never a raw PostgREST string: handlePostgrestError
									    logged it. */}
									<EmptyTitle>Couldn't load the rent roll.</EmptyTitle>
								</EmptyHeader>
								<EmptyContent>
									<Button
										type="button"
										variant="outline"
										size="sm"
										onClick={() => {
											// Focus first: the retry replaces this Empty (with
											// the skeleton rows, or the last month that loaded).
											tableHeadingRef.current?.focus();
											void refetch();
										}}
									>
										Try again
									</Button>
								</EmptyContent>
							</Empty>
						) : shown === undefined ? (
							<RentRollRowsSkeleton />
						) : hasUnits ? (
							<RentRollTable
								roll={shown}
								{...(payable.length > 0 ? { selection } : {})}
								onSendLateNotice={(row) => {
									if (row.leaseId) setNoticeLeaseId(row.leaseId);
								}}
							/>
						) : (
							<Empty>
								<EmptyMedia className="bg-primary/10 text-primary-text size-16 rounded-sm mb-6 [&_svg]:size-8">
									<TableProperties aria-hidden="true" />
								</EmptyMedia>
								<EmptyHeader>
									<EmptyTitle>No units yet</EmptyTitle>
									<EmptyDescription className="mb-0">
										Add a property and its units to see what each tenant owes,
										month by month.
									</EmptyDescription>
								</EmptyHeader>
								<EmptyContent>
									<Button asChild>
										<Link href="/properties/new">
											<Plus className="size-4" aria-hidden="true" />
											Add property
										</Link>
									</Button>
								</EmptyContent>
							</Empty>
						)}
					</CardContent>
				</Card>
			</div>

			{noticeLeaseId !== null ? (
				<LateNoticeDialog
					key={noticeLeaseId}
					open
					onOpenChange={(open) => {
						if (!open) setNoticeLeaseId(null);
					}}
					leaseId={noticeLeaseId}
					returnFocusTo={tableHeadingRef}
				/>
			) : null}
		</div>
	);
}
