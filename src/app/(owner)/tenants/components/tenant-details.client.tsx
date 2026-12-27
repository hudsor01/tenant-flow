"use client";

import { useSuspenseQuery } from "@tanstack/react-query";
import { Calendar, Edit, Mail, Phone } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { DocumentsSection } from "#components/documents/documents-section";
import { DeletedRecord } from "#components/shared/deleted-record";
import { CommunicationsSection } from "#components/tenants/communications-section";
import { Badge } from "#components/ui/badge";
import { Button } from "#components/ui/button";
import { CardLayout } from "#components/ui/card-layout";
import { Skeleton } from "#components/ui/skeleton";
import { tenantQueries } from "#hooks/api/query-keys/tenant-keys";
import { useMarkTenantAsMovedOutMutation } from "#hooks/api/use-tenant-mutations";
import { useIsClient } from "#hooks/use-is-client";
import {
	leaseStatusLabel,
	MONTH_TO_MONTH_LABEL,
	moveOutReasonText,
} from "#lib/constants/status-types";
import { formatDate } from "#lib/formatters/date";
import { formatPhone } from "#lib/formatters/phone";
import { createLogger } from "#lib/frontend-logger";
import { userFacingErrorMessage } from "#lib/mutation-error-handler";
import { formatCurrency } from "#lib/utils/currency";
import type { TenantWithLeaseInfo } from "#types/core";
import { MoveOutDialog } from "./move-out-dialog";
import { MoveOutRecord } from "./move-out-record";
import { validateMoveOutDate } from "./move-out-validation";

const logger = createLogger({ component: "TenantDetails" });

interface TenantDetailsProps {
	id: string;
}

export function TenantDetails(props: TenantDetailsProps) {
	// Owner data loads in the browser only: rendered on the server, the
	// suspense query below would run there without a session (useIsClient).
	const isClient = useIsClient();
	if (!isClient) return <Skeleton className="h-96 w-full" />;
	return <TenantDetailsContent {...props} />;
}

function TenantDetailsContent({ id }: TenantDetailsProps) {
	const { data: tenant } = useSuspenseQuery(tenantQueries.withLease(id));
	if (tenant.status === "inactive") {
		return (
			<DeletedRecord noun="tenant" listHref="/tenants" listLabel="Tenants" />
		);
	}
	return <LiveTenantDetails id={id} tenant={tenant} />;
}

