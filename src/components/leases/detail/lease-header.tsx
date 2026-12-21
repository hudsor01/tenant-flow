"use client";

import { AlertTriangle, RefreshCw, XCircle } from "lucide-react";
import Link from "next/link";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { DeleteLeaseButton } from "#components/leases/delete-lease-button";
import { RenewLeaseDialog } from "#components/leases/dialogs/renew-lease-dialog";
import { TerminateLeaseDialog } from "#components/leases/dialogs/terminate-lease-dialog";
import { DownloadSignedLeaseButton } from "#components/leases/download-signed-lease-button";
import { MarkSignedOnPaperButton } from "#components/leases/mark-signed-on-paper-button";
import { RentIncreaseNoticeDialog } from "#components/leases/rent-increase-notice-dialog";
import { SendForSignatureButton } from "#components/leases/send-for-signature-button";
import { SignLeaseButton } from "#components/leases/sign-lease-button";
import {
	AlertDialog,
	AlertDialogAction,
	AlertDialogCancel,
	AlertDialogContent,
	AlertDialogDescription,
	AlertDialogFooter,
	AlertDialogHeader,
	AlertDialogTitle,
	AlertDialogTrigger,
} from "#components/ui/alert-dialog";
import { Badge } from "#components/ui/badge";
import { Button } from "#components/ui/button";
import { EXPIRING_LEASE_WINDOW_DAYS } from "#hooks/api/query-keys/lease-keys";
import { DELETABLE_LEASE_STATUSES } from "#lib/constants/status-types";
import { formatCount } from "#lib/formatters/count";
import { formatUnitLabel } from "#lib/formatters/unit-label";
import { createLogger } from "#lib/frontend-logger";
import type { Lease } from "#types/core";
import { getDaysUntilExpiry, getStatusConfig } from "./lease-detail-utils";

const logger = createLogger({ component: "LeaseHeader" });

interface TenantInfo {
	first_name?: string | null | undefined;
	last_name?: string | null | undefined;
	name?: string | null | undefined;
}

interface LeaseHeaderProps {
	lease: Lease;
	tenant: TenantInfo | null | undefined;
	unitName?: string | null;
	/** The unit's property by name, for the heading. */
	propertyName?: string | null;
	/** The unit's property street address, for the rent-increase notice. */
	propertyAddress?: string | null;
	onCancelSignature: () => Promise<void>;
	isCancelling: boolean;
	/**
	 * Opens the lease's Documents file picker, for the signed copy "Signed on
	 * paper" offers once saved. Runs inside the owner's click.
	 */
	onUploadSignedCopy: () => void;
}

/**
 * The lease's heading: its property and unit ("Maple Apartments · Unit 4B"),
 * either alone when the other is missing, "Lease" with neither. It printed
 * "Lease #" and the first eight characters of the lease's id. A named unit
 * stands bare ("· Main House", not "· Unit Main House"; QA 2026-11-29 F37).
 */
function leaseHeading(
	propertyName: string | null | undefined,
	unitName: string | null | undefined,
): string {
	const property = propertyName?.trim();
	const unit = formatUnitLabel(unitName);
	if (property && unit) return `${property} · ${unit}`;
	return property || unit || "Lease";
}

