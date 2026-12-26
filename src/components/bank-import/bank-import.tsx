"use client";

/**
 * Bank statement import (phase 66.7, BANK-01, BANK-03): choose the bank's CSV
 * file, check which column is which, and save the transactions the account
 * does not have yet. The file itself is read in the browser and not kept.
 */

import { useQuery, useQueryClient } from "@tanstack/react-query";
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
import { bankImportQueries } from "#hooks/api/query-keys/bank-import-keys";
import { type BankTable, readBankFile } from "#lib/bank-import/read-bank-file";
import { readTransactions } from "#lib/bank-import/read-transactions";
import {
	BankColumnPicker,
	type ColumnChoice,
	NO_COLUMNS,
	UNCHOSEN,
} from "./bank-column-picker";
import { BankDeposits } from "./bank-deposits";
import { BankImportFiles } from "./bank-import-files";
import { BankSaveForm } from "./bank-save-form";

interface OpenFile {
	id: string;
	name: string;
	table: BankTable;
	bank: string | null;
	/** Where the columns came from; null when the owner has to choose them. */
	source: "remembered" | "recognized" | null;
}

const isComplete = ({ date, description, amounts }: ColumnChoice) =>
	![date, description, ...Object.values(amounts)].includes(UNCHOSEN);

function columnsNote({ source, bank }: OpenFile): string {
	if (source === null) return "Tell us which column is which.";
	const found =
		source === "remembered"
			? "These are the columns you chose last time."
			: bank
				? `This looks like a ${bank} file.`
				: "We matched the columns by name.";
	return `${found} Check the columns before you go on.`;
}

const sameNames = (a: readonly string[], b: readonly string[]) =>
	a.length === b.length && a.every((name, index) => name === b[index]);

export function BankImport() {
	const queryClient = useQueryClient();
	const accounts = useQuery(bankImportQueries.accounts());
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
		// Without the accounts the file still opens; only the memory is lost.
		const known = await queryClient
			.query({ ...bankImportQueries.accounts(), staleTime: "static" })
			.catch(() => []);
		const remembered = known.find(
			({ columns: saved }) => saved && sameNames(saved.names, table.columns),
		)?.columns?.chosen;
		setFile({
			id: crypto.randomUUID(),
			name: chosen.name,
			table,
			bank,
			source: remembered ? "remembered" : found ? "recognized" : null,
		});
		setColumns(remembered ?? found ?? NO_COLUMNS);
	};

	if (!file) {
		return (
			<div className="space-y-6">
				<Card>
					<CardHeader>
						<CardTitle>Choose your bank's file</CardTitle>
						<CardDescription>
							On your bank's website, open the account, download its activity
							and pick CSV, sometimes called Excel or spreadsheet. Use one file
							per account.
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
				<BankDeposits />
				<BankImportFiles />
			</div>
		);
	}

	return (
		<div className="space-y-6">
			<Card>
				<CardHeader className="flex flex-row flex-wrap items-start justify-between gap-4">
					<div className="min-w-0 space-y-1.5">
						<CardTitle className="wrap-anywhere">{file.name}</CardTitle>
						<CardDescription>{columnsNote(file)}</CardDescription>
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
						<BankSaveForm
							key={file.id}
							accounts={accounts.data ?? []}
							file={{
								id: file.id,
								name: file.name,
								columnNames: file.table.columns,
							}}
							columns={columns}
							rows={readTransactions(file.table, columns)}
							onSaved={() => setFile(null)}
						/>
					</CardContent>
				) : null}
			</Card>
		</div>
	);
}
