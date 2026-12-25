"use client";

/**
 * Bank statement import (phase 66.7, BANK-01): choose the bank's CSV file,
 * check which column is which, and see its transactions. The file is read in
 * the browser; nothing is sent or saved.
 */

import { FileSpreadsheet, Upload } from "lucide-react";
import { useState } from "react";
import {
	CSV_MAX_FILE_SIZE_BYTES,
	getFileValidationError,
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
import { type BankTable, readBankFile } from "#lib/bank-import/read-bank-file";
import { readTransactions } from "#lib/bank-import/read-transactions";
import {
	BankColumnPicker,
	type ColumnChoice,
	NO_COLUMNS,
	UNCHOSEN,
} from "./bank-column-picker";
import { BankRowsPreview } from "./bank-rows-preview";

interface OpenFile {
	name: string;
	table: BankTable;
	bank: string | null;
	/** The columns were worked out, not chosen. */
	recognized: boolean;
}

const isComplete = ({ date, description, amounts }: ColumnChoice) =>
	![date, description, ...Object.values(amounts)].includes(UNCHOSEN);

export function BankImport() {
	const [file, setFile] = useState<OpenFile | null>(null);
	const [columns, setColumns] = useState<ColumnChoice>(NO_COLUMNS);
	const [refusal, setRefusal] = useState<string | null>(null);

	const open = async (chosen: File) => {
		setRefusal(null);
		const result = readBankFile(await chosen.text());
		if (!result.ok) {
			setRefusal(result.message);
			return;
		}
		const { table, bank, columns: found } = result.file;
		setFile({ name: chosen.name, table, bank, recognized: found !== null });
		setColumns(found ?? NO_COLUMNS);
	};

	if (!file) {
		return (
			<Card>
				<CardHeader>
					<CardTitle>Choose your bank's file</CardTitle>
					<CardDescription>
						On your bank's website, open the account, download its activity and
						pick CSV, sometimes called Excel or spreadsheet. Use one file per
						account.
					</CardDescription>
				</CardHeader>
				<CardContent className="space-y-4">
					<FileUpload
						accept=".csv,text/csv"
						maxFiles={1}
						maxSize={CSV_MAX_FILE_SIZE_BYTES}
						onFileAccept={(chosen) => void open(chosen)}
						onFileReject={(_file, message) => setRefusal(message)}
						onFileValidate={getFileValidationError}
						label="Upload your bank's CSV file"
					>
						<FileUploadDropzone className="cursor-pointer rounded-xl border-2 border-dashed p-8 transition-colors hover:border-primary/60 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring data-dragging:border-primary data-dragging:bg-primary/10">
							<div className="flex flex-col items-center gap-4 text-center">
								<FileSpreadsheet
									aria-hidden="true"
									className="size-8 text-muted-foreground"
								/>
								<p className="mb-0 text-sm text-muted-foreground">
									Drag the file here, or choose it. CSV, up to 5MB.
								</p>
								<FileUploadTrigger asChild>
									<Button type="button">
										<Upload aria-hidden="true" className="size-4" />
										Choose file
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
				</CardContent>
			</Card>
		);
	}

	return (
		<div className="space-y-6">
			<Card>
				<CardHeader className="flex flex-row flex-wrap items-start justify-between gap-4">
					<div className="min-w-0 space-y-1.5">
						<CardTitle className="wrap-anywhere">{file.name}</CardTitle>
						<CardDescription>
							{file.recognized
								? `${file.bank ? `This looks like a ${file.bank} file.` : "We matched the columns by name."} Check the columns before you go on.`
								: "Tell us which column is which."}
						</CardDescription>
					</div>
					<Button
						type="button"
						variant="outline"
						onClick={() => {
							setFile(null);
							setRefusal(null);
						}}
					>
						Choose another file
					</Button>
				</CardHeader>
				<CardContent>
					<BankColumnPicker
						table={file.table}
						value={columns}
						onChange={setColumns}
					/>
				</CardContent>
			</Card>
			<Card>
				<CardHeader>
					<CardTitle>Preview</CardTitle>
					<CardDescription>
						{isComplete(columns)
							? "Nothing is saved yet."
							: "Choose the columns above to see the transactions."}
					</CardDescription>
				</CardHeader>
				{isComplete(columns) ? (
					<CardContent>
						<BankRowsPreview rows={readTransactions(file.table, columns)} />
					</CardContent>
				) : null}
			</Card>
		</div>
	);
}
