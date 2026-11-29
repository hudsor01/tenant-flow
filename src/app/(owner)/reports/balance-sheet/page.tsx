"use client";

import { Building2, CreditCard, Wallet } from "lucide-react";
import { useState } from "react";
import { BlurFade } from "#components/ui/blur-fade";
import { BorderBeam } from "#components/ui/border-beam";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "#components/ui/select";
import {
	Stat,
	StatDescription,
	StatIndicator,
	StatLabel,
	StatValue,
} from "#components/ui/stat";
import { useBalanceSheet } from "#hooks/api/use-financials";
import { formatDate } from "#lib/formatters/date";
import { handleMutationError } from "#lib/mutation-error-handler";
import { CSV_MIME_TYPE } from "#lib/reports/csv";
import { downloadBlob } from "#lib/reports/download-blob";
import { formatCurrency } from "#lib/utils/currency";
import { LedgerTotalsUnavailable } from "../ledger-totals-unavailable";
import { ReportExportButton } from "../report-export-button";
import { StatementBasisNote } from "../statement-basis-note";
import { BalanceEquationCheck } from "./balance-equation-check";
import { BalanceSection } from "./balance-section";
import {
	balanceSheetAsOfDate,
	balanceSheetMonths,
} from "./balance-sheet-as-of";
import {
	balanceSheetCsvFilename,
	buildBalanceSheetCsv,
} from "./balance-sheet-csv";
import { BalanceSheetError } from "./balance-sheet-error";
import { BalanceSheetSkeleton } from "./balance-sheet-skeleton";
import {
	type BalanceSheetView,
	buildBalanceSheetView,
} from "./balance-sheet-view";
import { EquitySection } from "./equity-section";

const LEDGER_UNAVAILABLE_EXPORT_REASON =
	"The rent ledger totals this sheet is built on aren't available yet.";

export default function BalanceSheetPage() {
	const now = new Date();
	const [year, setYear] = useState(String(now.getFullYear()));
	const [month, setMonth] = useState(
		String(now.getMonth() + 1).padStart(2, "0"),
	);
	// The current year lists no month after this one; switching to it from a
	// past year's later month lands on this month.
	const months = balanceSheetMonths(parseInt(year, 10), now);
	const handleYearChange = (nextYear: string) => {
		setYear(nextYear);
		const allowed = balanceSheetMonths(parseInt(nextYear, 10), now);
		const last = allowed[allowed.length - 1] ?? 1;
		if (parseInt(month, 10) > last) {
			setMonth(String(last).padStart(2, "0"));
		}
	};

	// Each Select trigger's name starts with the value it shows, then says what
	// it picks (WCAG 2.5.3 label in name; a bare trigger had no name at all).
	const monthName = new Date(2000, parseInt(month, 10) - 1, 1).toLocaleString(
		"en-US",
		{ month: "long" },
	);

	// The selected month's last day, or today while that month is running.
	const asOfDate = balanceSheetAsOfDate(
		parseInt(year, 10),
		parseInt(month, 10),
		now,
	);
	const { data, isLoading, isPlaceholderData, error, refetch } =
		useBalanceSheet(asOfDate);
	// When get_billing_insights returns none of the ledger figures the sheet is
	// built on (its body before 20261110123114), the query says so rather than
	// handing the page zeros to present as the owner's cash.
	const ledgerUnavailable = data?.status === "ledger-unavailable";
	const balanceData = data?.status === "ready" ? data.sheet : undefined;
	const view = buildBalanceSheetView(balanceData);

	// The global keepPreviousData shows the last month while the selected one
	// loads, so the export waits for the data that matches the selectors.
	const exportUnavailableReason = ledgerUnavailable
		? LEDGER_UNAVAILABLE_EXPORT_REASON
		: !balanceData
			? "No balance sheet data to export yet."
			: isPlaceholderData
				? "Loading the selected month. Export is available when it finishes."
				: null;

	const handleExport = () => {
		if (!balanceData || isPlaceholderData) return;
		try {
			const asOf = balanceData.period.end_date;
			const csv = buildBalanceSheetCsv({ asOfDate: asOf, view });
			downloadBlob(
				new Blob([csv], { type: CSV_MIME_TYPE }),
				balanceSheetCsvFilename(asOf),
			);
		} catch (exportError) {
			handleMutationError(
				exportError,
				"Export balance sheet",
				"Couldn't export the balance sheet. Please try again.",
			);
		}
	};

	if (isLoading) {
		return <BalanceSheetSkeleton />;
	}

	if (error) {
		return <BalanceSheetError onRetryAction={() => void refetch()} />;
	}

	return (
		<div className="p-6 lg:p-8 bg-background min-h-full">
			{/* Header */}
			<BlurFade delay={0.1}>
				<div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4 mb-6">
					<div>
						<h1 className="typography-h1">Balance Sheet</h1>
						<p className="mb-0 text-muted-foreground">
							As of {formatDate(asOfDate, { style: "long" })}
						</p>
					</div>
					{/* Below sm the header stacks and this row spans it: the controls wrap
				    rather than shrink, since a shrunk select clips its value. */}
					<div className="flex flex-wrap gap-2 sm:flex-nowrap">
						<Select value={year} onValueChange={handleYearChange}>
							<SelectTrigger className="w-25" aria-label={`${year} (year)`}>
								<SelectValue />
							</SelectTrigger>
							<SelectContent>
								{Array.from({ length: 3 }, (_, i) =>
									String(now.getFullYear() - i),
								).map((y) => (
									<SelectItem key={y} value={y}>
										{y}
									</SelectItem>
								))}
							</SelectContent>
						</Select>
						<Select value={month} onValueChange={setMonth}>
							<SelectTrigger
								className="w-32.5"
								aria-label={`${monthName} (month)`}
							>
								<SelectValue />
							</SelectTrigger>
							<SelectContent>
								{months.map((m) => (
									<SelectItem key={m} value={String(m).padStart(2, "0")}>
										{new Date(2000, m - 1, 1).toLocaleString("en-US", {
											month: "long",
										})}
									</SelectItem>
								))}
							</SelectContent>
						</Select>
						<ReportExportButton
							onExport={handleExport}
							unavailableReason={exportUnavailableReason}
						/>
					</div>
				</div>
			</BlurFade>

			{ledgerUnavailable ? (
				<LedgerTotalsUnavailable
					description="Cash and accounts receivable on this sheet come from your rent ledger."
					onRetryAction={() => void refetch()}
				/>
			) : (
				<BalanceSheetFigures view={view} />
			)}
		</div>
	);
}

