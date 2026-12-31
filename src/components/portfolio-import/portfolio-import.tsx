"use client";

/**
 * One spreadsheet for the whole portfolio (phase 75): choose the file, check
 * which column is which, see what it adds, and save it all at once. The file
 * is read in the browser and not kept.
 */

import { useQueryClient } from "@tanstack/react-query";
import { CircleCheck, Download, FileSpreadsheet, Upload } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import {
	buildCsvTemplate,
	CSV_MAX_FILE_SIZE_BYTES,
	triggerCsvDownload,
} from "#components/bulk-import/parse-csv-with-schema";
import { Button } from "#components/ui/button";
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "#components/ui/card";
import { FileUpload } from "#components/ui/file-upload/file-upload";
import { FileUploadTrigger } from "#components/ui/file-upload/file-upload-actions";
import { FileUploadDropzone } from "#components/ui/file-upload/file-upload-dropzone";
import {
	type ImportedCounts,
	portfolioImportQueries,
} from "#hooks/api/query-keys/portfolio-import-keys";
import { useLocalToday } from "#hooks/use-local-today";
import { formatCount } from "#lib/formatters/count";
import {
	type AccountRecords,
	buildPortfolio,
	type FileGaps,
	NO_GAPS_FILLED,
} from "#lib/portfolio-import/build-portfolio";
import { type ColumnMap, hasProperty } from "#lib/portfolio-import/columns";
import {
	readSheetFile,
	type SheetTable,
} from "#lib/portfolio-import/read-sheet";
import { hasAllowedYear } from "#lib/validation/date-year";
import { ImportColumns } from "./import-columns";
import { ImportGaps } from "./import-gaps";
import { describeCounts, ImportSave } from "./import-save";
import { TEMPLATE_COLUMNS, TEMPLATE_ROWS } from "./import-template";

interface OpenFile {
	id: string;
	name: string;
	table: SheetTable;
	/** The account as it was when the file was opened. */
	records: AccountRecords;
}

const FILE_TYPES = /\.(csv|tsv|txt|xlsx|xls)$/i;

function refuseFile(file: File): string | null {
	if (!FILE_TYPES.test(file.name)) {
		return "Choose a CSV or Excel file. From Google Sheets or Numbers, export the sheet as one of those first.";
	}
	return file.size > CSV_MAX_FILE_SIZE_BYTES
		? "The file must be smaller than 5MB."
		: null;
}