export function LeaseHeader({
	lease,
	tenant,
	unitName,
	propertyName,
	propertyAddress,
	onCancelSignature,
	isCancelling,
	onUploadSignedCopy,
}: LeaseHeaderProps) {
	const [cancelDialogOpen, setCancelDialogOpen] = useState(false);
	const [renewOpen, setRenewOpen] = useState(false);
	const [renewKey, setRenewKey] = useState(0);
	const [terminateOpen, setTerminateOpen] = useState(false);
	const headingRef = useRef<HTMLHeadingElement>(null);
	const focusHeadingWhenEnded = useRef(false);

	const isDraft = lease.lease_status === "draft";
	const isPendingSignature = lease.lease_status === "pending_signature";
	// The stored status, as the leases list's row menu reads it: an active
	// lease near its end (shown "Expiring") is the one most in need of renewal.
	const isActive = lease.lease_status === "active";

	const daysUntilExpiry = getDaysUntilExpiry(lease.end_date);
	const isExpiringSoon =
		daysUntilExpiry !== null &&
		daysUntilExpiry > 0 &&
		daysUntilExpiry <= EXPIRING_LEASE_WINDOW_DAYS;

	const statusConfig = getStatusConfig(lease.lease_status);

	const tenantFullName =
		tenant?.first_name || tenant?.last_name
			? `${tenant?.first_name ?? ""} ${tenant?.last_name ?? ""}`.trim()
			: tenant?.name;

	// Build props conditionally to satisfy exactOptionalPropertyTypes
	const signatureButtonProps: {
		leaseId: string;
		size: "sm";
		tenantName?: string;
	} = {
		leaseId: lease.id,
		size: "sm",
	};
	if (tenantFullName) {
		signatureButtonProps.tenantName = tenantFullName;
	}

	const handleCancelSignature = async () => {
		try {
			await onCancelSignature();
			toast.success("Signature request cancelled", {
				description: "The lease has been reverted to draft status.",
			});
			setCancelDialogOpen(false);
		} catch (error) {
			// FORMFIX-08: useCancelSignatureRequestMutation's built-in onError already
			// fires the single error toast; only log here to avoid a duplicate.
			logger.error("Cancel signature request failed", {
				error: error instanceof Error ? error.message : String(error),
			});
		}
	};

	return (
		<div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
			{/* The heading and its badges wrap: at 320px a long property name
			    beside "Active" and "Expires in 30 days" was wider than the row,
			    and the page scrolled sideways. */}
			<div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2">
				<h2
					ref={headingRef}
					tabIndex={-1}
					className="min-w-0 wrap-break-word text-lg font-semibold"
				>
					{leaseHeading(propertyName, unitName)}
				</h2>
				<Badge variant={statusConfig.variant}>{statusConfig.label}</Badge>
				{isExpiringSoon && (
					<Badge variant="warning">
						<AlertTriangle className="w-3 h-3 mr-1" />
						Expires in {formatCount(daysUntilExpiry, "day")}
					</Badge>
				)}
			</div>
			<div className="flex flex-wrap gap-2">
				{isDraft && tenant && (
					<SendForSignatureButton {...signatureButtonProps} />
				)}
				{/* After Send for Signature: e-signing stays the first path. Mounted
				    whatever the status, its trigger on a draft only: the save
				    makes the lease active and takes the trigger away while the
				    dialog closes, so focus takes the heading. The result is a
				    toast whose "Upload signed copy" opens the Documents picker. */}
				<MarkSignedOnPaperButton
					leaseId={lease.id}
					showTrigger={isDraft}
					onUploadSignedCopy={onUploadSignedCopy}
					onFocusAfterClose={() => headingRef.current?.focus()}
				/>
				{isPendingSignature && (
					<>
						<SignLeaseButton
							leaseId={lease.id}
							alreadySigned={!!lease.owner_signed_at}
							size="sm"
						/>
						<SendForSignatureButton
							{...signatureButtonProps}
							action="resend"
							variant="outline"
						/>
						<AlertDialog
							open={cancelDialogOpen}
							onOpenChange={setCancelDialogOpen}
						>
							<AlertDialogTrigger asChild>
								<Button variant="outline" size="sm">
									Cancel Request
								</Button>
							</AlertDialogTrigger>
							<AlertDialogContent>
								<AlertDialogHeader>
									<AlertDialogTitle>
										Cancel the signature request?
									</AlertDialogTitle>
									<AlertDialogDescription className="mb-0">
										The lease goes back to draft, the tenant's signing link
										stops working, and any signature already given is cleared.
										To get it signed, send a new request.
									</AlertDialogDescription>
								</AlertDialogHeader>
								<AlertDialogFooter>
									<AlertDialogCancel disabled={isCancelling}>
										Keep Request
									</AlertDialogCancel>
									<AlertDialogAction
										onClick={(e) => {
											e.preventDefault();
											handleCancelSignature();
										}}
										disabled={isCancelling}
										variant="destructive"
									>
										{isCancelling ? "Cancelling..." : "Cancel Request"}
									</AlertDialogAction>
								</AlertDialogFooter>
							</AlertDialogContent>
						</AlertDialog>
					</>
				)}
				{isActive && <DownloadSignedLeaseButton leaseId={lease.id} size="sm" />}
				{isActive && (
					<RentIncreaseNoticeDialog
						lease={lease}
						tenantName={tenantFullName ?? null}
						propertyAddress={propertyAddress ?? null}
					/>
				)}
				{isActive && (
					<Button
						variant="outline"
						size="sm"
						onClick={() => {
							setRenewKey((key) => key + 1);
							setRenewOpen(true);
						}}
					>
						<RefreshCw className="size-4" aria-hidden="true" />
						Renew Lease
					</Button>
				)}
				{/* Every lease opens its edit form: a locked lease's locked terms
				    render disabled there, with the reason, and the rest stay
				    editable (QA 2026-11-29 F35). */}
				<Button asChild variant="outline" size="sm">
					<Link href={`/leases/${lease.id}/edit`}>Edit Lease</Link>
				</Button>
				{DELETABLE_LEASE_STATUSES.some(
					(status) => status === lease.lease_status,
				) && <DeleteLeaseButton leaseId={lease.id} />}
				{isActive && (
					<Button
						variant="outline"
						size="sm"
						className="text-destructive-text hover:text-destructive-text hover:bg-destructive/10 dark:hover:bg-destructive/20 dark:hover:text-destructive-text"
						onClick={() => setTerminateOpen(true)}
					>
						<XCircle className="size-4" aria-hidden="true" />
						Terminate Lease
					</Button>
				)}
			</div>
			{/* The row menu's own dialogs, always mounted so each animates out even
			    when the refetch after a renew or terminate lands mid-close. Renew
			    takes a new key on every open, so its default end date recomputes
			    from the current end_date. */}
			<RenewLeaseDialog
				key={renewKey}
				open={renewOpen}
				onOpenChange={setRenewOpen}
				lease={lease}
			/>
			<TerminateLeaseDialog
				open={terminateOpen}
				onOpenChange={setTerminateOpen}
				lease={lease}
				// A terminate from here removes its own trigger once the detail
				// refetches, so returning focus there would drop it to <body>.
				// The heading takes it, once the dialog has closed and released
				// its focus trap, whenever the refetch lands.
				onSuccess={() => {
					focusHeadingWhenEnded.current = true;
				}}
				onCloseAutoFocus={(event) => {
					if (!focusHeadingWhenEnded.current) return;
					focusHeadingWhenEnded.current = false;
					event.preventDefault();
					headingRef.current?.focus();
				}}
			/>
		</div>
	);
}
