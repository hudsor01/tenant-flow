"use client";

/**
 * The add-expense form's receipts (fix list P3 UX-11): the picker that holds
 * the files until the expense has an id to store them under, and the step
 * that offers the ones that didn't upload again. The step gets the saved
 * expense's id and only uploads: nothing in it can add the expense twice.
 */

import { Loader2, Paperclip, X } from "lucide-react";
import { useId, useRef, useState } from "react";
import {
	ACCEPTED_MIME_TYPES,
	reportUploadSummary,
	validateFiles,
} from "#components/documents/documents-section-helpers";
import {
	type FailedUpload,
	useDocumentUpload,
} from "#components/documents/use-document-upload";
import { Button } from "#components/ui/button";
import {
	DialogBody,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "#components/ui/dialog";
import {
	Field,
	FieldDescription,
	FieldError,
	FieldLabel,
} from "#components/ui/field";
import { ReceiptPhotoButton } from "./receipt-photo-button";

/** The same file picked twice, as far as a browser lets a page tell. */
function isSameFile(a: File, b: File): boolean {
	return (
		a.name === b.name && a.size === b.size && a.lastModified === b.lastModified
	);
}

export function ExpenseReceiptsPicker({
	files,
	onChange,
	disabled,
	initialRejected = [],
}: {
	files: readonly File[];
	onChange: (files: File[]) => void;
	disabled: boolean;
	/** Why the photo the form was opened with was refused, if it was. */
	initialRejected?: string[];
}) {
	const inputId = useId();
	const hintId = useId();
	const inputRef = useRef<HTMLInputElement>(null);
	const buttonRef = useRef<HTMLButtonElement>(null);
	const [rejected, setRejected] = useState<string[]>(initialRejected);

	const addFiles = (picked: File[]) => {
		const result = validateFiles(picked);
		setRejected(result.rejected);
		onChange([
			...files,
			...result.valid.filter(
				(file) => !files.some((chosen) => isSameFile(chosen, file)),
			),
		]);
		// The same file can be picked again after it is removed.
		if (inputRef.current) inputRef.current.value = "";
	};

	return (
		<Field data-invalid={rejected.length > 0}>
			<FieldLabel htmlFor={inputId}>Receipts (optional)</FieldLabel>
			<div className="relative flex flex-wrap gap-2">
				<Button
					ref={buttonRef}
					type="button"
					variant="outline"
					aria-describedby={hintId}
					disabled={disabled}
					onClick={() => inputRef.current?.click()}
				>
					<Paperclip aria-hidden="true" className="size-4" />
					Choose files
				</Button>
				<ReceiptPhotoButton
					disabled={disabled}
					onPhoto={(photo) => addFiles([photo])}
				>
					Take a photo
				</ReceiptPhotoButton>
				{/* The button above is the keyboard's way in. */}
				<input
					ref={inputRef}
					id={inputId}
					type="file"
					multiple
					tabIndex={-1}
					aria-invalid={rejected.length > 0}
					accept={ACCEPTED_MIME_TYPES.join(",")}
					disabled={disabled}
					onChange={(event) => addFiles(Array.from(event.target.files ?? []))}
					className="sr-only"
				/>
			</div>
			<FieldDescription id={hintId}>
				PDF, JPG, PNG or WebP files, up to 10 MB each.
			</FieldDescription>
			{files.length > 0 ? (
				<ul
					aria-label="Chosen receipts"
					className="my-0 divide-y divide-border rounded-md border pl-0 [&>li]:mb-0"
				>
					{files.map((file) => (
						<li
							key={`${file.name}-${file.size}-${file.lastModified}`}
							className="flex items-center gap-2 py-1 pr-1 pl-3 text-sm"
						>
							<span className="min-w-0 flex-1 wrap-break-word">
								{file.name}
							</span>
							<Button
								type="button"
								variant="ghost"
								size="icon"
								aria-label={`Remove ${file.name}`}
								disabled={disabled}
								onClick={() => {
									onChange(files.filter((chosen) => chosen !== file));
									buttonRef.current?.focus();
								}}
							>
								<X aria-hidden="true" className="size-4" />
							</Button>
						</li>
					))}
				</ul>
			) : null}
			<FieldError errors={rejected} />
		</Field>
	);
}

/** Receipts that didn't upload, under the expense that was saved. */
export interface UnsentReceipts {
	expenseId: string;
	failed: FailedUpload[];
}

export function ExpenseReceiptsRetry({
	unsent,
	onBusyChange,
	onDone,
}: {
	unsent: UnsentReceipts;
	/** Runs around each upload, so the dialog can't be closed under one. */
	onBusyChange: (busy: boolean) => void;
	onDone: () => void;
}) {
	const { uploadFiles } = useDocumentUpload();
	const [failed, setFailed] = useState(unsent.failed);
	const [retrying, setRetrying] = useState(false);

	const retry = async () => {
		setRetrying(true);
		onBusyChange(true);
		const result = await uploadFiles({
			entityType: "expense",
			entityId: unsent.expenseId,
			files: failed.map(({ file }) => file),
			category: "receipt",
		});
		onBusyChange(false);
		setRetrying(false);
		if (result.failed.length > 0) {
			setFailed(result.failed);
			return;
		}
		reportUploadSummary({
			uploaded: result.uploaded,
			failures: [],
			rejected: [],
		});
		onDone();
	};

	return (
		<div>
			<DialogHeader>
				<DialogTitle>Receipts not uploaded</DialogTitle>
				<DialogDescription className="mb-0">
					The expense is saved. Try these files again, or select Done and attach
					them later by editing the expense on the Expenses page.
				</DialogDescription>
			</DialogHeader>
			<DialogBody>
				<div role="alert" className="mt-4">
					<ul className="my-0 divide-y divide-border rounded-md border pl-0 [&>li]:mb-0">
						{failed.map(({ file, reason }) => (
							<li
								key={`${file.name}-${file.size}-${file.lastModified}`}
								className="px-3 py-2 text-sm"
							>
								<div className="wrap-break-word font-medium">{file.name}</div>
								<div className="text-destructive-text">{reason}</div>
							</li>
						))}
					</ul>
				</div>
			</DialogBody>
			<DialogFooter className="mt-4">
				<Button
					type="button"
					variant="outline"
					onClick={onDone}
					disabled={retrying}
				>
					Done
				</Button>
				{/* Takes focus: the Save button that had it is gone. Never disabled,
				    which would drop that focus on each retry. */}
				<Button
					type="button"
					autoFocus
					aria-busy={retrying}
					onClick={() => {
						if (!retrying) void retry();
					}}
				>
					{retrying ? (
						<Loader2 aria-hidden="true" className="size-4 animate-spin" />
					) : null}
					{retrying ? "Uploading..." : "Try again"}
				</Button>
			</DialogFooter>
		</div>
	);
}
