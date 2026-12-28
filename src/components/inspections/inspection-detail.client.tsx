"use client";

import { useSuspenseQuery } from "@tanstack/react-query";
import { ArrowLeft, CheckCircle, Loader2, Plus, Send } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { DocumentsSection } from "#components/documents/documents-section";
import { Badge } from "#components/ui/badge";
import { Button } from "#components/ui/button";
import { Field, FieldLabel } from "#components/ui/field";
import { Input } from "#components/ui/input";
import { Skeleton } from "#components/ui/skeleton";
import { Textarea } from "#components/ui/textarea";
import { inspectionQueries } from "#hooks/api/query-keys/inspection-keys";
import {
	useCompleteInspection,
	useSubmitForTenantReview,
	useUpdateInspection,
} from "#hooks/api/use-inspection-mutations";
import { useIsClient } from "#hooks/use-is-client";
import { assertNever } from "#lib/assert-never";
import { formatDate } from "#lib/formatters/date";
import { formatUnitLabel } from "#lib/formatters/unit-label";
import type { InspectionStatus } from "#types/sections/inspections";
import { AddRoomForm } from "./inspection-detail-sections";
import { INSPECTION_STATUS_LABELS } from "./inspection-labels";
import { InspectionRoomCard } from "./inspection-room-card";

type StatusVariant = "secondary" | "default" | "success" | "info" | "warning";

function statusVariant(status: InspectionStatus): StatusVariant {
	switch (status) {
		case "pending":
			return "secondary";
		case "in_progress":
			return "default";
		case "completed":
			return "success";
		case "tenant_reviewing":
			return "warning";
		case "finalized":
			return "info";
		default:
			return assertNever(status, "statusVariant");
	}
}

export function InspectionDetailClient(props: { id: string }) {
	// Owner data loads in the browser only: rendered on the server, the
	// suspense query below would run there without a session (useIsClient).
	const isClient = useIsClient();
	if (!isClient) return <Skeleton className="h-96 w-full" />;
	return <InspectionDetailClientContent {...props} />;
}

