"use client";

/**
 * The late notice dialog (66.5 ROLL-03; D-15..D-20, D-26, D-27, D-31;
 * UI-SPEC S6). One dialog previews the notice and downloads it, saves it to
 * the lease's documents, or saves and emails it to the tenant.
 *
 * The notice is always as of the owner's today, for the owner's current month
 * (UI-18). One `LateNoticeData` feeds the preview and `buildLateNoticeHtml`
 * (UI-17); generate-pdf (Mode 2) renders the HTML on every plan (D-26). The
 * email is the paid part, and the plan check stays on the server: a 402 is
 * the paywall toast (UI-22). The notice's `rentIsLate` (a rent line on it is
 * late) names it late rent, else an unpaid balance (66.5 review cycle 5): the
 * dialog's title (the neutral "Late notice" until its data is in, and while
 * nothing is owed), the preview's and the PDF's heading, the vault title, the
 * file name, and, sent with the email, its subject and attachment.
 *
 * While any action runs, every footer action is aria-disabled and a second
 * click does nothing (a ref guards the same tick): two concurrent sends would
 * get different idempotency keys and both email the tenant (66.5-12). The
 * buttons stay focusable, so the running one keeps focus, and the confirm can
 * hand focus back to the primary. The dialog cannot be dismissed until the
 * action ends: its result closes this dialog, or holds the saved notice for
 * UI-21, and must never land on another dialog opened meanwhile. If the save
 * succeeds and the email fails, the dialog stays open and the primary emails
 * the saved document, never a second upload (UI-21); the note and preview
 * then show that saved notice, which is what the email attaches. The
 * exceptions: invalid_document or the document's not_found means the saved
 * file cannot be attached, so the dialog drops it and the primary saves a new
 * copy; lease_not_found means the lease was deleted, so the dialog refreshes
 * the lease and the rent roll and closes. Once those refetches land, the
 * lease page shows the lease as deleted and the roll no longer lists it, so
 * neither offers the send again. That close puts focus on the caller's
 * `returnFocusTo` when it gives one that is on the page (the rent roll's
 * table heading: the refetch takes the row and its button away); otherwise
 * focus goes back to the button that opened the dialog (the Ledger tab gives
 * none, and the lease page moves focus to its way back once it shows the
 * lease as deleted). No toast shows a raw error message (T-66.5-81).
 */

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { format } from "date-fns";
import {
	AlertTriangle,
	CircleCheck,
	Download,
	FileText,
	Loader2,
	MailCheck,
	Send,
} from "lucide-react";
import { type ReactNode, type RefObject, useId, useRef, useState } from "react";
import { toast } from "sonner";
import {
	UNAVAILABLE_DEFAULT_BUTTON_CLASSES,
	UNAVAILABLE_OUTLINE_BUTTON_CLASSES,
} from "#components/shared/unavailable-outline-button";
import { Alert, AlertDescription } from "#components/ui/alert";
import { Button } from "#components/ui/button";
import { ConfirmDialog } from "#components/ui/confirm-dialog";
import {
	Dialog,
	DialogBody,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "#components/ui/dialog";
import {
	Empty,
	EmptyContent,
	EmptyHeader,
	EmptyMedia,
	EmptyTitle,
} from "#components/ui/empty";
import { Field, FieldDescription, FieldLabel } from "#components/ui/field";
import { Skeleton } from "#components/ui/skeleton";
import { Textarea } from "#components/ui/textarea";
import {
	documentMutations,
	documentQueries,
} from "#hooks/api/query-keys/document-keys";
import { documentSearchQueries } from "#hooks/api/query-keys/document-search-keys";
import { leaseQueries } from "#hooks/api/query-keys/lease-keys";
import { ownerDashboardKeys } from "#hooks/api/query-keys/owner-dashboard-keys";
import { rentLedgerQueries } from "#hooks/api/query-keys/rent-ledger-keys";
import { rentRollKeys } from "#hooks/api/query-keys/rent-roll-keys";
import { PaywallError } from "#hooks/api/query-keys/report-keys";
import { tenantCommunicationKeys } from "#hooks/api/query-keys/tenant-communication-keys";
import {
	TenantNoticeError,
	tenantNoticeKeys,
	tenantNoticeMutations,
	tenantNoticeQueries,
} from "#hooks/api/query-keys/tenant-notice-keys";
import { usageQueries } from "#hooks/api/query-keys/usage-keys";
import { useProfile } from "#hooks/api/use-profile";
import { fetchPdfFromHtml } from "#hooks/api/use-report-mutations";
import { useLocalToday } from "#hooks/use-local-today";
import {
	formatDate,
	formatLocalYmd,
	parseLocalYmd,
} from "#lib/formatters/date";
import { CENT_TOLERANCE } from "#lib/ledger/ledger-math";
import {
	handleMutationError,
	PAYWALL_BILLING_TOAST,
	userFacingErrorMessage,
} from "#lib/mutation-error-handler";
import {
	buildLateNoticeHtml,
	type LateNoticeData,
} from "#lib/notices/late-rent-notice-html";
import { downloadBlob } from "#lib/reports/download-blob";
import { buildLateNoticeData } from "./late-notice-data";
import { LateNoticePreview } from "./late-notice-preview";

type PendingAction = "download" | "save" | "save-email" | "email" | null;

/** A notice this dialog saved to the vault: its document and the data it holds. */
interface SavedNotice {
	documentId: string;
	notice: LateNoticeData;
}

interface ResendConfirm {
	/** The earlier send the confirm names (timestamptz), when known. */
	emailedAt: string | null;
	/** A notice this dialog already saved, emailed without a new upload. */
	saved: SavedNotice | null;
}

const NOTE_MAX_LENGTH = 1000;

/**
 * The notice's name by its kind: the dialog's title, and its vault title
 * before " for {Month YYYY}" (UI-26).
 */
function noticeName(notice: Pick<LateNoticeData, "rentIsLate">): string {
	return notice.rentIsLate ? "Late rent notice" : "Unpaid balance notice";
}

/** The notice's PDF file name for the owner's month (`YYYY-MM`). */
function noticeFilename(
	notice: Pick<LateNoticeData, "rentIsLate">,
	month: string,
): string {
	const base = notice.rentIsLate ? "late-rent-notice" : "unpaid-balance-notice";
	return `${base}-${month}.pdf`;
}

/** A timestamptz as the owner's local day, for "emailed on {date}". */
function emailedOn(emailedAt: string): string {
	const instant = new Date(emailedAt);
	return Number.isNaN(instant.getTime())
		? ""
		: formatDate(formatLocalYmd(instant));
}

function PendingIcon({ pending, icon }: { pending: boolean; icon: ReactNode }) {
	return pending ? (
		<Loader2 aria-hidden="true" className="size-4 animate-spin" />
	) : (
		icon
	);
}

export function LateNoticeDialog({
	open,
	onOpenChange,
	leaseId,
	returnFocusTo,
}: {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	leaseId: string;
	/**
	 * Where focus goes on a close when the button that opened the dialog has
	 * left the page, and on a lease_not_found close, as the refetch that
	 * close starts takes the rent roll's row, and its button, away. It must
	 * be focusable (tabIndex={-1} on a heading) and outlive that refetch.
	 */
	returnFocusTo?: RefObject<HTMLElement | null>;
}) {
	const [busy, setBusy] = useState(false);
	// Set by the content just before it closes the dialog on lease_not_found;
	// onCloseAutoFocus reads it once the content has unmounted, then clears it.
	const leaseDeletedRef = useRef(false);
	return (
		<Dialog
			open={open}
			onOpenChange={(next) => {
				// Esc, an outside click or the close control wait for the action.
				if (!next && busy) return;
				onOpenChange(next);
			}}
		>
			<DialogContent
				size="wide"
				showCloseButton={!busy}
				{...(returnFocusTo ? { returnFocusTo } : {})}
				onCloseAutoFocus={(event) => {
					// A lease_not_found close puts focus on returnFocusTo when the
					// caller gave one and it is on the page, even while the opener
					// is still there: the refetch that close started takes the
					// opener away. Otherwise DialogContent's own return runs: to
					// the opener, or to returnFocusTo once the opener has left
					// the page.
					const leaseDeleted = leaseDeletedRef.current;
					leaseDeletedRef.current = false;
					const target = returnFocusTo?.current;
					if (!leaseDeleted || !target?.isConnected) return;
					event.preventDefault();
					target.focus();
				}}
			>
				<LateNoticeDialogContent
					key={leaseId}
					leaseId={leaseId}
					onOpenChange={onOpenChange}
					onBusyChange={setBusy}
					onLeaseDeleted={() => {
						leaseDeletedRef.current = true;
					}}
				/>
			</DialogContent>
		</Dialog>
	);
}

/**
 * Mounted only while the dialog is open (Radix unmounts closed content), so
 * its queries run only then and its note and saved-document state start
 * fresh on each open.
 */
function LateNoticeDialogContent({
	leaseId,
	onOpenChange,
	onBusyChange,
	onLeaseDeleted,
}: {
	leaseId: string;
	onOpenChange: (open: boolean) => void;
	onBusyChange: (busy: boolean) => void;
	/** Called just before a lease_not_found close (see onCloseAutoFocus). */
	onLeaseDeleted: () => void;
}) {
	const queryClient = useQueryClient();
	const today = useLocalToday();
	const periodMonth = `${today.slice(0, 7)}-01`;
	const monthLabel = format(
		parseLocalYmd(periodMonth) ?? new Date(),
		"MMMM yyyy",
	);
	const month = today.slice(0, 7);
	const noteId = useId();

	const leaseQuery = useQuery(leaseQueries.detail(leaseId));
	const entriesQuery = useQuery(rentLedgerQueries.entries(leaseId));
	const profileQuery = useProfile();
	const latestQuery = useQuery(
		tenantNoticeQueries.latest(leaseId, periodMonth),
	);
	const uploadMutation = useMutation(documentMutations.upload());
	const sendMutation = useMutation(tenantNoticeMutations.send());

	const [note, setNote] = useState("");
	const [pending, setPending] = useState<PendingAction>(null);
	const busyRef = useRef(false);
	const [saved, setSaved] = useState<SavedNotice | null>(null);
	const [resendConfirm, setResendConfirm] = useState<ResendConfirm | null>(
		null,
	);
	const primaryRef = useRef<HTMLButtonElement>(null);

	// The app keeps previous data on id-keyed queries: another lease's rows
	// never stand in for this one's.
	const lease = leaseQuery.isPlaceholderData ? undefined : leaseQuery.data;
	const entries = entriesQuery.isPlaceholderData
		? undefined
		: entriesQuery.data;
	const profile = profileQuery.data;
	const latest = latestQuery.isPlaceholderData
		? null
		: (latestQuery.data ?? null);
	const loadFailed =
		leaseQuery.isError || entriesQuery.isError || profileQuery.isError;

	// Once a notice is saved and its email failed (other than invalid_document
	// or the document's not_found, which drop it, and lease_not_found, which
	// closes the dialog), the dialog shows that saved notice: the primary
	// emails it as saved, so the preview, the note and a download must match
	// it, not a re-render of the live ledger.
	const data: LateNoticeData | null =
		saved?.notice ??
		(lease && entries && profile
			? buildLateNoticeData({ lease, entries, profile, today, note })
			: null);
	const nothingOwed =
		data !== null &&
		(data.lines.length === 0 || data.totalOwed <= CENT_TOLERANCE);
	const tenantEmail = lease?.tenant?.email?.trim() || null;
	const ready = data !== null && !nothingOwed && !loadFailed;
	const busy = pending !== null;
	// Until the notice's data is in (loading, or a load error) its kind is not
	// known, and when nothing is owed there is no notice to name: the title
	// is then the neutral "Late notice" its trigger names.
	const title = data && !nothingOwed ? noticeName(data) : "Late notice";

	const descriptionNames = data
		? [data.tenantName, lease?.unit?.property?.name, data.unitLabel]
				.filter((part): part is string => Boolean(part))
				.join(", ")
		: "";
	const description = `${descriptionNames ? `${descriptionNames}. ` : ""}A reminder of the balance owed as of ${formatDate(today)}, from you to your tenant. It is not a legal notice.`;

	const retry = () => {
		if (leaseQuery.isError) void leaseQuery.refetch();
		if (entriesQuery.isError) void entriesQuery.refetch();
		if (profileQuery.isError) void profileQuery.refetch();
	};

	/** One action at a time; a click while another runs does nothing. */
	const run = async (
		action: Exclude<PendingAction, null>,
		task: () => Promise<void>,
	) => {
		if (busyRef.current) return;
		busyRef.current = true;
		setPending(action);
		onBusyChange(true);
		try {
			await task();
		} finally {
			busyRef.current = false;
			setPending(null);
			onBusyChange(false);
		}
	};

	const renderPdf = async (notice: LateNoticeData): Promise<Blob | null> => {
		try {
			return await fetchPdfFromHtml(
				buildLateNoticeHtml(notice),
				noticeFilename(notice, month),
			);
		} catch (error) {
			toast.error("Couldn't create the notice", {
				description: userFacingErrorMessage(error, "Please try again."),
			});
			return null;
		}
	};

	/** The keys a vault upload changes, as the documents section names them. */
	const invalidateDocuments = () => {
		void queryClient.invalidateQueries({
			queryKey: documentQueries.list({ entityType: "lease", entityId: leaseId })
				.queryKey,
		});
		void queryClient.invalidateQueries({
			queryKey: documentSearchQueries.all(),
		});
		void queryClient.invalidateQueries({ queryKey: ownerDashboardKeys.all });
		void queryClient.invalidateQueries({
			queryKey: usageQueries.storage().queryKey,
		});
	};

	/** Render and save the notice; the new document's id, or null. */
	const saveNotice = async (notice: LateNoticeData): Promise<string | null> => {
		const blob = await renderPdf(notice);
		if (!blob) return null;
		try {
			const saved = await uploadMutation.mutateAsync({
				entityType: "lease",
				entityId: leaseId,
				file: new File([blob], noticeFilename(notice, month), {
					type: "application/pdf",
				}),
				mimeType: "application/pdf",
				category: "other",
				title: `${noticeName(notice)} for ${monthLabel}`,
			});
			invalidateDocuments();
			return saved.id;
		} catch (error) {
			// Plan-inactive, quota and storage copy are the handler's (Pitfall 9).
			handleMutationError(error, "Save notice");
			return null;
		}
	};

	const showSendError = (error: unknown, savedNotice: SavedNotice) => {
		if (error instanceof PaywallError) {
			if (error.reason === "subscription_inactive") {
				toast.error(PAYWALL_BILLING_TOAST.title, {
					description:
						"Update your billing to email notices to tenants. The notice is saved in Documents, and you can still download it.",
					action: {
						label: PAYWALL_BILLING_TOAST.action,
						onClick: () => window.location.assign(error.upgradeUrl),
					},
				});
				return;
			}
			toast.error("Upgrade required", {
				description:
					"Emailing notices to tenants is on the Growth and Max plans. The notice is saved in Documents, and you can still download it.",
				action: {
					label: "Upgrade",
					onClick: () => window.location.assign(error.upgradeUrl),
				},
			});
			return;
		}
		if (error instanceof TenantNoticeError) {
			switch (error.code) {
				case "already_sent":
					// Another tab emailed it first: ask before a second email.
					setResendConfirm({
						emailedAt: error.emailedAt ?? latest?.emailedAt ?? null,
						saved: savedNotice,
					});
					return;
				case "no_tenant_email":
					toast.error("This tenant has no email address", {
						description:
							"Add one on the tenant's page, or download the notice and deliver it yourself.",
					});
					return;
				case "email_suppressed":
					toast.error("Can't email this tenant", {
						description:
							"Email to this tenant's address can't be delivered right now. Download the notice and deliver it yourself.",
					});
					return;
				case "rate_limited":
					toast.error("Daily email limit reached", {
						description:
							"You can email up to 20 notices a day. Try again tomorrow, or download the notice.",
					});
					return;
				case "invalid_document":
				case "not_found":
					// The saved document cannot be attached (not a PDF, over 2 MB,
					// or no longer in Documents): resending it would fail the same
					// way, so the primary saves a fresh copy instead.
					setSaved(null);
					toast.error("Couldn't attach the saved notice", {
						description:
							"Save and email again to make a new copy, or download the notice.",
					});
					return;
				case "lease_not_found":
					// The lease was deleted: every send for it would answer the
					// same, so the dialog closes rather than offer one. It first
					// refreshes the lease and the rent roll, whose cached copies
					// still offer the send: the lease page then shows the lease
					// as deleted, and the roll, which skips deleted leases, no
					// longer lists it. onLeaseDeleted marks the close for
					// onCloseAutoFocus, which puts focus on the caller's
					// returnFocusTo when it gives one that is on the page. The
					// saved notice stays in Documents, which lists a deleted
					// lease's documents too.
					toast.error("This lease was deleted", {
						description: "The notice is saved in Documents. It wasn't emailed.",
					});
					void queryClient.invalidateQueries({
						queryKey: leaseQueries.detail(leaseId).queryKey,
					});
					void queryClient.invalidateQueries({ queryKey: rentRollKeys.all });
					onLeaseDeleted();
					onOpenChange(false);
					return;
				default:
					break;
			}
		}
		handleMutationError(error, "Email notice");
	};

	const sendNotice = async (
		notice: LateNoticeData,
		documentId: string,
		resend: boolean,
	) => {
		try {
			await sendMutation.mutateAsync({
				leaseId,
				documentId,
				periodMonth,
				totalOwed: notice.totalOwed,
				rentIsLate: notice.rentIsLate,
				resend,
			});
		} catch (error) {
			// The document is saved: the primary now emails it (UI-21), unless
			// showSendError drops it (invalid_document, the document's
			// not_found) or closes the dialog (lease_not_found).
			const savedNotice = { documentId, notice };
			setSaved(savedNotice);
			showSendError(error, savedNotice);
			return;
		} finally {
			void queryClient.invalidateQueries({
				queryKey: tenantNoticeKeys.forLease(leaseId),
			});
			// The tenant's communication history lists the notice too.
			void queryClient.invalidateQueries({
				queryKey: tenantCommunicationKeys.all,
			});
		}
		toast.success(`Notice emailed to ${notice.tenantName}`, {
			description: "A copy is saved in Documents.",
		});
		onOpenChange(false);
	};

	const emailNotice = (resend: boolean, existing: SavedNotice | null) => {
		const notice = existing?.notice ?? data;
		if (!notice) return;
		void run(existing ? "email" : "save-email", async () => {
			const documentId = existing?.documentId ?? (await saveNotice(notice));
			if (!documentId) return;
			await sendNotice(notice, documentId, resend);
		});
	};

	const handleDownload = () => {
		if (!data) return;
		const notice = data;
		void run("download", async () => {
			const blob = await renderPdf(notice);
			if (!blob) return;
			downloadBlob(blob, noticeFilename(notice, month));
			toast.success("Notice downloaded");
		});
	};

	const handleSaveOnly = () => {
		if (!data) return;
		const notice = data;
		void run("save", async () => {
			const documentId = await saveNotice(notice);
			if (!documentId) return;
			toast.success("Notice saved to Documents");
			onOpenChange(false);
		});
	};

	const handlePrimary = () => {
		if (busyRef.current) return;
		// Already emailed this month: an explicit second click (D-20, UI-20).
		if (latest?.emailedAt) {
			setResendConfirm({
				emailedAt: latest.emailedAt,
				saved,
			});
			return;
		}
		emailNotice(false, saved);
	};

	const confirmEmailedOn = resendConfirm?.emailedAt
		? emailedOn(resendConfirm.emailedAt)
		: "";
	const primaryLabel = saved ? "Email saved notice" : "Save and email";
	const primaryPendingLabel =
		pending === "email" ? "Emailing..." : "Saving and emailing...";
	const primaryPending = pending === "email" || pending === "save-email";

	return (
		<>
			<DialogHeader>
				<DialogTitle>{title}</DialogTitle>
				<DialogDescription className="mb-0">{description}</DialogDescription>
			</DialogHeader>
			{/* space-y-4 (DialogBody's): the only <p> with mb-0 is always the
			    last child, which space-y leaves alone. */}
			<DialogBody className="mt-4">
				{latest?.emailedAt && !loadFailed ? (
					<Alert>
						<MailCheck aria-hidden="true" />
						<AlertDescription className="text-foreground">
							{`Late notice for ${monthLabel} emailed on ${emailedOn(latest.emailedAt)}.`}
						</AlertDescription>
					</Alert>
				) : null}
				{saved ? (
					<Alert className="[&>svg]:text-success-text">
						<CircleCheck aria-hidden="true" />
						<AlertDescription className="text-foreground">
							Saved to Documents. The email wasn't sent.
						</AlertDescription>
					</Alert>
				) : null}
				{loadFailed ? (
					<Empty className="border">
						<EmptyMedia className="mb-6 size-16 rounded-sm bg-destructive/10 text-destructive-text [&_svg]:size-8">
							<AlertTriangle aria-hidden="true" />
						</EmptyMedia>
						<EmptyHeader>
							{/* Never a raw PostgREST string: the title is fixed copy,
							    whichever query failed (the lease, its ledger or the
							    owner's profile). */}
							<EmptyTitle>Couldn't load this notice's details.</EmptyTitle>
						</EmptyHeader>
						<EmptyContent>
							<Button type="button" variant="outline" size="sm" onClick={retry}>
								Try again
							</Button>
						</EmptyContent>
					</Empty>
				) : data === null ? (
					<div className="grid gap-2" aria-hidden="true">
						<Skeleton className="h-6" />
						<Skeleton className="h-6" />
						<Skeleton className="h-6" />
						<Skeleton className="h-6" />
					</div>
				) : nothingOwed ? (
					<p className="mb-0 text-sm text-muted-foreground">
						Nothing is owed on this lease today.
					</p>
				) : (
					<>
						<LateNoticePreview data={data} />
						<Field>
							<FieldLabel htmlFor={noteId}>
								Note to your tenant (optional)
							</FieldLabel>
							<Textarea
								id={noteId}
								rows={3}
								maxLength={NOTE_MAX_LENGTH}
								placeholder="For example, how to reach you or a payment arrangement you've agreed on."
								value={saved ? saved.notice.note : note}
								onChange={(event) => setNote(event.target.value)}
								readOnly={saved !== null}
								autoFocus
							/>
							<FieldDescription>
								{saved
									? "Saved on the notice above your name."
									: "Appears on the notice above your name."}
							</FieldDescription>
						</Field>
						<p className="mb-0 text-xs text-muted-foreground">
							{tenantEmail
								? `Save and email sends the PDF to ${tenantEmail}. Replies go to ${data.ownerEmail}.`
								: "This tenant has no email address. Save or download the notice and deliver it yourself."}
						</p>
					</>
				)}
			</DialogBody>
			{nothingOwed && !loadFailed ? null : (
				<DialogFooter>
					<Button
						type="button"
						variant="outline"
						disabled={!ready}
						aria-disabled={busy || undefined}
						className={UNAVAILABLE_OUTLINE_BUTTON_CLASSES}
						onClick={handleDownload}
					>
						<PendingIcon
							pending={pending === "download"}
							icon={<Download aria-hidden="true" className="size-4" />}
						/>
						{pending === "download" ? "Preparing PDF..." : "Download PDF"}
					</Button>
					{/* The saved notice is already in Documents (UI-21): saving it
					    again would only store a duplicate. */}
					{saved ? null : (
						<Button
							type="button"
							variant="outline"
							disabled={!ready}
							aria-disabled={busy || undefined}
							className={UNAVAILABLE_OUTLINE_BUTTON_CLASSES}
							onClick={handleSaveOnly}
						>
							<PendingIcon
								pending={pending === "save"}
								icon={<FileText aria-hidden="true" className="size-4" />}
							/>
							{pending === "save" ? "Saving..." : "Save only"}
						</Button>
					)}
					{tenantEmail ? (
						<Button
							ref={primaryRef}
							type="button"
							disabled={!ready}
							aria-disabled={busy || undefined}
							className={UNAVAILABLE_DEFAULT_BUTTON_CLASSES}
							onClick={handlePrimary}
						>
							<PendingIcon
								pending={primaryPending}
								icon={<Send aria-hidden="true" className="size-4" />}
							/>
							{primaryPending ? primaryPendingLabel : primaryLabel}
						</Button>
					) : null}
				</DialogFooter>
			)}
			<ConfirmDialog
				open={resendConfirm !== null}
				onOpenChange={(next) => {
					if (!next) setResendConfirm(null);
				}}
				title="Email this notice again?"
				description={`${data?.tenantName ?? "Your tenant"} was emailed a late notice for ${monthLabel}${confirmEmailedOn ? ` on ${confirmEmailedOn}` : ""}. Send another email with a new copy?`}
				confirmText="Email again"
				cancelText="Don't send"
				confirmVariant="default"
				onConfirm={() => {
					const pendingConfirm = resendConfirm;
					setResendConfirm(null);
					if (pendingConfirm) emailNotice(true, pendingConfirm.saved);
				}}
				onCloseAutoFocus={(event) => {
					// Back to the primary, which the confirm replaced (S6 focus).
					event.preventDefault();
					primaryRef.current?.focus();
				}}
			/>
		</>
	);
}