function BalanceSheetFigures({ view }: { view: BalanceSheetView }) {
	const { totalAssets, totalLiabilities, totalEquity, isBalanced } = view;
	return (
		<>
			{/* Summary Stats: the columns step on the row's own width, never the
			    viewport's (66.2-39 fix round 4, Part 8c): one until two tiles
			    hold a figure as long as -$1,234,567.00, then the third tile under
			    the first two, all three in a row from where three do. A tile under
			    16rem (one column at 320) sets its figure at 24px. */}
			<div className="@container/balance-stats mb-8">
				<div className="grid grid-cols-1 @min-[33rem]/balance-stats:grid-cols-2 @min-[50rem]/balance-stats:grid-cols-3 gap-4">
					<BlurFade delay={0.15}>
						<Stat className="@container/stat relative overflow-hidden">
							<BorderBeam
								size={100}
								duration={10}
								colorFrom="var(--color-success)"
								colorTo="oklch(from var(--color-success) l c h / 0.3)"
							/>
							<StatLabel>Total Assets</StatLabel>
							<StatValue className="flex items-baseline text-2xl leading-none @min-[16rem]/stat:text-stat text-success-text">
								{formatCurrency(totalAssets)}
							</StatValue>
							<StatIndicator variant="icon" color="success">
								<Building2 />
							</StatIndicator>
							<StatDescription>what you own</StatDescription>
						</Stat>
					</BlurFade>

					<BlurFade delay={0.2}>
						<Stat className="@container/stat relative overflow-hidden">
							<StatLabel>Total Liabilities</StatLabel>
							<StatValue className="flex items-baseline text-2xl leading-none @min-[16rem]/stat:text-stat text-destructive-text">
								{formatCurrency(totalLiabilities)}
							</StatValue>
							<StatIndicator variant="icon" color="destructive">
								<CreditCard />
							</StatIndicator>
							<StatDescription>what you owe</StatDescription>
						</Stat>
					</BlurFade>

					<BlurFade
						className="@min-[33rem]/balance-stats:col-span-2 @min-[50rem]/balance-stats:col-span-1"
						delay={0.25}
					>
						<Stat className="@container/stat relative overflow-hidden">
							{totalEquity > 0 && (
								<BorderBeam
									size={100}
									duration={12}
									colorFrom="var(--color-primary)"
									colorTo="oklch(from var(--color-primary) l c h / 0.3)"
								/>
							)}
							<StatLabel>Total Equity</StatLabel>
							<StatValue className="flex items-baseline text-2xl leading-none @min-[16rem]/stat:text-stat">
								{formatCurrency(totalEquity)}
							</StatValue>
							<StatIndicator variant="icon" color="primary">
								<Wallet />
							</StatIndicator>
							<StatDescription>net worth</StatDescription>
						</Stat>
					</BlurFade>
				</div>
			</div>

			{/* Balance Equation Check */}
			<BlurFade delay={0.3}>
				<BalanceEquationCheck
					totalAssets={totalAssets}
					totalLiabilities={totalLiabilities}
					totalEquity={totalEquity}
					isBalanced={isBalanced}
				/>
			</BlurFade>

			{/* Balance Sheet Details */}
			<BlurFade delay={0.35}>
				<div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
					<BalanceSection
						title="Assets"
						icon={Building2}
						items={view.assetGroups}
						total={totalAssets}
						totalLabel="Total Assets"
						colorClass="text-success-text"
					/>

					<div className="space-y-6">
						<BalanceSection
							title="Liabilities"
							icon={CreditCard}
							items={view.liabilityGroups}
							total={totalLiabilities}
							totalLabel="Total Liabilities"
							colorClass="text-destructive-text"
						/>
						<EquitySection items={view.equityItems} totalEquity={totalEquity} />
					</div>
				</div>
			</BlurFade>

			<StatementBasisNote />
		</>
	);
}