function InspectionDetailClientContent({ id }: { id: string }) {
	const { data: inspection } = useSuspenseQuery(
		inspectionQueries.detailQuery(id),
	);
	const updateInspection = useUpdateInspection(id);
	const completeInspection = useCompleteInspection(id);
	const submitForReview = useSubmitForTenantReview(id);

	const [showAddRoom, setShowAddRoom] = useState(false);
	const [ownerNotes, setOwnerNotes] = useState("");
	const [overallCondition, setOverallCondition] = useState("");
	const [notesInitialized, setNotesInitialized] = useState(false);

	if (inspection && !notesInitialized) {
		setOwnerNotes(inspection.owner_notes ?? "");
		setOverallCondition(inspection.overall_condition ?? "");
		setNotesInitialized(true);
	}

	function handleNotesBlur() {
		if (!inspection) return;
		const changed =
			ownerNotes !== (inspection.owner_notes ?? "") ||
			overallCondition !== (inspection.overall_condition ?? "");
		if (changed) {
			updateInspection.mutate({
				owner_notes: ownerNotes || null,
				overall_condition: overallCondition || null,
			});
		}
	}

	const rooms = inspection.rooms ?? [];
	const typeLabel =
		inspection.inspection_type === "move_in" ? "Move-In" : "Move-Out";
	const canComplete =
		inspection.status === "in_progress" || inspection.status === "pending";
	const canSubmitForReview = inspection.status === "completed";
	const isFinalized =
		inspection.status === "finalized" ||
		inspection.status === "tenant_reviewing";

	return (
		<div className="space-y-8">
			{/* Header */}
			<div className="flex items-start gap-4">
				<Link
					href="/inspections"
					className="mt-1 text-muted-foreground hover:text-foreground transition-colors"
					aria-label="Back to inspections"
				>
					<ArrowLeft className="w-5 h-5" aria-hidden="true" />
				</Link>
				<div className="flex-1 min-w-0">
					<div className="flex items-center gap-3 flex-wrap">
						<h1 className="text-xl font-semibold">{typeLabel} Inspection</h1>
						<Badge variant={statusVariant(inspection.status)}>
							{INSPECTION_STATUS_LABELS[inspection.status]}
						</Badge>
					</div>
					<div className="flex items-center gap-2 mt-1 text-sm text-muted-foreground flex-wrap">
						{inspection.property?.name && (
							<span>{inspection.property.name}</span>
						)}
						{inspection.unit?.unit_number && (
							<>
								<span aria-hidden="true">·</span>
								<span>{formatUnitLabel(inspection.unit.unit_number)}</span>
							</>
						)}
						{inspection.scheduled_date && (
							<>
								<span>·</span>
								<span>Scheduled {formatDate(inspection.scheduled_date)}</span>
							</>
						)}
						<span>·</span>
						<span>
							Created {formatDate(inspection.created_at, { relative: true })}
						</span>
						{inspection.inspection_type === "move_out" && (
							<>
								<span aria-hidden="true">·</span>
								<Link
									href={`/leases/${inspection.lease_id}/turnover`}
									className="text-primary-text underline decoration-current"
								>
									Turnover checklist
								</Link>
							</>
						)}
					</div>
				</div>
				<div className="flex items-center gap-2 shrink-0">
					{canComplete && (
						<Button
							size="sm"
							variant="outline"
							onClick={() => completeInspection.mutate()}
							disabled={completeInspection.isPending}
							className="min-h-9"
						>
							{completeInspection.isPending ? (
								<Loader2
									className="w-4 h-4 animate-spin mr-2"
									aria-hidden="true"
								/>
							) : (
								<CheckCircle className="w-4 h-4 mr-2" aria-hidden="true" />
							)}
							Mark Complete
						</Button>
					)}
					{canSubmitForReview && (
						<Button
							size="sm"
							onClick={() => submitForReview.mutate()}
							disabled={submitForReview.isPending}
							className="min-h-9"
						>
							{submitForReview.isPending ? (
								<Loader2
									className="w-4 h-4 animate-spin mr-2"
									aria-hidden="true"
								/>
							) : (
								<Send className="w-4 h-4 mr-2" aria-hidden="true" />
							)}
							Send for Review
						</Button>
					)}
				</div>
			</div>

			{/* Overview notes */}
			<div className="rounded-lg border bg-card p-6 space-y-4">
				<h2 className="text-base font-medium">Overview</h2>
				<div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
					<Field>
						<FieldLabel htmlFor="overall-condition">
							Overall condition
						</FieldLabel>
						<Input
							id="overall-condition"
							type="text"
							value={overallCondition}
							onChange={(e) => setOverallCondition(e.target.value)}
							onBlur={handleNotesBlur}
							placeholder="e.g. Good overall condition"
							disabled={isFinalized}
						/>
					</Field>
				</div>
				<Field>
					<FieldLabel htmlFor="owner-notes">Owner notes</FieldLabel>
					<Textarea
						id="owner-notes"
						value={ownerNotes}
						onChange={(e) => setOwnerNotes(e.target.value)}
						onBlur={handleNotesBlur}
						placeholder="Add any notes about this inspection..."
						rows={3}
						disabled={isFinalized}
					/>
				</Field>
				{inspection.tenant_notes && (
					<div className="space-y-2 p-3 bg-muted/30 rounded-md">
						<h3 className="text-sm leading-none font-medium">Tenant notes</h3>
						<p className="last:mb-0 text-sm text-muted-foreground whitespace-pre-wrap">
							{inspection.tenant_notes}
						</p>
						{inspection.tenant_reviewed_at && (
							<p className="mb-0 text-xs text-muted-foreground">
								Reviewed{" "}
								{formatDate(inspection.tenant_reviewed_at, { relative: true })}
							</p>
						)}
					</div>
				)}
			</div>

			{/* Rooms */}
			<div className="space-y-4">
				<div className="flex items-center justify-between">
					<h2 className="text-base font-medium">Rooms ({rooms.length})</h2>
					{!isFinalized && (
						<Button
							type="button"
							size="sm"
							variant="outline"
							onClick={() => setShowAddRoom((v) => !v)}
							className="min-h-9"
						>
							<Plus className="w-4 h-4 mr-2" aria-hidden="true" />
							Add Room
						</Button>
					)}
				</div>
				{showAddRoom && !isFinalized && (
					<AddRoomForm
						inspectionId={id}
						onCancel={() => setShowAddRoom(false)}
					/>
				)}
				{rooms.length === 0 && !showAddRoom && (
					<div className="rounded-lg border border-dashed p-8 text-center">
						<p className="mb-0 text-sm text-muted-foreground">
							No rooms added yet. Add rooms to document the condition of each
							area.
						</p>
					</div>
				)}
				{rooms.map((room) => (
					<InspectionRoomCard key={room.id} room={room} inspectionId={id} />
				))}
			</div>

			{/* Documents */}
			<DocumentsSection entityType="inspection" entityId={id} />
		</div>
	);
}
