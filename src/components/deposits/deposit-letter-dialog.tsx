"use client";

/**
 * Previews the deposit letter and downloads it or saves it to the lease's
 * documents (66.6 DEP-03). It is never emailed (66.6-CONTEXT D-13). One
 * action runs at a time, and the dialog waits for it.
 */

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Download, FileText, Loader2 } from "lucide-react";
import { type ReactNode, useId, useState } from "react";
import { toast } from "sonner";
import { Alert, AlertDescription } from "#components/ui/alert";
import { Button } from "#components/ui/button";
import {
	Dialog,
	DialogBody,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "#components/ui/dialog";
import { Field, FieldDescription, FieldLabel } from "#components/ui/field";
import { Skeleton } from "#components/ui/skeleton";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "#components/ui/table";
import { Textarea } from "#components/ui/textarea";
import { depositQueries } from "#hooks/api/query-keys/deposit-keys";
import {
	documentMutations,
	documentQueries,
} from "#hooks/api/query-keys/document-keys";
import { documentSearchQueries } from "#hooks/api/query-keys/document-search-keys";
import { leaseQueries } from "#hooks/api/query-keys/lease-keys";
import { ownerDashboardKeys } from "#hooks/api/query-keys/owner-dashboard-keys";
import { usageQueries } from "#hooks/api/query-keys/usage-keys";
import { useProfile } from "#hooks/api/use-profile";
import { fetchPdfFromHtml } from "#hooks/api/use-report-mutations";
import { createMutationCallbacks } from "#hooks/create-mutation-callbacks";
import { useLocalToday } from "#hooks/use-local-today";
import { formatDate } from "#lib/formatters/date";
import { createLogger } from "#lib/frontend-logger";
import { userFacingErrorMessage } from "#lib/mutation-error-handler";
import {
	buildDepositLetterHtml,
	DEPOSIT_LETTER_DISCLAIMER,
	DEPOSIT_LETTER_TITLE,
	type DepositLetterData,
	depositLetterRows,
} from "#lib/notices/deposit-letter-html";
import { downloadBlob } from "#lib/reports/download-blob";
import { cn } from "#lib/utils";
import { formatCurrency } from "#lib/utils/currency";
import { buildDepositLetterData } from "./deposit-letter-data";

const logger = createLogger({ component: "DepositLetterDialog" });

const NOTE_MAX_LENGTH = 1000;

type PendingAction = "download" | "save" | null;

interface DepositLetterDialogProps {
	leaseId: string;
	open: boolean;
	onOpenChange: (open: boolean) => void;
}

export function DepositLetterDialog({
	open,
	onOpenChange,
	...content
}: DepositLetterDialogProps) {
	const [busy, setBusy] = useState(false);
	return (
		<Dialog
			open={open}
			onOpenChange={(next) => {
				if (next || !busy) onOpenChange(next);
			}}
		>
			<DialogContent size="wide" showCloseButton={!busy}>
				<DepositLetterContent
					{...content}
					onBusyChange={setBusy}
					onClose={() => onOpenChange(false)}
				/>
			</DialogContent>
		</Dialog>
	);
}

function DepositLetterContent({
	leaseId,
	onBusyChange,
	onClose,
}: Pick<DepositLetterDialogProps, "leaseId"> & {
	onBusyChange: (busy: boolean) => void;
	onClose: () => void;
}) {
	const queryClient = useQueryClient();
	const today = useLocalToday();
	const noteId = useId();
	const leaseQuery = useQuery(leaseQueries.detail(leaseId));
	const entriesQuery = useQuery(depositQueries.entries(leaseId));
	const moveOutQuery = useQuery(depositQueries.moveOut(leaseId));
	const profileQuery = useProfile();
	const queries = [leaseQuery, entriesQuery, moveOutQuery, profileQuery];
	const upload = useMutation({
		...documentMutations.upload(),
		...createMutationCallbacks(queryClient, {
			invalidate: [
				documentQueries.list({ entityType: "lease", entityId: leaseId })
					.queryKey,
				documentSearchQueries.all(),
				ownerDashboardKeys.all,
				usageQueries.storage().queryKey,
			],
			successMessage: "Letter saved to Documents",
			errorContext: "Save letter",
		}),
	});
	const [note, setNote] = useState("");
	const [pending, setPending] = useState<PendingAction>(null);

	const lease = leaseQuery.isPlaceholderData ? undefined : leaseQuery.data;
	const entries = entriesQuery.isPlaceholderData
		? undefined
		: entriesQuery.data;
	const moveOut = moveOutQuery.isPlaceholderData
		? undefined
		: moveOutQuery.data;
	const profile = profileQuery.data;
	const letter =
		lease && entries && moveOut && profile
			? buildDepositLetterData({
					lease,
					entries,
					movedOutOn: moveOut.movedOutOn,
					profile,
					today,
					note,
				})
			: null;
	const loadFailed = !letter && queries.some((query) => query.isError);
	const filename = `security-deposit-statement-${today}.pdf`;

	/** Renders the letter, then hands over the PDF. */
	const run = async (
		action: Exclude<PendingAction, null>,
		use: (pdf: Blob) => Promise<void> | void,
	) => {
		if (!letter || pending) return;
		setPending(action);
		onBusyChange(true);
		try {
			let pdf: Blob;
			try {
				pdf = await fetchPdfFromHtml(buildDepositLetterHtml(letter), filename);
			} catch (error) {
				toast.error("Couldn't create the letter", {
					description: userFacingErrorMessage(error, "Please try again."),
				});
				return;
			}
			await use(pdf);
		} finally {
			setPending(null);
			onBusyChange(false);
		}
	};

	const download = () =>
		run("download", (pdf) => {
			downloadBlob(pdf, filename);
			toast.success("Letter downloaded");
		});

	const save = () =>
		run("save", async (pdf) => {
			try {
				await upload.mutateAsync({
					entityType: "lease",
					entityId: leaseId,
					file: new File([pdf], filename, { type: "application/pdf" }),
					mimeType: "application/pdf",
					category: "other",
					title: `${DEPOSIT_LETTER_TITLE}, ${formatDate(today)}`,
				});
				onClose();
			} catch (error) {
				logger.error("Save deposit letter failed", {
					error: error instanceof Error ? error.message : String(error),
				});
			}
		});

	return (
		<>
			<DialogHeader>
				<DialogTitle>Deposit letter</DialogTitle>
				<DialogDescription className="mb-0">
					What you received, kept and returned, for your tenant. Check your
					state's rule first: some ask for specific wording, receipts or a way
					of sending it.
				</DialogDescription>
			</DialogHeader>
			<DialogBody className="mt-4">
				{letter ? (
					<div className="flex flex-col gap-4">
						{letter.balance > 0 ? (
							<Alert>
								<AlertDescription className="text-foreground">
									{formatCurrency(letter.balance)} is neither kept nor returned.
									The letter says so. Record it first if that's settled.
								</AlertDescription>
							</Alert>
						) : null}
						<DepositLetterPreview letter={letter} />
						<Field>
							<FieldLabel htmlFor={noteId}>Note (optional)</FieldLabel>
							<Textarea
								id={noteId}
								rows={3}
								maxLength={NOTE_MAX_LENGTH}
								value={note}
								onChange={(event) => setNote(event.target.value)}
								readOnly={pending !== null}
							/>
							<FieldDescription>
								Printed above your name, such as how you sent the refund.
							</FieldDescription>
						</Field>
					</div>
				) : loadFailed ? (
					<div className="flex flex-col items-start gap-3">
						<p className="mb-0 text-sm text-muted-foreground">
							We couldn't load this letter's details.
						</p>
						<Button
							type="button"
							variant="outline"
							size="sm"
							onClick={() => {
								for (const query of queries)
									if (query.isError) void query.refetch();
							}}
						>
							Try again
						</Button>
					</div>
				) : (
					<div role="status" aria-label="Loading deposit letter">
						<Skeleton className="h-40 w-full" />
					</div>
				)}
			</DialogBody>
			<DialogFooter>
				<Button
					type="button"
					variant="outline"
					disabled={!letter || pending !== null}
					onClick={() => void download()}
				>
					<ActionIcon
						pending={pending === "download"}
						icon={<Download aria-hidden="true" className="size-4" />}
					/>
					{pending === "download" ? "Preparing PDF..." : "Download PDF"}
				</Button>
				<Button
					type="button"
					disabled={!letter || pending !== null}
					onClick={() => void save()}
				>
					<ActionIcon
						pending={pending === "save"}
						icon={<FileText aria-hidden="true" className="size-4" />}
					/>
					{pending === "save" ? "Saving..." : "Save to Documents"}
				</Button>
			</DialogFooter>
		</>
	);
}

function ActionIcon({ pending, icon }: { pending: boolean; icon: ReactNode }) {
	return pending ? (
		<Loader2 aria-hidden="true" className="size-4 animate-spin" />
	) : (
		icon
	);
}

/** The letter's own data as React markup, never its HTML string. */
function DepositLetterPreview({ letter }: { letter: DepositLetterData }) {
	const headingId = useId();
	const info = [
		["To", letter.tenantName],
		["Property", letter.propertyAddress],
		["Moved out", letter.movedOutOn ? formatDate(letter.movedOutOn) : ""],
		["From", letter.ownerName ?? letter.ownerEmail],
		["Date", formatDate(letter.letterDate)],
	].filter(([, value]) => value);
	return (
		<section
			aria-labelledby={headingId}
			className="grid gap-3 rounded-lg border border-border bg-muted/30 p-4"
		>
			<h3 id={headingId} className="text-base font-medium">
				{DEPOSIT_LETTER_TITLE}
			</h3>
			<dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
				{info.map(([label, value]) => (
					<div key={label} className="contents">
						<dt className="text-muted-foreground">{label}</dt>
						<dd className="wrap-break-word">{value}</dd>
					</div>
				))}
			</dl>
			<Table>
				<TableHeader>
					<TableRow>
						<TableHead>Description</TableHead>
						<TableHead className="text-right">Amount</TableHead>
					</TableRow>
				</TableHeader>
				<TableBody>
					{depositLetterRows(letter).map((row) => (
						<TableRow key={row.id} className={cn(row.isTotal && "font-medium")}>
							<TableCell className="whitespace-normal wrap-break-word">
								{row.label}
								{row.date ? (
									<span className="block text-xs text-muted-foreground">
										{formatDate(row.date)}
									</span>
								) : null}
							</TableCell>
							<TableCell className="text-right whitespace-nowrap tabular-nums">
								{formatCurrency(row.amount)}
							</TableCell>
						</TableRow>
					))}
				</TableBody>
			</Table>
			{letter.note.trim() ? (
				<p className="mb-0 text-sm whitespace-pre-line">{letter.note.trim()}</p>
			) : null}
			<p className="mb-0 text-xs text-muted-foreground">
				{DEPOSIT_LETTER_DISCLAIMER}
			</p>
		</section>
	);
}
