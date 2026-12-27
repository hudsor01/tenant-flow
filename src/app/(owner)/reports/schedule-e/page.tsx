"use client";

import { useQuery } from "@tanstack/react-query";
import { AlertCircle, RefreshCw } from "lucide-react";
import { useState } from "react";
import { Button } from "#components/ui/button";
import { Card, CardContent } from "#components/ui/card";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "#components/ui/select";
import { Skeleton } from "#components/ui/skeleton";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "#components/ui/table";
import { scheduleEQueries } from "#hooks/api/query-keys/schedule-e-keys";
import { useLocalToday } from "#hooks/use-local-today";
import { handleMutationError } from "#lib/mutation-error-handler";
import { CSV_MIME_TYPE } from "#lib/reports/csv";
import { downloadBlob } from "#lib/reports/download-blob";
import {
	buildScheduleECsv,
	buildScheduleEReport,
	defaultTaxYear,
	scheduleEAmount,
	scheduleENotes,
	scheduleERows,
	scheduleEUnavailableReason,
} from "#lib/reports/schedule-e";
import { cn } from "#lib/utils";
import type { ScheduleESummary } from "#types/reports";
import { LedgerTotalsUnavailable } from "../ledger-totals-unavailable";
import { ReportExportButton } from "../report-export-button";

const YEARS_OFFERED = 5;

function ScheduleETable({ summary }: { summary: ScheduleESummary }) {
	return (
		<Table>
			<TableHeader>
				<TableRow>
					<TableHead>Line</TableHead>
					<TableHead>Description</TableHead>
					{summary.properties.map((property) => (
						<TableHead
							key={property.id}
							title={property.address}
							className="min-w-32 text-right whitespace-normal"
						>
							{property.name}
						</TableHead>
					))}
					<TableHead className="text-right">Total</TableHead>
				</TableRow>
			</TableHeader>
			<TableBody>
				{scheduleERows(summary).map((row) => (
					<TableRow
						key={row.key}
						className={cn(row.emphasis && "bg-muted/50 font-medium")}
					>
						<TableCell className="tabular-nums">{row.line}</TableCell>
						<TableHead
							scope="row"
							className={cn(
								"h-auto min-w-32 bg-transparent whitespace-normal sm:whitespace-nowrap",
								!row.emphasis && "font-normal",
							)}
						>
							{row.label}
						</TableHead>
						{row.amounts.map((amount, index) => (
							<TableCell
								key={summary.properties[index]?.id}
								className={cn(
									"text-right tabular-nums",
									!amount && "text-muted-foreground",
								)}
							>
								{scheduleEAmount(amount)}
							</TableCell>
						))}
						<TableCell
							className={cn(
								"text-right font-medium tabular-nums",
								!row.total && "text-muted-foreground",
							)}
						>
							{scheduleEAmount(row.total)}
						</TableCell>
					</TableRow>
				))}
			</TableBody>
		</Table>
	);
}

export default function ScheduleEPage() {
	const today = useLocalToday();
	const currentYear = Number(today.slice(0, 4));
	const [year, setYear] = useState(() => defaultTaxYear(today));
	const [pdfPending, setPdfPending] = useState(false);
	const { data, isPending, isPlaceholderData, error, refetch } = useQuery(
		scheduleEQueries.summary(year, today),
	);
	// The app keeps the last query's data while a new one loads: another
	// year's figures must never show, or download, under this year.
	const loading = isPending || isPlaceholderData;
	const summary = loading || error ? null : data;
	const unavailableReason = loading
		? "The report is still loading."
		: summary
			? scheduleEUnavailableReason(summary)
			: `The figures for ${year} aren't available.`;

	const exportCsv = () => {
		if (!summary) return;
		try {
			downloadBlob(
				new Blob([buildScheduleECsv(summary)], { type: CSV_MIME_TYPE }),
				`schedule-e-${year}.csv`,
			);
		} catch (cause) {
			handleMutationError(
				cause,
				"Export Schedule E CSV",
				"Couldn't export the Schedule E report. Please try again.",
			);
		}
	};

	const exportPdf = async () => {
		if (!summary) return;
		setPdfPending(true);
		try {
			const { generatePdfBlob } = await import("#lib/reports/generate-pdf");
			downloadBlob(
				generatePdfBlob(
					buildScheduleEReport(summary, new Date().toISOString()),
				),
				`schedule-e-${year}.pdf`,
			);
		} catch (cause) {
			handleMutationError(
				cause,
				"Export Schedule E PDF",
				"Couldn't export the Schedule E report. Please try again.",
			);
		} finally {
			setPdfPending(false);
		}
	};

	return (
		<div className="min-h-full bg-background p-6 lg:p-8">
			<div className="mb-6 flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
				<div>
					<h1 className="typography-h1">Schedule E Report</h1>
					<p className="mb-0 text-sm text-muted-foreground">
						Your rent and expenses for a tax year, on the lines of the IRS form,
						with a column for each property.
					</p>
				</div>
				<div className="flex flex-wrap items-center gap-2">
					<Select
						value={String(year)}
						onValueChange={(value) => setYear(Number(value))}
					>
						<SelectTrigger className="w-32" aria-label={`${year} (tax year)`}>
							<SelectValue />
						</SelectTrigger>
						<SelectContent>
							{Array.from({ length: YEARS_OFFERED }, (_, index) => (
								<SelectItem key={index} value={String(currentYear - index)}>
									{currentYear - index}
								</SelectItem>
							))}
						</SelectContent>
					</Select>
					<ReportExportButton
						label="Export CSV"
						onExport={exportCsv}
						unavailableReason={unavailableReason}
					/>
					<ReportExportButton
						label="Export PDF"
						onExport={() => void exportPdf()}
						unavailableReason={unavailableReason}
						pending={pdfPending}
					/>
				</div>
			</div>

			{error ? (
				<div
					role="alert"
					className="flex flex-col items-center gap-4 rounded-lg border border-destructive/30 bg-destructive/10 p-6 text-center"
				>
					<AlertCircle className="size-10 text-destructive" aria-hidden />
					<p className="mb-0 font-medium text-destructive-text">
						Couldn&apos;t load the Schedule E report
					</p>
					<Button variant="outline" onClick={() => refetch()}>
						<RefreshCw aria-hidden />
						Try Again
					</Button>
				</div>
			) : loading ? (
				<div className="space-y-2">
					{Array.from({ length: 8 }, (_, index) => (
						<Skeleton key={index} className="h-10 w-full" />
					))}
				</div>
			) : !summary ? (
				<LedgerTotalsUnavailable
					description={`Rent received in ${year} comes from your rent ledger.`}
					onRetryAction={() => void refetch()}
				/>
			) : unavailableReason ? (
				<Card>
					<CardContent>
						<p className="mb-0 text-muted-foreground">{unavailableReason}</p>
					</CardContent>
				</Card>
			) : (
				<div className="space-y-6">
					<Card>
						<CardContent>
							<ScheduleETable summary={summary} />
						</CardContent>
					</Card>
					<section aria-labelledby="schedule-e-notes">
						<h2 id="schedule-e-notes" className="mb-2 text-base font-medium">
							Before you file
						</h2>
						<ul className="m-0 flex max-w-3xl list-disc flex-col gap-1 pl-5 text-sm text-muted-foreground [&>li]:mb-0">
							{scheduleENotes(year).map((note) => (
								<li key={note}>{note}</li>
							))}
						</ul>
					</section>
				</div>
			)}
		</div>
	);
}