function LiveTenantDetails({
	id,
	tenant,
}: TenantDetailsProps & { tenant: TenantWithLeaseInfo }) {
	const router = useRouter();
	const markAsMovedOut = useMarkTenantAsMovedOutMutation();

	// Move-out dialog state
	const [moveOutDialogOpen, setMoveOutDialogOpen] = useState(false);
	const [moveOutDate, setMoveOutDate] = useState("");
	const [moveOutReason, setMoveOutReason] = useState("");
	const [additionalNotes, setAdditionalNotes] = useState("");

	const handleMarkAsMovedOut = async () => {
		// Validate move-out date before mutation
		try {
			validateMoveOutDate(moveOutDate);
		} catch (error) {
			toast.error(userFacingErrorMessage(error, "Invalid move-out date"));
			return;
		}

		if (!moveOutReason) {
			toast.error("Please select a reason");
			return;
		}

		try {
			await markAsMovedOut.mutateAsync({
				id,
				data: {
					moveOutDate,
					moveOutReason: moveOutReasonText(moveOutReason, additionalNotes),
				},
			});
			// FORMFIX-08: useMarkTenantAsMovedOutMutation fires the single success toast
			// (onSuccessExtra -> handleMutationSuccess); no form-level duplicate.
			setMoveOutDialogOpen(false);
			router.push("/tenants");
		} catch (error) {
			// FORMFIX-08: the mutation's onError surfaces the single error toast; only log.
			logger.error("Mark tenant as moved out failed", {
				error: error instanceof Error ? error.message : String(error),
			});
		}
	};

	// Header with Actions
	const header = (
		<div className="flex-between">
			<div>
				<h1 className="typography-h2 tracking-tight">{tenant.name}</h1>
				{tenant.email ? (
					<p className="mb-0 text-muted-foreground mt-1">{tenant.email}</p>
				) : null}
			</div>

			<div className="flex items-center gap-2">
				<Button asChild variant="outline" className="flex items-center gap-2">
					<Link href={`/tenants/${id}/edit`}>
						<Edit className="size-4" />
						Edit
					</Link>
				</Button>
			</div>
		</div>
	);

	return (
		<>
			<div className="space-y-6">
				{header}

				{/* Tenant Information */}
				{/* Email and phone step on the card's own width: two fixed
				    columns left each 112px at 320, and owner A's tenant's email
				    ran 43px into the phone beside it (320-400). A value wraps
				    inside its column, since an email is one unbroken word
				    (66.2-39 fix round 4, Part 8e). */}
				<CardLayout
					title="Contact Information"
					description="Tenant's contact details and emergency information"
					className="@container/tenant-contact"
				>
					<div className="grid grid-cols-1 gap-4 @min-[30rem]/tenant-contact:grid-cols-2">
						<div className="space-y-1">
							<div className="text-muted-foreground flex items-center gap-2">
								<Mail className="size-4" />
								Email
							</div>
							<div className="font-medium wrap-break-word">
								{tenant.email || "Not provided"}
							</div>
						</div>

						<div className="space-y-1">
							<div className="text-muted-foreground flex items-center gap-2">
								<Phone className="size-4" />
								Phone
							</div>
							<div className="font-medium wrap-break-word">
								{tenant.phone ? formatPhone(tenant.phone) : "Not provided"}
							</div>
						</div>
					</div>

					{tenant.emergency_contact_name && (
						<div className="pt-4 border-t">
							<div className="text-muted-foreground mb-2">
								Emergency Contact
							</div>
							<div className="font-medium whitespace-pre-wrap">
								{tenant.emergency_contact_name}
								{tenant.emergency_contact_phone && (
									<div>{formatPhone(tenant.emergency_contact_phone)}</div>
								)}
								{tenant.emergency_contact_relationship && (
									<div className="text-caption text-muted-foreground">
										{tenant.emergency_contact_relationship}
									</div>
								)}
							</div>
						</div>
					)}

					{/* Created and Updated Dates */}
					<div className="pt-4 border-t">
						<div className="grid grid-cols-2 gap-4 text-sm">
							<div className="space-y-1">
								<div className="text-muted-foreground flex items-center gap-2">
									<Calendar className="size-4" />
									Created
								</div>
								<div className="font-medium">
									{formatDate(tenant.created_at ?? new Date().toISOString(), {
										formatOptions: {
											year: "numeric",
											month: "long",
											day: "numeric",
										},
									})}
								</div>
							</div>
							<div className="space-y-1">
								<div className="text-muted-foreground flex items-center gap-2">
									<Calendar className="size-4" />
									Updated
								</div>
								<div className="font-medium">
									{formatDate(tenant.updated_at as string, {
										formatOptions: {
											year: "numeric",
											month: "long",
											day: "numeric",
										},
									})}
								</div>
							</div>
						</div>
					</div>
				</CardLayout>

				<MoveOutRecord
					date={tenant.move_out_date}
					reason={tenant.move_out_reason}
				/>

				{/* Lease Information */}
				{tenant.leases && tenant.leases.length > 0 && (
					<CardLayout
						title="Active Leases"
						description="Current lease agreements for this tenant"
					>
						<div className="space-y-3">
							{tenant.leases.map((lease) => (
								<div
									key={lease.id}
									className="flex-between p-4 border rounded-lg"
								>
									<div className="space-y-1">
										<div className="font-medium">
											{lease.property?.address_line1 || "Unknown Property"}
										</div>
										<div className="text-muted-foreground flex flex-wrap items-center gap-x-4 gap-y-1">
											<span className="flex items-center gap-1">
												<Calendar className="size-3" />
												{formatDate(lease.start_date)} -{" "}
												{formatDate(lease.end_date, {
													fallback: MONTH_TO_MONTH_LABEL,
												})}
											</span>
											<span>
												{formatCurrency(lease.rent_amount, {
													minimumFractionDigits: 0,
													maximumFractionDigits: 0,
												})}
												/mo
											</span>
										</div>
									</div>
									<Badge
										variant={
											lease.status === "active" ? "default" : "secondary"
										}
									>
										{leaseStatusLabel(lease.status)}
									</Badge>
								</div>
							))}
						</div>
					</CardLayout>
				)}

				<CommunicationsSection
					tenantId={id}
					tenantName={tenant.name || "this tenant"}
					tenantEmail={tenant.email || null}
				/>

				{/* Move the Mark-as-Moved-Out button + documents card INSIDE
				    the outer space-y-6 wrapper so they share the same
				    vertical rhythm as the leases/personal-info sections.
				    Keeping them as fragment siblings of the outer div left
				    them flush with zero margin (fragments don't apply
				    spacing). */}
				<Button variant="outline" onClick={() => setMoveOutDialogOpen(true)}>
					Mark as Moved Out
				</Button>

				<DocumentsSection entityType="tenant" entityId={id} />
			</div>

			<MoveOutDialog
				tenantName={tenant.name || null}
				open={moveOutDialogOpen}
				onOpenChange={setMoveOutDialogOpen}
				moveOutDate={moveOutDate}
				onMoveOutDateChange={setMoveOutDate}
				moveOutReason={moveOutReason}
				onMoveOutReasonChange={setMoveOutReason}
				additionalNotes={additionalNotes}
				onAdditionalNotesChange={setAdditionalNotes}
				isPending={markAsMovedOut.isPending}
				onSubmit={handleMarkAsMovedOut}
			/>
		</>
	);
}