export function PortfolioImport() {
	const today = useLocalToday();
	const queryClient = useQueryClient();
	const [opening, setOpening] = useState(false);
	const [file, setFile] = useState<OpenFile | null>(null);
	const [columns, setColumns] = useState<ColumnMap>({});
	const [showColumns, setShowColumns] = useState(false);
	const [gaps, setGaps] = useState<FileGaps>(NO_GAPS_FILLED);
	const [refusal, setRefusal] = useState<string | null>(null);
	const [saved, setSaved] = useState<ImportedCounts | null>(null);

	const open = async (chosen: File) => {
		setRefusal(null);
		const result = await readSheetFile(chosen);
		if (!result.ok) {
			setRefusal(result.message);
			return;
		}
		const records = await queryClient
			.query(portfolioImportQueries.records())
			.catch(() => null);
		if (!records) {
			setRefusal("We couldn't check the file against your account. Try again.");
			return;
		}
		const { table } = result;
		setFile({ id: crypto.randomUUID(), name: chosen.name, table, records });
		setColumns(table.guess);
		setShowColumns(!hasProperty(table.guess));
		setGaps(NO_GAPS_FILLED);
		setSaved(null);
	};
	const choose = async (chosen: File) => {
		setOpening(true);
		await open(chosen).catch(() =>
			setRefusal("The file can't be read. Choose it again."),
		);
		setOpening(false);
	};
	const close = () => {
		setFile(null);
		setSaved(null);
		setRefusal(null);
	};

	if (saved) return <ImportDone counts={saved} onAgain={close} />;

	if (!file) {
		return (
			<Card>
				<CardHeader>
					<CardTitle>Choose your spreadsheet</CardTitle>
					<CardDescription>
						Use the one you already keep, with a row for each unit. Your own
						column names are fine, and you check everything before it is saved.
					</CardDescription>
				</CardHeader>
				<CardContent className="space-y-4">
					<FileUpload
						accept=".csv,.tsv,.txt,.xlsx,.xls"
						maxFiles={1}
						maxSize={CSV_MAX_FILE_SIZE_BYTES}
						disabled={opening}
						onFileAccept={(chosen) => void choose(chosen)}
						onFileReject={(_file, message) => setRefusal(message)}
						onFileValidate={refuseFile}
						label="Upload your spreadsheet"
					>
						<FileUploadDropzone className="cursor-pointer rounded-xl border-2 border-dashed p-8 transition-colors hover:border-primary/60 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring data-dragging:border-primary data-dragging:bg-primary/10">
							<div className="flex flex-col items-center gap-4 text-center">
								<FileSpreadsheet
									aria-hidden="true"
									className="size-8 text-muted-foreground"
								/>
								<p className="mb-0 text-sm text-muted-foreground">
									Drag the file here, or choose it. Excel or CSV, up to 250
									units.
								</p>
								<FileUploadTrigger asChild>
									<Button type="button" disabled={opening}>
										<Upload aria-hidden="true" className="size-4" />
										{opening ? "Reading the file…" : "Choose file"}
									</Button>
								</FileUploadTrigger>
							</div>
						</FileUploadDropzone>
					</FileUpload>
					{refusal ? (
						<p role="alert" className="mb-0 text-sm text-destructive-text">
							{refusal}
						</p>
					) : null}
					<div className="flex flex-wrap items-center gap-3">
						<p className="mb-0 text-sm text-muted-foreground">
							No spreadsheet yet?
						</p>
						<Button
							type="button"
							variant="outline"
							size="sm"
							onClick={() =>
								triggerCsvDownload(
									buildCsvTemplate(TEMPLATE_COLUMNS, TEMPLATE_ROWS),
									"tenantflow-import.csv",
								)
							}
						>
							<Download aria-hidden="true" className="size-4" />
							Download a template
						</Button>
					</div>
				</CardContent>
			</Card>
		);
	}

	const ready = hasProperty(columns);
	const portfolio = ready
		? buildPortfolio({
				table: file.table,
				map: columns,
				// A year half typed is not a date yet.
				gaps: hasAllowedYear(gaps.leaseStart)
					? gaps
					: { ...gaps, leaseStart: "" },
				records: file.records,
				today,
			})
		: null;
	const matched = Object.keys(columns).length;

	return (
		<div className="space-y-6">
			<Card>
				<CardHeader className="flex flex-row flex-wrap items-start justify-between gap-4">
					<div className="min-w-0 space-y-1.5">
						<CardTitle className="wrap-anywhere">{file.name}</CardTitle>
						<CardDescription>
							{ready
								? `${file.table.sheet ? `Sheet "${file.table.sheet}": ` : ""}${matched} of ${formatCount(file.table.columns.length, "column")} matched.`
								: "Tell us which column has the property's name or address."}
						</CardDescription>
					</div>
					<div className="flex flex-wrap gap-2">
						{ready ? (
							<Button
								type="button"
								variant="outline"
								aria-expanded={showColumns}
								onClick={() => setShowColumns(!showColumns)}
							>
								{showColumns ? "Hide columns" : "Check columns"}
							</Button>
						) : null}
						<Button type="button" variant="outline" onClick={close}>
							Choose another file
						</Button>
					</div>
				</CardHeader>
				{showColumns || !ready ? (
					<CardContent>
						<ImportColumns
							table={file.table}
							value={columns}
							onChange={setColumns}
						/>
					</CardContent>
				) : null}
			</Card>
			{portfolio && (portfolio.gaps.place || portfolio.gaps.leaseStart) ? (
				<ImportGaps missing={portfolio.gaps} value={gaps} onChange={setGaps} />
			) : null}
			{portfolio ? (
				<ImportSave
					key={file.id}
					portfolio={portfolio}
					records={file.records}
					today={today}
					onSaved={setSaved}
				/>
			) : null}
		</div>
	);
}

/** Takes focus, since the button that led here is gone. */
function ImportDone({
	counts,
	onAgain,
}: {
	counts: ImportedCounts;
	onAgain: () => void;
}) {
	const title = useRef<HTMLHeadingElement>(null);
	useEffect(() => title.current?.focus(), []);
	return (
		<Card>
			<CardContent className="flex flex-col items-start gap-4 pt-6">
				<CircleCheck aria-hidden="true" className="size-8 text-success-text" />
				<div className="space-y-1.5">
					<h2
						ref={title}
						tabIndex={-1}
						className="mb-0 text-lg font-medium outline-none"
					>
						Your spreadsheet is in TenantFlow
					</h2>
					<p className="mb-0 text-sm text-muted-foreground">
						{`Added ${describeCounts(counts)}.`}
					</p>
				</div>
				<div className="flex flex-wrap gap-2">
					<Button asChild>
						<Link href={counts.leases > 0 ? "/rent-roll" : "/properties"}>
							{counts.leases > 0 ? "Open the rent roll" : "See your properties"}
						</Link>
					</Button>
					<Button type="button" variant="outline" onClick={onAgain}>
						Import another file
					</Button>
				</div>
			</CardContent>
		</Card>
	);
}
